"use client";

import { useEffect, useState } from "react";
import type { ProviderStatus, SaveStatus, SupabaseYjsProvider } from "@/lib/collab/supabase-provider";

export interface PresenceUser { id: string; name: string; color: string }

/** Reflete o estado do provider (conexão, gravação, carregamento) no React. */
export function useProviderState(provider: SupabaseYjsProvider) {
  const [status, setStatus] = useState<ProviderStatus>(provider.status);
  const [save, setSave] = useState<SaveStatus>(provider.saveStatus);
  const [synced, setSynced] = useState(provider.synced);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const offs = [
      provider.on("status", setStatus),
      provider.on("save", setSave),
      provider.on("synced", (v) => { setSynced(v); setLoadError(null); }),
      provider.on("load-error", setLoadError),
    ];
    return () => offs.forEach((off) => off());
  }, [provider]);

  return { status, save, synced, loadError };
}

/** Quem mais está no documento agora (uma entrada por pessoa, mesmo com várias abas abertas). */
export function usePresence(provider: SupabaseYjsProvider): PresenceUser[] {
  const [users, setUsers] = useState<PresenceUser[]>([]);
  useEffect(() => {
    const read = () => {
      const seen = new Map<string, PresenceUser>();
      provider.awareness.getStates().forEach((state, clientId) => {
        const u = state.user as PresenceUser | undefined;
        if (clientId !== provider.doc.clientID && u?.id && !seen.has(u.id)) seen.set(u.id, u);
      });
      setUsers([...seen.values()]);
    };
    read();
    provider.awareness.on("change", read);
    return () => provider.awareness.off("change", read);
  }, [provider]);
  return users;
}
