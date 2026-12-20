"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Bell, CheckCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { uniqueChannel } from "@/lib/realtime";
import { cn, relativeTime } from "@/lib/utils";
import { describeNotification } from "@/lib/data/notification-labels";
import type { MemberLite, NotificationItem } from "@/lib/data/collab-types";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

const COLUMNS = "id, workspace_id, actor_id, type, entity_type, entity_id, data, read_at, created_at";
const PAGE = 30;

interface Props { userId: string; workspaceId: string; members: MemberLite[]; initial: NotificationItem[] }

export function NotificationList({ userId, workspaceId, members, initial }: Props) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [hasMore, setHasMore] = useState(initial.length === PAGE);
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const byId = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);

  useEffect(() => {
    const channel = uniqueChannel(supabase, `notification-list:${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` }, (payload) => {
        const n = payload.new as NotificationItem;
        if (!n?.id || n.workspace_id !== workspaceId) return;
        setItems((prev) => {
          const i = prev.findIndex((x) => x.id === n.id);
          if (i === -1) return payload.eventType === "INSERT" ? [n, ...prev] : prev;
          const next = prev.slice(); next[i] = n; return next;
        });
      }).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [supabase, userId, workspaceId]);

  async function markRead(id: string) {
    const at = new Date().toISOString();
    setItems((p) => p.map((n) => (n.id === id && !n.read_at ? { ...n, read_at: at } : n)));
    await supabase.from("notifications").update({ read_at: at }).eq("id", id);
  }

  async function markAll() {
    const at = new Date().toISOString();
    const { error } = await supabase.from("notifications").update({ read_at: at })
      .eq("user_id", userId).eq("workspace_id", workspaceId).is("read_at", null);
    if (error) { toast.error("Não foi possível marcar como lidas."); return; }
    setItems((p) => p.map((n) => (n.read_at ? n : { ...n, read_at: at })));
  }

  async function loadMore() {
    const last = items[items.length - 1];
    if (!last) return;
    setLoadingMore(true);
    const { data } = await supabase.from("notifications").select(COLUMNS)
      .eq("user_id", userId).eq("workspace_id", workspaceId)
      .or(`created_at.lt.${last.created_at},and(created_at.eq.${last.created_at},id.lt.${last.id})`)
      .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(PAGE);
    setLoadingMore(false);
    const rows = (data ?? []) as NotificationItem[];
    setItems((p) => [...p, ...rows.filter((r) => !p.some((x) => x.id === r.id))]);
    setHasMore(rows.length === PAGE);
  }

  const unread = items.filter((n) => !n.read_at).length;
  const shown = onlyUnread ? items.filter((n) => !n.read_at) : items;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="Filtro" className="flex gap-1">
          <Button size="sm" variant={onlyUnread ? "ghost" : "soft"} aria-pressed={!onlyUnread} onClick={() => setOnlyUnread(false)}>Todas</Button>
          <Button size="sm" variant={onlyUnread ? "soft" : "ghost"} aria-pressed={onlyUnread} onClick={() => setOnlyUnread(true)}>
            Não lidas{unread > 0 && ` (${unread})`}
          </Button>
        </div>
        <Button size="sm" variant="outline" onClick={markAll} disabled={unread === 0}><CheckCheck /> Marcar todas como lidas</Button>
      </div>

      {shown.length === 0 ? (
        <EmptyState icon={Bell} title={onlyUnread ? "Tudo em dia" : "Nenhuma notificação ainda"}>
          {onlyUnread ? "Você não tem notificações não lidas." : "Comentários, menções e novidades de quem estuda com você aparecem aqui."}
        </EmptyState>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {shown.map((n) => {
            const actor = n.actor_id ? byId.get(n.actor_id) : null;
            const v = describeNotification(n, actor?.name ?? "Alguém");
            const open = async () => { await markRead(n.id); if (v.href) router.push(v.href); };
            return (
              <li key={n.id} className={cn("flex items-start gap-3 px-4 py-3", !n.read_at && "bg-surface/60")}>
                <Avatar name={actor?.name ?? "?"} src={actor?.avatarUrl} className="mt-0.5" />
                <button type="button" onClick={open} className="min-w-0 flex-1 text-left text-sm">
                  <span className={cn("block", !n.read_at && "font-medium")}>{v.title}</span>
                  {v.detail && <span className="mt-0.5 line-clamp-2 block text-muted-foreground">{v.detail}</span>}
                  <time dateTime={n.created_at} className="mt-0.5 block text-xs text-muted-foreground">{relativeTime(n.created_at)}</time>
                </button>
                {!n.read_at && (
                  <button
                    type="button" aria-label="Marcar como lida" title="Marcar como lida" onClick={() => void markRead(n.id)}
                    className="mt-2 size-2.5 shrink-0 rounded-full bg-primary ring-4 ring-primary/15"
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      {hasMore && <Button variant="outline" onClick={loadMore} loading={loadingMore}>Carregar mais</Button>}
    </div>
  );
}
