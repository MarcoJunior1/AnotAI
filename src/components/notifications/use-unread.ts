"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { uniqueChannel } from "@/lib/realtime";
import { describeNotification } from "@/lib/data/notification-labels";
import type { NotificationItem } from "@/lib/data/collab-types";

/** Contador de não lidas em tempo real + aviso (toast) quando chega algo novo. */
export function useUnreadNotifications(userId: string, workspaceId: string, initial: number) {
  const [count, setCount] = useState(initial);
  const router = useRouter();
  const routerRef = useRef(router);
  routerRef.current = router;

  useEffect(() => {
    const supabase = createClient();
    let alive = true;
    const refetch = async () => {
      const { count: c } = await supabase.from("notifications").select("id", { count: "exact", head: true })
        .eq("user_id", userId).eq("workspace_id", workspaceId).is("read_at", null);
      if (alive && c !== null) setCount(c);
    };

    const channel = uniqueChannel(supabase, `notifications:${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` }, async (payload) => {
        void refetch();
        if (payload.eventType !== "INSERT") return;
        const n = payload.new as NotificationItem;
        if (n.workspace_id !== workspaceId) return;
        let actor = "Alguém";
        if (n.actor_id) {
          const { data } = await supabase.from("profiles").select("display_name").eq("id", n.actor_id).maybeSingle();
          if (data?.display_name) actor = data.display_name;
        }
        const v = describeNotification(n, actor);
        toast(v.title, {
          description: v.detail ?? undefined,
          action: v.href ? { label: "Abrir", onClick: () => routerRef.current.push(v.href!) } : undefined,
        });
      })
      .subscribe((status) => { if (status === "SUBSCRIBED") void refetch(); }); // recupera o que chegou offline

    const onFocus = () => void refetch();
    window.addEventListener("focus", onFocus);
    return () => { alive = false; window.removeEventListener("focus", onFocus); void supabase.removeChannel(channel); };
  }, [userId, workspaceId]);

  return count;
}
