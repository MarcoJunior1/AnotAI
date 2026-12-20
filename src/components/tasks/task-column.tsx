"use client";

import { useState } from "react";
import { useDroppable } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import type { MemberLite } from "@/lib/data/collab-types";
import type { Tag, TaskColumn, TaskView } from "@/lib/data/productivity-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TaskCard } from "./task-card";

const DONE_PAGE = 20;

interface CommonProps {
  today: string; members: Map<string, MemberLite>; tags: Map<string, Tag>; disciplines: Map<string, string>;
  onOpen: (id: string) => void; onToggleDone: (t: TaskView) => void;
}

function SortableCard({ task, ...common }: CommonProps & { task: TaskView }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id });
  return (
    <TaskCard
      ref={setNodeRef} task={task} today={common.today} members={common.members} tags={common.tags}
      disciplineTitle={task.discipline_id ? common.disciplines.get(task.discipline_id) : undefined}
      onOpen={() => common.onOpen(task.id)} onToggleDone={() => common.onToggleDone(task)} dragging={isDragging}
      style={{ transform: CSS.Transform.toString(transform), transition, touchAction: "manipulation" }}
      {...attributes} {...listeners}
    />
  );
}

interface Props extends CommonProps {
  column: TaskColumn;
  tasks: TaskView[];
  onQuickAdd: (title: string) => Promise<boolean>;
}

export function TaskColumnView({ column, tasks, onQuickAdd, ...common }: Props) {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${column.id}` });
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(DONE_PAGE);
  const limited = column.kind === "done";
  const visible = limited ? tasks.slice(0, shown) : tasks;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    const ok = await onQuickAdd(text);
    setBusy(false);
    if (ok) setText("");
  }

  return (
    <section
      aria-label={`Coluna ${column.name}`}
      className={cn("flex w-[17.5rem] shrink-0 snap-start flex-col rounded-lg bg-surface/60 p-2 transition-colors lg:w-auto lg:min-w-0 lg:flex-1", isOver && "bg-surface")}
    >
      <header className="flex items-center justify-between px-2 pb-2 pt-1">
        <h2 className="flex items-center gap-2 font-sans text-sm font-semibold">
          {column.name}
          <span className="rounded-full bg-muted px-1.5 text-xs font-medium text-muted-foreground">{tasks.length}</span>
        </h2>
        <Button variant="ghost" size="icon" className="size-7" aria-label={`Adicionar tarefa em ${column.name}`} onClick={() => setAdding(true)}><Plus /></Button>
      </header>

      <div ref={setNodeRef} className="flex min-h-16 flex-1 flex-col gap-2">
        <SortableContext items={visible.map((t) => t.id)} strategy={verticalListSortingStrategy}>
          {visible.map((t) => <SortableCard key={t.id} task={t} {...common} />)}
        </SortableContext>
        {tasks.length === 0 && !adding && (
          <p className="rounded-md border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">Arraste tarefas para cá</p>
        )}
        {limited && tasks.length > shown && (
          <Button variant="ghost" size="sm" onClick={() => setShown((n) => n + DONE_PAGE)}>Mostrar mais ({tasks.length - shown})</Button>
        )}
      </div>

      {adding && (
        <form onSubmit={submit} className="mt-2 flex gap-2">
          <Input
            autoFocus value={text} maxLength={200} placeholder="Título da tarefa" aria-label={`Nova tarefa em ${column.name}`}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") { setAdding(false); setText(""); } }}
            className="h-9"
          />
          <Button type="submit" size="sm" loading={busy} className="h-9">Criar</Button>
        </form>
      )}
    </section>
  );
}
