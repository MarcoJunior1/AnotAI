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
};

function q(title: unknown) {
  return title ? `“${String(title)}”` : "";
}

export function describeActivity(action: string, meta: Record<string, unknown>) {
  return LABELS[action]?.(meta) ?? action;
}
