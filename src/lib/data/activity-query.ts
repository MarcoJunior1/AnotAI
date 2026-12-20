import type { SupabaseClient } from "@supabase/supabase-js";
import { ACTIVITY_GROUPS, type ActivityGroup } from "./activity-labels";
import type { ActivityItem } from "./types";

export const ACTIVITY_PAGE = 30;

export interface ActivityCursor { created_at: string; id: string }
export interface ActivityFilters { actorId?: string | null; group?: ActivityGroup }

export interface ActivityRowRaw {
  id: string; action: string; entity_type: string; entity_id: string | null;
  metadata: Record<string, unknown> | null; created_at: string; actor_id: string | null;
}

export const ACTIVITY_COLUMNS = "id, action, entity_type, entity_id, metadata, created_at, actor_id";

export function toActivityItem(r: ActivityRowRaw, names: Map<string, string>): ActivityItem {
  return {
    id: r.id, action: r.action, entity_type: r.entity_type, entity_id: r.entity_id,
    metadata: r.metadata ?? {}, created_at: r.created_at,
    actor: r.actor_id ? { id: r.actor_id, display_name: names.get(r.actor_id) ?? "Alguém" } : null,
  };
}

/**
 * Página do feed por cursor (created_at, id). O id desempata linhas gravadas na mesma transação
 * (mesmo created_at), que um cursor só por data pularia. Funciona no servidor e no navegador.
 */
export async function fetchActivityPage(
  supabase: SupabaseClient, workspaceId: string, names: Map<string, string>,
  opts: { cursor?: ActivityCursor | null; filters?: ActivityFilters } = {},
): Promise<{ items: ActivityItem[]; hasMore: boolean }> {
  let q = supabase.from("activity_logs").select(ACTIVITY_COLUMNS).eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(ACTIVITY_PAGE + 1);
  const f = opts.filters;
  if (f?.actorId) q = q.eq("actor_id", f.actorId);
  const types = f?.group ? ACTIVITY_GROUPS[f.group].types : null;
  if (types) q = q.in("entity_type", [...types]);
  if (opts.cursor) {
    q = q.or(`created_at.lt.${opts.cursor.created_at},and(created_at.eq.${opts.cursor.created_at},id.lt.${opts.cursor.id})`);
  }
  const { data } = await q;
  const rows = (data ?? []) as ActivityRowRaw[];
  return { items: rows.slice(0, ACTIVITY_PAGE).map((r) => toActivityItem(r, names)), hasMore: rows.length > ACTIVITY_PAGE };
}
