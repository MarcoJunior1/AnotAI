const LABELS: Record<string, (meta: Record<string, unknown>) => string> = {
  "workspace.created": (m) => `criou o espaço ${m.name ? `“${String(m.name)}”` : ""}`.trim(),
  "member.joined": () => "entrou no espaço",
  "member.invited": (m) => `convidou ${m.email ? String(m.email) : "alguém"}`,
};

export function describeActivity(action: string, meta: Record<string, unknown>) {
  return LABELS[action]?.(meta) ?? action;
}
