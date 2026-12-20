"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { formatCivil, formatTime, tzShortName, weekDays, zonedToUtc } from "@/lib/time";
import { emptyForm, eventPayload, formFromEvent, validateEventForm, type EventForm } from "@/lib/calendar/form";
import { overlaps } from "@/lib/calendar/layout";
import {
  EVENT_TYPES, EVENT_TYPE_LABEL, REMINDER_OPTIONS, type EventFull, type LibraryOptions, type Occurrence,
} from "@/lib/data/productivity-types";
import type { MemberLite } from "@/lib/data/collab-types";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { Select, Textarea } from "@/components/ui/select";

export type FormMode = { kind: "create"; date: string; time?: string } | { kind: "edit"; event: EventFull };

interface Props {
  mode: FormMode | null; onClose: () => void; onSaved: () => void;
  tz: string; members: MemberLite[]; library: LibraryOptions; userId: string; workspaceId: string;
}

/** Avisa (sem impedir) quando alguém convidado já tem algo no mesmo horário. */
function useConflicts(form: EventForm, tz: string, workspaceId: string, ignoreId: string | null, members: MemberLite[], userId: string) {
  const [conflicts, setConflicts] = useState<{ id: string; title: string; when: string; who: string[] }[]>([]);
  const key = JSON.stringify([form.date, form.startTime, form.endTime, form.type, form.participantIds]);
  useEffect(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date) || !/^\d{2}:\d{2}$/.test(form.startTime)) return setConflicts([]);
    const start = zonedToUtc(form.date, form.startTime, tz);
    const end = form.type === "deadline" || !/^\d{2}:\d{2}$/.test(form.endTime) ? start : zonedToUtc(form.date, form.endTime, tz);
    if (end < start) return setConflicts([]);
    const people = new Set(form.participantIds.length ? form.participantIds : [userId]);
    const timer = setTimeout(async () => {
      const { data } = await createClient().rpc("calendar_occurrences", {
        p_workspace: workspaceId, p_from: new Date(start.getTime() - 1000).toISOString(), p_to: new Date(end.getTime() + 1000).toISOString(), p_include_cancelled: false,
      });
      const names = new Map(members.map((m) => [m.id, m.name]));
      setConflicts(((data ?? []) as Occurrence[])
        .filter((o) => o.event_id !== ignoreId && o.type !== "deadline" && form.type !== "deadline")
        .filter((o) => o.participant_ids.some((p) => people.has(p)))
        .filter((o) => overlaps(start.getTime(), end.getTime(), new Date(o.occurrence_start).getTime(), new Date(o.occurrence_end).getTime()))
        .map((o) => ({
          id: o.event_id + o.original_date, title: o.title,
          when: `${formatTime(o.occurrence_start, tz)}–${formatTime(o.occurrence_end, tz)}`,
          who: o.participant_ids.filter((p) => people.has(p)).map((p) => (p === userId ? "Você" : names.get(p) ?? "Alguém")),
        })));
    }, 400);
    return () => clearTimeout(timer);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return conflicts;
}

function Body({ mode, onClose, onSaved, tz, members, library, userId, workspaceId }: Omit<Props, "mode"> & { mode: FormMode }) {
  const router = useRouter();
  const editing = mode.kind === "edit" ? mode.event : null;
  const [form, setForm] = useState<EventForm>(() =>
    editing ? formFromEvent(editing, tz)
      : emptyForm(mode.kind === "create" ? mode.date : "", {
        participantIds: members.map((m) => m.id),
        ...(mode.kind === "create" && mode.time ? { startTime: mode.time, endTime: addHour(mode.time) } : {}),
      }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<EventForm>) => { setForm((f) => ({ ...f, ...patch })); setError(null); };
  const conflicts = useConflicts(form, tz, workspaceId, editing?.id ?? null, members, userId);
  const units = useMemo(() => library.units.filter((u) => u.discipline_id === form.disciplineId), [library.units, form.disciplineId]);
  const weekdayHeads = weekDays("2027-01-17"); // domingo..sábado (apenas para os rótulos)

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const problem = validateEventForm(form);
    if (problem) return setError(problem);
    setBusy(true);
    const { error: err } = await createClient().rpc("save_calendar_event", {
      p_id: editing?.id ?? null, p_workspace: workspaceId, p_data: eventPayload(form, tz, library), p_participants: form.participantIds,
    });
    setBusy(false);
    if (err) {
      setError(err.message.includes("membro") ? "Todos os participantes precisam ser membros do espaço." : "Não foi possível salvar o evento. Tente novamente.");
      return;
    }
    toast.success(editing ? "Evento atualizado" : form.type === "study_call" ? "Chamada agendada" : "Evento criado");
    router.refresh();
    onSaved();
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Field label="Título" htmlFor="ev-title">
        <Input id="ev-title" autoFocus value={form.title} maxLength={160} onChange={(e) => set({ title: e.target.value })} placeholder="Ex.: Revisão de HTML e CSS" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Tipo" htmlFor="ev-type">
          <Select id="ev-type" value={form.type} onChange={(e) => set({ type: e.target.value as EventForm["type"] })}>
            {EVENT_TYPES.map((t) => <option key={t} value={t}>{EVENT_TYPE_LABEL[t]}</option>)}
          </Select>
        </Field>
        <Field label="Data" htmlFor="ev-date"><Input id="ev-date" type="date" value={form.date} onChange={(e) => set({ date: e.target.value })} /></Field>
        <Field label={form.type === "deadline" ? "Horário limite" : "Início"} htmlFor="ev-start"><Input id="ev-start" type="time" value={form.startTime} onChange={(e) => set({ startTime: e.target.value })} /></Field>
        {form.type !== "deadline" && <Field label="Término" htmlFor="ev-end"><Input id="ev-end" type="time" value={form.endTime} onChange={(e) => set({ endTime: e.target.value })} /></Field>}
      </div>
      <p className="-mt-2 text-xs text-muted-foreground">Horários no fuso {tz.replace("_", " ")} ({tzShortName(tz)}). Salvos em UTC e exibidos no fuso de cada pessoa.</p>

      {conflicts.length > 0 && (
        <div role="status" className="flex gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
          <div>
            <p className="font-medium">Conflito de horário</p>
            <ul className="text-muted-foreground">
              {conflicts.map((c) => <li key={c.id}>{c.who.join(" e ")} já {c.who.length > 1 ? "têm" : "tem"} “{c.title}” das {c.when}.</li>)}
            </ul>
            <p className="mt-1 text-xs text-muted-foreground">Você ainda pode salvar assim mesmo.</p>
          </div>
        </div>
      )}

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Participantes</legend>
        <div className="flex flex-wrap gap-2">
          {members.map((m) => {
            const on = form.participantIds.includes(m.id);
            return (
              <label key={m.id} className={cn("flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-colors", on ? "border-primary/50 bg-surface" : "hover:bg-muted")}>
                <input type="checkbox" className="size-4 accent-[hsl(var(--primary))]" checked={on} onChange={() => set({ participantIds: toggleIn(form.participantIds, m.id) })} />
                {m.name}{m.id === userId && " (você)"}
              </label>
            );
          })}
        </div>
      </fieldset>

      <Field label="Link da chamada" htmlFor="ev-url" hint="Cole o link do Google Meet, Zoom ou outra ferramenta. O AnotAI não cria a sala de vídeo.">
        <Input id="ev-url" type="url" inputMode="url" value={form.meetingUrl} maxLength={500} onChange={(e) => set({ meetingUrl: e.target.value })} placeholder="https://meet.google.com/…" />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Disciplina relacionada" htmlFor="ev-disc">
          <Select id="ev-disc" value={form.disciplineId} onChange={(e) => set({ disciplineId: e.target.value, unitId: "" })}>
            <option value="">Nenhuma</option>
            {library.disciplines.map((d) => <option key={d.id} value={d.id}>{d.course_title ? `${d.course_title} · ` : ""}{d.title}</option>)}
          </Select>
        </Field>
        <Field label="Unidade relacionada" htmlFor="ev-unit">
          <Select id="ev-unit" value={form.unitId} disabled={!form.disciplineId || units.length === 0} onChange={(e) => set({ unitId: e.target.value })}>
            <option value="">Nenhuma</option>
            {units.map((u) => <option key={u.id} value={u.id}>{u.title}</option>)}
          </Select>
        </Field>
      </div>

      <Field label="Descrição" htmlFor="ev-desc"><Textarea id="ev-desc" rows={2} maxLength={4000} value={form.description} onChange={(e) => set({ description: e.target.value })} placeholder="O que vocês vão estudar?" /></Field>
      <Field label="Observações" htmlFor="ev-notes"><Textarea id="ev-notes" rows={2} maxLength={4000} value={form.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Combinados, o que levar…" /></Field>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Lembretes</legend>
        <div className="flex flex-wrap gap-2">
          {REMINDER_OPTIONS.map((r) => {
            const on = form.reminders.includes(r.minutes);
            return (
              <label key={r.minutes} className={cn("flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm", on ? "border-primary/50 bg-surface" : "hover:bg-muted")}>
                <input type="checkbox" className="size-4 accent-[hsl(var(--primary))]" checked={on} onChange={() => set({ reminders: toggleIn(form.reminders, r.minutes) })} />
                {r.label}
              </label>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground">Os lembretes chegam como notificação dentro do AnotAI.</p>
      </fieldset>

      <fieldset className="space-y-3 rounded-md border p-3">
        <legend className="px-1 text-sm font-medium">Repetição</legend>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto_1fr]">
          <Select aria-label="Frequência" value={form.freq} onChange={(e) => set({ freq: e.target.value as EventForm["freq"] })}>
            <option value="">Não repete</option><option value="daily">Diariamente</option><option value="weekly">Semanalmente</option><option value="monthly">Mensalmente</option>
          </Select>
          {form.freq && (
            <label className="flex items-center gap-2 text-sm">a cada
              <Input type="number" min={1} max={60} value={form.interval} onChange={(e) => set({ interval: Number(e.target.value) })} aria-label="Intervalo" className="w-20" />
              {form.freq === "daily" ? "dia(s)" : form.freq === "weekly" ? "semana(s)" : "mês(es)"}
            </label>
          )}
          {form.freq && <label className="flex items-center gap-2 text-sm">até<Input type="date" value={form.until} onChange={(e) => set({ until: e.target.value })} aria-label="Repetir até" /></label>}
        </div>
        {form.freq === "weekly" && (
          <div role="group" aria-label="Dias da semana" className="flex gap-1">
            {weekdayHeads.map((d, i) => {
              const on = form.weekdays.includes(i);
              return (
                <button key={d} type="button" aria-pressed={on} aria-label={formatCivil(d, { weekday: "long" })} onClick={() => set({ weekdays: toggleIn(form.weekdays, i) })}
                  className={cn("size-9 rounded-full border text-sm font-medium transition-colors", on ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>
                  {formatCivil(d, { weekday: "narrow" }).toUpperCase()}
                </button>
              );
            })}
          </div>
        )}
        {form.freq === "monthly" && <p className="text-xs text-muted-foreground">Repete no mesmo dia do mês; meses sem esse dia são pulados.</p>}
        {!form.freq && <p className="text-xs text-muted-foreground">Sem “até”, a série continua indefinidamente.</p>}
      </fieldset>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
        <Button type="submit" loading={busy}>{editing ? "Salvar alterações" : form.type === "study_call" ? "Agendar chamada" : "Criar evento"}</Button>
      </div>
    </form>
  );
}

function toggleIn<T>(list: T[], v: T): T[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

function addHour(time: string) {
  const [h, m] = time.split(":").map(Number);
  const t = Math.min(23 * 60 + 59, h * 60 + m + 60);
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

export function EventFormDialog({ mode, onClose, ...rest }: Props) {
  return (
    <Dialog open={mode !== null} onClose={onClose} title={mode?.kind === "edit" ? "Editar evento" : "Novo evento"} className="max-w-2xl"
      description={mode?.kind === "edit" && mode.event.recurrence_freq ? "As alterações valem para toda a série." : undefined}>
      {mode && <Body key={mode.kind === "edit" ? mode.event.id : `${mode.date}-${mode.time ?? ""}`} mode={mode} onClose={onClose} {...rest} />}
    </Dialog>
  );
}
