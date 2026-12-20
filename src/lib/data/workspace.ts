import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { ActivityItem, Member, PendingInvite, Profile, Workspace, WorkspaceRole } from "./types";

export const getCurrentUser = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return data.user;
});

export const getProfile = cache(async (): Promise<Profile | null> => {
  const user = await getCurrentUser();
  if (!user) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("*").eq("id", user.id).single();
  return (data as Profile | null) ?? null;
});

/** Espaço ativo do usuário; se o preferido não existir mais, usa o primeiro do qual participa. */
export const getActiveWorkspace = cache(async (): Promise<{ workspace: Workspace; role: WorkspaceRole } | null> => {
  const user = await getCurrentUser();
  if (!user) return null;
  const profile = await getProfile();
  const supabase = await createClient();
  const { data } = await supabase
    .from("workspace_members")
    .select("role, workspace:workspaces(id, name)")
    .eq("user_id", user.id)
    .order("joined_at", { ascending: true });

  const rows = (data ?? []) as unknown as { role: WorkspaceRole; workspace: Workspace | null }[];
  const valid = rows.filter((r) => r.workspace);
  const chosen = valid.find((r) => r.workspace!.id === profile?.active_workspace_id) ?? valid[0];
  return chosen ? { workspace: chosen.workspace!, role: chosen.role } : null;
});

export async function getMembers(workspaceId: string): Promise<Member[]> {
  const supabase = await createClient();
  const { data: members } = await supabase
    .from("workspace_members")
    .select("user_id, role, joined_at")
    .eq("workspace_id", workspaceId)
    .order("joined_at", { ascending: true });
  const ids = (members ?? []).map((m) => m.user_id);
  const { data: profiles } = ids.length
    ? await supabase.from("profiles").select("id, display_name, avatar_url, last_visited").in("id", ids)
    : { data: [] };
  const byId = new Map((profiles ?? []).map((p) => [p.id, p]));
  return (members ?? []).map((m) => ({
    user_id: m.user_id,
    role: m.role as WorkspaceRole,
    joined_at: m.joined_at,
    profile: byId.get(m.user_id) ?? null,
  }));
}

export async function getRecentActivity(workspaceId: string, limit = 8): Promise<ActivityItem[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("activity_logs")
    .select("id, action, entity_type, entity_id, metadata, created_at, actor_id")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false })
    .limit(limit);
  const rows = data ?? [];
  const actorIds = [...new Set(rows.map((r) => r.actor_id).filter(Boolean))] as string[];
  const { data: actors } = actorIds.length
    ? await supabase.from("profiles").select("id, display_name").in("id", actorIds)
    : { data: [] };
  const byId = new Map((actors ?? []).map((a) => [a.id, a]));
  return rows.map((r) => ({
    id: r.id,
    action: r.action,
    entity_type: r.entity_type,
    entity_id: r.entity_id,
    metadata: (r.metadata ?? {}) as Record<string, unknown>,
    created_at: r.created_at,
    actor: r.actor_id ? (byId.get(r.actor_id) ?? null) : null,
  }));
}

export async function getPendingInvites(workspaceId: string): Promise<PendingInvite[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("invitations")
    .select("id, email, role, token, expires_at")
    .eq("workspace_id", workspaceId)
    .is("accepted_at", null)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false });
  return (data ?? []) as PendingInvite[];
}
