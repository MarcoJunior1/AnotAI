import { z } from "zod";
import { ApiError, consume, errorResponse, loadDiscipline, requireAiKey, requireUser } from "@/lib/ai/auth";
import { AI_CONFIG } from "@/lib/ai/config";
import { extractCitations, stripInvalidCitations } from "@/lib/ai/citations";
import { friendlyAiError, streamGenerate, type ChatTurn } from "@/lib/ai/gemini";
import { getIndexStatus } from "@/lib/ai/indexer";
import { logAi } from "@/lib/ai/log";
import { formatSources, NOT_FOUND_MESSAGE, tutorSystemPrompt } from "@/lib/ai/prompts";
import { retrieve, toSourceRefs } from "@/lib/ai/retrieval";
import type { ChatEvent } from "@/lib/ai/stream";
import type { ExternalSource } from "@/lib/ai/types";

export const runtime = "nodejs";
export const maxDuration = 60;

const bodySchema = z.object({
  disciplineId: z.string().uuid(),
  conversationId: z.string().uuid().optional(),
  message: z.string().trim().min(1).max(AI_CONFIG.maxMessageChars),
  mode: z.enum(["library", "external"]).default("library"),
});

export async function POST(req: Request) {
  let ctx, input, discipline;
  try {
    requireAiKey();
    ctx = await requireUser();
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new ApiError(400, "Mensagem inválida.");
    input = parsed.data;
    discipline = await loadDiscipline(ctx.supabase, input.disciplineId);
    await consume(ctx.supabase, discipline.workspace_id, "chat");
    if (input.mode === "external") await consume(ctx.supabase, discipline.workspace_id, "external_search");
  } catch (e) { return errorResponse(e); }

  const { supabase } = ctx;
  const ws = discipline.workspace_id;
  const enc = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (ev: ChatEvent) => controller.enqueue(enc.encode(JSON.stringify(ev) + "\n"));
      try {
        // conversa (individual): reaproveita a existente da própria pessoa ou cria
        let conversationId = input.conversationId;
        if (conversationId) {
          const { data } = await supabase.from("ai_conversations").select("id").eq("id", conversationId).eq("discipline_id", discipline.id).is("deleted_at", null).maybeSingle();
          if (!data) throw new ApiError(404, "Conversa não encontrada.");
        } else {
          const { data, error } = await supabase.from("ai_conversations")
            .insert({ workspace_id: ws, discipline_id: discipline.id, title: input.message.slice(0, 60) }).select("id").single();
          if (error || !data) throw new ApiError(500, "Não foi possível iniciar a conversa.");
          conversationId = data.id as string;
        }

        const { data: past } = await supabase.from("ai_messages").select("role, content").eq("conversation_id", conversationId).order("id", { ascending: false }).limit(AI_CONFIG.maxHistoryMessages);
        const history: ChatTurn[] = ((past ?? []) as { role: "user" | "assistant"; content: string }[]).reverse()
          .map((m) => ({ role: m.role === "user" ? "user" : "model", text: m.content.slice(0, 6000) }));
        await supabase.from("ai_messages").insert({ conversation_id: conversationId, workspace_id: ws, role: "user", content: input.message, mode: input.mode });

        const [chunks, status, profile] = await Promise.all([
          retrieve(supabase, { workspaceId: ws, disciplineId: discipline.id, query: input.message, limit: 8 }),
          getIndexStatus(supabase, ws, discipline.id),
          supabase.from("learning_profiles").select("concepts").eq("discipline_id", discipline.id).maybeSingle(),
        ]);
        const refs = toSourceRefs(chunks);
        send({ t: "meta", conversationId, pending: status.pending, retrieved: refs.length });

        const persist = async (content: string, sources: unknown[], external: ExternalSource[]) => {
          const { data } = await supabase.from("ai_messages")
            .insert({ conversation_id: conversationId, workspace_id: ws, role: "assistant", content, mode: input.mode, sources, external_sources: external, meta: { retrieved: refs.length, model: AI_CONFIG.chatModel } })
            .select("id").single();
          await supabase.from("ai_conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversationId!);
          return (data?.id as number) ?? 0;
        };

        // Modo biblioteca sem nada relevante: não chama o modelo, evitando respostas "de cabeça"
        if (input.mode === "library" && refs.length === 0) {
          const hint = status.pending > 0 ? ` Ainda há ${status.pending} ${status.pending === 1 ? "material não indexado" : "materiais não indexados"}; indexe na aba Fontes e pergunte de novo.` : "";
          const content = NOT_FOUND_MESSAGE + hint + ' Se quiser, adicione um material sobre o assunto ou ative o modo "Pesquisa externa".';
          send({ t: "delta", text: content });
          send({ t: "done", messageId: await persist(content, [], []), content, sources: [], externalSources: [] });
          return controller.close();
        }

        const concepts = ((profile.data?.concepts ?? {}) as Record<string, { correct: number; wrong: number }>);
        const weak = Object.entries(concepts).filter(([, v]) => v.wrong >= 2 && v.wrong > v.correct).sort((a, b) => b[1].wrong - a[1].wrong).slice(0, 4).map(([k]) => k);
        const sourcesText = refs.length
          ? formatSources(chunks.map((c, i) => ({ n: i + 1, title: c.source_title, page: c.page, heading: c.heading, content: c.content })), AI_CONFIG.maxContextChars)
          : "(nenhuma fonte da biblioteca foi relevante para esta pergunta)";
        const turns: ChatTurn[] = [...history, { role: "user", text: `FONTES DA BIBLIOTECA\n\n${sourcesText}\n\nPERGUNTA DA PESSOA:\n${input.message}` }];

        let full = "";
        let external: ExternalSource[] = [];
        try {
          for await (const ev of streamGenerate({
            system: tutorSystemPrompt({ discipline: discipline.title, mode: input.mode, weakConcepts: weak }),
            turns, temperature: 0.3, maxOutputTokens: 4096, googleSearch: input.mode === "external", signal: req.signal,
          })) {
            if (ev.type === "delta") { full += ev.text; send({ t: "delta", text: ev.text }); }
            else external = input.mode === "external" ? ev.groundingSources : [];
          }
        } catch (e) {
          if (full.trim()) {
            full += "\n\n_(a resposta foi interrompida)_";
          } else throw e;
        }

        const content = stripInvalidCitations(full, refs.length);
        const cited = new Set(extractCitations(content, refs.length));
        const sources = refs.filter((r) => cited.has(r.n));
        const messageId = await persist(content, sources, external);
        send({ t: "done", messageId, content, sources, externalSources: external });
      } catch (e) {
        logAi("chat.failed", { error: e as Error, kind: (e as { kind?: string }).kind });
        send({ t: "error", message: e instanceof ApiError ? e.message : friendlyAiError(e) });
      } finally {
        try { controller.close(); } catch { /* já fechado */ }
      }
    },
  });

  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" } });
}
