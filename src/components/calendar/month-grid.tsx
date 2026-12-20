"use client";

import Link from "next/link";
import { cn } from "@/lib/utils";
import { formatCivil, formatTime, monthGrid, weekDays } from "@/lib/time";
import { groupByDay } from "@/lib/calendar/layout";
import type { Occurrence } from "@/lib/data/productivity-types";
import { EventTypeIcon, RecurringMark, eventClass, isCancelled } from "./calendar-ui";

interface Props {
  date: string; today: string; tz: string; occurrences: Occurrence[];
  hrefForDay: (d: string) => string; onSelect: (o: Occurrence) => void; onCreate: (date: string) => void;
}
const MAX_CHIPS = 3;

export function MonthGrid({ date, today, tz, occurrences, hrefForDay, onSelect, onCreate }: Props) {
  const days = monthGrid(date);
  const byDay = groupByDay(occurrences, days, tz);
  const header = weekDays(days[0]);
  const month = date.slice(0, 7);
  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <div className="grid grid-cols-7 border-b bg-surface/60 text-center text-xs font-medium text-muted-foreground">
        {header.map((d) => <div key={d} className="py-2" aria-label={formatCivil(d, { weekday: "long" })}>{formatCivil(d, { weekday: "short" }).replace(".", "")}</div>)}
      </div>
      <div className="grid grid-cols-7">
        {days.map((d, i) => {
          const list = byDay.get(d) ?? [];
          const inMonth = d.startsWith(month);
          return (
            <div
              key={d}
              onClick={(e) => { if (e.target === e.currentTarget && window.matchMedia("(min-width: 640px)").matches) onCreate(d); }}
              className={cn("min-h-[4.5rem] border-b border-r p-1 sm:min-h-28 sm:p-1.5", i % 7 === 6 && "border-r-0", i >= 35 && "border-b-0", !inMonth && "bg-muted/30")}
            >
              <Link
                href={hrefForDay(d)} aria-label={formatCivil(d, { weekday: "long", day: "numeric", month: "long" })}
                className={cn("mb-1 inline-flex size-6 items-center justify-center rounded-full text-xs font-medium hover:bg-muted",
                  !inMonth && "text-muted-foreground", d === today && "bg-primary text-primary-foreground hover:bg-primary/90")}
              >
                {Number(d.slice(8))}
              </Link>
              {/* Telas pequenas: pontos; as chamadas aparecem ao abrir o dia */}
              {list.length > 0 && (
                <div className="flex flex-wrap gap-0.5 sm:hidden" aria-hidden>
                  {list.slice(0, 4).map((o) => <span key={o.event_id + o.original_date} className={cn("size-1.5 rounded-full bg-primary", isCancelled(o) && "opacity-40")} />)}
                </div>
              )}
              <ul className="hidden space-y-0.5 sm:block">
                {list.slice(0, MAX_CHIPS).map((o) => (
                  <li key={o.event_id + o.original_date}>
                    <button
                      type="button" onClick={() => onSelect(o)}
                      className={cn("flex w-full items-center gap-1 truncate rounded px-1.5 py-0.5 text-left text-xs transition-colors", eventClass(o))}
                      title={o.title}
                    >
                      <EventTypeIcon type={o.type} />
                      <span className="shrink-0 tabular-nums">{formatTime(o.occurrence_start, tz)}</span>
                      <span className="truncate">{o.title}</span>
                      <RecurringMark show={o.is_recurring} />
                    </button>
                  </li>
                ))}
                {list.length > MAX_CHIPS && (
                  <li><Link href={hrefForDay(d)} className="block px-1.5 text-xs text-muted-foreground hover:text-foreground">+{list.length - MAX_CHIPS} mais</Link></li>
                )}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}
