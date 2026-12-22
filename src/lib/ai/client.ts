/** Utilitários do navegador para falar com /api/ai/*. */
export class AiRequestError extends Error {
  constructor(message: string, public code?: string, public status?: number) { super(message); }
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function postJson<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new AiRequestError("Sem conexão com o servidor. Verifique sua internet e tente de novo.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new AiRequestError(data.error ?? "Não foi possível concluir o pedido.", data.code, res.status);
  return data as T;
}

/** Lê uma resposta NDJSON linha a linha, tolerando linhas partidas entre pedaços. */
export async function* readNdjson<T>(res: Response): AsyncGenerator<T> {
  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      try { yield JSON.parse(line) as T; } catch { /* linha corrompida: ignora */ }
    }
  }
  const rest = buf.trim();
  if (rest) { try { yield JSON.parse(rest) as T; } catch { /* ignora */ } }
}
