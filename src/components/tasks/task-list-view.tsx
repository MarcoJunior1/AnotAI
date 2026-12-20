"use client";

import { ListChecks } from "lucide-react";
import { cn } from "@/lib/utils";
import { PRIORITY_RANK, type Tag, type TaskColumn, type TaskView } from "@/lib/data/productivity-types";
import type { MemberLite } from "@/lib/data/collab-types";
import { Avatar } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/empty-state";
import { CardCounters, DueBadge, PriorityFlag, TagChip } from "./task-ui";

interface Props {
  tasks: TaskView[]; columns: TaskColumn[]; today: string; members: Map<string, MemberLite>; tags: Map<string, Tag>;
  disciplines: Map<string, string>; sortByCompletion: boolean; onOpen: (id: string) => void; onToggleDone: (t: TaskView) => void;
}

function sorted(tasks: TaskView[], byCompletion: boolean) {
  return [...tasks].sort((a, b) => {
    if (byCompletion) return (b.completed_at ?? "").localeCompare(a.completed_at ?? "");
    if (!a.due_date !== !b.due_date) return a.due_date ? -1 : 1;
    if (a.due_date && b.due_date && a.due_date !== b.due_date) return a.due_date.localeCompare(b.due_date);
    return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.position - b.position;
  });
}

export function TaskListView({ tasks, columns, today, members, tags, disciplines, sortByCompletion, onOpen, onToggleDone }: Props) {
  if (tasks.length === 0) {
    return <EmptyState icon={ListChecks} title="Nenhuma tarefa por aqui">Ajuste os filtros ou crie uma nova tarefa.</EmptyState>;
  }
  const colName = new Map(columns.map((c) => [c.id, c.name]));
  return (
    <ul className="divide-y rounded-lg border bg-card">
      {sorted(tasks, sortByCompletion).map((t) => {
        const done = t.completed_at !== null;
        const assignee = t.assignee_id ? members.get(t.assignee_id) : null;
        return (
          <li key={t.id} className="flex items-center gap-3 px-4 py-3 text-sm">
            <button
              type="button" role="checkbox" aria-checked={done} aria-label={`${done ? "Reabrir" : "Concluir"} tarefa ${t.title}`}
              onClick={() => onToggleDone(t)}
              className={cn("inline-flex size-5 shrink-0 items-center justify-center rounded-full border", done ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40 hover:border-primary")}
            >
              {done && <span aria-hidden className="text-[10px] leading-none">✓</span>}
            </button>
            <button type="button" onClick={() => onOpen(t.id)} className="min-w-0 flex-1 text-left">
              <span className={cn("block truncate font-medium", done && "text-muted-foreground line-through")}>{t.title}</span>
              <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                <span>{colName.get(t.column_id)}</span>
                {t.discipline_id && <span className="truncate">· {disciplines.get(t.discipline_id)}</span>}
                {t.tag_ids.map((id) => tags.get(id)).filter((x): x is Tag => Boolean(x)).map((tag) => <TagChip key={tag.id} tag={tag} />)}
              </span>
            </button>
            <div className="hidden items-center gap-4 sm:flex">
              <CardCounters done={t.checklist_done} total={t.checklist_total} comments={t.comment_count} />
              <PriorityFlag priority={t.priority} />
              <DueBadge due={t.due_date} today={today} completed={done} />
            </div>
            {assignee ? <Avatar name={assignee.name} src={assignee.avatarUrl} className="size-7" /> : <span className="size-7 shrink-0" />}
          </li>
        );
      })}
    </ul>
  );
}
