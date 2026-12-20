import { addDays, diffDays, formatCivil } from "@/lib/time";
import type { TaskView } from "@/lib/data/productivity-types";

export type DueState = "none" | "done" | "overdue" | "today" | "soon" | "later";

/** Situação do prazo em relação a "hoje" (data civil no fuso da pessoa). */
export function dueState(due: string | null, today: string, completed: boolean): DueState {
  if (completed) return "done";
  if (!due) return "none";
  const d = diffDays(due, today);
  if (d < 0) return "overdue";
  if (d === 0) return "today";
  if (d <= 2) return "soon";
  return "later";
}

export function dueLabel(due: string, today: string): string {
  const d = diffDays(due, today);
  if (d === 0) return "Hoje";
  if (d === 1) return "Amanhã";
  if (d === -1) return "Ontem";
  const sameYear = due.slice(0, 4) === today.slice(0, 4);
  return formatCivil(due, sameYear ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" }).replaceAll(" de ", " ").replace(".", "");
}

export type Scope = "all" | "mine" | "overdue" | "done";

export interface Filters {
  scope: Scope;
  /** "" = todos · "me" · "none" (sem responsável) · id da pessoa */
  assignee: string;
  priority: string;
  /** "" · "overdue" · "today" · "week" · "none" */
  due: string;
  discipline: string;
  tag: string;
  q: string;
}

export const EMPTY_FILTERS: Filters = { scope: "all", assignee: "", priority: "", due: "", discipline: "", tag: "", q: "" };

/** Há algum filtro além do escopo? (para mostrar "limpar filtros") */
export function hasActiveFilters(f: Filters): boolean {
  return Boolean(f.assignee || f.priority || f.due || f.discipline || f.tag || f.q.trim());
}

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function applyFilters(tasks: TaskView[], f: Filters, ctx: { userId: string; today: string }): TaskView[] {
  const q = norm(f.q.trim());
  return tasks.filter((t) => {
    const done = t.completed_at !== null;
    if (f.scope === "mine" && t.assignee_id !== ctx.userId) return false;
    if (f.scope === "overdue" && dueState(t.due_date, ctx.today, done) !== "overdue") return false;
    if (f.scope === "done" && !done) return false;

    if (f.assignee === "me" && t.assignee_id !== ctx.userId) return false;
    if (f.assignee === "none" && t.assignee_id !== null) return false;
    if (f.assignee && f.assignee !== "me" && f.assignee !== "none" && t.assignee_id !== f.assignee) return false;

    if (f.priority && t.priority !== f.priority) return false;
    if (f.discipline && t.discipline_id !== f.discipline) return false;
    if (f.tag && !t.tag_ids.includes(f.tag)) return false;

    if (f.due) {
      if (f.due === "none") { if (t.due_date) return false; }
      else {
        if (!t.due_date) return false;
        const state = dueState(t.due_date, ctx.today, false);
        if (f.due === "overdue" && (state !== "overdue" || done)) return false;
        if (f.due === "today" && state !== "today") return false;
        if (f.due === "week" && !(t.due_date >= ctx.today && t.due_date <= addDays(ctx.today, 6))) return false;
      }
    }
    if (q && !norm(t.title).includes(q) && !norm(t.description ?? "").includes(q)) return false;
    return true;
  });
}
