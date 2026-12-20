export interface MemberLite {
  id: string;
  name: string;
  avatarUrl: string | null;
}

export interface CommentRow {
  id: string;
  workspace_id: string;
  document_id: string;
  parent_id: string | null;
  anchor_id: string | null;
  quoted_text: string | null;
  body: string;
  mentions: string[];
  resolved_at: string | null;
  resolved_by: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface CommentThread {
  root: CommentRow;
  replies: CommentRow[];
}

export type VersionReason = "auto" | "manual" | "before_restore";

export interface VersionRow {
  id: string;
  title: string;
  reason: VersionReason;
  label: string | null;
  created_by: string | null;
  created_at: string;
}

export interface NotificationItem {
  id: string;
  workspace_id: string;
  actor_id: string | null;
  type: string;
  entity_type: string | null;
  entity_id: string | null;
  data: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
}

export const COMMENT_COLUMNS =
  "id, workspace_id, document_id, parent_id, anchor_id, quoted_text, body, mentions, resolved_at, resolved_by, created_by, created_at, updated_at, deleted_at";
