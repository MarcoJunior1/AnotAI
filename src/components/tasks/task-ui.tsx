import { CalendarDays, CheckSquare, Flag, MessageSquare } from "lucide-react";
import { cn } from "@/lib/utils";
import { dueLabel, dueState } from "@/lib/tasks/filters";
import { PRIORITY_LABEL, type Tag, type TagColor, type TaskPriority } from "@/lib/data/productivity-types";

export const TAG_STYLE: Record<TagColor, string> = {
  violet: "bg-primary/10 text-primary dark:text-secondary",
  blue: "bg-blue-500/10 text-blue-700 dark:text-blue-300",
  green: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  amber: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  red: "bg-red-500/10 text-red-700 dark:text-red-300",
  pink: "bg-pink-500/10 text-pink-700 dark:text-pink-300",
  gray: "bg-muted text-muted-foreground",
};
export const TAG_DOT: Record<TagColor, string> = {
  violet: "bg-primary", blue: "bg-blue-500", green: "bg-emerald-500", amber: "bg-amber-500", red: "bg-red-500", pink: "bg-pink-500", gray: "bg-muted-foreground",
};

const PRIORITY_STYLE: Record<TaskPriority, string> = {
  low: "text-muted-foreground/60", medium: "text-muted-foreground", high: "text-amber-600 dark:text-amber-400", urgent: "text-destructive",
};

export function PriorityFlag({ priority, withLabel }: { priority: TaskPriority; withLabel?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs", PRIORITY_STYLE[priority])} title={`Prioridade ${PRIORITY_LABEL[priority].toLowerCase()}`}>
      <Flag className="size-3.5" fill={priority === "urgent" || priority === "high" ? "currentColor" : "none"} aria-hidden />
      {withLabel ? PRIORITY_LABEL[priority] : <span className="sr-only">Prioridade {PRIORITY_LABEL[priority].toLowerCase()}</span>}
    </span>
  );
}

const DUE_STYLE = {
  none: "", done: "text-muted-foreground", later: "text-muted-foreground", soon: "text-foreground",
  today: "font-medium text-amber-600 dark:text-amber-400", overdue: "font-medium text-destructive",
} as const;

export function DueBadge({ due, today, completed }: { due: string | null; today: string; completed: boolean }) {
  if (!due) return null;
  const state = dueState(due, today, completed);
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs", DUE_STYLE[state])}>
      <CalendarDays className="size-3.5" aria-hidden />
      {dueLabel(due, today)}
      {state === "overdue" && <span className="sr-only"> (atrasada)</span>}
    </span>
  );
}

export function TagChip({ tag }: { tag: Tag }) {
  return <span className={cn("inline-flex max-w-[9rem] items-center truncate rounded-full px-2 py-0.5 text-[11px] font-medium", TAG_STYLE[tag.color])}>{tag.name}</span>;
}

export function CardCounters({ done, total, comments }: { done: number; total: number; comments: number }) {
  if (!total && !comments) return null;
  return (
    <span className="inline-flex items-center gap-2.5 text-xs text-muted-foreground">
      {total > 0 && <span className="inline-flex items-center gap-1" title="Checklist"><CheckSquare className="size-3.5" aria-hidden />{done}/{total}</span>}
      {comments > 0 && <span className="inline-flex items-center gap-1" title="Comentários"><MessageSquare className="size-3.5" aria-hidden />{comments}<span className="sr-only"> comentários</span></span>}
    </span>
  );
}
