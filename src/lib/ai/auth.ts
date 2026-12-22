import { NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { geminiKey, NOT_CONFIGURED_MESSAGE } from "./config";

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public extra?: Record<string, unknown>) { super(message); }
}

export function errorResponse(e: unknown) {
  if (e instanceof ApiError) return NextResponse.json({ error: e.message, code: e.code, ...e.extra }, { status: e.status });
  return NextResponse.json({ error: "Erro interno. Tente novamente." }, { status: 500 });
}

export interface AuthedContext { supabase: SupabaseClient; user: User }

export async function requireUser(): Promise<AuthedContext> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new ApiError(401, "Faça login para continuar.", "unauthenticated");
  return { supabase, user: data.user };
}

export function requireAiKey() {
  if (!geminiKey()) throw new ApiError(503, NOT_CONFIGURED_MESSAGE, "not_configured");
}

/** Disciplina visível para a pessoa (a RLS decide); devolve o espaço a que pertence. */
export async function loadDiscipline(supabase: SupabaseClient, id: string) {
  const { data } = await supabase.from("disciplines").select("id, title, workspace_id, course_id").eq("id", id).is("deleted_at", null).maybeSingle();
  if (!data) throw new ApiError(404, "Disciplina não encontrada.", "not_found");
  return data as { id: string; title: string; workspace_id: string; course_id: string | null };
}

/** Consome a cota diária; erra com 429 quando o limite é atingido. */
export async function consume(supabase: SupabaseClient, workspaceId: string, kind: string, units = 1) {
  const { data, error } = await supabase.rpc("ai_consume", { p_workspace: workspaceId, p_kind: kind, p_units: units });
  if (error) {
    if (error.message.includes("ai_limit_exceeded")) {
      throw new ApiError(429, "Você atingiu o limite diário de uso da IA para esta função. Ele renova à meia-noite (horário de Brasília).", "limit");
    }
    throw new ApiError(403, "Sem permissão para usar a IA neste espaço.", "forbidden");
  }
  return data as number;
}
