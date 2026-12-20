"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Hourglass, Play, Timer, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { finish } from "@/lib/focus/timer";
import { formatDuration, localDate, localTime } from "@/lib/time";
import type { LibraryOptions, StudySession } from "@/lib/data/productivity-types";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/select";
import { LibrarySelect, type LibraryLink } from "@/components/tasks/library-select";
import { FocusSession } from "./focus-session";
import { useFocus } from "./use-focus";

const PRESETS = [15, 25, 45, 60];
const MIN_SECONDS = 60;

interface Props {
  workspaceId: string; userId: string; timezone: string; library: LibraryOptions;
  dailyGoalMinutes: number; todaySeconds: number; sessions: StudySession[];
}

/** Texto simples → documento do editor (Tiptap): um parágrafo por linha. */
function notesToDoc(title: string, notes: string) {
  const para = (t: string) => (t ? { type: "paragraph", content: [{ type: "text", text: t }] } : { type: "paragraph" });
  return { type: "doc", content: [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: title }] }, ...notes.split("\n").map(para)] };
}

export function FocusPage({ workspaceId, userId, timezone, library, dailyGoalMinutes, todaySeconds, sessions }: Props) {
  const router = useRouter();
  const focus = useFocus(`anotai:focus:${userId}:${workspaceId}`);
  const { state } = focus;
  const [mode, setMode] = useState<"timer" | "stopwatch">("timer");
  const [minutes, setMinutes] = useState(25);
  const [goal, setGoal] = useState("");
  const [link, setLink] = useState<LibraryLink>({ discipline_id: null, lesson_id: null, course_id: null });
  const [finishing, setFinishing] = useState(false);
  const [summary, setSummary] = useState("");
  const [saveNotes, setSaveNotes] = useState(true);
  const [saving, setSaving] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [toDelete, setToDelete] = useState<StudySession | null>(null);

  const disciplineTitle = (id: string | null) => library.disciplines.find((d) => d.id === id)?.title ?? null;
  const record = useMemo(() => (finishing ? finish(state, Date.now()) : null), [finishing, state]);
  const tooShort = record ? record.durationSeconds < MIN_SECONDS : false;
  const hasNotes = state.notes.trim().length > 0;

  function begin() {
    if (mode === "timer" && (!Number.isFinite(minutes) || minutes < 1 || minutes > 600)) return void toast.error("Escolha entre 1 e 600 minutos.");
    focus.begin({ mode, plannedMinutes: minutes, goal, disciplineId: link.discipline_id, lessonId: link.lesson_id });
  }

  async function save() {
    if (!record || tooShort) return;
    setSaving(true);
    const supabase = createClient();
    let documentId: string | null = null;
    if (saveNotes && hasNotes) {
      const title = `Anotações de foco · ${localDate(record.startedAt, timezone).split("-").reverse().join("/")}`;
      const { data, error } = await supabase.from("documents").insert({
        workspace_id: workspaceId, title, content: notesToDoc(title, state.notes.trim()), content_text: state.notes.trim(),
        ...(state.lessonId ? { lesson_id: state.lessonId } : state.disciplineId ? { discipline_id: state.disciplineId } : {}),
      }).select("id").single();
      if (error || !data) { setSaving(false); return void toast.error("Não foi possível salvar as anotações. Sua sessão continua aqui."); }
      documentId = data.id;
    }
    const { error } = await supabase.from("study_sessions").insert({
      workspace_id: workspaceId, started_at: record.startedAt.toISOString(), ended_at: record.endedAt.toISOString(),
      duration_seconds: record.durationSeconds, mode: record.mode, planned_seconds: record.plannedSeconds,
      goal: state.goal || null, summary: summary.trim() || null, quick_notes: hasNotes ? state.notes.trim() : null,
      discipline_id: state.disciplineId, lesson_id: state.lessonId, document_id: documentId,
    });
    setSaving(false);
    if (error) return void toast.error("Não foi possível registrar a sessão. Tente novamente.");
    toast.success(`Sessão registrada: ${formatDuration(record.durationSeconds)}`);
    focus.reset(); setFinishing(false); setSummary(""); setGoal("");
    router.refresh();
  }

  async function removeSession(s: StudySession) {
    const { error } = await createClient().from("study_sessions").delete().eq("id", s.id);
    if (error) return void toast.error("Não foi possível excluir a sessão.");
    setToDelete(null); toast.success("Sessão excluída"); router.refresh();
  }

  const doneSeconds = todaySeconds;
  const goalSeconds = dailyGoalMinutes * 60;
  const pct = Math.min(100, Math.round((doneSeconds / goalSeconds) * 100));

  return (
    <div className="space-y-8">
      {state.status !== "idle" && (
        <FocusSession
          state={state} now={focus.now} elapsed={focus.elapsed} complete={focus.complete} disciplineTitle={disciplineTitle(state.disciplineId)}
          onPause={focus.pause} onResume={focus.resume} onExtend={focus.extend} onNotes={focus.setNotes} onFinish={() => { focus.pause(); setFinishing(true); }}
        />
      )}

      <section className="rounded-lg border bg-card p-5" aria-label="Meta de hoje">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-sans text-sm font-semibold">Hoje</h2>
          <p className="text-sm text-muted-foreground">{formatDuration(doneSeconds)} de {formatDuration(goalSeconds)}</p>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progresso da meta diária de foco">
          <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-2 text-xs text-muted-foreground">Só conta o tempo focado das sessões finalizadas. A meta pode ser ajustada nas configurações.</p>
      </section>

      <section className="rounded-lg border bg-card p-5 sm:p-6" aria-label="Nova sessão">
        <h2 className="font-sans text-base font-semibold">Nova sessão</h2>
        <div className="mt-4 space-y-5">
          <div role="group" aria-label="Tipo de contagem" className="inline-flex gap-1 rounded-md border p-0.5">
            <Button size="sm" variant={mode === "timer" ? "soft" : "ghost"} aria-pressed={mode === "timer"} onClick={() => setMode("timer")}><Hourglass /> Temporizador</Button>
            <Button size="sm" variant={mode === "stopwatch" ? "soft" : "ghost"} aria-pressed={mode === "stopwatch"} onClick={() => setMode("stopwatch")}><Timer /> Cronômetro</Button>
          </div>

          {mode === "timer" && (
            <div className="space-y-2">
              <span className="text-sm font-medium">Duração</span>
              <div className="flex flex-wrap items-center gap-2">
                {PRESETS.map((m) => (
                  <Button key={m} size="sm" variant={minutes === m ? "soft" : "outline"} aria-pressed={minutes === m} onClick={() => setMinutes(m)}>{m} min</Button>
                ))}
                <label className="flex items-center gap-2 text-sm text-muted-foreground">outro
                  <Input type="number" min={1} max={600} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} aria-label="Duração em minutos" className="h-9 w-20" />min
                </label>
              </div>
            </div>
          )}

          <Field label="Meta da sessão" htmlFor="focus-goal" hint="Opcional. Ex.: terminar o capítulo 3.">
            <Input id="focus-goal" value={goal} maxLength={300} onChange={(e) => setGoal(e.target.value)} placeholder="O que você quer concluir?" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2"><LibrarySelect idPrefix="focus" value={link} options={library} onChange={setLink} /></div>

          <Button size="lg" onClick={begin}><Play /> Iniciar sessão</Button>
        </div>
      </section>

      <section aria-label="Sessões recentes" className="space-y-3">
        <h2 className="font-sans text-base font-semibold">Sessões recentes</h2>
        {sessions.length === 0 ? (
          <EmptyState icon={Timer} title="Nenhuma sessão ainda">As sessões que você finalizar aparecem aqui e alimentam suas estatísticas.</EmptyState>
        ) : (
          <ul className="divide-y rounded-lg border bg-card">
            {sessions.map((s) => (
              <li key={s.id} className="group flex items-center gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{formatDuration(s.duration_seconds)}{s.goal && <span className="font-normal text-muted-foreground"> · {s.goal}</span>}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {localDate(s.started_at, timezone).split("-").reverse().join("/")} às {localTime(s.started_at, timezone)}
                    {disciplineTitle(s.discipline_id) && ` · ${disciplineTitle(s.discipline_id)}`}
                    {s.summary && ` · ${s.summary}`}
                  </p>
                </div>
                <Button variant="ghost" size="icon" aria-label="Excluir sessão" className={cn("opacity-0 focus-visible:opacity-100 group-hover:opacity-100 max-sm:opacity-100")} onClick={() => setToDelete(s)}><Trash2 /></Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Dialog open={finishing} onClose={() => { setFinishing(false); focus.resume(); }} title="Finalizar sessão">
        {record && (
          <div className="space-y-4">
            <p className="text-sm">Tempo focado: <strong>{formatDuration(record.durationSeconds)}</strong>
              {state.goal && <span className="text-muted-foreground"> · {state.goal}</span>}</p>
            {tooShort ? (
              <p className="text-sm text-muted-foreground">Sessões com menos de 1 minuto não são registradas. Você pode voltar e continuar, ou descartar.</p>
            ) : (
              <>
                <Field label="Resumo do que você estudou" htmlFor="focus-summary" hint="Opcional.">
                  <Textarea id="focus-summary" rows={3} maxLength={4000} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Ex.: Entendi como funciona o flexbox; falta praticar o grid." />
                </Field>
                {hasNotes && (
                  <label className="flex items-start gap-2 text-sm">
                    <input type="checkbox" className="mt-0.5 size-4 accent-[hsl(var(--primary))]" checked={saveNotes} onChange={(e) => setSaveNotes(e.target.checked)} />
                    <span>Salvar minhas anotações rápidas como uma anotação {state.lessonId ? "na aula" : state.disciplineId ? "na disciplina" : "solta"}.</span>
                  </label>
                )}
              </>
            )}
            <div className="flex flex-wrap justify-between gap-2 pt-1">
              <Button variant="ghost" onClick={() => setDiscarding(true)}>Descartar sessão</Button>
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => { setFinishing(false); focus.resume(); }}>Voltar</Button>
                {!tooShort && <Button onClick={() => void save()} loading={saving}>Salvar sessão</Button>}
              </div>
            </div>
          </div>
        )}
      </Dialog>
      <ConfirmDialog open={discarding} onClose={() => setDiscarding(false)} title="Descartar esta sessão?" confirmLabel="Descartar"
        onConfirm={() => { focus.reset(); setDiscarding(false); setFinishing(false); }}>
        O tempo e as anotações rápidas desta sessão serão perdidos e não entram nas estatísticas.
      </ConfirmDialog>
      <ConfirmDialog open={toDelete !== null} onClose={() => setToDelete(null)} title="Excluir esta sessão?" onConfirm={() => (toDelete ? removeSession(toDelete) : undefined)}>
        O tempo dela deixa de contar nas suas estatísticas.
      </ConfirmDialog>
    </div>
  );
}
