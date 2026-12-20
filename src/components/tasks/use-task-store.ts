"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { uniqueChannel } from "@/lib/realtime";
import { applyMoves, edgePosition, type MoveUpdate } from "@/lib/tasks/board";
import {
  TASK_COLUMNS_SQL, type Tag, type TagColor, type Task, type TaskColumn, type TaskView,
} from "@/lib/data/productivity-types";

const PAGE = 1000;

async function fetchAllRows<T>(build: (a: number, b: number) => PromiseLike<{ data: T[] | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data } = await build(from, from + PAGE - 1);
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

export interface NewTask {
  title: string; column_id: string; assignee_id?: string | null; priority?: Task["priority"]; due_date?: string | null;
  discipline_id?: string | null; lesson_id?: string | null;
}
export type TaskPatch = Partial<Pick<Task, "title" | "description" | "priority" | "due_date" | "assignee_id" | "column_id" | "course_id" | "discipline_id" | "lesson_id">>;

interface Init { workspaceId: string; columns: TaskColumn[]; tasks: TaskView[]; tags: Tag[] }

/** Estado do quadro: atualizações otimistas, gravação no banco e sincronização em tempo real. */
export function useTaskStore({ workspaceId, columns: initialColumns, tasks: initialTasks, tags: initialTags }: Init) {
  const supabase = useMemo(() => createClient(), []);
  const [tasks, setTasks] = useState(initialTasks);
  const [columns, setColumns] = useState(initialColumns);
  const [tags, setTags] = useState(initialTags);
  /** Sobe a cada mudança em itens filhos (checklist, comentários, anexos): painéis abertos se recarregam. */
  const [childTick, setChildTick] = useState(0);
  const tasksRef = useRef(tasks); tasksRef.current = tasks;
  const columnsRef = useRef(columns); columnsRef.current = columns;
  const dragging = useRef<string | null>(null);

  const mergeRow = useCallback((row: Task) => {
    setTasks((prev) => {
      const i = prev.findIndex((t) => t.id === row.id);
      if (row.deleted_at) return i === -1 ? prev : prev.filter((t) => t.id !== row.id);
      if (i === -1) return [...prev, { ...row, tag_ids: [], checklist_done: 0, checklist_total: 0, comment_count: 0 }];
      if (row.updated_at < prev[i].updated_at) return prev;
      const next = prev.slice();
      next[i] = { ...prev[i], ...row };   // mescla: colunas grandes não alteradas podem faltar no payload
      return next;
    });
  }, []);

  const refreshMeta = useCallback(async () => {
    const [links, items, comments] = await Promise.all([
      fetchAllRows<{ task_id: string; tag_id: string }>((a, b) => supabase.from("task_tags").select("task_id, tag_id").eq("workspace_id", workspaceId).range(a, b)),
      fetchAllRows<{ task_id: string; done: boolean }>((a, b) => supabase.from("task_checklist_items").select("task_id, done").eq("workspace_id", workspaceId).is("deleted_at", null).range(a, b)),
      fetchAllRows<{ task_id: string }>((a, b) => supabase.from("task_comments").select("task_id").eq("workspace_id", workspaceId).is("deleted_at", null).range(a, b)),
    ]);
    const tagIds = new Map<string, string[]>();
    for (const l of links) tagIds.set(l.task_id, [...(tagIds.get(l.task_id) ?? []), l.tag_id]);
    const check = new Map<string, { done: number; total: number }>();
    for (const i of items) { const c = check.get(i.task_id) ?? { done: 0, total: 0 }; c.total++; if (i.done) c.done++; check.set(i.task_id, c); }
    const cm = new Map<string, number>();
    for (const c of comments) cm.set(c.task_id, (cm.get(c.task_id) ?? 0) + 1);
    setTasks((prev) => prev.map((t) => ({
      ...t, tag_ids: tagIds.get(t.id) ?? [], checklist_done: check.get(t.id)?.done ?? 0,
      checklist_total: check.get(t.id)?.total ?? 0, comment_count: cm.get(t.id) ?? 0,
    })));
  }, [supabase, workspaceId]);

  // --- tempo real -----------------------------------------------------------
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onChild = () => {
      setChildTick((n) => n + 1);
      clearTimeout(timer);
      timer = setTimeout(() => void refreshMeta(), 300);
    };
    const filter = `workspace_id=eq.${workspaceId}`;
    const ch = uniqueChannel(supabase, `board:${workspaceId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "tasks", filter }, (p) => {
        const row = p.new as Task;
        if (!row?.id || row.id === dragging.current) return;
        mergeRow(row);
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "task_columns", filter }, (p) => {
        const row = p.new as TaskColumn;
        setColumns((prev) => prev.map((c) => (c.id === row.id ? { ...c, name: row.name, position: row.position } : c)));
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "tags", filter }, async () => {
        const { data } = await supabase.from("tags").select("id, name, color").eq("workspace_id", workspaceId).order("name");
        if (data) setTags(data as Tag[]);
      });
    for (const table of ["task_tags", "task_checklist_items", "task_comments", "task_attachments"]) {
      ch.on("postgres_changes", { event: "*", schema: "public", table, filter }, onChild);
    }
    ch.subscribe((status) => { if (status === "SUBSCRIBED") void refreshMeta(); });
    return () => { clearTimeout(timer); void supabase.removeChannel(ch); };
  }, [supabase, workspaceId, mergeRow, refreshMeta]);

  // --- ações ----------------------------------------------------------------
  const create = useCallback(async (input: NewTask): Promise<TaskView | null> => {
    const { data, error } = await supabase.from("tasks")
      .insert({ workspace_id: workspaceId, ...input, title: input.title.trim() })
      .select(TASK_COLUMNS_SQL).single();
    if (error || !data) {
      toast.error(error?.message.includes("membro") ? "O responsável precisa ser membro do espaço." : "Não foi possível criar a tarefa.");
      return null;
    }
    mergeRow(data as Task);
    return { ...(data as Task), tag_ids: [], checklist_done: 0, checklist_total: 0, comment_count: 0 };
  }, [supabase, workspaceId, mergeRow]);

  const patch = useCallback(async (id: string, fields: TaskPatch): Promise<boolean> => {
    const before = tasksRef.current.find((t) => t.id === id);
    if (!before) return false;
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, ...fields } : t)));
    const { data, error } = await supabase.from("tasks").update(fields).eq("id", id).select(TASK_COLUMNS_SQL).single();
    if (error || !data) {
      setTasks((prev) => prev.map((t) => (t.id === id ? before : t)));
      toast.error("Não foi possível salvar a alteração.");
      return false;
    }
    mergeRow(data as Task);
    return true;
  }, [supabase, mergeRow]);

  const move = useCallback(async (updates: MoveUpdate[]) => {
    if (!updates.length) return;
    const before = tasksRef.current;
    setTasks(applyMoves(before, updates, columnsRef.current));
    const results = await Promise.all(updates.map((u) =>
      supabase.from("tasks").update({ position: u.position, ...(u.column_id ? { column_id: u.column_id } : {}) }).eq("id", u.id)));
    if (results.some((r) => r.error)) {
      setTasks(before);
      toast.error("Não foi possível mover a tarefa.");
    }
  }, [supabase]);

  /** Conclui (vai para o topo de "Concluído") ou reabre (vai para o fim de "A fazer"). */
  const toggleDone = useCallback(async (task: TaskView) => {
    const cols = columnsRef.current;
    const done = cols.find((c) => c.kind === "done");
    const reopen = cols.find((c) => c.kind === "todo") ?? cols[0];
    const target = task.completed_at ? reopen : done;
    if (!target) return;
    const inTarget = tasksRef.current.filter((t) => t.column_id === target.id && t.id !== task.id);
    await move([{ id: task.id, column_id: target.id, position: edgePosition(inTarget, task.completed_at ? "bottom" : "top") }]);
  }, [move]);

  const remove = useCallback(async (id: string): Promise<boolean> => {
    const before = tasksRef.current;
    setTasks((prev) => prev.filter((t) => t.id !== id));
    const { error } = await supabase.from("tasks").update({ deleted_at: new Date().toISOString() }).eq("id", id);
    if (error) { setTasks(before); toast.error("Não foi possível excluir a tarefa."); return false; }
    return true;
  }, [supabase]);

  const createTag = useCallback(async (name: string, color: TagColor): Promise<Tag | null> => {
    const { data, error } = await supabase.from("tags").insert({ workspace_id: workspaceId, name: name.trim(), color }).select("id, name, color").single();
    if (error || !data) {
      toast.error(error?.code === "23505" ? "Já existe uma etiqueta com esse nome." : "Não foi possível criar a etiqueta.");
      return null;
    }
    setTags((prev) => (prev.some((t) => t.id === data.id) ? prev : [...prev, data as Tag].sort((a, b) => a.name.localeCompare(b.name))));
    return data as Tag;
  }, [supabase, workspaceId]);

  const toggleTag = useCallback(async (taskId: string, tagId: string, on: boolean) => {
    setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, tag_ids: on ? [...new Set([...t.tag_ids, tagId])] : t.tag_ids.filter((x) => x !== tagId) } : t)));
    const { error } = on
      ? await supabase.from("task_tags").insert({ task_id: taskId, tag_id: tagId, workspace_id: workspaceId })
      : await supabase.from("task_tags").delete().eq("task_id", taskId).eq("tag_id", tagId);
    if (error && error.code !== "23505") { toast.error("Não foi possível atualizar as etiquetas."); void refreshMeta(); }
  }, [supabase, workspaceId, refreshMeta]);

  return { tasks, columns, tags, childTick, dragging, create, patch, move, toggleDone, remove, createTag, toggleTag, refreshMeta };
}
export type TaskStore = ReturnType<typeof useTaskStore>;
