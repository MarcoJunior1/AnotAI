import { addDays, localDate, zonedParts } from "@/lib/time";
import type { Occurrence } from "@/lib/data/productivity-types";

export interface DaySegment { occ: Occurrence; startMin: number; endMin: number }
export interface Placed extends DaySegment { col: number; cols: number }

const MIN_VISIBLE = 30; // eventos curtos (ou prazos sem duração) ainda precisam de altura legível

/** Trecho de uma ocorrência dentro de um dia civil, em minutos do relógio de parede (0–1440). */
export function segmentFor(occ: Occurrence, date: string, tz: string): DaySegment | null {
  const sDate = localDate(occ.occurrence_start, tz);
  const endsAtMidnight = (() => { const p = zonedParts(occ.occurrence_end, tz); return p.hour === 0 && p.minute === 0 && occ.occurrence_end > occ.occurrence_start; })();
  const eDate = endsAtMidnight ? addDays(localDate(occ.occurrence_end, tz), -1) : localDate(occ.occurrence_end, tz);
  if (date < sDate || date > eDate) return null;
  const sp = zonedParts(occ.occurrence_start, tz);
  const ep = zonedParts(occ.occurrence_end, tz);
  const startMin = date === sDate ? sp.hour * 60 + sp.minute : 0;
  const endMin = date === eDate && !endsAtMidnight ? ep.hour * 60 + ep.minute : 1440;
  return { occ, startMin, endMin: Math.min(1440, Math.max(endMin, startMin + MIN_VISIBLE)) };
}

export function segmentsForDay(occs: Occurrence[], date: string, tz: string): DaySegment[] {
  return occs.map((o) => segmentFor(o, date, tz)).filter((s): s is DaySegment => s !== null)
    .sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);
}

/** Ocorrências agrupadas por dia civil (uma ocorrência longa aparece em cada dia que toca). */
export function groupByDay(occs: Occurrence[], dates: string[], tz: string): Map<string, Occurrence[]> {
  const out = new Map<string, Occurrence[]>(dates.map((d) => [d, []]));
  for (const d of dates) {
    for (const o of occs) if (segmentFor(o, d, tz)) out.get(d)!.push(o);
  }
  return out;
}

/** Posiciona eventos sobrepostos lado a lado (colunas) dentro de cada grupo de sobreposição. */
export function layoutSegments(segs: DaySegment[]): Placed[] {
  const sorted = [...segs].sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);
  const placed: Placed[] = [];
  let cluster: Placed[] = [];
  let clusterEnd = -1;
  let colEnds: number[] = [];

  const flush = () => {
    for (const p of cluster) p.cols = colEnds.length;
    placed.push(...cluster);
    cluster = []; colEnds = []; clusterEnd = -1;
  };

  for (const s of sorted) {
    if (cluster.length && s.startMin >= clusterEnd) flush();
    let col = colEnds.findIndex((end) => end <= s.startMin);
    if (col === -1) { col = colEnds.length; colEnds.push(s.endMin); } else colEnds[col] = s.endMin;
    cluster.push({ ...s, col, cols: 1 });
    clusterEnd = Math.max(clusterEnd, s.endMin);
  }
  flush();
  return placed;
}

/** Duas janelas [aStart,aEnd) e [bStart,bEnd) se sobrepõem? (instantes ISO ou ms) */
export function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  const aPoint = aEnd <= aStart, bPoint = bEnd <= bStart;
  if (aPoint && bPoint) return aStart === bStart;
  if (aPoint) return aStart >= bStart && aStart < bEnd;
  if (bPoint) return bStart >= aStart && bStart < aEnd;
  return aStart < bEnd && bStart < aEnd;
}
