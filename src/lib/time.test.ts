import { describe, expect, it } from "vitest";
import {
  addDays, addMonths, diffDays, formatDuration, localDate, localTime, monthGrid, startOfDayUtc, startOfWeek, todayIn,
  weekdayOf, zonedToUtc, isValidTimeZone,
} from "./time";

describe("fusos horários", () => {
  it("converte horário de Brasília (UTC−3) para UTC", () => {
    expect(zonedToUtc("2027-01-20", "19:00", "America/Sao_Paulo").toISOString()).toBe("2027-01-20T22:00:00.000Z");
    expect(zonedToUtc("2027-01-20", "23:30", "America/Sao_Paulo").toISOString()).toBe("2027-01-21T02:30:00.000Z");
  });

  it("respeita o horário de verão de Nova York", () => {
    expect(zonedToUtc("2027-03-10", "09:00", "America/New_York").toISOString()).toBe("2027-03-10T14:00:00.000Z"); // EST
    expect(zonedToUtc("2027-03-17", "09:00", "America/New_York").toISOString()).toBe("2027-03-17T13:00:00.000Z"); // EDT
  });

  it("faz o caminho de volta (UTC → data e hora locais)", () => {
    const d = new Date("2027-01-21T02:30:00Z");
    expect(localDate(d, "America/Sao_Paulo")).toBe("2027-01-20");
    expect(localTime(d, "America/Sao_Paulo")).toBe("23:30");
    expect(localDate(d, "UTC")).toBe("2027-01-21");
  });

  it("meia-noite local não vira 24:00", () => {
    expect(localTime(new Date("2027-01-20T03:00:00Z"), "America/Sao_Paulo")).toBe("00:00");
  });

  it("'hoje' depende do fuso", () => {
    const now = new Date("2027-01-20T01:30:00Z"); // 22:30 de 19/01 em Brasília
    expect(todayIn("America/Sao_Paulo", now)).toBe("2027-01-19");
    expect(todayIn("Asia/Tokyo", now)).toBe("2027-01-20");
  });

  it("início do dia em UTC", () => {
    expect(startOfDayUtc("2027-01-20", "America/Sao_Paulo").toISOString()).toBe("2027-01-20T03:00:00.000Z");
  });

  it("valida fusos", () => {
    expect(isValidTimeZone("America/Sao_Paulo")).toBe(true);
    expect(isValidTimeZone("Marte/Olympus")).toBe(false);
  });
});

describe("datas civis", () => {
  it("soma dias atravessando mês e ano", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
    expect(diffDays("2027-03-01", "2027-02-01")).toBe(28);
  });

  it("soma meses", () => {
    expect(addMonths("2026-12-15", 1)).toBe("2027-01-01");
    expect(addMonths("2027-01-31", -1)).toBe("2026-12-01");
  });

  it("dia da semana e início da semana (domingo)", () => {
    expect(weekdayOf("2027-01-20")).toBe(3); // quarta
    expect(startOfWeek("2027-01-20")).toBe("2027-01-17");
    expect(startOfWeek("2027-01-17")).toBe("2027-01-17");
  });

  it("grade do mês tem 42 dias e começa no domingo anterior ao dia 1", () => {
    const g = monthGrid("2027-01-15");
    expect(g).toHaveLength(42);
    expect(g[0]).toBe("2026-12-27");
    expect(g).toContain("2027-01-31");
    expect(weekdayOf(g[0])).toBe(0);
  });
});

describe("formatação", () => {
  it("formata durações", () => {
    expect(formatDuration(45)).toBe("45 s");
    expect(formatDuration(25 * 60)).toBe("25 min");
    expect(formatDuration(3600)).toBe("1 h");
    expect(formatDuration(5400)).toBe("1 h 30 min");
  });
});
