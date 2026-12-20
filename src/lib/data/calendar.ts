import { createClient } from "@/lib/supabase/server";
import { EVENT_COLUMNS_SQL, type EventFull, type EventType, type Occurrence } from "./productivity-types";

export async function getOccurrences(workspaceId: string, from: Date, to: Date, includeCancelled = true): Promise<Occurrence[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("calendar_occurrences", {
    p_workspace: workspaceId, p_from: from.toISOString(), p_to: to.toISOString(), p_include_cancelled: includeCancelled,
  });
  return (data ?? []) as Occurrence[];
}

/** Próximas ocorrências ativas (que ainda não terminaram), opcionalmente de certos tipos e/ou com a pessoa como participante. */
export async function getUpcoming(
  workspaceId: string, opts: { days?: number; limit?: number; types?: EventType[]; participantId?: string } = {},
): Promise<Occurrence[]> {
  const now = new Date();
  const list = await getOccurrences(workspaceId, now, new Date(now.getTime() + (opts.days ?? 30) * 86400000), false);
  return list
    .filter((o) => new Date(o.occurrence_end) > now || new Date(o.occurrence_start) >= now)
    .filter((o) => !opts.types || opts.types.includes(o.type))
    .filter((o) => !opts.participantId || o.participant_ids.includes(opts.participantId))
    .slice(0, opts.limit ?? 5);
}

export async function getEvent(id: string): Promise<EventFull | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("calendar_events").select(EVENT_COLUMNS_SQL).eq("id", id).is("deleted_at", null).maybeSingle();
  if (!data) return null;
  const { data: parts } = await supabase.from("event_participants").select("user_id").eq("event_id", id);
  return { ...(data as Omit<EventFull, "participant_ids">), participant_ids: (parts ?? []).map((p) => p.user_id) };
}
