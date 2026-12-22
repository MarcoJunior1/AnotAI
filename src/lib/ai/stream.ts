import type { ExternalSource, SourceRef } from "./types";

/** Eventos NDJSON enviados por /api/ai/chat (uma linha JSON por evento). */
export type ChatEvent =
  | { t: "meta"; conversationId: string; pending: number; retrieved: number }
  | { t: "delta"; text: string }
  | { t: "done"; messageId: number; content: string; sources: SourceRef[]; externalSources: ExternalSource[] }
  | { t: "error"; message: string };
