import { describe, expect, it } from "vitest";
import type { Occurrence } from "@/lib/data/productivity-types";
import { groupByDay, layoutSegments, overlaps, segmentFor, segmentsForDay } from "./layout";

const TZ = "America/Sao_Paulo";
function occ(id: string, startLocal: string, endLocal: string): Occurrence {
  // horários locais de Brasília (UTC−3) informados como "AAAA-MM-DDTHH:mm"
  const toUtc = (s: string) => new Date(new Date(`${s}:00Z`).getTime() + 3 * 3600000).toISOString();
  return {
    event_id: id, title: id, type: "study_call", status: "scheduled", meeting_url: null, course_id: null, discipline_id: null,
    unit_id: null, occurrence_start: toUtc(startLocal), occurrence_end: toUtc(endLocal), original_date: startLocal.slice(0, 10),
    is_recurring: false, occurrence_cancelled: false, participant_ids: [],
  };
}

describe("segmentos de um dia", () => {
  it("usa o relógio de parede do fuso", () => {
    const s = segmentFor(occ("a", "2027-01-20T19:00", "2027-01-20T20:30"), "2027-01-20", TZ)!;
    expect([s.startMin, s.endMin]).toEqual([19 * 60, 20 * 60 + 30]);
  });
  it("evento curto ganha altura mínima", () => {
    const s = segmentFor(occ("a", "2027-01-20T10:00", "2027-01-20T10:00"), "2027-01-20", TZ)!;
    expect(s.endMin - s.startMin).toBe(30);
  });
  it("evento que atravessa a meia-noite é cortado em cada dia", () => {
    const o = occ("n", "2027-01-20T23:00", "2027-01-21T01:00");
    expect(segmentFor(o, "2027-01-20", TZ)).toMatchObject({ startMin: 23 * 60, endMin: 1440 });
    expect(segmentFor(o, "2027-01-21", TZ)).toMatchObject({ startMin: 0, endMin: 60 });
    expect(segmentFor(o, "2027-01-22", TZ)).toBeNull();
  });
  it("evento que termina à meia-noite não invade o dia seguinte", () => {
    const o = occ("m", "2027-01-20T22:00", "2027-01-21T00:00");
    expect(segmentFor(o, "2027-01-21", TZ)).toBeNull();
    expect(segmentFor(o, "2027-01-20", TZ)!.endMin).toBe(1440);
  });
  it("agrupa por dia", () => {
    const g = groupByDay([occ("a", "2027-01-20T09:00", "2027-01-20T10:00"), occ("b", "2027-01-21T09:00", "2027-01-21T10:00")],
      ["2027-01-20", "2027-01-21", "2027-01-22"], TZ);
    expect(g.get("2027-01-20")!.map((o) => o.event_id)).toEqual(["a"]);
    expect(g.get("2027-01-22")).toEqual([]);
  });
});

describe("eventos lado a lado", () => {
  const segs = (list: [string, string, string][]) => segmentsForDay(list.map(([i, s, e]) => occ(i, s, e)), "2027-01-20", TZ);
  const at = (p: ReturnType<typeof layoutSegments>, id: string) => p.find((x) => x.occ.event_id === id)!;

  it("eventos separados ocupam a largura toda", () => {
    const p = layoutSegments(segs([["a", "2027-01-20T08:00", "2027-01-20T09:00"], ["b", "2027-01-20T10:00", "2027-01-20T11:00"]]));
    expect(p.every((x) => x.cols === 1 && x.col === 0)).toBe(true);
  });
  it("dois eventos sobrepostos dividem a largura", () => {
    const p = layoutSegments(segs([["a", "2027-01-20T08:00", "2027-01-20T10:00"], ["b", "2027-01-20T09:00", "2027-01-20T11:00"]]));
    expect(at(p, "a")).toMatchObject({ col: 0, cols: 2 });
    expect(at(p, "b")).toMatchObject({ col: 1, cols: 2 });
  });
  it("reaproveita a coluna livre dentro do mesmo grupo", () => {
    const p = layoutSegments(segs([
      ["a", "2027-01-20T08:00", "2027-01-20T12:00"], ["b", "2027-01-20T08:30", "2027-01-20T09:30"], ["c", "2027-01-20T10:00", "2027-01-20T11:00"],
    ]));
    expect(at(p, "c").col).toBe(1);
    expect(p.every((x) => x.cols === 2)).toBe(true);
  });
  it("um grupo não afeta a largura do seguinte", () => {
    const p = layoutSegments(segs([
      ["a", "2027-01-20T08:00", "2027-01-20T09:00"], ["b", "2027-01-20T08:00", "2027-01-20T09:00"], ["c", "2027-01-20T14:00", "2027-01-20T15:00"],
    ]));
    expect(at(p, "c")).toMatchObject({ col: 0, cols: 1 });
  });
});

describe("sobreposição de horários (conflitos)", () => {
  it("janelas que apenas se tocam não conflitam", () => expect(overlaps(0, 10, 10, 20)).toBe(false));
  it("janelas que se cruzam conflitam", () => expect(overlaps(0, 10, 5, 20)).toBe(true));
  it("prazo (instante) dentro de outra janela conflita", () => {
    expect(overlaps(5, 5, 0, 10)).toBe(true);
    expect(overlaps(10, 10, 0, 10)).toBe(false);
  });
});
