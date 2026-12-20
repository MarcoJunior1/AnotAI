"use client";

import { forwardRef } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { MemberLite } from "@/lib/data/collab-types";
import type { Tag, TaskView } from "@/lib/data/productivity-types";
import { Avatar } from "@/components/ui/avatar";
import { CardCounters, DueBadge, PriorityFlag, TagChip } from "./task-ui";

interface Props extends React.HTMLAttributes<HTMLDivElement> {
  task: TaskView;
  today: string;
  members: Map<string, MemberLite>;
  tags: Map<string, Tag>;
  disciplineTitle?: string;
  onOpen?: () => void;
  onToggleDone?: () => void;
  dragging?: boolean;
  overlay?: boolean;
}

/** Cartão discreto: título, responsável, prioridade, prazo, disciplina e indicadores. */
export const TaskCard = forwardRef<HTMLDivElement, Props>(function TaskCard(
  { task, today, members, tags, disciplineTitle, onOpen, onToggleDone, dragging, overlay, className, ...rest }, ref,
) {
  const done = task.completed_at !== null;
  const assignee = task.assignee_id ? members.get(task.assignee_id) : null;
  const taskTags = task.tag_ids.map((id) => tags.get(id)).filter((t): t is Tag => Boolean(t));
  return (
    <div
      ref={ref}
      {...rest}
      className={cn(
        "group rounded-md border bg-card p-3 text-sm shadow-sm transition-colors hover:border-primary/40",
        dragging && "opacity-40", overlay && "rotate-1 border-primary/50 shadow-lg", className,
      )}
    >
      <div className="flex items-start gap-2">
        <button
          type="button" role="checkbox" aria-checked={done} aria-label={`${done ? "Reabrir" : "Concluir"} tarefa ${task.title}`}
          onClick={(e) => { e.stopPropagation(); onToggleDone?.(); }}
          onPointerDown={(e) => e.stopPropagation()}
          className={cn(
            "mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors",
            done ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40 hover:border-primary",
          )}
        >
          {done && <Check className="size-3" strokeWidth={3} />}
        </button>
        <button type="button" onClick={onOpen} className={cn("min-w-0 flex-1 text-left font-medium leading-snug", done && "text-muted-foreground line-through")}>
          {task.title}
        </button>
      </div>

      {(taskTags.length > 0 || disciplineTitle) && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 pl-6">
          {disciplineTitle && <span className="max-w-[10rem] truncate text-xs text-muted-foreground">{disciplineTitle}</span>}
          {taskTags.map((t) => <TagChip key={t.id} tag={t} />)}
        </div>
      )}

      <div className="mt-2 flex items-center justify-between gap-2 pl-6">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <PriorityFlag priority={task.priority} />
          <DueBadge due={task.due_date} today={today} completed={done} />
          <CardCounters done={task.checklist_done} total={task.checklist_total} comments={task.comment_count} />
        </div>
        {assignee && <Avatar name={assignee.name} src={assignee.avatarUrl} className="size-6 text-[10px]" />}
      </div>
    </div>
  );
});
