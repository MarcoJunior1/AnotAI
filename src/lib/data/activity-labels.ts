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
  "comment.reopened": (m) => `reabriu um comentário em ${q(m.title)}`,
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
    default: return null;
  }
}

export const ACTIVITY_GROUPS = {
  all: { label: "Tudo", types: null },
  library: { label: "Biblioteca", types: ["course", "discipline", "unit", "lesson"] },
  documents: { label: "Anotações", types: ["document"] },
  comments: { label: "Comentários", types: ["comment"] },
  materials: { label: "Materiais", types: ["material"] },
  members: { label: "Membros", types: ["workspace"] },
} as const;
export type ActivityGroup = keyof typeof ACTIVITY_GROUPS;
