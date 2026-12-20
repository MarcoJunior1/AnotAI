import { createClient } from "@/lib/supabase/server";
import { COMMENT_COLUMNS, type CommentRow, type MemberLite, type NotificationItem } from "./collab-types";
import type { Member } from "./types";

export function toMemberLite(members: Member[]): MemberLite[] {
  return members.map((m) => ({ id: m.user_id, name: m.profile?.display_name ?? "Alguém", avatarUrl: m.profile?.avatar_url ?? null }));
}

export async function getDocumentComments(documentId: string): Promise<CommentRow[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("comments").select(COMMENT_COLUMNS)
    .eq("document_id", documentId).is("deleted_at", null).order("created_at", { ascending: true }).limit(1000);
  return (data ?? []) as CommentRow[];
}

const NOTIFICATION_COLUMNS = "id, workspace_id, actor_id, type, entity_type, entity_id, data, read_at, created_at";
export const NOTIFICATIONS_PAGE = 30;

export async function getNotifications(userId: string, workspaceId: string): Promise<NotificationItem[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("notifications").select(NOTIFICATION_COLUMNS)
    .eq("user_id", userId).eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(NOTIFICATIONS_PAGE);
  return (data ?? []) as NotificationItem[];
}

export async function getUnreadCount(userId: string, workspaceId: string): Promise<number> {
  const supabase = await createClient();
  const { count } = await supabase.from("notifications").select("id", { count: "exact", head: true })
    .eq("user_id", userId).eq("workspace_id", workspaceId).is("read_at", null);
  return count ?? 0;
}
