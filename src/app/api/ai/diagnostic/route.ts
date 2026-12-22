import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, consume, errorResponse, requireAiKey, requireUser } from "@/lib/ai/auth";
import { conceptStats, generateDiagnosticText, type AttemptDetail } from "@/lib/ai/generation";
import { friendlyAiError } from "@/lib/ai/gemini";
import { logAi } from "@/lib/ai/log";
import { sourceHref } from "@/lib/ai/types";

export const runtime = "nodejs";
export const maxDuration = 60;

const body = z.object({ attemptId: z.string().uuid(), refresh: z.boolean().optional() });

interface Detail extends AttemptDetail { source_type: "document" | "material" | null; source_id: string | null; source_page: number | null }

/** Relatório individual da tentativa. Números calculados aqui; a IA só redige recomendações. */
export async function POST(req: Request) {
  try {
    const { supabase } = await requireUser();
    const parsed = body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new ApiError(400, "Pedido inválido.");
    const { data: attempt } = await supabase.from("quiz_attempts").select("id, quiz_id, workspace_id, score, total, details, report").eq("id", parsed.data.attemptId).maybeSingle();
    if (!attempt) throw new ApiError(404, "Tentativa não encontrada.");   // a RLS só mostra tentativas da própria pessoa
    if (attempt.report && !parsed.data.refresh) return NextResponse.json({ report: attempt.report });
    requireAiKey();

    const { data: quiz } = await supabase.from("quizzes").select("discipline_id, unit_id").eq("id", attempt.quiz_id).single();
    const [disc, unit, lessons] = await Promise.all([
      supabase.from("disciplines").select("title").eq("id", quiz?.discipline_id).single(),
      quiz?.unit_id ? supabase.from("units").select("title").eq("id", quiz.unit_id).single() : { data: null },
      quiz?.unit_id ? supabase.from("lessons").select("title").eq("unit_id", quiz.unit_id).is("deleted_at", null).order("position") : { data: [] },
    ]);
    await consume(supabase, attempt.workspace_id, "diagnostic");

    const details = (attempt.details ?? []) as Detail[];
    const stats = conceptStats(details);
    let text;
    try {
      text = await generateDiagnosticText({
        disciplineTitle: disc.data?.title ?? "Disciplina", unitTitle: unit.data?.title ?? null, score: attempt.score, total: attempt.total,
        stats, lessons: ((lessons.data ?? []) as { title: string }[]).map((l) => l.title),
      });
    } catch (e) {
      logAi("diagnostic.failed", { error: e as Error });
      throw new ApiError(502, friendlyAiError(e));
    }

    // fontes dos erros: títulos reais vindos do banco (nunca do modelo)
    const wrong = details.filter((d) => !d.correct && d.source_id && d.source_type);
    const docIds = [...new Set(wrong.filter((d) => d.source_type === "document").map((d) => d.source_id!))];
    const matIds = [...new Set(wrong.filter((d) => d.source_type === "material").map((d) => d.source_id!))];
    const [docs, mats] = await Promise.all([
      docIds.length ? supabase.from("documents").select("id, title").in("id", docIds) : { data: [] },
      matIds.length ? supabase.from("materials").select("id, title").in("id", matIds) : { data: [] },
    ]);
    const title = new Map([...(docs.data ?? []), ...(mats.data ?? [])].map((r: { id: string; title: string }) => [r.id, r.title]));
    const review = stats.filter((s) => s.wrong > 0).map((s) => {
      const seen = new Set<string>();
      const sources = wrong.filter((d) => d.concept === s.concept).flatMap((d) => {
        const key = `${d.source_id}:${d.source_page ?? ""}`;
        if (seen.has(key) || !title.has(d.source_id!)) return [];
        seen.add(key);
        return [{ title: title.get(d.source_id!)!, page: d.source_page, href: sourceHref(d.source_type!, d.source_id!, d.source_page) }];
      });
      return { concept: s.concept, wrong: s.wrong, correct: s.correct, sources };
    });

    const report = {
      generated_at: new Date().toISOString(),
      performance: { score: attempt.score, total: attempt.total, percent: Math.round((attempt.score / attempt.total) * 100) },
      understood: stats.filter((s) => s.wrong === 0).map((s) => s.concept),
      review,
      summary: text.summary, recommendations: text.recommendations, next_activities: text.next_activities,
      disclaimer: "Estimativa baseada neste questionário. Não é uma avaliação definitiva do seu aprendizado.",
    };
    const { error } = await supabase.rpc("ai_save_report", { p_attempt: attempt.id, p_report: report });
    if (error) throw new ApiError(500, "Não foi possível salvar o relatório.");
    return NextResponse.json({ report });
  } catch (e) { return errorResponse(e); }
}
