import type { Metadata } from "next";
import { ActivityFeed } from "@/components/activity/activity-feed";
import { fetchActivityPage } from "@/lib/data/activity-query";
import { toMemberLite } from "@/lib/data/collab";
import { createClient } from "@/lib/supabase/server";
import { getActiveWorkspace, getCurrentUser, getMembers, getProfile } from "@/lib/data/workspace";

export const metadata: Metadata = { title: "Atividade" };

export default async function ActivityPage() {
  const [user, profile, active] = await Promise.all([getCurrentUser(), getProfile(), getActiveWorkspace()]);
  if (!user || !profile || !active) return null;
  const members = toMemberLite(await getMembers(active.workspace.id));
  const names = new Map(members.map((m) => [m.id, m.name]));
  const page = await fetchActivityPage(await createClient(), active.workspace.id, names);
  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-3xl font-semibold">Atividade</h1>
        <p className="text-muted-foreground">Tudo o que acontece no espaço “{active.workspace.name}”, em tempo real.</p>
      </header>
      <ActivityFeed
        workspaceId={active.workspace.id} members={members.map((m) => ({ id: m.id, name: m.name }))}
        timezone={profile.timezone} initialItems={page.items} initialHasMore={page.hasMore}
      />
    </div>
  );
}
