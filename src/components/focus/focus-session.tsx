"use client";

import { useEffect, useRef } from "react";
import { Maximize2, Minimize2, Pause, Play, Plus, Square, Target } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatClock, remainingMs } from "@/lib/focus/timer";
import type { FocusState } from "@/lib/focus/timer";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/select";
import { MaterialPane } from "./material-pane";
import { playChime } from "./use-focus";

interface Props {
  state: FocusState; now: number; elapsed: number; complete: boolean; disciplineTitle: string | null;
  onPause: () => void; onResume: () => void; onFinish: () => void; onExtend: (min: number) => void; onNotes: (v: string) => void;
}

function Ring({ fraction, running }: { fraction: number | null; running: boolean }) {
  const r = 108, c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 240 240" className="absolute inset-0 size-full -rotate-90" aria-hidden>
      <circle cx="120" cy="120" r={r} fill="none" strokeWidth="6" className="stroke-muted" />
      {fraction !== null
        ? <circle cx="120" cy="120" r={r} fill="none" strokeWidth="6" strokeLinecap="round" className="stroke-primary transition-[stroke-dashoffset] duration-300"
            strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(1, Math.max(0, fraction)))} />
        : <circle cx="120" cy="120" r={r} fill="none" strokeWidth="6" className={cn("stroke-primary/40", running && "animate-pulse")} />}
    </svg>
  );
}

/** Tela cheia sem distrações: relógio, meta, material atual e anotações rápidas. */
export function FocusSession({ state, now, elapsed, complete, disciplineTitle, onPause, onResume, onFinish, onExtend, onNotes }: Props) {
  const running = state.status === "running";
  const remaining = remainingMs(state, now);
  const shown = remaining !== null ? remaining : elapsed;
  const announced = useRef(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (complete && !announced.current) { announced.current = true; playChime(); }
    if (!complete) announced.current = false;
  }, [complete]);

  useEffect(() => {
    const prev = document.title;
    document.title = `${formatClock(shown)} · Foco · AnotAI`;
    return () => { document.title = prev; };
  }, [shown]);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void root.current?.requestFullscreen?.().catch(() => undefined);
  };

  return (
    <div ref={root} role="region" aria-label="Sessão de foco" className="fixed inset-0 z-40 overflow-y-auto bg-background">
      <div className="mx-auto flex min-h-full max-w-5xl flex-col gap-8 px-4 py-6 lg:flex-row lg:items-start lg:px-8 lg:py-10">
        <div className="flex flex-1 flex-col items-center gap-6 lg:sticky lg:top-10">
          <div className="flex w-full items-center justify-between text-sm text-muted-foreground">
            <span>{state.mode === "timer" ? "Temporizador" : "Cronômetro"}{disciplineTitle ? ` · ${disciplineTitle}` : ""}</span>
            <Button variant="ghost" size="icon" onClick={toggleFullscreen} aria-label="Alternar tela cheia">
              {typeof document !== "undefined" && document.fullscreenElement ? <Minimize2 /> : <Maximize2 />}
            </Button>
          </div>

          {state.goal && (
            <p className="flex max-w-md items-start gap-2 text-center text-base"><Target className="mt-0.5 size-4 shrink-0 text-primary dark:text-secondary" aria-hidden />{state.goal}</p>
          )}

          <div className="relative size-64 sm:size-72">
            <Ring fraction={state.plannedMs ? elapsed / state.plannedMs : null} running={running} />
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-display text-6xl font-semibold tabular-nums sm:text-7xl" role="timer" aria-live="off">{formatClock(shown)}</span>
              <span className="mt-1 text-sm text-muted-foreground" aria-live="polite">
                {complete ? "Tempo concluído" : running ? (state.mode === "timer" ? "restantes" : "focado") : "Pausado"}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            {complete ? (
              <>
                <Button size="lg" onClick={onFinish}><Square /> Finalizar sessão</Button>
                <Button size="lg" variant="outline" onClick={() => onExtend(5)}><Plus /> Mais 5 min</Button>
              </>
            ) : (
              <>
                {running ? <Button size="lg" variant="outline" onClick={onPause}><Pause /> Pausar</Button> : <Button size="lg" onClick={onResume}><Play /> Retomar</Button>}
                <Button size="lg" variant="soft" onClick={onFinish}><Square /> Finalizar</Button>
              </>
            )}
          </div>
          <p className="text-xs text-muted-foreground">Se você fechar esta página, a sessão continua de onde parou ao voltar.</p>
        </div>

        <aside className="w-full space-y-6 lg:w-96">
          <div className="space-y-2">
            <label htmlFor="focus-notes" className="font-sans text-sm font-semibold">Anotações rápidas</label>
            <Textarea id="focus-notes" rows={7} value={state.notes} maxLength={20000} onChange={(e) => onNotes(e.target.value)} placeholder="Jogue aqui o que for surgindo. Ao finalizar, você pode salvar como anotação." />
          </div>
          <MaterialPane lessonId={state.lessonId} disciplineId={state.disciplineId} />
        </aside>
      </div>
    </div>
  );
}
