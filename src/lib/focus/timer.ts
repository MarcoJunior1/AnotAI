// Máquina de estados do modo concentração. Funções puras: o tempo vem sempre de `now` (ms desde a época),
// nunca de contadores incrementais, então abas em segundo plano ou recarregamentos não causam deriva.

export type FocusMode = "timer" | "stopwatch";
export type FocusStatus = "idle" | "running" | "paused";

export interface FocusState {
  status: FocusStatus;
  mode: FocusMode;
  /** Duração planejada do temporizador (ms); null no cronômetro. */
  plannedMs: number | null;
  /** Tempo focado acumulado nos trechos já encerrados (ms). */
  accumulatedMs: number;
  /** Início do trecho em andamento (null se parado). */
  segmentStart: number | null;
  /** Início da sessão (primeiro "iniciar"). */
  startedAt: number | null;
  goal: string;
  disciplineId: string | null;
  lessonId: string | null;
  notes: string;
}

export const IDLE: FocusState = {
  status: "idle", mode: "timer", plannedMs: 25 * 60000, accumulatedMs: 0, segmentStart: null, startedAt: null,
  goal: "", disciplineId: null, lessonId: null, notes: "",
};

export interface StartConfig {
  mode: FocusMode; plannedMinutes?: number; goal?: string; disciplineId?: string | null; lessonId?: string | null;
}

export function start(cfg: StartConfig, now: number): FocusState {
  const planned = cfg.mode === "timer" ? Math.round((cfg.plannedMinutes ?? 25) * 60000) : null;
  return {
    status: "running", mode: cfg.mode, plannedMs: planned, accumulatedMs: 0, segmentStart: now, startedAt: now,
    goal: (cfg.goal ?? "").trim(), disciplineId: cfg.disciplineId ?? null, lessonId: cfg.lessonId ?? null, notes: "",
  };
}

/** Tempo focado até `now` (no temporizador, nunca passa do planejado). */
export function elapsedMs(s: FocusState, now: number): number {
  const live = s.status === "running" && s.segmentStart !== null ? Math.max(0, now - s.segmentStart) : 0;
  const total = s.accumulatedMs + live;
  return s.plannedMs !== null ? Math.min(total, s.plannedMs) : total;
}

export function remainingMs(s: FocusState, now: number): number | null {
  return s.plannedMs === null ? null : Math.max(0, s.plannedMs - elapsedMs(s, now));
}

export function isComplete(s: FocusState, now: number): boolean {
  return s.plannedMs !== null && elapsedMs(s, now) >= s.plannedMs;
}

export function pause(s: FocusState, now: number): FocusState {
  if (s.status !== "running") return s;
  return { ...s, status: "paused", accumulatedMs: elapsedMs(s, now), segmentStart: null };
}

export function resume(s: FocusState, now: number): FocusState {
  if (s.status !== "paused") return s;
  return { ...s, status: "running", segmentStart: now };
}

/** Soma tempo ao temporizador (ex.: "+5 min" quando termina). */
export function extend(s: FocusState, minutes: number): FocusState {
  if (s.plannedMs === null) return s;
  return { ...s, plannedMs: s.plannedMs + Math.round(minutes * 60000) };
}

export interface SessionRecord {
  startedAt: Date; endedAt: Date; durationSeconds: number; mode: FocusMode; plannedSeconds: number | null;
}

/** Dados para gravar a sessão ao finalizar. A duração nunca excede o tempo decorrido real. */
export function finish(s: FocusState, now: number): SessionRecord | null {
  if (s.status === "idle" || s.startedAt === null) return null;
  const wall = Math.max(0, now - s.startedAt);
  const focused = Math.min(elapsedMs(s, now), wall);
  return {
    startedAt: new Date(s.startedAt), endedAt: new Date(now), durationSeconds: Math.floor(focused / 1000),
    mode: s.mode, plannedSeconds: s.plannedMs !== null ? Math.round(s.plannedMs / 1000) : null,
  };
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), sec = total % 60;
  const mm = String(m).padStart(2, "0"), ss = String(sec).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Lê o estado salvo no navegador, descartando qualquer coisa inválida. */
export function parseStored(raw: string | null): FocusState | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<FocusState>;
    const num = (x: unknown) => typeof x === "number" && Number.isFinite(x);
    if (v.status !== "running" && v.status !== "paused") return null;
    if (v.mode !== "timer" && v.mode !== "stopwatch") return null;
    if (!num(v.accumulatedMs) || !num(v.startedAt)) return null;
    if (v.status === "running" && !num(v.segmentStart)) return null;
    if (v.mode === "timer" && !num(v.plannedMs)) return null;
    return {
      status: v.status, mode: v.mode, plannedMs: v.mode === "timer" ? (v.plannedMs as number) : null,
      accumulatedMs: Math.max(0, v.accumulatedMs as number), segmentStart: v.status === "running" ? (v.segmentStart as number) : null,
      startedAt: v.startedAt as number, goal: String(v.goal ?? "").slice(0, 300),
      disciplineId: typeof v.disciplineId === "string" ? v.disciplineId : null,
      lessonId: typeof v.lessonId === "string" ? v.lessonId : null, notes: String(v.notes ?? "").slice(0, 20000),
    };
  } catch { return null; }
}
