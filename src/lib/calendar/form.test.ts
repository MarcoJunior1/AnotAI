import { describe, expect, it } from "vitest";
import type { EventFull, LibraryOptions } from "@/lib/data/productivity-types";
import { emptyForm, eventPayload, formFromEvent, validateEventForm } from "./form";

const TZ = "America/Sao_Paulo";
const lib: LibraryOptions = {
  disciplines: [{ id: "d1", title: "HTML", course_id: "c1", course_title: "Web" }],
  units: [{ id: "u1", title: "Tags", discipline_id: "d1" }], lessons: [],
};
const base = () => emptyForm("2027-01-20", { title: "Revisão de HTML e CSS", startTime: "19:00", endTime: "20:30" });

describe("formulário de evento", () => {
  it("aceita o exemplo do enunciado e converte para UTC", () => {
    const f = base();
    expect(validateEventForm(f)).toBeNull();
    const p = eventPayload(f, TZ, lib);
    expect(p.starts_at).toBe("2027-01-20T22:00:00.000Z");
    expect(p.ends_at).toBe("2027-01-20T23:30:00.000Z");
    expect(p.timezone).toBe(TZ);
  });
  it("valida título, horários e link", () => {
    expect(validateEventForm({ ...base(), title: "  " })).toMatch(/título/);
    expect(validateEventForm({ ...base(), endTime: "19:00" })).toMatch(/término/);
    expect(validateEventForm({ ...base(), meetingUrl: "meet.google.com/x" })).toMatch(/http/);
    expect(validateEventForm({ ...base(), meetingUrl: "https://meet.google.com/abc-defg-hij" })).toBeNull();
  });
  it("prazo de entrega não exige término e vira instante", () => {
    const f = { ...base(), type: "deadline" as const, endTime: "" };
    expect(validateEventForm(f)).toBeNull();
    const p = eventPayload(f, TZ, lib);
    expect(p.starts_at).toBe(p.ends_at);
  });
  it("repetição semanal exige o dia da data inicial", () => {
    const wed = { ...base(), freq: "weekly" as const, weekdays: [1] }; // 20/01/2027 é quarta (3)
    expect(validateEventForm(wed)).toMatch(/dias da semana/);
    expect(validateEventForm({ ...wed, weekdays: [1, 3] })).toBeNull();
    expect(validateEventForm({ ...wed, weekdays: [] })).toMatch(/ao menos um/);
  });
  it("fim da repetição não pode ser antes do início", () => {
    expect(validateEventForm({ ...base(), freq: "daily", until: "2027-01-10" })).toMatch(/fim da repetição/);
    expect(validateEventForm({ ...base(), freq: "daily", interval: 0 })).toMatch(/intervalo/);
  });
  it("deriva curso da disciplina e só aceita unidade da mesma disciplina", () => {
    const p = eventPayload({ ...base(), disciplineId: "d1", unitId: "u1" }, TZ, lib);
    expect(p).toMatchObject({ course_id: "c1", discipline_id: "d1", unit_id: "u1" });
    expect(eventPayload({ ...base(), disciplineId: "", unitId: "u1" }, TZ, lib).unit_id).toBe("");
  });
  it("viagem de ida e volta: evento salvo → formulário mostra o horário local", () => {
    const e = { id: "e", title: "x", type: "study_call", starts_at: "2027-01-20T22:00:00Z", ends_at: "2027-01-20T23:30:00Z",
      timezone: TZ, reminders: [30], recurrence_freq: null, recurrence_interval: 1, recurrence_weekdays: null, recurrence_until: null,
      participant_ids: ["a"], description: null, notes: null, meeting_url: null, discipline_id: null, unit_id: null } as unknown as EventFull;
    const f = formFromEvent(e, TZ);
    expect([f.date, f.startTime, f.endTime]).toEqual(["2027-01-20", "19:00", "20:30"]);
    expect(f.participantIds).toEqual(["a"]);
  });
  it("sem repetição não envia dados de recorrência", () => {
    const p = eventPayload(base(), TZ, lib);
    expect(p).toMatchObject({ recurrence_freq: "", recurrence_until: "", recurrence_weekdays: null });
  });
});
