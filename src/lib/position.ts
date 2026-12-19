/** Posição de um item solto entre dois vizinhos (ordenação fracionária). */
export function positionBetween(prev: number | undefined, next: number | undefined): number {
  if (prev === undefined && next === undefined) return 1024;
  if (prev === undefined) return next! - 1024;
  if (next === undefined) return prev + 1024;
  return (prev + next) / 2;
}

/** Se a distância entre vizinhos ficou pequena demais, vale renumerar a lista inteira. */
export function needsRebalance(a: number | undefined, b: number | undefined): boolean {
  return a !== undefined && b !== undefined && Math.abs(b - a) < 1e-6;
}

/** Move o item de `from` para `to` e devolve a nova ordem. */
export function arrayMove<T>(list: T[], from: number, to: number): T[] {
  const copy = list.slice();
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item);
  return copy;
}

/**
 * Dado o array já na nova ordem, devolve quais posições precisam ser gravadas:
 * só o item movido (caso comum) ou a lista toda renumerada (quando o espaço entre vizinhos acabou).
 */
export function computeReorder(
  ordered: { id: string; position: number }[], movedId: string,
): { id: string; position: number }[] {
  const i = ordered.findIndex((x) => x.id === movedId);
  const prev = ordered[i - 1]?.position;
  const next = ordered[i + 1]?.position;
  const inverted = prev !== undefined && next !== undefined && prev >= next;
  if (needsRebalance(prev, next) || inverted) {
    return ordered.map((x, idx) => ({ id: x.id, position: (idx + 1) * 1024 }));
  }
  return [{ id: movedId, position: positionBetween(prev, next) }];
}
