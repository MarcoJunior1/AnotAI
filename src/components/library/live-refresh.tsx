"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { uniqueChannel } from "@/lib/realtime";

const TYPES = new Set(["course", "discipline", "unit", "lesson", "document", "material"]);

/**
 * Atualiza as listas da biblioteca quando OUTRA pessoa cria ou remove algo no espaço.
 * Cobre criações e exclusões (o que gera atividade); reordenar ou renomear aparece no próximo carregamento.
 */
export function LiveRefresh({ workspaceId, userId }: { workspaceId: string; userId: string }) {
  const router = useRouter();
  useEffect(() => {
    const supabase = createClient();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const channel = uniqueChannel(supabase, `library-live:${workspaceId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "activity_logs", filter: `workspace_id=eq.${workspaceId}` }, (p) => {
        const row = p.new as { actor_id: string | null; entity_type: string; action: string };
        if (row.actor_id === userId || !TYPES.has(row.entity_type)) return;
        if (row.action === "document.edited") return;
        clearTimeout(timer);
        timer = setTimeout(() => router.refresh(), 400);
      }).subscribe();
    return () => { clearTimeout(timer); void supabase.removeChannel(channel); };
  }, [workspaceId, userId, router]);
  return null;
}
