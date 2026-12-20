import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";
import { CreateWorkspace } from "@/components/layout/create-workspace";
import { getUnreadCount } from "@/lib/data/collab";
import { getActiveWorkspace, getCurrentUser, getProfile } from "@/lib/data/workspace";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const [profile, active] = await Promise.all([getProfile(), getActiveWorkspace()]);
  const name = profile?.display_name ?? user.email ?? "Você";

  if (!active) {
    return <CreateWorkspace defaultName={`Espaço de ${name.split(" ")[0]}`} />;
  }

  const unread = await getUnreadCount(user.id, active.workspace.id);

  return (
    <AppShell
      user={{ name, avatarUrl: profile?.avatar_url ?? null }} workspaceName={active.workspace.name}
      userId={user.id} workspaceId={active.workspace.id} initialUnread={unread}
    >
      {children}
    </AppShell>
  );
}
