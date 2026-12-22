import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, consume, errorResponse, loadDiscipline, requireAiKey, requireUser } from "@/lib/ai/auth";
import { AI_CONFIG } from "@/lib/ai/config";
import { generateFlashcards, generateQuiz } from "@/lib/ai/generation";
import { friendlyAiError } from "@/lib/ai/gemini";
import { logAi } from "@/lib/ai/log";
import { retrieve, sampleChunks } from "@/lib/ai/retrieval";

export const runtime = "nodejs";
export const maxDuration = 60;

const body = z.object({
  kind: z.enum(["quiz", "flashcards"]),
  disciplineId: z.string().uuid(),
  unitId: z.string().uuid().nullish(),
  count: z.number().int().min(3).max(20).default(8),
  difficulty: z.enum(["easy", "medium", "hard"]).default("medium"),
  topic: z.string().trim().max(200).optional(),
});

/** Gera um questionário ou um conjunto de flashcards a partir do material JÁ INDEXADO da disciplina. */
export async function POST(req: Request) {
  try {
    requireAiKey();
    const { supabase } = await requireUser();
    const parsed = body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new ApiError(400, "Pedido inválido.");
    const b = parsed.data;
    const d = await loadDiscipline(supabase, b.disciplineId);

    let unitTitle: string | null = null;
    if (b.unitId) {
      const { data } = await supabase.from("units").select("title").eq("id", b.unitId).eq("discipline_id", d.id).is("deleted_at", null).maybeSingle();
      if (!data) throw new ApiError(404, "Unidade não encontrada nesta disciplina.");
      unitTitle = data.title as string;
    }

    await consume(supabase, d.workspace_id, b.kind === "quiz" ? "quiz" : "flashcards");
    const chunks = b.topic
      ? await retrieve(supabase, { workspaceId: d.workspace_id, disciplineId: d.id, unitId: b.unitId, query: b.topic, limit: 16 })
      : await sampleChunks(supabase, { workspaceId: d.workspace_id, disciplineId: d.id, unitId: b.unitId, limit: 24 });
    if (chunks.length === 0) {
      throw new ApiError(422, b.topic ? "Não encontrei esse tema no material indexado da disciplina." : "Ainda não há material indexado para gerar o conteúdo. Indexe as fontes na aba Fontes.", "not_indexed");
    }

    try {
      if (b.kind === "quiz") {
        const quiz = await generateQuiz({ disciplineTitle: d.title, chunks, count: b.count, difficulty: b.difficulty, topic: b.topic, maxContextChars: AI_CONFIG.maxContextChars });
        if (quiz.questions.length === 0) throw new ApiError(502, "A IA não conseguiu montar perguntas confiáveis com esse material. Tente de novo ou com outro tema.");
        const title = `Questionário · ${unitTitle ?? d.title}${b.topic ? ` · ${b.topic}` : ""}`.slice(0, 160);
        const { data, error } = await supabase.rpc("ai_save_quiz", {
          p_workspace: d.workspace_id, p_discipline: d.id, p_unit: b.unitId ?? null, p_title: title,
          p_difficulty: b.difficulty, p_model: AI_CONFIG.chatModel, p_questions: quiz.questions,
        });
        if (error) throw new ApiError(500, "Não foi possível salvar o questionário.");
        return NextResponse.json({ quizId: data as string, count: quiz.questions.length, requested: b.count });
      }
      const cards = await generateFlashcards({ disciplineTitle: d.title, chunks, count: b.count, topic: b.topic, maxContextChars: AI_CONFIG.maxContextChars });
      if (cards.length === 0) throw new ApiError(502, "A IA não conseguiu montar cartões confiáveis com esse material.");
      const { data, error } = await supabase.rpc("ai_save_flashcards", { p_workspace: d.workspace_id, p_discipline: d.id, p_unit: b.unitId ?? null, p_cards: cards });
      if (error) throw new ApiError(500, "Não foi possível salvar os cartões.");
      return NextResponse.json({ added: data as number, generated: cards.length });
    } catch (e) {
      if (e instanceof ApiError) throw e;
      logAi("generate.failed", { kind: b.kind, error: e as Error });
      throw new ApiError(502, friendlyAiError(e));
    }
  } catch (e) { return errorResponse(e); }
}
