"use client";

import { useEffect, useMemo, useState } from "react";
import {
  DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, closestCorners, useSensor, useSensors,
  type Announcements, type DragEndEvent, type DragOverEvent, type DragStartEvent,
} from "@dnd-kit/core";
import { arrayMove, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { LayoutGrid, List, Plus } from "lucide-react";
import { todayIn } from "@/lib/time";
import { computeMove, groupByColumn } from "@/lib/tasks/board";
import { EMPTY_FILTERS, applyFilters, type Filters, type Scope } from "@/lib/tasks/filters";
import type { LibraryOptions, Tag, TaskColumn, TaskView } from "@/lib/data/productivity-types";
import type { MemberLite } from "@/lib/data/collab-types";
import { Button } from "@/components/ui/button";
import { TaskCard } from "./task-card";
import { TaskColumnView } from "./task-column";
import { TaskCreateDialog } from "./task-create-dialog";
import { TaskDialog } from "./task-dialog";
import { TaskFilters } from "./task-filters";
import { TaskListView } from "./task-list-view";
import { useTaskStore } from "./use-task-store";


interface Props {
  workspaceId: string; userId: string; timezone: string; members: MemberLite[]; library: LibraryOptions;
  initial: { columns: TaskColumn[]; tasks: TaskView[]; tags: Tag[] }; openTaskId: string | null;
}

type Draft = Record<string, string[]>;
const LAYOUT_KEY = "anotai:tasks-layout";

export function TaskBoard({ workspaceId, userId, timezone, members, library, initial, openTaskId }: Props) {
  const store = useTaskStore({ workspaceId, ...initial });
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [layout, setLayout] = useState<"board" | "list">("board");
  const [createOpen, setCreateOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(openTaskId);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);

  useEffect(() => { try { if (localStorage.getItem(LAYOUT_KEY) === "list") setLayout("list"); } catch {} }, []);
  const chooseLayout = (l: "board" | "list") => { setLayout(l); try { localStorage.setItem(LAYOUT_KEY, l); } catch {} };

  const today = todayIn(timezone);
  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const tagMap = useMemo(() => new Map(store.tags.map((t) => [t.id, t])), [store.tags]);
  const disciplineMap = useMemo(() => new Map(library.disciplines.map((d) => [d.id, d.title])), [library.disciplines]);
  const taskById = useMemo(() => new Map(store.tasks.map((t) => [t.id, t])), [store.tasks]);

  const ctx = { userId, today };
  const filtered = useMemo(() => applyFilters(store.tasks, filters, ctx), [store.tasks, filters, userId, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const counts = useMemo(() => Object.fromEntries((["all", "mine", "overdue", "done"] as Scope[]).map((s) =>
    [s, applyFilters(store.tasks, { ...filters, scope: s }, ctx).length])) as Record<Scope, number>, [store.tasks, filters, userId, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const grouped = useMemo(() => groupByColumn(filtered, store.columns), [filtered, store.columns]);

  const listOnly = filters.scope === "overdue" || filters.scope === "done";
  const showBoard = layout === "board" && !listOnly;
  const openTask = openId ? (taskById.get(openId) ?? null) : null;

  function open(id: string | null) {
    setOpenId(id);
    try { window.history.replaceState(null, "", id ? `?tarefa=${id}` : window.location.pathname); } catch {}
  }
  // se a tarefa aberta foi excluída por outra pessoa, fecha o diálogo
  useEffect(() => { if (openId && !taskById.has(openId) && store.tasks.length) setOpenId(null); }, [openId, taskById, store.tasks.length]);

  // --- arrastar e soltar ----------------------------------------------------
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const containerOf = (id: string, d: Draft) => (id.startsWith("col:") ? id.slice(4) : Object.keys(d).find((k) => d[k].includes(id)));
  const colName = (id: string | undefined) => store.columns.find((c) => c.id === id)?.name ?? "";
  const title = (id: unknown) => taskById.get(String(id))?.title ?? "tarefa";

  function onDragStart({ active }: DragStartEvent) {
    setActiveId(String(active.id));
    store.dragging.current = String(active.id);
    setDraft(Object.fromEntries(store.columns.map((c) => [c.id, (grouped[c.id] ?? []).map((t) => t.id)])));
  }

  function onDragOver({ active, over }: DragOverEvent) {
    if (!over || !draft) return;
    const aid = String(active.id), oid = String(over.id);
    const from = containerOf(aid, draft), to = containerOf(oid, draft);
    if (!from || !to || from === to) return;
    setDraft((d) => {
      if (!d) return d;
      const target = [...d[to]];
      let index = target.length;
      if (!oid.startsWith("col:")) {
        const overIndex = target.indexOf(oid);
        const translated = active.rect.current.translated;
        const below = translated ? translated.top > over.rect.top + over.rect.height / 2 : false;
        index = overIndex + (below ? 1 : 0);
      }
      target.splice(index, 0, aid);
      return { ...d, [from]: d[from].filter((id) => id !== aid), [to]: target };
    });
  }

  function reset() { setActiveId(null); setDraft(null); store.dragging.current = null; }

  function onDragEnd({ active, over }: DragEndEvent) {
    const d = draft;
    reset();
    if (!d || !over) return;
    const aid = String(active.id), oid = String(over.id);
    const original = taskById.get(aid);
    const to = containerOf(aid, d);
    if (!original || !to) return;
    let list = d[to];
    if (oid !== aid && !oid.startsWith("col:")) {
      const oi = list.indexOf(oid), ai = list.indexOf(aid);
      if (oi >= 0 && ai >= 0 && oi !== ai) list = arrayMove(list, ai, oi);
    }
    const positions = new Map(store.tasks.map((t) => [t.id, t.position]));
    void store.move(computeMove(list, aid, original.column_id, to, positions));
  }

  const announcements: Announcements = {
    onDragStart: ({ active }) => `Pegou a tarefa ${title(active.id)}.`,
    onDragOver: ({ active, over }) => (over && draft ? `Tarefa ${title(active.id)} sobre a coluna ${colName(containerOf(String(over.id), draft))}.` : undefined),
    onDragEnd: ({ active, over }) => (over && draft ? `Tarefa ${title(active.id)} solta na coluna ${colName(containerOf(String(active.id), draft))}.` : `Tarefa ${title(active.id)} solta no lugar de origem.`),
    onDragCancel: ({ active }) => `Movimento cancelado. A tarefa ${title(active.id)} voltou ao lugar de origem.`,
  };

  const activeTask = activeId ? taskById.get(activeId) : null;
  const ordered = (colId: string): TaskView[] =>
    draft ? (draft[colId] ?? []).map((id) => taskById.get(id)).filter((t): t is TaskView => Boolean(t)) : (grouped[colId] ?? []);
  const defaultColumn = store.columns.find((c) => c.kind === "todo")?.id ?? store.columns[0]?.id ?? "";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Visualização" className="flex gap-1 rounded-md border bg-card p-0.5">
          <Button size="sm" variant={showBoard ? "soft" : "ghost"} aria-pressed={showBoard} disabled={listOnly} onClick={() => chooseLayout("board")}><LayoutGrid /> Quadro</Button>
          <Button size="sm" variant={!showBoard ? "soft" : "ghost"} aria-pressed={!showBoard} onClick={() => chooseLayout("list")}><List /> Lista</Button>
        </div>
        <Button onClick={() => setCreateOpen(true)}><Plus /> Nova tarefa</Button>
      </div>

      <TaskFilters
        filters={filters} onChange={setFilters} members={members} userId={userId} tags={store.tags} counts={counts}
        disciplines={library.disciplines.map((d) => ({ id: d.id, title: d.title }))}
      />

      {showBoard ? (
        <DndContext
          sensors={sensors} collisionDetection={closestCorners} accessibility={{ announcements, screenReaderInstructions: {
            draggable: "Para mover a tarefa, pressione espaço, use as setas para escolher o lugar e pressione espaço de novo para soltar. Esc cancela.",
          } }}
          onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={reset}
        >
          <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-4 sm:-mx-8 sm:px-8 lg:mx-0 lg:overflow-visible lg:px-0">
            {store.columns.map((c) => (
              <TaskColumnView
                key={c.id} column={c} tasks={ordered(c.id)} today={today} members={memberMap} tags={tagMap} disciplines={disciplineMap}
                onOpen={open} onToggleDone={(t) => void store.toggleDone(t)}
                onQuickAdd={async (text) => Boolean(await store.create({ title: text, column_id: c.id }))}
              />
            ))}
          </div>
          <DragOverlay>
            {activeTask && <TaskCard overlay task={activeTask} today={today} members={memberMap} tags={tagMap}
              disciplineTitle={activeTask.discipline_id ? disciplineMap.get(activeTask.discipline_id) : undefined} />}
          </DragOverlay>
        </DndContext>
      ) : (
        <TaskListView
          tasks={filtered} columns={store.columns} today={today} members={memberMap} tags={tagMap} disciplines={disciplineMap}
          sortByCompletion={filters.scope === "done"} onOpen={open} onToggleDone={(t) => void store.toggleDone(t)}
        />
      )}

      <TaskDialog task={openTask} store={store} members={members} library={library} userId={userId} workspaceId={workspaceId} onClose={() => open(null)} />
      <TaskCreateDialog
        open={createOpen} onClose={() => setCreateOpen(false)} store={store} columns={store.columns} members={members} library={library}
        userId={userId} defaultColumnId={defaultColumn} onCreated={() => undefined}
      />
    </div>
  );
}
