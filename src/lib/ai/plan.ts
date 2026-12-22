import { z } from "zod";
import { markdownToTiptap } from "./tiptap";

/**
 * Plano do organizador: lista FECHADA de operações. Não existe operação de exclusão.
 * O modelo propõe; este módulo valida; o banco (apply_ai_action) executa tudo ou nada.
 */
export const MAX_OPERATIONS = 60;

const ref = z.string().trim().min(1).max(64);
const temp = z.string().regex(/^\$[A-Za-z0-9_]{1,30}$/, "temp deve ser como $nome").optional();
const why = z.string().trim().max(200).optional();
const title = z.string().trim().min(1).max(160);
const iso = z.string().refine((s) => !Number.isNaN(Date.parse(s)), "data/hora inválida");
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "data deve ser AAAA-MM-DD");
const priority = z.enum(["low", "medium", "high", "urgent"]);

export const opSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("create_course"), temp, title, description: z.string().max(2000).optional(), category: z.string().max(80).optional(), why }),
  z.object({ op: z.literal("create_discipline"), temp, title, description: z.string().max(2000).optional(), course: ref.nullable().optional(), why }),
  z.object({ op: z.literal("create_unit"), temp, title, discipline: ref, why }),
  z.object({ op: z.literal("create_lesson"), temp, title, description: z.string().max(2000).optional(), unit: ref, why }),
  z.object({ op: z.literal("create_document"), temp, title, text: z.string().max(20_000), lesson: ref.nullable().optional(), discipline: ref.nullable().optional(), why }),
  z.object({ op: z.literal("rename"), entity: z.enum(["course", "discipline", "unit", "lesson"]), id: ref, title, why }),
  z.object({ op: z.literal("move"), entity: z.enum(["discipline", "unit", "lesson", "document"]), id: ref, parent: ref.nullable().optional(), parent_kind: z.enum(["lesson", "discipline"]).optional(), why }),
  z.object({ op: z.literal("reorder"), entity: z.enum(["course", "discipline", "unit", "lesson", "task"]), ids: z.array(ref).min(2).max(MAX_OPERATIONS), why }),
  z.object({
    op: z.literal("create_task"), temp, title: z.string().trim().min(1).max(200), description: z.string().max(4000).optional(),
    priority: priority.optional(), due_date: day.nullable().optional(), assignee: ref.nullable().optional(),
    column: z.enum(["inbox", "todo"]).optional(), discipline: ref.nullable().optional(), lesson: ref.nullable().optional(), why,
  }),
  z.object({
    op: z.literal("update_task"), id: ref, priority: priority.optional(), due_date: day.nullable().optional(),
    assignee: ref.nullable().optional(), column: z.enum(["inbox", "todo", "doing", "review", "done"]).optional(), why,
  }),
  z.object({
    op: z.literal("create_event"), temp, title, description: z.string().max(4000).optional(),
    type: z.enum(["study_call", "solo_session", "review", "deadline", "class", "custom"]).optional(),
    starts_at: iso, ends_at: iso, participants: z.array(ref).max(20).optional(),
    discipline: ref.nullable().optional(), unit: ref.nullable().optional(), why,
  }),
]);

export type Op = z.infer<typeof opSchema>;

/** Resposta bruta do modelo. */
export const modelPlanSchema = z.object({
  summary: z.string().trim().max(600).default(""),
  clarification: z.string().trim().max(500).optional().nullable(),
  operations: z.array(z.unknown()).max(200).default([]),
});

export type EntityKind = "course" | "discipline" | "unit" | "lesson" | "document" | "task";

export interface PlanContext {
  ids: Record<EntityKind, Set<string>>;
  members: Set<string>;
  /** título atual de cada item existente (para detectar renomeações inúteis e montar a prévia) */
  titles: Map<string, string>;
  /** pai atual: disciplina→curso, unidade→disciplina, aula→unidade, anotação→"lesson:id"|"discipline:id" */
  parents: Map<string, string | null>;
}

export interface StoredPlan {
  operations: (Op & { content?: unknown })[];
  labels: Record<string, string>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CREATE_KIND: Record<string, EntityKind> = {
  create_course: "course", create_discipline: "discipline", create_unit: "unit",
  create_lesson: "lesson", create_document: "document", create_task: "task",
};

export type ValidationResult = { ok: true; plan: StoredPlan; dropped: number } | { ok: false; errors: string[] };

export function validatePlan(rawOps: unknown[], ctx: PlanContext): ValidationResult {
  const errors: string[] = [];
  const parsed: Op[] = [];
  rawOps.forEach((raw, i) => {
    const r = opSchema.safeParse(raw);
    if (r.success) parsed.push(r.data);
    else errors.push(`Operação ${i + 1}: ${r.error.issues[0].path.join(".") || "formato"} — ${r.error.issues[0].message}`);
  });
  if (errors.length) return { ok: false, errors: errors.slice(0, 8) };
  if (parsed.length === 0) return { ok: false, errors: ["O plano não tem nenhuma operação."] };
  if (parsed.length > MAX_OPERATIONS) return { ok: false, errors: [`O plano tem ${parsed.length} operações; o máximo é ${MAX_OPERATIONS}.`] };

  const temps = new Map<string, EntityKind | "event">();
  const labels: Record<string, string> = {};
  const out: StoredPlan["operations"] = [];
  let dropped = 0;

  const kindOf = (id: string): EntityKind | null => {
    for (const k of Object.keys(ctx.ids) as EntityKind[]) if (ctx.ids[k].has(id)) return k;
    return null;
  };
  // confere que a referência existe e é do tipo certo (id real do espaço ou $temp já criado)
  const check = (i: number, value: string | null | undefined, kind: EntityKind, field: string, optional = true) => {
    if (value == null || value === "") { if (!optional) errors.push(`Operação ${i + 1}: ${field} é obrigatório.`); return; }
    if (value.startsWith("$")) {
      if (temps.get(value) !== kind) errors.push(`Operação ${i + 1}: ${field} ${value} não é ${kind} criado antes.`);
      return;
    }
    if (!UUID.test(value)) { errors.push(`Operação ${i + 1}: ${field} não é um id válido.`); return; }
    if (!ctx.ids[kind].has(value)) {
      errors.push(`Operação ${i + 1}: ${field} não é ${kind === "task" ? "uma tarefa" : "um(a) " + kind} deste espaço${kindOf(value) ? ` (é ${kindOf(value)})` : ""}.`);
    } else if (ctx.titles.has(value)) labels[value] = ctx.titles.get(value)!;
  };
  const member = (i: number, id: string | null | undefined, field: string) => {
    if (id && !ctx.members.has(id)) errors.push(`Operação ${i + 1}: ${field} precisa ser membro do espaço.`);
  };

  parsed.forEach((op, i) => {
    const created = CREATE_KIND[op.op];
    if ("temp" in op && op.temp) {
      if (temps.has(op.temp)) errors.push(`Operação ${i + 1}: temp ${op.temp} repetido.`);
      else temps.set(op.temp, created ?? "event");
    }
    switch (op.op) {
      case "create_discipline": check(i, op.course, "course", "course"); break;
      case "create_unit": check(i, op.discipline, "discipline", "discipline", false); break;
      case "create_lesson": check(i, op.unit, "unit", "unit", false); break;
      case "create_document":
        if (op.lesson && op.discipline) errors.push(`Operação ${i + 1}: anotação pertence a uma aula OU a uma disciplina.`);
        check(i, op.lesson, "lesson", "lesson"); check(i, op.discipline, "discipline", "discipline");
        break;
      case "rename": check(i, op.id, op.entity, "id", false); break;
      case "move": {
        check(i, op.id, op.entity, "id", false);
        if (op.entity === "document") {
          if (op.parent && !op.parent_kind) errors.push(`Operação ${i + 1}: informe parent_kind (lesson ou discipline).`);
          if (op.parent) check(i, op.parent, op.parent_kind ?? "lesson", "parent");
        } else {
          const parentKind = op.entity === "discipline" ? "course" : op.entity === "unit" ? "discipline" : "unit";
          check(i, op.parent, parentKind, "parent", op.entity === "discipline");
        }
        break;
      }
      case "reorder": op.ids.forEach((id) => check(i, id, op.entity, "ids", false)); break;
      case "create_task":
        check(i, op.discipline, "discipline", "discipline"); check(i, op.lesson, "lesson", "lesson"); member(i, op.assignee, "assignee");
        break;
      case "update_task": check(i, op.id, "task", "id", false); member(i, op.assignee, "assignee"); break;
      case "create_event": {
        const s = Date.parse(op.starts_at), e = Date.parse(op.ends_at);
        if (e < s) errors.push(`Operação ${i + 1}: o evento termina antes de começar.`);
        else if (e - s > 12 * 3600_000) errors.push(`Operação ${i + 1}: evento com mais de 12 horas.`);
        if (s > Date.now() + 800 * 86400_000) errors.push(`Operação ${i + 1}: data do evento muito distante.`);
        (op.participants ?? []).forEach((p) => member(i, p, "participants"));
        check(i, op.discipline, "discipline", "discipline"); check(i, op.unit, "unit", "unit");
        break;
      }
      default: break;
    }
  });
  if (errors.length) return { ok: false, errors: errors.slice(0, 10) };

  for (const op of parsed) {
    if (op.op === "rename" && ctx.titles.get(op.id)?.trim() === op.title.trim()) { dropped++; continue; }
    if (op.op === "move" && op.entity !== "document" && op.parent && ctx.parents.get(op.id) === op.parent) { dropped++; continue; }
    if (op.op === "create_document") {
      const { content, text } = markdownToTiptap(op.text);
      out.push({ ...op, text, content });
    } else out.push(op);
  }
  if (out.length === 0) return { ok: false, errors: ["Nada a fazer: a estrutura já está como pedido."] };
  return { ok: true, plan: { operations: out, labels }, dropped };
}

// ---------------------------------------------------------------------------
// Prévia legível
// ---------------------------------------------------------------------------
export type PreviewGroup = "create" | "move" | "rename" | "reorder" | "task" | "event";
export interface PreviewItem { group: PreviewGroup; title: string; detail?: string; why?: string }

const ENTITY_PT: Record<string, string> = { course: "curso", discipline: "disciplina", unit: "unidade", lesson: "aula", document: "anotação", task: "tarefa" };
const PRIORITY_PT: Record<string, string> = { low: "baixa", medium: "média", high: "alta", urgent: "urgente" };
const COLUMN_PT: Record<string, string> = { inbox: "Caixa de entrada", todo: "A fazer", doing: "Em andamento", review: "Em revisão", done: "Concluído" };

export function describePlan(plan: StoredPlan, names: Record<string, string> = {}): PreviewItem[] {
  const temps = new Map<string, string>();
  for (const op of plan.operations) if ("temp" in op && op.temp && "title" in op) temps.set(op.temp, op.title);
  const name = (id: string | null | undefined) => {
    if (!id) return "—";
    if (id.startsWith("$")) return temps.get(id) ?? "novo item";
    return plan.labels[id] ?? names[id] ?? "item existente";
  };
  return plan.operations.map((op): PreviewItem => {
    const w = (op as { why?: string }).why;
    switch (op.op) {
      case "create_course": return { group: "create", title: `Criar curso “${op.title}”`, why: w };
      case "create_discipline": return { group: "create", title: `Criar disciplina “${op.title}”`, detail: op.course ? `em ${name(op.course)}` : "independente", why: w };
      case "create_unit": return { group: "create", title: `Criar unidade “${op.title}”`, detail: `em ${name(op.discipline)}`, why: w };
      case "create_lesson": return { group: "create", title: `Criar aula “${op.title}”`, detail: `em ${name(op.unit)}`, why: w };
      case "create_document": return { group: "create", title: `Criar anotação “${op.title}”`, detail: op.lesson ? `na aula ${name(op.lesson)}` : op.discipline ? `na disciplina ${name(op.discipline)}` : "solta no espaço", why: w };
      case "rename": return { group: "rename", title: `Renomear ${ENTITY_PT[op.entity]} “${name(op.id)}”`, detail: `para “${op.title}”`, why: w };
      case "move": return { group: "move", title: `Mover ${ENTITY_PT[op.entity]} “${name(op.id)}”`, detail: op.parent ? `para ${name(op.parent)}` : op.entity === "discipline" ? "para disciplinas independentes" : "para fora de aulas e disciplinas", why: w };
      case "reorder": return { group: "reorder", title: `Reordenar ${op.ids.length} ${ENTITY_PT[op.entity]}s`, detail: op.ids.map(name).join(" → "), why: w };
      case "create_task": return {
        group: "task", title: `Criar tarefa “${op.title}”`,
        detail: [`prioridade ${PRIORITY_PT[op.priority ?? "medium"]}`, op.due_date ? `prazo ${op.due_date.split("-").reverse().join("/")}` : null, op.assignee ? `para ${name(op.assignee)}` : null, `em ${COLUMN_PT[op.column ?? "todo"]}`].filter(Boolean).join(" · "), why: w,
      };
      case "update_task": return {
        group: "task", title: `Atualizar tarefa “${name(op.id)}”`,
        detail: [op.priority ? `prioridade ${PRIORITY_PT[op.priority]}` : null, "due_date" in op ? (op.due_date ? `prazo ${op.due_date.split("-").reverse().join("/")}` : "sem prazo") : null,
          "assignee" in op ? (op.assignee ? `responsável ${name(op.assignee)}` : "sem responsável") : null, op.column ? `mover para ${COLUMN_PT[op.column]}` : null].filter(Boolean).join(" · "), why: w,
      };
      case "create_event": return {
        group: "event", title: `Agendar “${op.title}”`,
        detail: new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(op.starts_at)), why: w,
      };
    }
  });
}
