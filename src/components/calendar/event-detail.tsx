"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Ban, CalendarClock, ExternalLink, Pencil, RefreshCw, RotateCcw, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { formatCivil, localDate, tzShortName } from "@/lib/time";
import {
  EVENT_COLUMNS_SQL, EVENT_TYPE_LABEL, type EventFull, type LibraryOptions, type Occurrence,
} from "@/lib/data/productivity-types";
import type { MemberLite } from "@/lib/data/collab-types";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/select";
import { EventTypeIcon, isCancelled, timeRange } from "./calendar-ui";

interface Props {
  occurrence: Occurrence | null; tz: string; members: MemberLite[]; library: LibraryOptions;
  onClose: () => void; onEdit: (e: EventFull) => void;
}

const FREQ = { daily: "dia", weekly: "semana", monthly: "mês" } as const;

function describeRecurrence(e: EventFull): string | null {
  if (!e.recurrence_freq) return null;
  const every = e.recurrence_interval === 1 ? `todo ${FREQ[e.recurrence_freq]}` : `a cada ${e.recurrence_interval} ${e.recurrence_freq === "monthly" ? "meses" : e.recurrence_freq === "weekly" ? "semanas" : "dias"}`;
  const days = e.recurrence_freq === "weekly" && e.recurrence_weekdays
    ? ` (${e.recurrence_weekdays.map((d) => formatCivil(`2027-01-${17 + d}`, { weekday: "short" }).replace(".", "")).join(", ")})` : "";
  const until = e.recurrence_until ? ` até ${formatCivil(e.recurrence_until, { day: "numeric", month: "short", year: "numeric" })}` : "";
  return `Repete ${every}${days}${until}`;
}

function Body({ occurrence: o, tz, members, library, onClose, onEdit }: Omit<Props, "occurrence"> & { occurrence: Occurrence }) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [event, setEvent] = useState<EventFull | null>(null);
  const [missing, setMissing] = useState(false);
  const [notes, setNotes] = useState("");
  const [savingNotes, setSavingNotes] = useState(false);
  const [confirm, setConfirm] = useState<null | "event" | "occurrence" | "delete">(null);
  const byId = new Map(members.map((m) => [m.id, m]));

  useEffect(() => {
    let alive = true;
    (async () => {
      const [{ data }, { data: parts }] = await Promise.all([
        supabase.from("calendar_events").select(EVENT_COLUMNS_SQL).eq("id", o.event_id).is("deleted_at", null).maybeSingle(),
        supabase.from("event_participants").select("user_id").eq("event_id", o.event_id),
      ]);
      if (!alive) return;
      if (!data) return setMissing(true);
      const e = { ...(data as Omit<EventFull, "participant_ids">), participant_ids: (parts ?? []).map((p) => p.user_id) };
      setEvent(e); setNotes(e.notes ?? "");
    })();
    return () => { alive = false; };
  }, [supabase, o.event_id]);

  const after = (msg: string) => { toast.success(msg); router.refresh(); onClose(); };
  const fail = (): void => { toast.error("Não foi possível concluir a ação. Tente novamente."); };

  async function setStatus(status: "scheduled" | "cancelled") {
    const { error } = await supabase.from("calendar_events").update({ status }).eq("id", o.event_id);
    if (error) return fail();
    setConfirm(null); after(status === "cancelled" ? "Evento cancelado" : "Evento reativado");
  }
  async function cancelOccurrence() {
    const { error } = await supabase.from("calendar_event_exceptions").insert({ event_id: o.event_id, original_date: o.original_date, workspace_id: event!.workspace_id });
    if (error) return fail();
    setConfirm(null); after("Esta ocorrência foi cancelada");
  }
  async function restoreOccurrence() {
    const { error } = await supabase.from("calendar_event_exceptions").delete().eq("event_id", o.event_id).eq("original_date", o.original_date);
    if (error) return fail();
    after("Ocorrência restaurada");
  }
  async function remove() {
    const { error } = await supabase.from("calendar_events").update({ deleted_at: new Date().toISOString() }).eq("id", o.event_id);
    if (error) return fail();
    setConfirm(null); after("Evento excluído");
  }
  async function saveNotes() {
    setSavingNotes(true);
    const { error } = await supabase.from("calendar_events").update({ notes: notes.trim() || null }).eq("id", o.event_id);
    setSavingNotes(false);
    if (error) return fail();
    toast.success("Observações salvas");
    router.refresh();
  }

  const cancelled = isCancelled(o);
  const date = localDate(o.occurrence_start, tz);
  const recurrence = event ? describeRecurrence(event) : null;
  const disc = library.disciplines.find((d) => d.id === o.discipline_id);
  const unit = library.units.find((u) => u.id === o.unit_id);
  const isPast = new Date(o.occurrence_end) < new Date();
  const people = o.participant_ids.map((id) => byId.get(id)).filter((m): m is MemberLite => Boolean(m));

  if (missing) return <p className="text-sm text-muted-foreground">Este evento não existe mais.</p>;
  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><EventTypeIcon type={o.type} />{EVENT_TYPE_LABEL[o.type]}{cancelled && <span className="font-medium text-destructive"> · Cancelado</span>}</p>
        <h3 className="font-display text-xl font-semibold">{o.title}</h3>
        <p className="flex items-center gap-1.5 text-sm"><CalendarClock className="size-4 text-muted-foreground" aria-hidden />
          <span className="capitalize">{formatCivil(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</span> · {timeRange(o, tz)}
          <span className="text-muted-foreground"> ({tzShortName(tz)})</span>
        </p>
        {recurrence && <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><RefreshCw className="size-4" aria-hidden />{recurrence}</p>}
      </div>

      {o.meeting_url && !cancelled && (
        <div className="space-y-1">
          <Button asChild><a href={o.meeting_url} target="_blank" rel="noopener noreferrer"><ExternalLink /> Entrar na chamada</a></Button>
          <p className="text-xs text-muted-foreground">Link externo cadastrado no evento; o AnotAI não criou a sala.</p>
        </div>
      )}

      {people.length > 0 && (
        <div className="space-y-2">
          <h4 className="font-sans text-sm font-semibold">Participantes</h4>
          <ul className="flex flex-wrap gap-3">
            {people.map((m) => <li key={m.id} className="flex items-center gap-2 text-sm"><Avatar name={m.name} src={m.avatarUrl} className="size-6 text-[10px]" />{m.name}</li>)}
          </ul>
        </div>
      )}
      {(disc || unit) && <p className="text-sm text-muted-foreground">Relacionado a: {[disc?.course_title, disc?.title, unit?.title].filter(Boolean).join(" › ")}</p>}
      {event?.description && <p className="whitespace-pre-wrap text-sm">{event.description}</p>}

      {event && (
        <div className="space-y-2">
          <label htmlFor="ev-notes-detail" className="font-sans text-sm font-semibold">Observações</label>
          <Textarea id="ev-notes-detail" rows={3} maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anote combinados, pontos para revisar, o que ficou pendente…" />
          {notes.trim() !== (event.notes ?? "") && <Button size="sm" onClick={() => void saveNotes()} loading={savingNotes}>Salvar observações</Button>}
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-t pt-4">
        {event && <Button variant="outline" size="sm" onClick={() => onEdit(event)}><Pencil /> Editar{event.recurrence_freq ? " série" : ""}</Button>}
        {event && o.is_recurring && !o.occurrence_cancelled && o.status === "scheduled" && !isPast && (
          <Button variant="outline" size="sm" onClick={() => setConfirm("occurrence")}><Ban /> Cancelar só esta</Button>
        )}
        {event && o.is_recurring && o.occurrence_cancelled && <Button variant="outline" size="sm" onClick={() => void restoreOccurrence()}><RotateCcw /> Restaurar esta ocorrência</Button>}
        {event && o.status === "scheduled" && <Button variant="outline" size="sm" onClick={() => setConfirm("event")}><Ban /> Cancelar {o.is_recurring ? "série" : "evento"}</Button>}
        {event && o.status === "cancelled" && <Button variant="outline" size="sm" onClick={() => void setStatus("scheduled")}><RotateCcw /> Reativar</Button>}
        {event && <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setConfirm("delete")}><Trash2 /> Excluir</Button>}
      </div>

      <ConfirmDialog open={confirm === "event"} onClose={() => setConfirm(null)} onConfirm={() => setStatus("cancelled")} title={`Cancelar “${o.title}”?`} confirmLabel="Cancelar evento">
        Os participantes serão avisados. O evento continua no histórico e pode ser reativado.
      </ConfirmDialog>
      <ConfirmDialog open={confirm === "occurrence"} onClose={() => setConfirm(null)} onConfirm={cancelOccurrence} title="Cancelar só esta ocorrência?" confirmLabel="Cancelar ocorrência">
        As demais ocorrências da série continuam. Os participantes serão avisados.
      </ConfirmDialog>
      <ConfirmDialog open={confirm === "delete"} onClose={() => setConfirm(null)} onConfirm={remove} title={`Excluir “${o.title}”?`}>
        O evento sai do calendário{o.is_recurring ? ", junto com toda a série," : ""} mas fica guardado no histórico do espaço.
      </ConfirmDialog>
    </div>
  );
}

export function EventDetailDialog({ occurrence, onClose, ...rest }: Props) {
  return (
    <Dialog open={occurrence !== null} onClose={onClose} title="Evento" className="max-w-xl">
      {occurrence && <Body key={occurrence.event_id + occurrence.original_date} occurrence={occurrence} onClose={onClose} {...rest} />}
    </Dialog>
  );
}
