"use client";

import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

const EVERY_MS = 2 * 60 * 1000;

/**
 * Gera os lembretes de eventos e prazos da pessoa (viram notificações internas) enquanto o app está aberto.
 * Para receber lembretes com o app fechado, é preciso agendar a função no banco (veja o README).
 */
export function useReminders(userId: string) {
  useEffect(() => {
    const supabase = createClient();
    let stopped = false;
    const run = () => { if (!stopped && document.visibilityState === "visible") void supabase.rpc("process_my_reminders"); };
    run();
    const timer = setInterval(run, EVERY_MS);
    document.addEventListener("visibilitychange", run);
    return () => { stopped = true; clearInterval(timer); document.removeEventListener("visibilitychange", run); };
  }, [userId]);
}
