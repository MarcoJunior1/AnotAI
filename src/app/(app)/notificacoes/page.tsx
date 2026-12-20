import type { Metadata } from "next";
import { NotificationList } from "@/components/notifications/notification-list";
import { getNotifications, toMemberLite } from "@/lib/data/collab";
import { getActiveWorkspace, getCurrentUser, getMembers } from "@/lib/data/workspace";

export const metadata: Metadata = { title: "Notificações" };

export default async function NotificationsPage() {
  const [user, active] = await Promise.all([getCurrentUser(), getActiveWorkspace()]);
  if (!user || !active) return null;
  const [items, members] = await Promise.all([getNotifications(user.id, active.workspace.id), getMembers(active.workspace.id)]);
  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-3xl font-semibold">Notificações</h1>
        <p className="text-muted-foreground">Comentários, menções e novidades de quem estuda com você.</p>
      </header>
      <NotificationList userId={user.id} workspaceId={active.workspace.id} members={toMemberLite(members)} initial={items} />
    </div>
  );
}
