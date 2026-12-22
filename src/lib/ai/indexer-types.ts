/** Tipos compartilhados entre o servidor (indexer.ts) e o navegador, sem importar código de servidor. */
export type SourceState = "ready" | "pending" | "processing" | "failed" | "unsupported";
export interface SourceStatus {
  type: "document" | "material"; id: string; title: string; label: string;
  state: SourceState; error: string | null; chunkCount: number;
}
export interface IndexStatus { sources: SourceStatus[]; pending: number; failed: number; unsupported: number; ready: number }
export interface IndexStepResult {
  done: boolean; pending: number; nextDelayMs: number; rateLimited?: boolean;
  working?: { title: string; indexed: number; total: number }; message?: string;
}
