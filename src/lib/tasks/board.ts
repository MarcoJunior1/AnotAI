import { computeReorder, positionBetween } from "@/lib/position";
import type { TaskColumn, TaskView } from "@/lib/data/productivity-types";

export const byPosition = <T extends { position: number }>(a: T, b: T) => a.position - b.position;

/** Tarefas agrupadas por coluna, cada grupo ordenado por posição. */
export function groupByColumn(tasks: TaskView[], columns: TaskColumn[]): Record<string, TaskView[]> {
  const out: Record<string, TaskView[]> = Object.fromEntries(columns.map((c) => [c.id, []]));
  for (const t of tasks) (out[t.column_id] ??= []).push(t);
  for (const k of Object.keys(out)) out[k].sort(byPosition);
  return out;
}

export interface MoveUpdate { id: string; position: number; column_id?: string }

/**
 * `order` = ids da coluna de destino JÁ na nova ordem (o item movido incluído).
 * Devolve só o que precisa ser gravado: o item movido (e a coluna, se mudou) ou a lista renumerada
 * quando o espaço entre vizinhos acabou. Lista vazia = nada mudou.
 */
export function computeMove(
  order: string[], movedId: string, fromColumnId: string, toColumnId: string, positions: Map<string, number>,
): MoveUpdate[] {
  const ordered = order.map((id) => ({ id, position: positions.get(id) ?? 0 }));
  const updates: MoveUpdate[] = computeReorder(ordered, movedId);
  const movedUpdate = updates.find((u) => u.id === movedId);
  const columnChanged = fromColumnId !== toColumnId;
  const unchanged = !columnChanged && movedUpdate && updates.length === 1
    && Math.abs(movedUpdate.position - (positions.get(movedId) ?? NaN)) < 1e-9;
  if (unchanged) return [];
  return updates.map((u) => (u.id === movedId && columnChanged ? { ...u, column_id: toColumnId } : u));
}

/** Aplica as gravações no estado local (otimista). `completed_at` segue a regra do banco (coluna "done"). */
export function applyMoves(
  tasks: TaskView[], updates: MoveUpdate[], columns: TaskColumn[], now: string = new Date().toISOString(),
): TaskView[] {
  const by = new Map(updates.map((u) => [u.id, u]));
  const kind = new Map(columns.map((c) => [c.id, c.kind]));
  return tasks.map((t) => {
    const u = by.get(t.id);
    if (!u) return t;
    const column_id = u.column_id ?? t.column_id;
    const changed = column_id !== t.column_id;
    return {
      ...t, column_id, position: u.position,
      completed_at: changed ? (kind.get(column_id) === "done" ? now : null) : t.completed_at,
    };
  });
}

/** Posição para colocar uma tarefa no topo ou no fim de uma coluna. */
export function edgePosition(columnTasks: { position: number }[], edge: "top" | "bottom"): number {
  const sorted = columnTasks.map((t) => t.position).sort((a, b) => a - b);
  return edge === "top" ? positionBetween(undefined, sorted[0]) : positionBetween(sorted[sorted.length - 1], undefined);
}
