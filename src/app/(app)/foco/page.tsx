import type { Metadata } from "next";
import { FocusPage } from "@/components/focus/focus-page";
import { getRecentSessions, getTodaySeconds } from "@/lib/data/focus";
import { getLibraryTree } from "@/lib/data/library";
import { toLibraryOptions } from "@/lib/data/tasks";
import { getActiveWorkspace, getCurrentUser, getProfile } from "@/lib/data/workspace";

export const metadata: Metadata = { title: "Modo concentração" };

export default async function FocusRoute() {
  const [user, profile, active] = await Promise.all([getCurrentUser(), getProfile(), getActiveWorkspace()]);
  if (!user || !profile || !active) return null;
  const ws = active.workspace.id;
  const [tree, sessions, today] = await Promise.all([
    getLibraryTree(ws, user.id), getRecentSessions(user.id, ws, 10), getTodaySeconds(user.id, ws, profile.timezone),
  ]);
  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-3xl font-semibold">Modo concentração</h1>
        <p className="text-muted-foreground">Uma sessão de cada vez, sem distrações. Seu tempo focado é só seu.</p>
      </header>
      <FocusPage
        workspaceId={ws} userId={user.id} timezone={profile.timezone} library={toLibraryOptions(tree)}
        dailyGoalMinutes={profile.daily_goal_minutes ?? 30} todaySeconds={today} sessions={sessions}
      />
    </div>
  );
}
