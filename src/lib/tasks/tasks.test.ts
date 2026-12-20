import { describe, expect, it } from "vitest";
import type { TaskColumn, TaskView } from "@/lib/data/productivity-types";
import { applyMoves, computeMove, edgePosition, groupByColumn } from "./board";
import { EMPTY_FILTERS, applyFilters, dueLabel, dueState, hasActiveFilters } from "./filters";

const cols: TaskColumn[] = [
  { id: "todo", workspace_id: "w", name: "A fazer", kind: "todo", position: 1 },
  { id: "doing", workspace_id: "w", name: "Em andamento", kind: "doing", position: 2 },
  { id: "done", workspace_id: "w", name: "Concluído", kind: "done", position: 3 },
];

function task(id: string, column_id: string, position: number, extra: Partial<TaskView> = {}): TaskView {
  return {
    id, workspace_id: "w", column_id, title: `Tarefa ${id}`, description: null, priority: "medium", due_date: null,
    assignee_id: null, course_id: null, discipline_id: null, lesson_id: null, position, completed_at: null,
    created_by: null, created_at: "2027-01-01T00:00:00Z", updated_at: "2027-01-01T00:00:00Z",
    tag_ids: [], checklist_done: 0, checklist_total: 0, comment_count: 0, ...extra,
  };
}

describe("quadro: mover tarefas", () => {
  const tasks = [task("a", "todo", 1024), task("b", "todo", 2048), task("c", "todo", 3072), task("x", "doing", 1024)];
  const pos = new Map(tasks.map((t) => [t.id, t.position]));

  it("agrupa por coluna em ordem de posição", () => {
    const g = groupByColumn([task("b", "todo", 2), task("a", "todo", 1), task("x", "doing", 1)], cols);
    expect(g.todo.map((t) => t.id)).toEqual(["a", "b"]);
    expect(g.done).toEqual([]);
  });

  it("reordenar dentro da coluna grava só o item movido", () => {
    const u = computeMove(["b", "c", "a"], "a", "todo", "todo", pos);
    expect(u).toEqual([{ id: "a", position: 3072 + 1024 }]);
  });

  it("colocar entre dois vizinhos usa a média", () => {
    const u = computeMove(["b", "a", "c"], "a", "todo", "todo", pos);
    expect(u).toEqual([{ id: "a", position: (2048 + 3072) / 2 }]);
  });

  it("mover para outra coluna grava coluna + posição", () => {
    const u = computeMove(["x", "a"], "a", "todo", "doing", pos);
    expect(u).toEqual([{ id: "a", position: 2048, column_id: "doing" }]);
  });

  it("mover para coluna vazia", () => {
    const u = computeMove(["a"], "a", "todo", "done", pos);
    expect(u).toEqual([{ id: "a", position: 1024, column_id: "done" }]);
  });

  it("soltar no mesmo lugar não grava nada", () => {
    expect(computeMove(["a", "b", "c"], "a", "todo", "todo", pos)).toEqual([]);
  });

  it("renumera a coluna quando o espaço entre vizinhos acabou", () => {
    const tight = new Map([["p", 1], ["q", 1 + 1e-9], ["m", 5000]]);
    const u = computeMove(["p", "m", "q"], "m", "todo", "todo", tight);
    expect(u.map((x) => x.id)).toEqual(["p", "m", "q"]);
    expect(u.map((x) => x.position)).toEqual([1024, 2048, 3072]);
  });

  it("aplica no estado local e acompanha a regra de 'concluída'", () => {
    const moved = applyMoves(tasks, [{ id: "a", position: 1024, column_id: "done" }], cols, "2027-02-01T10:00:00Z");
    expect(moved.find((t) => t.id === "a")).toMatchObject({ column_id: "done", completed_at: "2027-02-01T10:00:00Z" });
    const back = applyMoves(moved, [{ id: "a", position: 1024, column_id: "todo" }], cols);
    expect(back.find((t) => t.id === "a")!.completed_at).toBeNull();
  });

  it("reordenar na mesma coluna 'concluída' preserva completed_at", () => {
    const done = [task("d", "done", 1024, { completed_at: "2027-01-05T00:00:00Z" })];
    const r = applyMoves(done, [{ id: "d", position: 5 }], cols);
    expect(r[0].completed_at).toBe("2027-01-05T00:00:00Z");
  });

  it("posição de topo e de fim", () => {
    expect(edgePosition([{ position: 1024 }, { position: 2048 }], "top")).toBe(0);
    expect(edgePosition([{ position: 1024 }, { position: 2048 }], "bottom")).toBe(3072);
    expect(edgePosition([], "bottom")).toBe(1024);
  });
});

describe("prazos", () => {
  const today = "2027-01-20";
  it("classifica a situação do prazo", () => {
    expect(dueState(null, today, false)).toBe("none");
    expect(dueState("2027-01-19", today, false)).toBe("overdue");
    expect(dueState("2027-01-20", today, false)).toBe("today");
    expect(dueState("2027-01-22", today, false)).toBe("soon");
    expect(dueState("2027-01-30", today, false)).toBe("later");
    expect(dueState("2027-01-01", today, true)).toBe("done");
  });
  it("rótulos curtos", () => {
    expect(dueLabel("2027-01-20", today)).toBe("Hoje");
    expect(dueLabel("2027-01-21", today)).toBe("Amanhã");
    expect(dueLabel("2027-01-19", today)).toBe("Ontem");
    expect(dueLabel("2027-02-03", today)).toMatch(/3 fev/);
    expect(dueLabel("2028-02-03", today)).toMatch(/2028/);
  });
});

describe("filtros", () => {
  const ctx = { userId: "marco", today: "2027-01-20" };
  const list = [
    task("1", "todo", 1, { assignee_id: "marco", priority: "high", due_date: "2027-01-19", discipline_id: "html", title: "Revisão de HTML" }),
    task("2", "todo", 2, { assignee_id: "beto", priority: "low", due_date: "2027-01-20", tag_ids: ["prova"] }),
    task("3", "doing", 3, { assignee_id: null, due_date: "2027-01-25" }),
    task("4", "done", 4, { assignee_id: "marco", due_date: "2027-01-10", completed_at: "2027-01-11T00:00:00Z" }),
    task("5", "todo", 5, { description: "Ler o capítulo sobre ÁRVORES" }),
  ];
  const ids = (f: Partial<typeof EMPTY_FILTERS>) => applyFilters(list, { ...EMPTY_FILTERS, ...f }, ctx).map((t) => t.id);

  it("sem filtros mostra tudo", () => expect(ids({})).toEqual(["1", "2", "3", "4", "5"]));
  it("minhas tarefas", () => expect(ids({ scope: "mine" })).toEqual(["1", "4"]));
  it("atrasadas ignoram as concluídas", () => expect(ids({ scope: "overdue" })).toEqual(["1"]));
  it("concluídas", () => expect(ids({ scope: "done" })).toEqual(["4"]));
  it("por responsável", () => {
    expect(ids({ assignee: "beto" })).toEqual(["2"]);
    expect(ids({ assignee: "me" })).toEqual(["1", "4"]);
    expect(ids({ assignee: "none" })).toEqual(["3", "5"]);
  });
  it("por prioridade, disciplina e etiqueta", () => {
    expect(ids({ priority: "high" })).toEqual(["1"]);
    expect(ids({ discipline: "html" })).toEqual(["1"]);
    expect(ids({ tag: "prova" })).toEqual(["2"]);
  });
  it("por prazo", () => {
    expect(ids({ due: "today" })).toEqual(["2"]);
    expect(ids({ due: "overdue" })).toEqual(["1"]);
    expect(ids({ due: "week" })).toEqual(["2", "3"]);
    expect(ids({ due: "none" })).toEqual(["5"]);
  });
  it("busca ignora acentos e maiúsculas, também na descrição", () => {
    expect(ids({ q: "revisao" })).toEqual(["1"]);
    expect(ids({ q: "arvores" })).toEqual(["5"]);
  });
  it("combina filtros", () => expect(ids({ scope: "mine", priority: "high" })).toEqual(["1"]));
  it("detecta filtros ativos (escopo não conta)", () => {
    expect(hasActiveFilters(EMPTY_FILTERS)).toBe(false);
    expect(hasActiveFilters({ ...EMPTY_FILTERS, scope: "mine" })).toBe(false);
    expect(hasActiveFilters({ ...EMPTY_FILTERS, q: " x " })).toBe(true);
  });
});
