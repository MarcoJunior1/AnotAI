"use client";

import { useMemo, useState } from "react";
import { Activity } from "lucide-react";
import type { ActivityItem } from "@/lib/data/types";
import { EmptyState } from "@/components/ui/empty-state";
import { ActivityRow } from "./activity-row";
import { useLiveActivity } from "./use-live-activity";

/** Lista curta do dashboard: começa com o que veio do servidor e recebe novidades ao vivo. */
export function LiveActivity({ workspaceId, initial, members, limit = 8 }: {
  workspaceId: string; initial: ActivityItem[]; members: { id: string; name: string }[]; limit?: number;
}) {
  const [items, setItems] = useState(initial);
  const names = useMemo(() => new Map(members.map((m) => [m.id, m.name])), [members]);
  useLiveActivity(workspaceId, names, (item) =>
    setItems((prev) => (prev.some((p) => p.id === item.id) ? prev : [item, ...prev].slice(0, limit))));

  if (!items.length) {
    return (
      <EmptyState icon={Activity} title="Sem atividade ainda">
        Criações, edições, comentários e convites feitos por quem estuda aqui aparecem neste histórico.
      </EmptyState>
    );
  }
  return <ol className="divide-y rounded-lg border">{items.map((a) => <ActivityRow key={a.id} item={a} />)}</ol>;
}
