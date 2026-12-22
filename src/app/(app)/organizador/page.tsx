import type { Metadata } from "next";
import { ConfigNotice } from "@/components/ai/config-notice";
import { OrganizerPanel } from "@/components/ai/organizer-panel";
import { geminiKey } from "@/lib/ai/config";
import { getLibraryTree } from "@/lib/data/library";
import { getActiveWorkspace, getCurrentUser, getMembers } from "@/lib/data/workspace";

export const metadata: Metadata = { title: "Organizador IA" };

export default async function OrganizerPage() {
  const [user, active] = await Promise.all([getCurrentUser(), getActiveWorkspace()]);
  if (!user || !active) return null;
  const ws = active.workspace.id;
  const [tree, members] = await Promise.all([getLibraryTree(ws, user.id), getMembers(ws)]);
  const names = Object.fromEntries(members.map((m) => [m.user_id, m.profile?.display_name ?? "Alguém"]));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold sm:text-4xl">Organizador IA</h1>
        <p className="mt-1 max-w-prose text-muted-foreground">Peça em linguagem natural: estruturar um curso, distribuir tarefas, montar um cronograma. Você vê a prévia, confirma, e pode desfazer depois.</p>
      </div>
      {!geminiKey() && <ConfigNotice />}
      <OrganizerPanel
        workspaceId={ws} userId={user.id} names={names} configured={!!geminiKey()}
        courses={tree.courses.map((c) => ({ id: c.id, title: c.title }))}
        disciplines={tree.disciplines.map((d) => ({ id: d.id, title: d.title }))}
      />
    </div>
  );
}
