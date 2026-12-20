"use client";

import { CalendarX, ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils";
import { diffDays, formatCivil, localDate } from "@/lib/time";
import { EVENT_TYPE_LABEL, type Occurrence } from "@/lib/data/productivity-types";
import type { MemberLite } from "@/lib/data/collab-types";
import { Avatar } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/empty-state";
import { EventTypeIcon, RecurringMark, eventClass, isCancelled, timeRange } from "./calendar-ui";

interface Props {
  occurrences: Occurrence[]; today: string; tz: string; members: Map<string, MemberLite>; mode: "next" | "past";
  onSelect: (o: Occurrence) => void;
}

function dayTitle(date: string, today: string) {
  const d = diffDays(date, today);
  const base = formatCivil(date, { weekday: "long", day: "numeric", month: "long" });
  if (d === 0) return `Hoje · ${base}`;
  if (d === 1) return `Amanhã · ${base}`;
  if (d === -1) return `Ontem · ${base}`;
  return base;
}

export function AgendaList({ occurrences, today, tz, members, mode, onSelect }: Props) {
  if (occurrences.length === 0) {
    return (
      <EmptyState icon={CalendarX} title={mode === "next" ? "Nada agendado pelos próximos 90 dias" : "Nenhum evento nos últimos 90 dias"}>
        {mode === "next" ? "Crie uma chamada de estudo para combinar um horário." : "Os eventos passados, inclusive os cancelados, aparecem aqui."}
      </EmptyState>
    );
  }
  const groups = new Map<string, Occurrence[]>();
  const list = mode === "past" ? [...occurrences].reverse() : occurrences;
  for (const o of list) {
    const d = localDate(o.occurrence_start, tz);
    groups.set(d, [...(groups.get(d) ?? []), o]);
  }
  return (
    <div className="space-y-6">
      {[...groups.entries()].map(([date, items]) => (
        <section key={date} aria-label={dayTitle(date, today)}>
          <h3 className="mb-2 font-sans text-sm font-semibold capitalize text-muted-foreground">{dayTitle(date, today)}</h3>
          <ul className="divide-y rounded-lg border bg-card">
            {items.map((o) => {
              const people = o.participant_ids.map((id) => members.get(id)).filter((m): m is MemberLite => Boolean(m));
              return (
                <li key={o.event_id + o.original_date} className="flex items-center gap-3 px-4 py-3">
                  <button type="button" onClick={() => onSelect(o)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                    <span className="w-24 shrink-0 text-sm tabular-nums text-muted-foreground">{timeRange(o, tz)}</span>
                    <span className="min-w-0">
                      <span className={cn("block truncate text-sm font-medium", isCancelled(o) && "text-muted-foreground line-through")}>{o.title}</span>
                      <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                        <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5", eventClass(o).replace("line-through", ""))}>
                          <EventTypeIcon type={o.type} />{EVENT_TYPE_LABEL[o.type]}
                        </span>
                        <RecurringMark show={o.is_recurring} />
                        {isCancelled(o) && <span className="font-medium text-destructive">Cancelado</span>}
                      </span>
                    </span>
                  </button>
                  <div className="hidden -space-x-1.5 sm:flex">
                    {people.slice(0, 4).map((m) => <Avatar key={m.id} name={m.name} src={m.avatarUrl} className="size-6 text-[10px] ring-2 ring-card" />)}
                  </div>
                  {o.meeting_url && !isCancelled(o) && mode === "next" && (
                    <a href={o.meeting_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-surface dark:text-secondary">
                      Entrar <ExternalLink className="size-3" aria-hidden />
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
