const GROUP = /\[(\d{1,3}(?:\s*[,;]\s*\d{1,3})*)\]/g;

/** Números citados ([1], [2, 3]) que existem de fato, na ordem em que aparecem. */
export function extractCitations(text: string, max: number): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const m of text.matchAll(GROUP)) {
    for (const n of m[1].split(/[,;]/).map((x) => Number(x.trim()))) {
      if (n >= 1 && n <= max && !seen.has(n)) { seen.add(n); out.push(n); }
    }
  }
  return out;
}

/** Remove marcadores que apontam para fontes inexistentes, preservando os válidos. */
export function stripInvalidCitations(text: string, max: number): string {
  // o marcador não pode colar numa palavra: `lista[0]` é código, não citação
  return text.replace(/(\s?)(?<![\p{L}\p{N}_])\[(\d{1,3}(?:\s*[,;]\s*\d{1,3})*)\]/gu, (_all, lead: string, inner: string) => {
    const valid = inner.split(/[,;]/).map((x) => Number(x.trim())).filter((n) => n >= 1 && n <= max);
    return valid.length ? `${lead}[${valid.join(", ")}]` : "";
  });
}
