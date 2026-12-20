import { LiveRefresh } from "@/components/library/live-refresh";
import { getActiveWorkspace, getCurrentUser } from "@/lib/data/workspace";

export default async function LibraryLayout({ children }: { children: React.ReactNode }) {
  const [user, active] = await Promise.all([getCurrentUser(), getActiveWorkspace()]);
  return (
    <>
      {user && active && <LiveRefresh workspaceId={active.workspace.id} userId={user.id} />}
      {children}
    </>
  );
}
