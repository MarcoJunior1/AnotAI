import { localDate, localTime, weekdayOf, zonedToUtc } from "@/lib/time";
import type { EventFull, EventType, LibraryOptions, RecurrenceFreq } from "@/lib/data/productivity-types";

export interface EventForm {
  title: string;
  type: EventType;
  date: string;       // AAAA-MM-DD (fuso da pessoa)
  startTime: string;  // HH:mm
  endTime: string;
  description: string;
  notes: string;
  meetingUrl: string;
  participantIds: string[];
  disciplineId: string;
  unitId: string;
  reminders: number[];
  freq: "" | RecurrenceFreq;
  interval: number;
  weekdays: number[];
  until: string;
}

export function emptyForm(date: string, defaults: Partial<EventForm> = {}): EventForm {
  return {
    title: "", type: "study_call", date, startTime: "19:00", endTime: "20:00", description: "", notes: "", meetingUrl: "",
    participantIds: [], disciplineId: "", unitId: "", reminders: [30], freq: "", interval: 1, weekdays: [weekdayOf(date)], until: "",
    ...defaults,
  };
}

/** Preenche o formulário com o evento salvo, mostrando data e hora no fuso da pessoa. */
export function formFromEvent(e: EventFull, tz: string): EventForm {
  return {
    title: e.title, type: e.type, date: localDate(e.starts_at, tz), startTime: localTime(e.starts_at, tz), endTime: localTime(e.ends_at, tz),
    description: e.description ?? "", notes: e.notes ?? "", meetingUrl: e.meeting_url ?? "", participantIds: e.participant_ids,
    disciplineId: e.discipline_id ?? "", unitId: e.unit_id ?? "", reminders: e.reminders, freq: e.recurrence_freq ?? "",
    interval: e.recurrence_interval, weekdays: e.recurrence_weekdays ?? [weekdayOf(localDate(e.starts_at, tz))], until: e.recurrence_until ?? "",
  };
}

const URL_RE = /^https?:\/\/\S+$/i;

/** Mensagem do primeiro problema encontrado, ou null se o formulário está válido. */
export function validateEventForm(f: EventForm): string | null {
  if (!f.title.trim()) return "Dê um título ao evento.";
  if (f.title.trim().length > 160) return "O título pode ter no máximo 160 caracteres.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) return "Escolha a data.";
  if (!/^\d{2}:\d{2}$/.test(f.startTime)) return "Informe o horário de início.";
  if (f.type !== "deadline") {
    if (!/^\d{2}:\d{2}$/.test(f.endTime)) return "Informe o horário de término.";
    if (f.endTime <= f.startTime) return "O término precisa ser depois do início (no mesmo dia).";
  }
  if (f.meetingUrl.trim() && !URL_RE.test(f.meetingUrl.trim())) return "O link da chamada precisa começar com http:// ou https://.";
  if (f.freq) {
    if (!Number.isInteger(f.interval) || f.interval < 1 || f.interval > 60) return "O intervalo da repetição deve ficar entre 1 e 60.";
    if (f.freq === "weekly") {
      if (f.weekdays.length === 0) return "Escolha ao menos um dia da semana para repetir.";
      if (!f.weekdays.includes(weekdayOf(f.date))) return "A data inicial precisa cair em um dos dias da semana escolhidos.";
    }
    if (f.until && f.until < f.date) return "O fim da repetição não pode ser antes da data inicial.";
  }
  return null;
}

export function eventPayload(f: EventForm, tz: string, lib: LibraryOptions) {
  const start = zonedToUtc(f.date, f.startTime, tz);
  const end = f.type === "deadline" ? start : zonedToUtc(f.date, f.endTime, tz);
  const discipline = lib.disciplines.find((d) => d.id === f.disciplineId);
  const unit = f.unitId && lib.units.find((u) => u.id === f.unitId && u.discipline_id === f.disciplineId);
  const weekly = f.freq === "weekly";
  return {
    title: f.title.trim(), type: f.type, description: f.description.trim(), notes: f.notes.trim(),
    starts_at: start.toISOString(), ends_at: end.toISOString(), timezone: tz, meeting_url: f.meetingUrl.trim(),
    course_id: discipline?.course_id ?? "", discipline_id: discipline?.id ?? "", unit_id: unit ? unit.id : "",
    reminders: [...new Set(f.reminders)].sort((a, b) => a - b),
    recurrence_freq: f.freq, recurrence_interval: f.freq ? f.interval : 1,
    recurrence_weekdays: weekly ? [...new Set(f.weekdays)].sort() : null, recurrence_until: f.freq ? f.until : "",
  };
}
