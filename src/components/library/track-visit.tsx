"use client";

import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

/** Registra “continuar de onde parei” do usuário (último item aberto). Silencioso se falhar. */
export function TrackVisit({ type, title, href }: { type: string; title: string; href: string }) {
  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data }) => {
      if (!data.user) return;
      supabase.from("profiles")
        .update({ last_visited: { type, title, href, at: new Date().toISOString() } })
        .eq("id", data.user.id)
        .then(() => undefined);
    });
  }, [type, title, href]);
  return null;
}
