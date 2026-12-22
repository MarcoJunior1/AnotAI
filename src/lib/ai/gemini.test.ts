import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { embedTexts, friendlyAiError, generate, generateJson, GeminiError, l2normalize, parseJsonLoose, parseRetryDelayMs, streamGenerate, toVectorLiteral } from "./gemini";

const enc = new TextEncoder();
function sse(lines: string[], splitAt?: number): Response {
  const body = lines.map((l) => `data: ${l}\n\n`).join("");
  const bytes = enc.encode(body);
  const parts = splitAt ? [bytes.slice(0, splitAt), bytes.slice(splitAt)] : [bytes];
  return new Response(new ReadableStream({ start(c) { parts.forEach((p) => c.enqueue(p)); c.close(); } }), { status: 200 });
}
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });

beforeEach(() => { process.env.GEMINI_API_KEY = "test-key"; });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); delete process.env.GEMINI_API_KEY; });

describe("utilitários", () => {
  it("normaliza vetores e formata literal do pgvector", () => {
    const v = l2normalize([3, 4]);
    expect(v[0]).toBeCloseTo(0.6); expect(v[1]).toBeCloseTo(0.8);
    expect(toVectorLiteral([0.5, 1, 0.1234567891])).toBe("[0.5,1,0.123457]");
  });
  it("lê o tempo de espera do erro 429", () => {
    expect(parseRetryDelayMs({ error: { details: [{ "@type": "x" }, { retryDelay: "23s" }] } })).toBe(23000);
    expect(parseRetryDelayMs({})).toBeUndefined();
  });
  it("tolera cercas de código no JSON", () => {
    expect(parseJsonLoose("```json\n{\"a\":1}\n```")).toEqual({ a: 1 });
  });
});

describe("sem chave configurada", () => {
  it("falha com erro explicável, sem chamar a rede", async () => {
    delete process.env.GEMINI_API_KEY;
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    await expect(generate({ system: "s", turns: [{ role: "user", text: "oi" }] })).rejects.toMatchObject({ kind: "not_configured" });
    expect(f).not.toHaveBeenCalled();
    expect(friendlyAiError(new GeminiError("x", "not_configured"))).toContain("GEMINI_API_KEY");
  });
});

describe("embeddings", () => {
  it("envia taskType e dimensão e normaliza", async () => {
    const f = vi.fn(async () => json({ embeddings: [{ values: Array(768).fill(2) }] }));
    vi.stubGlobal("fetch", f);
    const [v] = await embedTexts(["oi"], "RETRIEVAL_QUERY");
    const body = JSON.parse((f.mock.calls[0] as any)[1].body);
    expect(body.requests[0]).toMatchObject({ taskType: "RETRIEVAL_QUERY", outputDimensionality: 768 });
    expect((f.mock.calls[0] as any)[1].headers["x-goog-api-key"]).toBe("test-key");
    expect(String((f.mock.calls[0] as any)[0])).not.toContain("test-key");   // chave só no header, nunca na URL
    expect(Math.hypot(...v)).toBeCloseTo(1);
  });
  it("rejeita resposta com dimensão errada", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ embeddings: [{ values: [1, 2, 3] }] })));
    await expect(embedTexts(["oi"], "RETRIEVAL_DOCUMENT")).rejects.toBeInstanceOf(GeminiError);
  });
});

describe("geração e erros", () => {
  it("monta sistema, histórico, JSON e Google Search", async () => {
    const f = vi.fn(async () => json({ candidates: [{ content: { parts: [{ text: "{\"ok\":true}" }] }, groundingMetadata: { groundingChunks: [{ web: { uri: "https://a.com/x", title: "A" } }, { web: { uri: "javascript:alert(1)", title: "ruim" } }] } }] }));
    vi.stubGlobal("fetch", f);
    const r = await generate({ system: "SYS", turns: [{ role: "user", text: "p" }], json: true, googleSearch: true });
    const body = JSON.parse((f.mock.calls[0] as any)[1].body);
    expect(body.systemInstruction.parts[0].text).toBe("SYS");
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(body.tools).toEqual([{ google_search: {} }]);
    expect(r.groundingSources).toEqual([{ uri: "https://a.com/x", title: "A" }]);   // esquema perigoso descartado
    const j = await generateJson<{ ok: boolean }>({ system: "s", turns: [{ role: "user", text: "p" }] });
    expect(j.data.ok).toBe(true);
  });
  it("classifica 429 sem retry longo e 401 como auth", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: { details: [{ retryDelay: "40s" }] } }, 429)));
    await expect(generate({ system: "s", turns: [{ role: "user", text: "p" }] })).rejects.toMatchObject({ kind: "rate_limit", retryAfterMs: 40000 });
    vi.stubGlobal("fetch", vi.fn(async () => json({}, 403)));
    await expect(generate({ system: "s", turns: [{ role: "user", text: "p" }] })).rejects.toMatchObject({ kind: "auth" });
  });
  it("tenta de novo em 503 e depois funciona", async () => {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async () => (++n < 2 ? json({}, 503) : json({ candidates: [{ content: { parts: [{ text: "ok" }] } }] }))));
    expect((await generate({ system: "s", turns: [{ role: "user", text: "p" }] })).text).toBe("ok");
    expect(n).toBe(2);
  });
  it("resposta bloqueada vira erro 'blocked'", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ promptFeedback: { blockReason: "SAFETY" } })));
    await expect(generate({ system: "s", turns: [{ role: "user", text: "p" }] })).rejects.toMatchObject({ kind: "blocked" });
  });
});

describe("streaming SSE", () => {
  it("junta pedaços mesmo quando o fluxo corta uma linha no meio", async () => {
    const l1 = JSON.stringify({ candidates: [{ content: { parts: [{ text: "Olá, " }] } }] });
    const l2 = JSON.stringify({ candidates: [{ content: { parts: [{ text: "mundo" }] }, finishReason: "STOP", groundingMetadata: { groundingChunks: [{ web: { uri: "https://x.org", title: "X" } }] } }] });
    vi.stubGlobal("fetch", vi.fn(async () => sse([l1, l2], 40)));
    let text = ""; let end: any = null;
    for await (const ev of streamGenerate({ system: "s", turns: [{ role: "user", text: "p" }] })) {
      if (ev.type === "delta") text += ev.text; else end = ev;
    }
    expect(text).toBe("Olá, mundo");
    expect(end.groundingSources).toEqual([{ uri: "https://x.org", title: "X" }]);
    expect(end.finishReason).toBe("STOP");
  });
  it("fluxo vazio é erro, não resposta em branco", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => sse([JSON.stringify({ candidates: [{ finishReason: "SAFETY" }] })])));
    const run = async () => { for await (const _ of streamGenerate({ system: "s", turns: [{ role: "user", text: "p" }] })) { /* consome */ } };
    await expect(run()).rejects.toMatchObject({ kind: "blocked" });
  });
});
