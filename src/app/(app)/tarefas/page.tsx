import type { Metadata } from "next";
import { TaskBoard } from "@/components/tasks/task-board";
import { toMemberLite } from "@/lib/data/collab";
import { getLibraryTree } from "@/lib/data/library";
import { getBoard, toLibraryOptions } from "@/lib/data/tasks";
import { getActiveWorkspace, getCurrentUser, getMembers, getProfile } from "@/lib/data/workspace";

export const metadata: Metadata = { title: "Tarefas" };

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ tarefa?: string }> }) {
  const [user, profile, active, sp] = await Promise.all([getCurrentUser(), getProfile(), getActiveWorkspace(), searchParams]);
  if (!user || !profile || !active) return null;
  const [board, members, tree] = await Promise.all([
    getBoard(active.workspace.id), getMembers(active.workspace.id), getLibraryTree(active.workspace.id, user.id),
  ]);
  const openTaskId = sp.tarefa && /^[0-9a-f-]{36}$/i.test(sp.tarefa) ? sp.tarefa : null;
  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-3xl font-semibold">Tarefas</h1>
        <p className="text-muted-foreground">O quadro compartilhado de {active.workspace.name}. Arraste os cartões para acompanhar o andamento.</p>
      </header>
      <TaskBoard
        workspaceId={active.workspace.id} userId={user.id} timezone={profile.timezone} members={toMemberLite(members)}
        library={toLibraryOptions(tree)} initial={board} openTaskId={openTaskId}
      />
    </div>
  );
}
