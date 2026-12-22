const LABELS: Record<string, (meta: Record<string, unknown>) => string> = {
  "workspace.created": (m) => `criou o espaço ${m.name ? `“${String(m.name)}”` : ""}`.trim(),
  "member.joined": () => "entrou no espaço",
  "member.invited": (m) => `convidou ${m.email ? String(m.email) : "alguém"}`,
  "course.created": (m) => `criou o curso ${q(m.title)}`,
  "course.deleted": (m) => `removeu o curso ${q(m.title)}`,
  "course.restored": (m) => `restaurou o curso ${q(m.title)}`,
  "discipline.created": (m) => `criou a disciplina ${q(m.title)}`,
  "discipline.deleted": (m) => `removeu a disciplina ${q(m.title)}`,
  "discipline.restored": (m) => `restaurou a disciplina ${q(m.title)}`,
  "unit.created": (m) => `criou a unidade ${q(m.title)}`,
  "unit.deleted": (m) => `removeu a unidade ${q(m.title)}`,
  "unit.restored": (m) => `restaurou a unidade ${q(m.title)}`,
  "lesson.created": (m) => `criou a aula ${q(m.title)}`,
  "lesson.deleted": (m) => `removeu a aula ${q(m.title)}`,
  "lesson.restored": (m) => `restaurou a aula ${q(m.title)}`,
  "document.created": (m) => `criou a anotação ${q(m.title)}`,
  "document.deleted": (m) => `removeu a anotação ${q(m.title)}`,
  "document.restored": (m) => `restaurou a anotação ${q(m.title)}`,
  "material.created": (m) => `adicionou o material ${q(m.title)}`,
  "material.deleted": (m) => `removeu o material ${q(m.title)}`,
  "material.restored": (m) => `restaurou o material ${q(m.title)}`,
  "document.edited": (m) => `editou a anotação ${q(m.title)}`,
  "document.version_restored": (m) => `restaurou uma versão anterior da anotação ${q(m.title)}`,
  "comment.created": (m) => `comentou em ${q(m.title)}`,
  "comment.replied": (m) => `respondeu a um comentário em ${q(m.title)}`,
  "comment.resolved": (m) => `resolveu um comentário em ${q(m.title)}`,
  "task.created": (m) => `criou a tarefa ${q(m.title)}`,
  "task.deleted": (m) => `removeu a tarefa ${q(m.title)}`,
  "task.restored": (m) => `restaurou a tarefa ${q(m.title)}`,
  "task.moved": (m) => `moveu a tarefa ${q(m.title)}${m.to ? ` para “${String(m.to)}”` : ""}`,
  "task.completed": (m) => `concluiu a tarefa ${q(m.title)}`,
  "task.commented": (m) => `comentou na tarefa ${q(m.title)}`,
  "event.created": (m) => `agendou ${q(m.title)}`,
  "event.deleted": (m) => `removeu o evento ${q(m.title)}`,
  "event.restored": (m) => `restaurou o evento ${q(m.title)}`,
  "event.cancelled": (m) => `cancelou ${q(m.title)}`,
  "event.occurrence_cancelled": (m) => `cancelou uma ocorrência de ${q(m.title)}`,
  "comment.reopened": (m) => `reabriu um comentário em ${q(m.title)}`,
  "ai.action_applied": (m) => `aplicou uma organização da IA${m.summary ? `: ${String(m.summary)}` : ""}`,
  "ai.action_undone": (m) => `desfez uma organização da IA${m.summary ? `: ${String(m.summary)}` : ""}`,
};

function q(title: unknown) {
  return title ? `“${String(title)}”` : "";
}

export function describeActivity(action: string, meta: Record<string, unknown>) {
  return LABELS[action]?.(meta) ?? action;
}

/** Destino do item do feed; null quando não há para onde ir (itens removidos, unidades, materiais). */
export function activityHref(a: { action: string; entity_type: string; entity_id: string | null; metadata: Record<string, unknown> }): string | null {
  if (a.action.endsWith(".deleted")) return null;
  const id = a.entity_id;
  switch (a.entity_type) {
    case "document": return id ? `/documentos/${id}` : null;
    case "comment": return typeof a.metadata.document_id === "string" ? `/documentos/${a.metadata.document_id}` : null;
    case "course": return id ? `/biblioteca/cursos/${id}` : null;
    case "discipline": return id ? `/biblioteca/disciplinas/${id}` : null;
    case "lesson": return id ? `/biblioteca/aulas/${id}` : null;
    case "task": return id ? `/tarefas?tarefa=${id}` : null;
    case "event": return id ? `/calendario?evento=${id}` : null;
    case "ai_action": return "/organizador";
    default: return null;
  }
}

export const ACTIVITY_GROUPS = {
  all: { label: "Tudo", types: null },
  library: { label: "Biblioteca", types: ["course", "discipline", "unit", "lesson"] },
  documents: { label: "Anotações", types: ["document"] },
  comments: { label: "Comentários", types: ["comment"] },
  materials: { label: "Materiais", types: ["material"] },
  tasks: { label: "Tarefas", types: ["task"] },
  events: { label: "Calendário", types: ["event"] },
  ai: { label: "IA", types: ["ai_action"] },
  members: { label: "Membros", types: ["workspace"] },
} as const;
export type ActivityGroup = keyof typeof ACTIVITY_GROUPS;
