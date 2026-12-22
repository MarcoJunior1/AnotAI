import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { chunkSections, estimateTokens, type TextChunk } from "./chunking";
import { AI_CONFIG } from "./config";
import { documentSections, extractFile, htmlToSections, type Extracted } from "./extract";
import { embedTexts, GeminiError, toVectorLiteral } from "./gemini";
import { logAi } from "./log";
import { safeFetchText, UnsafeUrlError } from "./safe-fetch";
import { consume } from "./auth";

import type { IndexStatus, IndexStepResult, SourceState, SourceStatus } from "./indexer-types";
export type { IndexStatus, IndexStepResult, SourceState, SourceStatus };

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

interface DocRow { id: string; title: string; version: number }
interface MatRow { id: string; title: string; kind: "file" | "link" | "youtube"; url: string | null; storage_path: string | null; mime_type: string | null; size_bytes: number | null }
interface AiSourceRow { id: string; source_type: string; source_id: string; status: string; content_hash: string | null; chunk_count: number; error: string | null; updated_at: string }

interface Scope { docs: DocRow[]; mats: MatRow[]; transcripts: Map<string, string>; rows: Map<string, AiSourceRow> }

const MIME_LABEL: Record<string, string> = {
  "application/pdf": "PDF", "text/plain": "Texto", "text/markdown": "Texto", "text/csv": "Planilha CSV",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "Word",
};
const labelOf = (m: MatRow) => m.kind === "youtube" ? "Vídeo" : m.kind === "link" ? "Link" : (MIME_LABEL[m.mime_type ?? ""] ?? (m.mime_type?.startsWith("image/") ? "Imagem" : "Arquivo"));

async function loadScope(supabase: SupabaseClient, ws: string, disciplineId: string, unitId: string | null): Promise<Scope> {
  const { data: scope, error } = await supabase.rpc("ai_scope_sources", { p_workspace: ws, p_discipline: disciplineId, p_unit: unitId });
  if (error) throw new Error("scope");
  const rows = (scope ?? []) as { source_type: string; source_id: string }[];
  const docIds = rows.filter((r) => r.source_type === "document").map((r) => r.source_id);
  const matIds = rows.filter((r) => r.source_type === "material").map((r) => r.source_id);
  const [docs, mats, trs, srcs] = await Promise.all([
    docIds.length ? supabase.from("documents").select("id, title, version").in("id", docIds) : { data: [] },
    matIds.length ? supabase.from("materials").select("id, title, kind, url, storage_path, mime_type, size_bytes").in("id", matIds) : { data: [] },
    matIds.length ? supabase.from("material_transcripts").select("material_id, body").in("material_id", matIds) : { data: [] },
    supabase.from("ai_sources").select("id, source_type, source_id, status, content_hash, chunk_count, error, updated_at").eq("workspace_id", ws),
  ]);
  return {
    docs: (docs.data ?? []) as DocRow[],
    mats: (mats.data ?? []) as MatRow[],
    transcripts: new Map(((trs.data ?? []) as { material_id: string; body: string }[]).map((t) => [t.material_id, t.body])),
    rows: new Map(((srcs.data ?? []) as AiSourceRow[]).map((r) => [`${r.source_type}:${r.source_id}`, r])),
  };
}

/** Impressão digital barata (sem baixar o conteúdo) para saber se o índice está desatualizado. */
function fingerprintDoc(d: DocRow) { return sha(`doc|${d.version}|${d.title}`); }
function fingerprintMat(m: MatRow, transcript: string | undefined) {
  if (m.kind === "youtube") return sha(`yt|${transcript ?? ""}`);
  if (m.kind === "link") return sha(`link|${m.url}`);
  return sha(`file|${m.storage_path}|${m.size_bytes}|${m.mime_type}`);
}

function stateOf(row: AiSourceRow | undefined, hash: string): { state: SourceState; row?: AiSourceRow } {
  if (!row || row.content_hash !== hash) return { state: "pending", row };
  if (row.status === "ready") return { state: "ready", row };
  if (row.status === "processing") return { state: Date.now() - Date.parse(row.updated_at) < 120_000 ? "processing" : "pending", row };
  return { state: row.status as SourceState, row };
}

interface Item { type: "document" | "material"; id: string; title: string; label: string; hash: string; state: SourceState; row?: AiSourceRow; mat?: MatRow }

function buildItems(s: Scope): Item[] {
  const items: Item[] = [];
  for (const d of s.docs) {
    const hash = fingerprintDoc(d);
    items.push({ type: "document", id: d.id, title: d.title, label: "Anotação", hash, ...stateOf(s.rows.get(`document:${d.id}`), hash) });
  }
  for (const m of s.mats) {
    const hash = fingerprintMat(m, s.transcripts.get(m.id));
    items.push({ type: "material", id: m.id, title: m.title, label: labelOf(m), hash, mat: m, ...stateOf(s.rows.get(`material:${m.id}`), hash) });
  }
  return items;
}

export async function getIndexStatus(supabase: SupabaseClient, ws: string, disciplineId: string, unitId: string | null = null): Promise<IndexStatus> {
  const items = buildItems(await loadScope(supabase, ws, disciplineId, unitId));
  const sources: SourceStatus[] = items.map((i) => ({
    type: i.type, id: i.id, title: i.title, label: i.label, state: i.state,
    error: i.row?.content_hash === i.hash ? i.row?.error ?? null : null, chunkCount: i.row?.content_hash === i.hash ? i.row?.chunk_count ?? 0 : 0,
  }));
  const count = (s: SourceState) => sources.filter((x) => x.state === s).length;
  return { sources, pending: count("pending") + count("processing"), failed: count("failed"), unsupported: count("unsupported"), ready: count("ready") };
}

// ---------------------------------------------------------------------------
async function extractItem(supabase: SupabaseClient, item: Item, scope: Scope): Promise<Extracted> {
  if (item.type === "document") {
    const { data } = await supabase.from("documents").select("content, content_text").eq("id", item.id).single();
    const sections = documentSections(data?.content, data?.content_text ?? "");
    return sections.length ? { sections } : { unsupported: "A anotação está vazia." };
  }
  const m = item.mat!;
  if (m.kind === "youtube") {
    const body = scope.transcripts.get(m.id);
    return body?.trim() ? { sections: [{ heading: null, text: body }] } : { unsupported: "Sem transcrição. Cole a transcrição do vídeo para a IA poder estudá-lo." };
  }
  if (m.kind === "link") {
    const page = await safeFetchText(m.url!);
    if (/html|xhtml/i.test(page.contentType)) {
      const { sections } = htmlToSections(page.body);
      return sections.length ? { sections } : { unsupported: "Não encontrei texto legível nesta página." };
    }
    return page.body.trim().length > 20 ? { sections: [{ heading: null, text: page.body }] } : { unsupported: "Página sem texto." };
  }
  const { data, error } = await supabase.storage.from("materials").download(m.storage_path!);
  if (error || !data) throw new Error("Não foi possível baixar o arquivo do armazenamento.");
  return extractFile(new Uint8Array(await data.arrayBuffer()), m.mime_type);
}

const MESSAGE_LIMIT = 300;
const short = (e: unknown) => (e instanceof Error ? e.message : "Erro desconhecido").slice(0, MESSAGE_LIMIT);

/**
 * Indexa UM lote (até embedBatch trechos) da próxima fonte pendente e devolve o progresso.
 * O navegador repete a chamada até `done`. Isso respeita os limites de tempo da Vercel e os
 * limites por minuto do plano gratuito do Gemini, e retoma de onde parou se algo falhar.
 */
export async function indexStep(supabase: SupabaseClient, o: { workspaceId: string; disciplineId: string; unitId?: string | null; force?: boolean }): Promise<IndexStepResult> {
  const scope = await loadScope(supabase, o.workspaceId, o.disciplineId, o.unitId ?? null);
  const items = buildItems(scope);
  const todo = items.filter((i) => i.state === "pending" || i.state === "processing" || (o.force && (i.state === "failed" || i.state === "unsupported")));
  if (todo.length === 0) return { done: true, pending: 0, nextDelayMs: 0 };

  const item = todo[0];
  const begin = await supabase.rpc("ai_begin_index", { p_type: item.type, p_id: item.id, p_hash: item.hash, p_force: !!o.force && item.state !== "pending" && item.state !== "processing" });
  if (begin.error || !begin.data?.[0]) throw new Error("begin_index");
  const { r_source: sourceId, r_action: action, r_chunks: have } = begin.data[0] as { r_source: string; r_action: string; r_chunks: number };
  if (action === "up_to_date") return { done: todo.length <= 1, pending: Math.max(todo.length - 1, 0), nextDelayMs: 0 };

  const mark = (status: "failed" | "unsupported", msg: string) => supabase.rpc("ai_mark_source", { p_ai_source: sourceId, p_status: status, p_error: msg });
  let chunks: TextChunk[];
  try {
    const ex = await extractItem(supabase, item, scope);
    if ("unsupported" in ex) {
      await mark("unsupported", ex.unsupported);
      return { done: todo.length <= 1, pending: todo.length - 1, nextDelayMs: 0, message: `“${item.title}”: ${ex.unsupported}` };
    }
    chunks = chunkSections(ex.sections, { maxChars: AI_CONFIG.chunkChars, overlap: AI_CONFIG.chunkOverlap });
    if (chunks.length === 0) {
      await mark("unsupported", "Não encontrei texto para indexar.");
      return { done: todo.length <= 1, pending: todo.length - 1, nextDelayMs: 0 };
    }
  } catch (e) {
    logAi("index.extract_failed", { type: item.type, error: short(e) });
    await mark("failed", e instanceof UnsafeUrlError ? e.message : "Não consegui ler esta fonte. " + short(e));
    return { done: todo.length <= 1, pending: todo.length - 1, nextDelayMs: 0 };
  }

  const start = action === "resume" ? have : 0;
  const batch = chunks.slice(start, start + AI_CONFIG.embedBatch);
  if (batch.length === 0) {
    // índice já tinha todos os trechos; só falta concluir
    await supabase.rpc("ai_save_chunks", { p_ai_source: sourceId, p_start: start, p_chunks: [], p_final: true });
    return { done: todo.length <= 1, pending: todo.length - 1, nextDelayMs: 0 };
  }

  await consume(supabase, o.workspaceId, "embed_chunks", batch.length);
  const texts = batch.map((c) => `${item.title}${c.heading ? ` — ${c.heading}` : ""}\n\n${c.content}`);
  let vectors: number[][];
  try {
    vectors = await embedTexts(texts, "RETRIEVAL_DOCUMENT");
  } catch (e) {
    if (e instanceof GeminiError && (e.kind === "rate_limit" || e.kind === "unavailable")) {
      return { done: false, pending: todo.length, nextDelayMs: e.retryAfterMs ?? 20_000, rateLimited: true, working: { title: item.title, indexed: start, total: chunks.length } };
    }
    throw e;
  }
  const final = start + batch.length >= chunks.length;
  const save = await supabase.rpc("ai_save_chunks", {
    p_ai_source: sourceId, p_start: start, p_final: final,
    p_chunks: batch.map((c, i) => ({ page: c.page, heading: c.heading, content: c.content, embedding: toVectorLiteral(vectors[i]) })),
  });
  if (save.error) throw new Error("save_chunks");
  logAi("index.batch", { type: item.type, chunks: batch.length, total: chunks.length, final });

  const tokens = texts.reduce((n, t) => n + estimateTokens(t.length), 0);
  const nextDelayMs = Math.ceil((tokens / AI_CONFIG.embedTokensPerMinute) * 60_000);
  const remaining = final ? todo.length - 1 : todo.length;
  return { done: remaining === 0, pending: remaining, nextDelayMs, working: { title: item.title, indexed: start + batch.length, total: chunks.length } };
}
