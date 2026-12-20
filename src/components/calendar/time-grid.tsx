"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { formatCivil, zonedParts } from "@/lib/time";
import { layoutSegments, segmentsForDay } from "@/lib/calendar/layout";
import type { Occurrence } from "@/lib/data/productivity-types";
import { EventTypeIcon, RecurringMark, eventClass, timeRange } from "./calendar-ui";

const HOUR_PX = 52;

interface Props {
  days: string[]; today: string; tz: string; occurrences: Occurrence[];
  hrefForDay?: (d: string) => string; onSelect: (o: Occurrence) => void; onCreate: (date: string, time: string) => void;
}

export function TimeGrid({ days, today, tz, occurrences, hrefForDay, onSelect, onCreate }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const [nowMin, setNowMin] = useState<number | null>(null);

  useEffect(() => {
    const tick = () => { const p = zonedParts(new Date(), tz); setNowMin(p.hour * 60 + p.minute); };
    tick();
    const t = setInterval(tick, 60000);
    return () => clearInterval(t);
  }, [tz]);

  // Começa mostrando a primeira ocorrência do período (ou 07h). Só roda ao trocar de período:
  // abrir um diálogo ou receber atualização não pode "puxar" a rolagem de volta.
  const latest = useRef({ occurrences, days });
  latest.current = { occurrences, days };
  const daysKey = days.join(",");
  useEffect(() => {
    const { occurrences: occ, days: ds } = latest.current;
    const first = ds.flatMap((d) => segmentsForDay(occ, d, tz)).map((s) => s.startMin).sort((a, b) => a - b)[0];
    const startHour = Math.max(0, Math.floor((first ?? 7 * 60) / 60) - 1);
    if (scroller.current) scroller.current.scrollTop = startHour * HOUR_PX;
  }, [daysKey, tz]);

  const hours = Array.from({ length: 24 }, (_, h) => h);
  const cols = `3.25rem repeat(${days.length}, minmax(${days.length > 1 ? "7rem" : "0"}, 1fr))`;

  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <div ref={scroller} className="max-h-[calc(100dvh-18rem)] min-h-[24rem] overflow-auto">
        <div className={cn(days.length > 1 && "min-w-[52rem]")}>
          <div className="sticky top-0 z-10 grid border-b bg-card/95 backdrop-blur" style={{ gridTemplateColumns: cols }}>
            <div />
            {days.map((d) => {
              const label = (
                <>
                  <span className="text-xs text-muted-foreground">{formatCivil(d, { weekday: "short" }).replace(".", "")}</span>
                  <span className={cn("inline-flex size-7 items-center justify-center rounded-full text-sm font-medium", d === today && "bg-primary text-primary-foreground")}>{Number(d.slice(8))}</span>
                </>
              );
              return (
                <div key={d} className="flex flex-col items-center gap-0.5 border-l py-2" aria-label={formatCivil(d, { weekday: "long", day: "numeric", month: "long" })}>
                  {hrefForDay ? <Link href={hrefForDay(d)} className="flex flex-col items-center gap-0.5">{label}</Link> : label}
                </div>
              );
            })}
          </div>

          <div className="relative grid" style={{ gridTemplateColumns: cols, height: HOUR_PX * 24 }}>
            <div className="relative">
              {hours.slice(1).map((h) => (
                <span key={h} className="absolute right-2 -translate-y-1/2 text-[11px] text-muted-foreground" style={{ top: h * HOUR_PX }}>{String(h).padStart(2, "0")}:00</span>
              ))}
            </div>
            {days.map((d) => {
              const placed = layoutSegments(segmentsForDay(occurrences, d, tz));
              return (
                <div
                  key={d} className="relative border-l"
                  onClick={(e) => {
                    if (e.target !== e.currentTarget) return;
                    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
                    const min = Math.min(23 * 60 + 30, Math.floor(y / HOUR_PX * 2) * 30);
                    onCreate(d, `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`);
                  }}
                >
                  {hours.slice(1).map((h) => <div key={h} className="pointer-events-none absolute inset-x-0 border-t border-border/70" style={{ top: h * HOUR_PX }} />)}
                  {d === today && nowMin !== null && (
                    <div className="pointer-events-none absolute inset-x-0 z-[5] border-t-2 border-primary" style={{ top: (nowMin / 60) * HOUR_PX }} aria-hidden>
                      <span className="absolute -left-1 -top-[5px] size-2 rounded-full bg-primary" />
                    </div>
                  )}
                  {placed.map((p) => (
                    <button
                      key={p.occ.event_id + p.occ.original_date} type="button" onClick={() => onSelect(p.occ)}
                      className={cn("absolute overflow-hidden rounded px-1.5 py-1 text-left text-xs leading-tight ring-1 ring-background transition-colors", eventClass(p.occ))}
                      style={{ top: (p.startMin / 60) * HOUR_PX, height: Math.max(20, ((p.endMin - p.startMin) / 60) * HOUR_PX - 2), left: `${(p.col / p.cols) * 100}%`, width: `calc(${100 / p.cols}% - 2px)` }}
                    >
                      <span className="flex items-center gap-1 font-medium"><EventTypeIcon type={p.occ.type} /><span className="truncate">{p.occ.title}</span><RecurringMark show={p.occ.is_recurring} /></span>
                      <span className="block truncate opacity-80">{timeRange(p.occ, tz)}</span>
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
