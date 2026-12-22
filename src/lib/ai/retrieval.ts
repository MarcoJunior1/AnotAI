import type { SupabaseClient } from "@supabase/supabase-js";
import { AI_CONFIG } from "./config";
import { fuseRankings } from "./fusion";
import { embedTexts, toVectorLiteral } from "./gemini";
import { sourceHref, type SourceRef } from "./types";

export interface RetrievedChunk {
  embedding_id: number;
  source_type: "document" | "material";
  source_id: string;
  source_title: string;
  page: number | null;
  heading: string | null;
  content: string;
  similarity: number | null;
  material_kind: string | null;
  mime_type: string | null;
}

interface VecRow extends RetrievedChunk { similarity: number }
interface KwRow extends Omit<RetrievedChunk, "similarity"> { rank: number }

/**
 * Recuperação híbrida (vetor + palavra-chave) restrita à disciplina. O isolamento é feito no banco
 * (ai_scope_sources) com a sessão da própria pessoa, então a RLS também vale aqui.
 */
export async function retrieve(supabase: SupabaseClient, o: {
  workspaceId: string; disciplineId: string; unitId?: string | null; query: string; limit?: number;
}): Promise<RetrievedChunk[]> {
  const limit = o.limit ?? 8;
  const [vec] = await embedTexts([o.query], "RETRIEVAL_QUERY");
  const common = { p_workspace: o.workspaceId, p_discipline: o.disciplineId, p_unit: o.unitId ?? null };
  const [v, k] = await Promise.all([
    supabase.rpc("ai_match_chunks", { ...common, p_embedding: toVectorLiteral(vec), p_limit: 14 }),
    supabase.rpc("ai_keyword_chunks", { ...common, p_query: o.query, p_limit: 8 }),
  ]);
  if (v.error) throw new Error("match_chunks");
  const vecRows = (v.data ?? []) as VecRow[];
  const kwRows = (k.error ? [] : (k.data ?? [])) as KwRow[];

  const sim = new Map(vecRows.map((r) => [r.embedding_id, r.similarity]));
  const fused = fuseRankings<{ embedding_id: number } & Record<string, any>>([vecRows as any, kwRows as any], 40);
  const kwIds = new Set(kwRows.map((r) => r.embedding_id));
  return fused
    .filter((h) => (sim.get(h.embedding_id) ?? 0) >= AI_CONFIG.minSimilarity || kwIds.has(h.embedding_id))
    .slice(0, limit)
    .map((h) => ({ ...(h as unknown as RetrievedChunk), similarity: sim.get(h.embedding_id) ?? null }));
}

export async function sampleChunks(supabase: SupabaseClient, o: { workspaceId: string; disciplineId: string; unitId?: string | null; limit?: number }): Promise<RetrievedChunk[]> {
  const { data, error } = await supabase.rpc("ai_sample_chunks", {
    p_workspace: o.workspaceId, p_discipline: o.disciplineId, p_unit: o.unitId ?? null, p_limit: o.limit ?? 24,
  });
  if (error) throw new Error("sample_chunks");
  return ((data ?? []) as RetrievedChunk[]).map((c) => ({ ...c, similarity: null }));
}

export function toSourceRefs(chunks: RetrievedChunk[]): SourceRef[] {
  return chunks.map((c, i) => ({
    n: i + 1, type: c.source_type, id: c.source_id, title: c.source_title ?? "Sem título", page: c.page, heading: c.heading,
    excerpt: c.content.replace(/\s+/g, " ").slice(0, 280), href: sourceHref(c.source_type, c.source_id, c.page), kind: c.material_kind,
  }));
}
