import { createClient } from "@/lib/supabase/server";
import { startOfDayUtc, todayIn } from "@/lib/time";
import type { StudySession } from "./productivity-types";

const COLS = "id, started_at, ended_at, duration_seconds, mode, planned_seconds, goal, summary, discipline_id, lesson_id, document_id";

export async function getRecentSessions(userId: string, workspaceId: string, limit = 10): Promise<StudySession[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("study_sessions").select(COLS)
    .eq("user_id", userId).eq("workspace_id", workspaceId).order("started_at", { ascending: false }).limit(limit);
  return (data ?? []) as StudySession[];
}

/** Segundos focados hoje (dia civil no fuso da pessoa). */
export async function getTodaySeconds(userId: string, workspaceId: string, tz: string): Promise<number> {
  const supabase = await createClient();
  const from = startOfDayUtc(todayIn(tz), tz).toISOString();
  const { data } = await supabase.from("study_sessions").select("duration_seconds")
    .eq("user_id", userId).eq("workspace_id", workspaceId).gte("started_at", from);
  return (data ?? []).reduce((sum, r) => sum + r.duration_seconds, 0);
}
