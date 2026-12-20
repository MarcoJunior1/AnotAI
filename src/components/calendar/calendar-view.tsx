"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { uniqueChannel } from "@/lib/realtime";
import { cn } from "@/lib/utils";
import { addDays, addMonths, formatCivil, todayIn, weekDays } from "@/lib/time";
import type { EventFull, LibraryOptions, Occurrence } from "@/lib/data/productivity-types";
import type { MemberLite } from "@/lib/data/collab-types";
import { Button, buttonVariants } from "@/components/ui/button";
import { AgendaList } from "./agenda-list";
import { EventDetailDialog } from "./event-detail";
import { EventFormDialog, type FormMode } from "./event-form";
import { MonthGrid } from "./month-grid";
import { TimeGrid } from "./time-grid";

export type CalView = "month" | "week" | "day" | "list";
export type ListMode = "next" | "past";

interface Props {
  workspaceId: string; userId: string; timezone: string; members: MemberLite[]; library: LibraryOptions;
  view: CalView; date: string; listMode: ListMode; occurrences: Occurrence[]; initialOpen: Occurrence | null;
}

export function calHref(v: CalView, d: string, l?: ListMode) {
  const q = new URLSearchParams({ v, d });
  if (v === "list" && l && l !== "next") q.set("l", l);
  return `/calendario?${q.toString()}`;
}

const VIEWS: { id: CalView; label: string }[] = [
  { id: "month", label: "Mês" }, { id: "week", label: "Semana" }, { id: "day", label: "Dia" }, { id: "list", label: "Lista" },
];

function titleFor(view: CalView, date: string) {
  if (view === "month") return formatCivil(date, { month: "long", year: "numeric" });
  if (view === "day") return formatCivil(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  if (view === "week") {
    const d = weekDays(date);
    const a = formatCivil(d[0], { day: "numeric", month: "short" }).replace(".", "");
    const b = formatCivil(d[6], { day: "numeric", month: "short", year: "numeric" }).replace(".", "");
    return `${a} – ${b}`;
  }
  return "Agenda";
}

export function CalendarView({ workspaceId, userId, timezone, members, library, view, date, listMode, occurrences, initialOpen }: Props) {
  const router = useRouter();
  const [selected, setSelected] = useState<Occurrence | null>(initialOpen);
  const [form, setForm] = useState<FormMode | null>(null);
  const today = todayIn(timezone);
  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);

  // Atualiza quando a outra pessoa cria, edita, cancela ou muda participantes
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    const supabase = createClient();
    const schedule = () => { clearTimeout(refreshTimer.current); refreshTimer.current = setTimeout(() => router.refresh(), 500); };
    const filter = `workspace_id=eq.${workspaceId}`;
    const ch = uniqueChannel(supabase, `calendar:${workspaceId}`);
    for (const table of ["calendar_events", "event_participants", "calendar_event_exceptions"]) {
      ch.on("postgres_changes", { event: "*", schema: "public", table, filter }, schedule);
    }
    ch.subscribe();
    return () => { clearTimeout(refreshTimer.current); void supabase.removeChannel(ch); };
  }, [workspaceId, router]);

  // se o evento aberto mudou (outra pessoa editou), mantém o diálogo coerente
  useEffect(() => { setSelected((s) => (s ? occurrences.find((o) => o.event_id === s.event_id && o.original_date === s.original_date) ?? s : s)); }, [occurrences]);

  const step = (n: number) => view === "month" ? addMonths(date, n) : view === "week" ? addDays(date, 7 * n) : addDays(date, n);
  const days = view === "week" ? weekDays(date) : [date];
  const hrefDay = (d: string) => calHref("day", d);
  const openCreate = (d: string, time?: string) => setForm({ kind: "create", date: d, time });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {view !== "list" && (
            <>
              <Link href={calHref(view, today)} className={buttonVariants({ variant: "outline", size: "sm" })}>Hoje</Link>
              <Link href={calHref(view, step(-1))} aria-label="Período anterior" className={buttonVariants({ variant: "ghost", size: "icon" })}><ChevronLeft /></Link>
              <Link href={calHref(view, step(1))} aria-label="Próximo período" className={buttonVariants({ variant: "ghost", size: "icon" })}><ChevronRight /></Link>
            </>
          )}
          <h2 className="font-display text-lg font-semibold capitalize" aria-live="polite">{titleFor(view, date)}</h2>
        </div>
        <div className="flex items-center gap-2">
          <nav aria-label="Visualização do calendário" className="flex gap-0.5 rounded-md border bg-card p-0.5">
            {VIEWS.map((v) => (
              <Link key={v.id} href={calHref(v.id, date)} aria-current={view === v.id ? "page" : undefined}
                className={cn(buttonVariants({ variant: view === v.id ? "soft" : "ghost", size: "sm" }))}>{v.label}</Link>
            ))}
          </nav>
          <Button onClick={() => openCreate(date >= today || view === "month" ? date : today)}><Plus /> Novo evento</Button>
        </div>
      </div>

      {view === "list" && (
        <div role="group" aria-label="Período da lista" className="flex gap-1">
          <Link href={calHref("list", date, "next")} className={buttonVariants({ variant: listMode === "next" ? "soft" : "ghost", size: "sm" })}>Próximos</Link>
          <Link href={calHref("list", date, "past")} className={buttonVariants({ variant: listMode === "past" ? "soft" : "ghost", size: "sm" })}>Histórico</Link>
        </div>
      )}

      {view === "month" && <MonthGrid date={date} today={today} tz={timezone} occurrences={occurrences} hrefForDay={hrefDay} onSelect={setSelected} onCreate={openCreate} />}
      {(view === "week" || view === "day") && (
        <TimeGrid days={days} today={today} tz={timezone} occurrences={occurrences} hrefForDay={view === "week" ? hrefDay : undefined} onSelect={setSelected} onCreate={openCreate} />
      )}
      {view === "list" && <AgendaList occurrences={occurrences} today={today} tz={timezone} members={memberMap} mode={listMode} onSelect={setSelected} />}

      <EventDetailDialog
        occurrence={selected} tz={timezone} members={members} library={library} onClose={() => setSelected(null)}
        onEdit={(e: EventFull) => { setSelected(null); setForm({ kind: "edit", event: e }); }}
      />
      <EventFormDialog mode={form} onClose={() => setForm(null)} onSaved={() => setForm(null)} tz={timezone} members={members} library={library} userId={userId} workspaceId={workspaceId} />
    </div>
  );
}
