import { AI_CONFIG, geminiKey, NOT_CONFIGURED_MESSAGE } from "./config";
import { logAi } from "./log";

const BASE = "https://generativelanguage.googleapis.com/v1beta";

export type GeminiErrorKind = "not_configured" | "rate_limit" | "auth" | "bad_request" | "blocked" | "unavailable" | "unknown";

export class GeminiError extends Error {
  constructor(message: string, public kind: GeminiErrorKind, public status = 0, public retryAfterMs?: number) {
    super(message);
    this.name = "GeminiError";
  }
}

/** Mensagem segura para mostrar à pessoa (sem detalhes internos). */
export function friendlyAiError(e: unknown): string {
  if (e instanceof GeminiError) {
    switch (e.kind) {
      case "not_configured": return NOT_CONFIGURED_MESSAGE;
      case "rate_limit": return "O serviço de IA está no limite de uso agora. Aguarde um instante e tente de novo.";
      case "auth": return "A chave da IA foi recusada pelo provedor. Verifique GEMINI_API_KEY.";
      case "blocked": return "O provedor de IA recusou este pedido por política de segurança. Reformule a pergunta.";
      case "unavailable": return "O serviço de IA está indisponível no momento. Tente novamente em instantes.";
      case "bad_request":
        return `O provedor de IA recusou o pedido (HTTP ${e.status}). Quase sempre é o nome do modelo: confira GEMINI_MODEL e GEMINI_EMBEDDING_MODEL (modelos atuais: ${AI_CONFIG.chatModel} / ${AI_CONFIG.embeddingModel}).`;
      default: return `Não foi possível falar com o serviço de IA${e.status ? ` (HTTP ${e.status})` : ""}. Tente novamente.`;
    }
  }
  return "Algo deu errado ao usar a IA. Tente novamente.";
}

function classify(status: number): GeminiErrorKind {
  if (status === 429) return "rate_limit";
  if (status === 401 || status === 403) return "auth";
  if (status === 400 || status === 404) return "bad_request";
  if (status >= 500) return "unavailable";
  return "unknown";
}

/** O Gemini informa o tempo de espera em details[].retryDelay ("23s"). */
export function parseRetryDelayMs(body: unknown): number | undefined {
  try {
    const details = (body as { error?: { details?: { retryDelay?: string }[] } })?.error?.details ?? [];
    for (const d of details) {
      const m = /^(\d+(?:\.\d+)?)s$/.exec(d.retryDelay ?? "");
      if (m) return Math.ceil(Number(m[1]) * 1000);
    }
  } catch { /* ignora */ }
  return undefined;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function request(path: string, body: unknown, opts: { timeoutMs?: number; signal?: AbortSignal; retries?: number } = {}): Promise<Response> {
  const key = geminiKey();
  if (!key) throw new GeminiError(NOT_CONFIGURED_MESSAGE, "not_configured");
  const retries = opts.retries ?? 2;
  for (let attempt = 0; ; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 55_000);
    opts.signal?.addEventListener("abort", () => ctrl.abort(), { once: true });
    let res: Response;
    try {
      res = await fetch(`${BASE}/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
    } catch (e) {
      clearTimeout(timer);
      if (attempt < retries && !opts.signal?.aborted) { await sleep(600 * (attempt + 1)); continue; }
      throw new GeminiError("Falha de rede ao chamar o provedor de IA.", "unavailable");
    }
    clearTimeout(timer);
    if (res.ok) return res;

    let payload: unknown = null;
    try { payload = await res.json(); } catch { /* corpo vazio */ }
    const kind = classify(res.status);
    const retryAfter = parseRetryDelayMs(payload);
    logAi("gemini.error", { status: res.status, kind, retryAfterMs: retryAfter, reason: (payload as { error?: { status?: string; message?: string } } | null)?.error?.status, detail: String((payload as { error?: { message?: string } } | null)?.error?.message ?? "").slice(0, 200) });
    const transient = kind === "unavailable" || (kind === "rate_limit" && (retryAfter ?? 0) > 0 && (retryAfter ?? 0) <= 6000);
    if (transient && attempt < retries) { await sleep(retryAfter ?? 800 * (attempt + 1)); continue; }
    throw new GeminiError(`Gemini respondeu ${res.status}`, kind, res.status, retryAfter);
  }
}

// ---------------------------------------------------------------------------
// Embeddings
// ---------------------------------------------------------------------------
export function l2normalize(v: number[]): number[] {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / n);
}

/** Embeddings de dimensão reduzida não vêm normalizados; normalizamos para o cosseno ficar estável. */
export async function embedTexts(texts: string[], taskType: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY"): Promise<number[][]> {
  if (texts.length === 0) return [];
  const model = AI_CONFIG.embeddingModel;
  const res = await request(`models/${model}:batchEmbedContents`, {
    requests: texts.map((text) => ({
      model: `models/${model}`,
      content: { parts: [{ text }] },
      taskType,
      outputDimensionality: AI_CONFIG.embeddingDims,
    })),
  });
  const data = (await res.json()) as { embeddings?: { values: number[] }[] };
  const out = data.embeddings?.map((e) => e.values) ?? [];
  if (out.length !== texts.length || out.some((v) => v.length !== AI_CONFIG.embeddingDims)) {
    throw new GeminiError("Resposta de embeddings inesperada.", "unknown");
  }
  return out.map(l2normalize);
}

/** Formato de texto do pgvector: "[0.1,0.2,...]". */
export function toVectorLiteral(v: number[]): string {
  return `[${v.map((x) => Number(x.toFixed(6))).join(",")}]`;
}

// ---------------------------------------------------------------------------
// Geração
// ---------------------------------------------------------------------------
export interface ChatTurn { role: "user" | "model"; text: string }
export interface GenerateOptions {
  system: string;
  turns: ChatTurn[];
  json?: boolean;
  temperature?: number;
  maxOutputTokens?: number;
  googleSearch?: boolean;
  signal?: AbortSignal;
}
export interface GroundingSource { uri: string; title: string }
export interface GenerateResult { text: string; groundingSources: GroundingSource[]; finishReason?: string; usage?: { prompt?: number; output?: number } }

function payload(o: GenerateOptions) {
  return {
    systemInstruction: { parts: [{ text: o.system }] },
    contents: o.turns.map((t) => ({ role: t.role, parts: [{ text: t.text }] })),
    generationConfig: {
      temperature: o.temperature ?? 0.3,
      maxOutputTokens: o.maxOutputTokens ?? 4096,
      ...(o.json ? { responseMimeType: "application/json" } : {}),
    },
    ...(o.googleSearch ? { tools: [{ google_search: {} }] } : {}),
  };
}

interface RawResponse {
  candidates?: {
    content?: { parts?: { text?: string }[] };
    finishReason?: string;
    groundingMetadata?: { groundingChunks?: { web?: { uri?: string; title?: string } }[] };
  }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
}

function textOf(r: RawResponse): string {
  return r.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
}
export function groundingOf(r: RawResponse): GroundingSource[] {
  const seen = new Set<string>();
  const out: GroundingSource[] = [];
  for (const c of r.candidates?.[0]?.groundingMetadata?.groundingChunks ?? []) {
    const uri = c.web?.uri;
    if (!uri || seen.has(uri) || !/^https?:\/\//.test(uri)) continue;
    seen.add(uri);
    out.push({ uri, title: c.web?.title || new URL(uri).hostname });
  }
  return out.slice(0, 8);
}

export async function generate(o: GenerateOptions): Promise<GenerateResult> {
  const res = await request(`models/${AI_CONFIG.chatModel}:generateContent`, payload(o), { signal: o.signal });
  const data = (await res.json()) as RawResponse;
  if (data.promptFeedback?.blockReason) throw new GeminiError("Pedido bloqueado pelo provedor.", "blocked");
  const text = textOf(data);
  if (!text.trim()) {
    const reason = data.candidates?.[0]?.finishReason;
    throw new GeminiError(`Resposta vazia (${reason ?? "sem motivo"}).`, reason === "SAFETY" ? "blocked" : "unknown");
  }
  return {
    text, groundingSources: groundingOf(data), finishReason: data.candidates?.[0]?.finishReason,
    usage: { prompt: data.usageMetadata?.promptTokenCount, output: data.usageMetadata?.candidatesTokenCount },
  };
}

/** Pede JSON e devolve o objeto já parseado (tolera cercas ```json). */
export async function generateJson<T = unknown>(o: Omit<GenerateOptions, "json">): Promise<{ data: T; usage?: GenerateResult["usage"] }> {
  const r = await generate({ ...o, json: true });
  try {
    return { data: parseJsonLoose(r.text) as T, usage: r.usage };
  } catch {
    throw new GeminiError("O modelo não devolveu JSON válido.", "unknown");
  }
}

export function parseJsonLoose(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  return JSON.parse(t);
}

/** Resposta em fluxo (SSE). Entrega pedaços de texto; ao final devolve fontes de busca e uso. */
export async function* streamGenerate(o: Omit<GenerateOptions, "json">): AsyncGenerator<
  { type: "delta"; text: string } | { type: "end"; groundingSources: GroundingSource[]; finishReason?: string }
> {
  const res = await request(`models/${AI_CONFIG.chatModel}:streamGenerateContent?alt=sse`, payload(o), { signal: o.signal, retries: 1 });
  if (!res.body) throw new GeminiError("Resposta sem corpo.", "unknown");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let grounding: GroundingSource[] = [];
  let finish: string | undefined;
  let any = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line.startsWith("data:")) continue;
      const json = line.slice(5).trim();
      if (!json || json === "[DONE]") continue;
      let chunk: RawResponse;
      try { chunk = JSON.parse(json) as RawResponse; } catch { continue; }
      if (chunk.promptFeedback?.blockReason) throw new GeminiError("Pedido bloqueado pelo provedor.", "blocked");
      const text = textOf(chunk);
      if (text) { any = true; yield { type: "delta", text }; }
      const g = groundingOf(chunk);
      if (g.length) grounding = g;
      finish = chunk.candidates?.[0]?.finishReason ?? finish;
    }
  }
  if (!any) throw new GeminiError(`Resposta vazia (${finish ?? "sem motivo"}).`, finish === "SAFETY" ? "blocked" : "unknown");
  yield { type: "end", groundingSources: grounding, finishReason: finish };
}
