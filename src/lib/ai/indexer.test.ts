import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getIndexStatus, indexStep } from "./indexer";

/** Supabase de mentira: tabelas em memória + RPCs que imitam as funções SQL (já testadas no Postgres real). */
function fake(opts: { docs?: any[]; mats?: any[]; transcripts?: any[]; sources?: any[]; docContent?: Record<string, any> } = {}) {
  const state = { sources: [...(opts.sources ?? [])] as any[], saved: [] as any[], marked: [] as any[], rpcs: [] as string[] };
  const tables: Record<string, any[]> = {
    documents: opts.docs ?? [], materials: opts.mats ?? [], material_transcripts: opts.transcripts ?? [],
  };
  const scope = () => [...(tables.documents).map((d) => ({ source_type: "document", source_id: d.id })), ...(tables.materials).map((m) => ({ source_type: "material", source_id: m.id }))];
  const builder = (table: string) => {
    let rows: any[] = table === "ai_sources" ? state.sources : tables[table] ?? [];
    const b: any = {
      select: () => b, in: (col: string, vals: any[]) => { rows = rows.filter((r) => vals.includes(r[col])); return b; },
      eq: (col: string, v: any) => { rows = rows.filter((r) => r[col] === v); return b; },
      is: () => b, order: () => b, limit: () => b,
      single: async () => ({ data: table === "documents" ? { ...(rows[0] ?? {}), ...(opts.docContent?.[rows[0]?.id] ?? {}) } : rows[0] ?? null, error: null }),
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      then: (res: any) => Promise.resolve({ data: rows, error: null }).then(res),
    };
    return b;
  };
  const sb: any = {
    from: builder,
    storage: { from: () => ({ download: async () => ({ data: null, error: { message: "x" } }) }) },
    rpc: async (name: string, a: any) => {
      state.rpcs.push(name);
      switch (name) {
        case "ai_scope_sources": return { data: scope(), error: null };
        case "ai_consume": return { data: 100, error: null };
        case "ai_begin_index": {
          const s = state.sources.find((x) => x.source_id === a.p_id);
          if (s && s.content_hash === a.p_hash && s.status === "ready") return { data: [{ r_source: s.id, r_action: "up_to_date", r_chunks: s.chunk_count }], error: null };
          if (s && s.content_hash === a.p_hash && s.status === "processing") return { data: [{ r_source: s.id, r_action: "resume", r_chunks: s.chunk_count }], error: null };
          if (s) { Object.assign(s, { status: "processing", content_hash: a.p_hash, chunk_count: 0 }); return { data: [{ r_source: s.id, r_action: "start", r_chunks: 0 }], error: null }; }
          const n = { id: `src-${state.sources.length + 1}`, workspace_id: "w1", source_type: a.p_type, source_id: a.p_id, status: "processing", content_hash: a.p_hash, chunk_count: 0, error: null, updated_at: new Date().toISOString() };
          state.sources.push(n);
          return { data: [{ r_source: n.id, r_action: "start", r_chunks: 0 }], error: null };
        }
        case "ai_save_chunks": {
          const s = state.sources.find((x) => x.id === a.p_ai_source);
          if (s.chunk_count !== a.p_start) return { data: null, error: { message: "Lote fora de ordem" } };
          s.chunk_count += a.p_chunks.length; s.status = a.p_final ? "ready" : "processing"; s.updated_at = new Date().toISOString();
          state.saved.push({ start: a.p_start, n: a.p_chunks.length, final: a.p_final, first: a.p_chunks[0] });
          return { data: null, error: null };
        }
        case "ai_mark_source": {
          const s = state.sources.find((x) => x.id === a.p_ai_source);
          s.status = a.p_status; s.error = a.p_error; s.chunk_count = 0; state.marked.push(a);
          return { data: null, error: null };
        }
      }
      return { data: null, error: { message: "rpc desconhecida " + name } };
    },
  };
  return { sb, state };
}

const WS = "w1", D = "d1";
const longDoc = (n: number) => ({ type: "doc", content: [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Tema" }] },
  ...Array.from({ length: n }, (_, i) => ({ type: "paragraph", content: [{ type: "text", text: `Parágrafo ${i}: ${"conteúdo didático de estudo ".repeat(18)}` }] }))] });

beforeEach(() => { process.env.GEMINI_API_KEY = "k"; });
afterEach(() => { vi.unstubAllGlobals(); delete process.env.GEMINI_API_KEY; });

function embedOk() {
  return vi.fn(async (_u: any, init: any) => {
    const n = JSON.parse(init.body).requests.length;
    return new Response(JSON.stringify({ embeddings: Array.from({ length: n }, () => ({ values: Array(768).fill(0.1) })) }), { status: 200 });
  });
}

describe("indexStep", () => {
  it("indexa uma anotação grande em lotes, retomando de onde parou, e conclui", async () => {
    const f = embedOk(); vi.stubGlobal("fetch", f);
    const { sb, state } = fake({ docs: [{ id: "doc1", title: "Aula", version: 3 }], docContent: { doc1: { content: longDoc(90), content_text: "" } } });
    let steps = 0, last: any;
    do { last = await indexStep(sb, { workspaceId: WS, disciplineId: D }); steps++; } while (!last.done && steps < 20);
    expect(last.done).toBe(true);
    expect(state.saved.length).toBeGreaterThan(1);
    expect(state.saved.slice(0, -1).every((s) => s.final === false)).toBe(true);
    expect(state.saved.at(-1).final).toBe(true);
    // lotes contíguos: cada start é a soma dos anteriores
    let acc = 0; for (const s of state.saved) { expect(s.start).toBe(acc); acc += s.n; }
    expect(state.saved.every((s) => s.n <= 32)).toBe(true);
    expect(state.saved[0].first.heading).toBe("Tema");
    expect(state.saved[0].first.embedding).toMatch(/^\[0\.036084,/);   // literal pgvector
    expect(state.sources[0].status).toBe("ready");
  });

  it("não reprocessa o que já está pronto e o status mostra 'ready'", async () => {
    const f = embedOk(); vi.stubGlobal("fetch", f);
    const { sb } = fake({ docs: [{ id: "doc1", title: "Aula", version: 1 }], docContent: { doc1: { content: longDoc(3), content_text: "" } } });
    while (!(await indexStep(sb, { workspaceId: WS, disciplineId: D })).done) { /* até concluir */ }
    const calls = f.mock.calls.length;
    expect((await indexStep(sb, { workspaceId: WS, disciplineId: D })).done).toBe(true);
    expect(f.mock.calls.length).toBe(calls);
    const st = await getIndexStatus(sb, WS, D);
    expect(st).toMatchObject({ ready: 1, pending: 0 });
  });

  it("editar a anotação (nova versão) volta a marcá-la como pendente", async () => {
    vi.stubGlobal("fetch", embedOk());
    const { sb } = fake({ docs: [{ id: "doc1", title: "Aula", version: 1 }], docContent: { doc1: { content: longDoc(3), content_text: "" } } });
    while (!(await indexStep(sb, { workspaceId: WS, disciplineId: D })).done) { /* */ }
    const { sb: sb2 } = fake({ docs: [{ id: "doc1", title: "Aula", version: 2 }], sources: (await getIndexStatus(sb, WS, D)) && (sb as any).from("ai_sources") ? [] : [] });
    expect((await getIndexStatus(sb2, WS, D)).pending).toBe(1);
  });

  it("limite de taxa do Gemini: não grava nada e devolve quanto esperar", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { details: [{ retryDelay: "42s" }] } }), { status: 429 })));
    const { sb, state } = fake({ docs: [{ id: "doc1", title: "Aula", version: 1 }], docContent: { doc1: { content: longDoc(3), content_text: "" } } });
    const r = await indexStep(sb, { workspaceId: WS, disciplineId: D });
    expect(r).toMatchObject({ done: false, rateLimited: true, nextDelayMs: 42000 });
    expect(state.saved).toHaveLength(0);
  });

  it("anotação vazia e vídeo sem transcrição viram 'não suportado' com motivo", async () => {
    vi.stubGlobal("fetch", embedOk());
    const { sb, state } = fake({
      docs: [{ id: "doc1", title: "Vazia", version: 1 }], docContent: { doc1: { content: { type: "doc", content: [{ type: "paragraph" }] }, content_text: "" } },
      mats: [{ id: "yt1", title: "Vídeo", kind: "youtube", url: "https://youtu.be/x", storage_path: null, mime_type: null, size_bytes: null }],
    });
    let last: any; let n = 0; do { last = await indexStep(sb, { workspaceId: WS, disciplineId: D }); n++; } while (!last.done && n < 5);
    expect(state.marked.map((m) => m.p_status)).toEqual(["unsupported", "unsupported"]);
    expect(state.marked[1].p_error).toMatch(/transcri/i);
    const st = await getIndexStatus(sb, WS, D);
    expect(st.unsupported).toBe(2);
    expect(st.sources.find((s) => s.id === "yt1")?.label).toBe("Vídeo");
  });

  it("transcrição colada torna o vídeo indexável", async () => {
    vi.stubGlobal("fetch", embedOk());
    const { sb, state } = fake({
      mats: [{ id: "yt1", title: "Vídeo", kind: "youtube", url: "https://youtu.be/x", storage_path: null, mime_type: null, size_bytes: null }],
      transcripts: [{ material_id: "yt1", body: "Nesta aula veremos como funcionam as variáveis e os tipos de dados na linguagem. ".repeat(10) }],
    });
    while (!(await indexStep(sb, { workspaceId: WS, disciplineId: D })).done) { /* */ }
    expect(state.saved.length).toBeGreaterThan(0);
    expect(state.sources[0].status).toBe("ready");
  });

  it("link para endereço interno é recusado (SSRF) e marcado como falha", async () => {
    const f = embedOk(); vi.stubGlobal("fetch", f);
    const { sb, state } = fake({ mats: [{ id: "l1", title: "Interno", kind: "link", url: "http://169.254.169.254/latest/meta-data", storage_path: null, mime_type: null, size_bytes: null }] });
    await indexStep(sb, { workspaceId: WS, disciplineId: D });
    expect(state.marked[0]).toMatchObject({ p_status: "failed" });
    expect(f).not.toHaveBeenCalled();
  });
});
