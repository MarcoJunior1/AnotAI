export type WorkspaceRole = "owner" | "admin" | "member";

export interface Profile {
  id: string;
  display_name: string;
  avatar_url: string | null;
  timezone: string;
  theme: "light" | "dark" | "system";
  daily_goal_minutes: number;
  active_workspace_id: string | null;
  last_visited: { type: string; title: string; href: string; at: string } | null;
}

export interface Workspace {
  id: string;
  name: string;
}

export interface Member {
  user_id: string;
  role: WorkspaceRole;
  joined_at: string;
  profile: Pick<Profile, "display_name" | "avatar_url" | "last_visited"> | null;
}

export interface ActivityItem {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  actor: { id: string; display_name: string } | null;
}

export interface PendingInvite {
  id: string;
  email: string;
  role: WorkspaceRole;
  token: string;
  expires_at: string;
}
