"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  IDLE, elapsedMs, extend as extendTimer, isComplete, parseStored, pause as pauseState, resume as resumeState, start,
  type FocusState, type StartConfig,
} from "@/lib/focus/timer";

/** Sessão de foco: estado puro (lib/focus/timer) + persistência no navegador + relógio de tela. */
export function useFocus(storageKey: string) {
  const [state, setState] = useState<FocusState>(IDLE);
  const [ready, setReady] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const stateRef = useRef(state); stateRef.current = state;

  useEffect(() => {
    try { const s = parseStored(localStorage.getItem(storageKey)); if (s) setState(s); } catch {}
    setReady(true);
  }, [storageKey]);

  useEffect(() => {
    if (!ready) return;
    try {
      if (state.status === "idle") localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {}
  }, [state, ready, storageKey]);

  useEffect(() => {
    if (state.status !== "running") return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [state.status]);

  // sessão aberta em outra aba/janela: acompanha
  useEffect(() => {
    const onStorage = (e: StorageEvent) => { if (e.key === storageKey) setState(parseStored(e.newValue) ?? IDLE); };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [storageKey]);

  // avisa antes de fechar a página com a sessão correndo
  useEffect(() => {
    if (state.status !== "running") return;
    const handler = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [state.status]);

  const begin = useCallback((cfg: StartConfig) => { setNow(Date.now()); setState(start(cfg, Date.now())); }, []);
  const pause = useCallback(() => setState((s) => pauseState(s, Date.now())), []);
  const resume = useCallback(() => { setNow(Date.now()); setState((s) => resumeState(s, Date.now())); }, []);
  const extend = useCallback((min: number) => setState((s) => extendTimer(s, min)), []);
  const setNotes = useCallback((notes: string) => setState((s) => ({ ...s, notes: notes.slice(0, 20000) })), []);
  const reset = useCallback(() => setState(IDLE), []);

  const t = state.status === "running" ? now : Date.now();
  return {
    state, ready, now: t, elapsed: elapsedMs(state, t), complete: state.status !== "idle" && isComplete(state, t),
    begin, pause, resume, extend, setNotes, reset,
  };
}

/** Sinal sonoro curto ao fim do temporizador (silencioso se o navegador bloquear). */
export function playChime() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [660, 880].forEach((freq, i) => {
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.frequency.value = freq; osc.connect(gain); gain.connect(ctx.destination);
      const t0 = ctx.currentTime + i * 0.25;
      gain.gain.setValueAtTime(0.0001, t0); gain.gain.exponentialRampToValueAtTime(0.15, t0 + 0.02); gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.4);
      osc.start(t0); osc.stop(t0 + 0.45);
    });
    setTimeout(() => void ctx.close(), 1200);
  } catch {}
}
