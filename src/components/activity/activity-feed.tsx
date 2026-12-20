"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { Activity } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ACTIVITY_GROUPS, type ActivityGroup } from "@/lib/data/activity-labels";
import { fetchActivityPage } from "@/lib/data/activity-query";
import type { ActivityItem } from "@/lib/data/types";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/select";
import { ActivityRow } from "./activity-row";
import { useLiveActivity } from "./use-live-activity";

interface Props {
  workspaceId: string;
  members: { id: string; name: string }[];
  timezone: string;
  initialItems: ActivityItem[];
  initialHasMore: boolean;
}

function dayLabel(iso: string, tz: string) {
  const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("pt-BR", { timeZone: tz, ...o }).format(d);
  const key = (d: Date) => fmt(d, { year: "numeric", month: "2-digit", day: "2-digit" });
  const d = new Date(iso);
  const now = new Date();
  if (key(d) === key(now)) return "Hoje";
  if (key(d) === key(new Date(now.getTime() - 86_400_000))) return "Ontem";
  return fmt(d, { day: "numeric", month: "long", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}

export function ActivityFeed({ workspaceId, members, timezone, initialItems, initialHasMore }: Props) {
  const supabase = useMemo(() => createClient(), []);
  const names = useMemo(() => new Map(members.map((m) => [m.id, m.name])), [members]);
  const [items, setItems] = useState(initialItems);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [actorId, setActorId] = useState("");
  const [group, setGroup] = useState<ActivityGroup>("all");
  const [busy, setBusy] = useState(false);
  const filters = useRef({ actorId: "", group: "all" as ActivityGroup });
  filters.current = { actorId, group };

  const matches = (a: ActivityItem) => {
    const f = filters.current;
    const types = ACTIVITY_GROUPS[f.group].types as readonly string[] | null;
    return (!f.actorId || a.actor?.id === f.actorId) && (!types || types.includes(a.entity_type));
  };

  useLiveActivity(workspaceId, names, (item) => {
    if (matches(item)) setItems((prev) => (prev.some((p) => p.id === item.id) ? prev : [item, ...prev]));
  });

  const reload = useCallback(async (next: { actorId: string; group: ActivityGroup }) => {
    setBusy(true);
    const page = await fetchActivityPage(supabase, workspaceId, names, { filters: { actorId: next.actorId || null, group: next.group } });
    setItems(page.items); setHasMore(page.hasMore); setBusy(false);
  }, [supabase, workspaceId, names]);

  async function more() {
    const last = items[items.length - 1];
    if (!last) return;
    setBusy(true);
    const page = await fetchActivityPage(supabase, workspaceId, names, {
      cursor: { created_at: last.created_at, id: last.id },
      filters: { actorId: actorId || null, group },
    });
    setItems((prev) => [...prev, ...page.items.filter((i) => !prev.some((p) => p.id === i.id))]);
    setHasMore(page.hasMore); setBusy(false);
  }

  const days = useMemo(() => {
    const out: { label: string; items: ActivityItem[] }[] = [];
    for (const it of items) {
      const label = dayLabel(it.created_at, timezone);
      const last = out[out.length - 1];
      if (last?.label === label) last.items.push(it); else out.push({ label, items: [it] });
    }
    return out;
  }, [items, timezone]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-3">
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Pessoa</span>
          <Select className="w-auto" value={actorId} onChange={(e) => { setActorId(e.target.value); void reload({ actorId: e.target.value, group }); }}>
            <option value="">Todas</option>
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </Select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Tipo</span>
          <Select className="w-auto" value={group} onChange={(e) => { const g = e.target.value as ActivityGroup; setGroup(g); void reload({ actorId, group: g }); }}>
            {Object.entries(ACTIVITY_GROUPS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </Select>
        </label>
      </div>

      {items.length === 0 ? (
        <EmptyState icon={Activity} title="Nada por aqui">
          {actorId || group !== "all" ? "Nenhuma atividade com esses filtros." : "O que vocês criarem, editarem e comentarem aparece neste histórico."}
        </EmptyState>
      ) : (
        days.map((d) => (
          <section key={d.label} aria-label={d.label}>
            <h2 className="mb-2 text-sm font-medium text-muted-foreground">{d.label}</h2>
            <ol className="divide-y rounded-lg border bg-card">{d.items.map((a) => <ActivityRow key={a.id} item={a} />)}</ol>
          </section>
        ))
      )}
      {hasMore && <Button variant="outline" onClick={more} loading={busy}>Carregar mais</Button>}
    </div>
  );
}
