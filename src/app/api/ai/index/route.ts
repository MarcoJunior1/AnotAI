import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, errorResponse, loadDiscipline, requireAiKey, requireUser } from "@/lib/ai/auth";
import { friendlyAiError } from "@/lib/ai/gemini";
import { getIndexStatus, indexStep } from "@/lib/ai/indexer";
import { logAi } from "@/lib/ai/log";

export const runtime = "nodejs";
export const maxDuration = 60;

const uuid = z.string().uuid();

/** Situação do índice da disciplina (ou de uma unidade). Não usa IA. */
export async function GET(req: Request) {
  try {
    const { supabase } = await requireUser();
    const url = new URL(req.url);
    const disciplineId = uuid.safeParse(url.searchParams.get("disciplineId"));
    if (!disciplineId.success) throw new ApiError(400, "Disciplina inválida.");
    const unit = url.searchParams.get("unitId");
    const d = await loadDiscipline(supabase, disciplineId.data);
    return NextResponse.json(await getIndexStatus(supabase, d.workspace_id, d.id, unit && uuid.safeParse(unit).success ? unit : null));
  } catch (e) { return errorResponse(e); }
}

const stepBody = z.object({ disciplineId: uuid, unitId: uuid.nullish(), force: z.boolean().optional() });

/** Indexa o próximo lote. O navegador repete até `done`. */
export async function POST(req: Request) {
  try {
    requireAiKey();
    const { supabase } = await requireUser();
    const body = stepBody.safeParse(await req.json().catch(() => null));
    if (!body.success) throw new ApiError(400, "Pedido inválido.");
    const d = await loadDiscipline(supabase, body.data.disciplineId);
    try {
      const r = await indexStep(supabase, { workspaceId: d.workspace_id, disciplineId: d.id, unitId: body.data.unitId ?? null, force: body.data.force });
      return NextResponse.json(r);
    } catch (e) {
      if (e instanceof ApiError) throw e;
      logAi("index.failed", { error: e as Error });
      throw new ApiError(502, friendlyAiError(e));
    }
  } catch (e) { return errorResponse(e); }
}
