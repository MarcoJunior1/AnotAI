/** Configuração da IA. Tudo aqui roda só no servidor; a chave nunca vai para o navegador. */
export const AI_CONFIG = {
  /** Modelo de texto. Troque por GEMINI_MODEL se o Google renomear/aposentar o padrão. */
  chatModel: process.env.GEMINI_MODEL || "gemini-2.5-flash",
  embeddingModel: process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001",
  embeddingDims: 768,
  /** Trechos por requisição de embedding e orçamento de tokens/minuto (free tier: 30 mil). */
  embedBatch: Number(process.env.AI_EMBED_BATCH) || 32,
  embedTokensPerMinute: Number(process.env.AI_EMBED_TPM) || 30_000,
  /** Similaridade mínima (cosseno) para um trecho contar como relevante sem casar por palavra-chave. */
  minSimilarity: Number(process.env.AI_MIN_SIMILARITY) || 0.5,
  chunkChars: 1000,
  chunkOverlap: 150,
  maxContextChars: 24_000,
  maxHistoryMessages: 6,
  maxMessageChars: 4000,
} as const;

export function geminiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  return key ? key : null;
}

export const NOT_CONFIGURED_MESSAGE =
  "A IA ainda não está configurada neste ambiente. Defina GEMINI_API_KEY nas variáveis de ambiente (Vercel → Settings → Environment Variables).";
