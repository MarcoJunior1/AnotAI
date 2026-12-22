import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, consume, errorResponse, requireAiKey, requireUser } from "@/lib/ai/auth";
import { AI_CONFIG } from "@/lib/ai/config";
import { friendlyAiError } from "@/lib/ai/gemini";
import { logAi } from "@/lib/ai/log";
import { buildOrganizerContext, proposePlan } from "@/lib/ai/organizer";
import { describePlan } from "@/lib/ai/plan";

export const runtime = "nodejs";
export const maxDuration = 60;

const body = z.object({
  workspaceId: z.string().uuid(),
  request: z.string().trim().min(3).max(2000),
  courseId: z.string().uuid().nullish(),
  disciplineId: z.string().uuid().nullish(),
});

/** Propõe um plano. NADA é alterado aqui: a execução é uma ação separada, confirmada pela pessoa. */
export async function POST(req: Request) {
  try {
    requireAiKey();
    const { supabase } = await requireUser();
    const parsed = body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new ApiError(400, "Descreva o que você quer organizar (mínimo de 3 caracteres).");
    const b = parsed.data;
    await consume(supabase, b.workspaceId, "organize");   // também confirma que a pessoa é membro do espaço

    const built = await buildOrganizerContext(supabase, b.workspaceId, { courseId: b.courseId, disciplineId: b.disciplineId });
    let result;
    try {
      result = await proposePlan({ request: b.request, built });
    } catch (e) {
      logAi("organize.failed", { error: e as Error });
      throw new ApiError(502, friendlyAiError(e));
    }
    if (result.kind === "clarification") return NextResponse.json({ clarification: result.message });
    if (result.kind === "invalid") {
      throw new ApiError(422, "Não consegui montar um plano seguro para esse pedido. Tente descrevê-lo de outro jeito ou em partes menores.", "invalid_plan", { details: result.errors });
    }

    const { data, error } = await supabase.from("ai_actions").insert({
      workspace_id: b.workspaceId, prompt: b.request, summary: result.summary,
      scope: { courseId: b.courseId ?? null, disciplineId: b.disciplineId ?? null },
      plan: result.plan, model: AI_CONFIG.chatModel,
    }).select("id").single();
    if (error || !data) throw new ApiError(500, "Não foi possível guardar a proposta.");
    return NextResponse.json({
      actionId: data.id as string, summary: result.summary, preview: describePlan(result.plan),
      dropped: result.dropped, truncated: built.truncated,
    });
  } catch (e) { return errorResponse(e); }
}
