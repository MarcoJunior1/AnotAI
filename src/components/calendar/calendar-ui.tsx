import { BookOpen, CalendarDays, Flag, GraduationCap, RefreshCw, User, Video, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatTime } from "@/lib/time";
import type { EventType, Occurrence } from "@/lib/data/productivity-types";

export const EVENT_ICON: Record<EventType, LucideIcon> = {
  study_call: Video, solo_session: User, review: BookOpen, deadline: Flag, class: GraduationCap, custom: CalendarDays,
};

/** Chips discretos: o roxo marca as chamadas de estudo (a função principal); o resto fica neutro ou semântico. */
export const EVENT_STYLE: Record<EventType, string> = {
  study_call: "bg-primary/12 text-primary hover:bg-primary/20 dark:text-secondary",
  solo_session: "bg-muted text-foreground hover:bg-muted/70",
  review: "bg-amber-500/15 text-amber-800 hover:bg-amber-500/25 dark:text-amber-300",
  deadline: "bg-destructive/10 text-destructive hover:bg-destructive/20",
  class: "bg-blue-500/12 text-blue-800 hover:bg-blue-500/20 dark:text-blue-300",
  custom: "bg-muted text-muted-foreground hover:bg-muted/70",
};

export function eventClass(o: Occurrence) {
  const cancelled = o.status === "cancelled" || o.occurrence_cancelled;
  return cn(EVENT_STYLE[o.type], cancelled && "opacity-60 line-through");
}

export const isCancelled = (o: Occurrence) => o.status === "cancelled" || o.occurrence_cancelled;

export function timeRange(o: Occurrence, tz: string) {
  const a = formatTime(o.occurrence_start, tz);
  return o.occurrence_end > o.occurrence_start ? `${a} – ${formatTime(o.occurrence_end, tz)}` : a;
}

export function EventTypeIcon({ type, className }: { type: EventType; className?: string }) {
  const Icon = EVENT_ICON[type];
  return <Icon className={cn("size-3.5 shrink-0", className)} aria-hidden />;
}

export function RecurringMark({ show }: { show: boolean }) {
  return show ? <RefreshCw className="size-3 shrink-0 opacity-70" aria-label="Evento recorrente" /> : null;
}
