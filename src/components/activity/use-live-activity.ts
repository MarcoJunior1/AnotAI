"use client";

import { useEffect, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import { uniqueChannel } from "@/lib/realtime";
import { toActivityItem, type ActivityRowRaw } from "@/lib/data/activity-query";
import type { ActivityItem } from "@/lib/data/types";

/** Chama `onItem` para cada atividade nova do espaço, assim que ela é gravada. */
export function useLiveActivity(workspaceId: string, names: Map<string, string>, onItem: (item: ActivityItem) => void) {
  const cb = useRef(onItem);
  cb.current = onItem;
  const namesRef = useRef(names);
  namesRef.current = names;

  useEffect(() => {
    const supabase = createClient();
    const channel = uniqueChannel(supabase, `activity:${workspaceId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "activity_logs", filter: `workspace_id=eq.${workspaceId}` },
        (payload) => cb.current(toActivityItem(payload.new as ActivityRowRaw, namesRef.current)))
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [workspaceId]);
}
