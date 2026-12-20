import { describe, expect, it } from "vitest";
import { elapsedMs, extend, finish, formatClock, isComplete, parseStored, pause, remainingMs, resume, start } from "./timer";

const T0 = 1_800_000_000_000;
const min = (n: number) => n * 60000;

describe("temporizador", () => {
  it("conta o tempo a partir de timestamps", () => {
    const s = start({ mode: "timer", plannedMinutes: 25 }, T0);
    expect(elapsedMs(s, T0 + min(10))).toBe(min(10));
    expect(remainingMs(s, T0 + min(10))).toBe(min(15));
  });
  it("pausa não conta e retomar continua de onde parou", () => {
    let s = start({ mode: "timer", plannedMinutes: 25 }, T0);
    s = pause(s, T0 + min(5));
    expect(elapsedMs(s, T0 + min(60))).toBe(min(5));      // 55 min parado não contam
    s = resume(s, T0 + min(60));
    expect(elapsedMs(s, T0 + min(63))).toBe(min(8));
  });
  it("não passa do planejado e avisa que terminou", () => {
    const s = start({ mode: "timer", plannedMinutes: 25 }, T0);
    expect(isComplete(s, T0 + min(24))).toBe(false);
    expect(isComplete(s, T0 + min(40))).toBe(true);
    expect(elapsedMs(s, T0 + min(40))).toBe(min(25));
    expect(remainingMs(s, T0 + min(40))).toBe(0);
  });
  it("estender soma tempo ao planejado", () => {
    const s = extend(start({ mode: "timer", plannedMinutes: 25 }, T0), 5);
    expect(remainingMs(s, T0 + min(25))).toBe(min(5));
  });
  it("pausar duas vezes ou retomar sem pausar não muda nada", () => {
    const s = start({ mode: "stopwatch" }, T0);
    expect(resume(s, T0 + 1000)).toBe(s);
    const p = pause(s, T0 + 1000);
    expect(pause(p, T0 + 9000)).toBe(p);
  });
});

describe("cronômetro e gravação", () => {
  it("cronômetro não tem limite", () => {
    const s = start({ mode: "stopwatch" }, T0);
    expect(remainingMs(s, T0 + min(500))).toBeNull();
    expect(elapsedMs(s, T0 + min(500))).toBe(min(500));
  });
  it("finish registra só o tempo focado, com início/fim reais", () => {
    let s = start({ mode: "timer", plannedMinutes: 30, goal: "  Capítulo 3 " }, T0);
    s = pause(s, T0 + min(10));
    s = resume(s, T0 + min(20));
    const rec = finish(s, T0 + min(25))!;
    expect(rec.durationSeconds).toBe(15 * 60);
    expect(rec.startedAt.getTime()).toBe(T0);
    expect(rec.endedAt.getTime()).toBe(T0 + min(25));
    expect(rec.plannedSeconds).toBe(1800);
    expect(s.goal).toBe("Capítulo 3");
  });
  it("a duração gravada nunca excede o tempo decorrido (regra do banco)", () => {
    const s = start({ mode: "stopwatch" }, T0);
    const rec = finish(s, T0 + 90_500)!;
    expect(rec.durationSeconds).toBeLessThanOrEqual((rec.endedAt.getTime() - rec.startedAt.getTime()) / 1000 + 2);
  });
  it("sem sessão não há o que gravar", () => {
    expect(finish({ ...start({ mode: "stopwatch" }, T0), status: "idle", startedAt: null }, T0)).toBeNull();
  });
  it("formata o relógio", () => {
    expect(formatClock(0)).toBe("00:00");
    expect(formatClock(min(25))).toBe("25:00");
    expect(formatClock(3600000 + 61000)).toBe("1:01:01");
    expect(formatClock(-5)).toBe("00:00");
  });
});

describe("recuperação após recarregar a página", () => {
  it("restaura sessão em andamento e continua contando", () => {
    const s = start({ mode: "timer", plannedMinutes: 25, goal: "x" }, T0);
    const back = parseStored(JSON.stringify(s))!;
    expect(elapsedMs(back, T0 + min(7))).toBe(min(7));
  });
  it("descarta dados corrompidos ou ociosos", () => {
    expect(parseStored(null)).toBeNull();
    expect(parseStored("{")).toBeNull();
    expect(parseStored(JSON.stringify({ status: "idle" }))).toBeNull();
    expect(parseStored(JSON.stringify({ status: "running", mode: "timer", accumulatedMs: 0, startedAt: T0 }))).toBeNull();
    expect(parseStored(JSON.stringify({ status: "paused", mode: "foo", accumulatedMs: 0, startedAt: T0 }))).toBeNull();
  });
});
