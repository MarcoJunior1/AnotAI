export interface Hit { embedding_id: number }

/** Reciprocal Rank Fusion: combina a ordem da busca vetorial e da busca por palavra-chave. */
export function fuseRankings<T extends Hit>(lists: T[][], limit: number, k = 60): (T & { score: number })[] {
  const score = new Map<number, number>();
  const item = new Map<number, T>();
  for (const list of lists) {
    list.forEach((h, rank) => {
      score.set(h.embedding_id, (score.get(h.embedding_id) ?? 0) + 1 / (k + rank + 1));
      if (!item.has(h.embedding_id)) item.set(h.embedding_id, h);
    });
  }
  return [...item.values()]
    .map((h) => ({ ...h, score: score.get(h.embedding_id)! }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
