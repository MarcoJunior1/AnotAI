/** Log estruturado (aparece nos logs da Vercel). Nunca registra prompts, textos de materiais nem chaves. */
export function logAi(event: string, data: Record<string, unknown> = {}) {
  const safe: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (/key|token|secret|prompt|content|text/i.test(k)) continue;
    safe[k] = v instanceof Error ? v.message : v;
  }
  console.log(JSON.stringify({ scope: "ai", event, at: new Date().toISOString(), ...safe }));
}
