"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import type { Editor } from "@tiptap/react";
import { createClient } from "@/lib/supabase/client";
import type { SupabaseYjsProvider } from "@/lib/collab/supabase-provider";

const DEBOUNCE_MS = 3000;
const MAX_WAIT_MS = 15000;

interface Args {
  provider: SupabaseYjsProvider;
  editor: Editor | null;
  documentId: string;
  getTitle: () => string;
  onSaved?: () => void;
}

/**
 * Grava a PROJEÇÃO do documento (título, JSON e texto simples em `documents`) para busca, IA, prévias e
 * versões. O estado de verdade é o log Yjs; aqui só entra quem editou, e só depois que o estado
 * foi carregado, para uma aba desatualizada nunca gravar texto velho por cima.
 */
export function useContentSync({ provider, editor, documentId, getTitle, onSaved }: Args) {
  const supabase = useMemo(() => createClient(), []);
  const s = useRef({ dirty: false, timer: undefined as ReturnType<typeof setTimeout> | undefined,
    max: undefined as ReturnType<typeof setTimeout> | undefined, inflight: null as Promise<boolean> | null });
  const latest = useRef({ editor, getTitle, onSaved });
  latest.current = { editor, getTitle, onSaved };

  const clearTimers = () => { clearTimeout(s.current.timer); clearTimeout(s.current.max); s.current.max = undefined; };

  const run = useCallback((): Promise<boolean> => {
    clearTimers();
    const ed = latest.current.editor;
    if (!ed || ed.isDestroyed || !provider.synced || !s.current.dirty) return Promise.resolve(true);
    s.current.dirty = false;
    const p = (async () => {
      const { error } = await supabase.rpc("sync_document_content", {
        p_id: documentId,
        p_title: latest.current.getTitle(),
        p_content: ed.getJSON(),
        p_text: ed.getText({ blockSeparator: "\n" }),
      });
      s.current.inflight = null;
      if (error) {
        s.current.dirty = true;
        s.current.timer = setTimeout(() => void run(), 8000);
        return false;
      }
      latest.current.onSaved?.();
      if (s.current.dirty) schedule();
      return true;
    })();
    s.current.inflight = p;
    return p;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider, supabase, documentId]);

  const schedule = useCallback(() => {
    s.current.dirty = true;
    clearTimeout(s.current.timer);
    s.current.timer = setTimeout(() => void run(), DEBOUNCE_MS);
    s.current.max ??= setTimeout(() => void run(), MAX_WAIT_MS);
  }, [run]);

  /** Grava agora e espera terminar (usado antes de salvar/restaurar versões). */
  const flush = useCallback(async () => {
    if (s.current.inflight) await s.current.inflight;
    return run();
  }, [run]);

  useEffect(() => {
    const off = provider.on("local-change", schedule);
    const onHide = () => { if (document.visibilityState === "hidden") { void run(); void provider.flush(); } };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      off();
      document.removeEventListener("visibilitychange", onHide);
      clearTimers();
      void run(); // navegação interna: grava o que faltou
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider, schedule, run]);

  return { schedule, flush, isDirty: () => s.current.dirty || !!s.current.inflight };
}
