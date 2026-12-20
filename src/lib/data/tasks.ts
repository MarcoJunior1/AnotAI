import { createClient } from "@/lib/supabase/server";
import { fetchAll, type LibraryTree } from "./library";
import {
  TASK_COLUMNS_SQL, type LibraryOptions, type Tag, type Task, type TaskColumn, type TaskView,
} from "./productivity-types";

/** Opções de vínculo (selects) a partir da árvore da biblioteca. */
export function toLibraryOptions(tree: LibraryTree): LibraryOptions {
  const courseTitle = new Map(tree.courses.map((c) => [c.id, c.title]));
  const unitDiscipline = new Map(tree.units.map((u) => [u.id, u.discipline_id]));
  return {
    disciplines: tree.disciplines.map((d) => ({
      id: d.id, title: d.title, course_id: d.course_id, course_title: d.course_id ? (courseTitle.get(d.course_id) ?? null) : null,
    })),
    units: tree.units.map((u) => ({ id: u.id, title: u.title, discipline_id: u.discipline_id })),
    lessons: tree.lessons.flatMap((l) => {
      const discipline_id = unitDiscipline.get(l.unit_id);
      return discipline_id ? [{ id: l.id, title: l.title, discipline_id }] : [];
    }),
  };
}

export interface TaskMeta { tagIds: Map<string, string[]>; checklist: Map<string, { done: number; total: number }>; comments: Map<string, number> }

export async function getTaskMeta(workspaceId: string): Promise<TaskMeta> {
  const supabase = await createClient();
  const [links, items, comments] = await Promise.all([
    fetchAll<{ task_id: string; tag_id: string }>((a, b) =>
      supabase.from("task_tags").select("task_id, tag_id").eq("workspace_id", workspaceId).range(a, b)),
    fetchAll<{ task_id: string; done: boolean }>((a, b) =>
      supabase.from("task_checklist_items").select("task_id, done").eq("workspace_id", workspaceId).is("deleted_at", null).range(a, b)),
    fetchAll<{ task_id: string }>((a, b) =>
      supabase.from("task_comments").select("task_id").eq("workspace_id", workspaceId).is("deleted_at", null).range(a, b)),
  ]);
  const tagIds = new Map<string, string[]>();
  for (const l of links) tagIds.set(l.task_id, [...(tagIds.get(l.task_id) ?? []), l.tag_id]);
  const checklist = new Map<string, { done: number; total: number }>();
  for (const i of items) {
    const c = checklist.get(i.task_id) ?? { done: 0, total: 0 };
    c.total++; if (i.done) c.done++;
    checklist.set(i.task_id, c);
  }
  const commentCount = new Map<string, number>();
  for (const c of comments) commentCount.set(c.task_id, (commentCount.get(c.task_id) ?? 0) + 1);
  return { tagIds, checklist, comments: commentCount };
}

export function toTaskViews(tasks: Task[], meta: TaskMeta): TaskView[] {
  return tasks.map((t) => ({
    ...t,
    tag_ids: meta.tagIds.get(t.id) ?? [],
    checklist_done: meta.checklist.get(t.id)?.done ?? 0,
    checklist_total: meta.checklist.get(t.id)?.total ?? 0,
    comment_count: meta.comments.get(t.id) ?? 0,
  }));
}

export async function getBoard(workspaceId: string): Promise<{ columns: TaskColumn[]; tasks: TaskView[]; tags: Tag[] }> {
  const supabase = await createClient();
  const [columns, tasks, tags, meta] = await Promise.all([
    supabase.from("task_columns").select("id, workspace_id, name, kind, position").eq("workspace_id", workspaceId).order("position"),
    fetchAll<Task>((a, b) =>
      supabase.from("tasks").select(TASK_COLUMNS_SQL).eq("workspace_id", workspaceId).is("deleted_at", null).order("position").range(a, b)),
    supabase.from("tags").select("id, name, color").eq("workspace_id", workspaceId).order("name"),
    getTaskMeta(workspaceId),
  ]);
  return { columns: (columns.data ?? []) as TaskColumn[], tasks: toTaskViews(tasks, meta), tags: (tags.data ?? []) as Tag[] };
}

/** Tarefas em aberto atribuídas à pessoa (dashboard): as com prazo mais próximo primeiro. */
export async function getMyOpenTasks(workspaceId: string, userId: string, limit = 5): Promise<Task[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("tasks").select(TASK_COLUMNS_SQL)
    .eq("workspace_id", workspaceId).eq("assignee_id", userId).is("deleted_at", null).is("completed_at", null)
    .order("due_date", { ascending: true, nullsFirst: false }).order("position").limit(limit);
  return (data ?? []) as Task[];
}

export async function getOpenTaskCounts(workspaceId: string, userId: string, today: string) {
  const supabase = await createClient();
  const base = () => supabase.from("tasks").select("id", { count: "exact", head: true })
    .eq("workspace_id", workspaceId).eq("assignee_id", userId).is("deleted_at", null).is("completed_at", null);
  const [open, overdue] = await Promise.all([base(), base().lt("due_date", today)]);
  return { open: open.count ?? 0, overdue: overdue.count ?? 0 };
}
