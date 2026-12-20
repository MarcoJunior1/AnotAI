"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Eye, History, RotateCcw, Save } from "lucide-react";
import type { JSONContent } from "@tiptap/react";
import { createClient } from "@/lib/supabase/client";
import { relativeTime } from "@/lib/utils";
import type { MemberLite, VersionRow } from "@/lib/data/collab-types";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { VersionPreview } from "./version-preview";

const REASON: Record<VersionRow["reason"], string> = {
  auto: "Automática", manual: "Salva manualmente", before_restore: "Antes de restaurar",
};

interface Props {
  documentId: string;
  members: MemberLite[];
  /** grava o conteúdo atual no banco antes de criar uma versão manual */
  flushContent: () => Promise<boolean>;
  onRestore: (versionId: string) => Promise<boolean>;
}

export function HistoryPanel({ documentId, members, flushContent, onRestore }: Props) {
  const supabase = useMemo(() => createClient(), []);
  const [versions, setVersions] = useState<VersionRow[] | null>(null);
  const [label, setLabel] = useState("");
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState<{ id: string; title: string; content: JSONContent } | null>(null);
  const [loadingPreview, setLoadingPreview] = useState<string | null>(null);
  const [restoreId, setRestoreId] = useState<string | null>(null);
  const names = useMemo(() => new Map(members.map((m) => [m.id, m.name])), [members]);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("document_versions")
      .select("id, title, reason, label, created_by, created_at")
      .eq("document_id", documentId).order("created_at", { ascending: false }).limit(100);
    if (error) { toast.error("Não foi possível carregar o histórico."); setVersions([]); return; }
    setVersions((data ?? []) as VersionRow[]);
  }, [supabase, documentId]);

  useEffect(() => { void load(); }, [load]);

  async function saveNow() {
    setSaving(true);
    try {
      if (!(await flushContent())) { toast.error("Não foi possível gravar o conteúdo atual."); return; }
      const { error } = await supabase.rpc("create_document_version", {
        p_doc: documentId, p_reason: "manual", p_label: label.trim() || null,
      });
      if (error) { toast.error("Não foi possível salvar a versão."); return; }
      setLabel("");
      toast.success("Versão salva");
      await load();
    } finally { setSaving(false); }
  }

  async function show(v: VersionRow) {
    if (preview?.id === v.id) { setPreview(null); return; }
    setLoadingPreview(v.id);
    const { data, error } = await supabase.from("document_versions").select("content").eq("id", v.id).single();
    setLoadingPreview(null);
    if (error || !data) { toast.error("Não foi possível abrir a versão."); return; }
    setPreview({ id: v.id, title: v.title, content: data.content as JSONContent });
  }

  return (
    <div className="space-y-4">
      <form onSubmit={(e) => { e.preventDefault(); void saveNow(); }} className="space-y-2 rounded-lg border bg-surface p-3">
        <label htmlFor="version-label" className="text-sm font-medium">Salvar versão agora</label>
        <input
          id="version-label" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120}
          placeholder="Nome opcional (ex.: Fim da unidade 1)" className="h-9 w-full rounded-md border bg-card px-3 text-sm"
        />
        <Button type="submit" size="sm" loading={saving}><Save /> Salvar versão</Button>
        <p className="text-xs text-muted-foreground">Versões automáticas são criadas durante a edição, no máximo uma a cada 10 minutos.</p>
      </form>

      {versions === null ? (
        <div className="space-y-2"><Skeleton className="h-14" /><Skeleton className="h-14" /></div>
      ) : versions.length === 0 ? (
        <EmptyState icon={History} title="Ainda não há versões">
          A primeira versão automática aparece alguns minutos depois que alguém editar a anotação.
        </EmptyState>
      ) : (
        <ol className="space-y-2">
          {versions.map((v) => (
            <li key={v.id} className="space-y-2 rounded-lg border bg-card p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 text-sm">
                  <p className="truncate font-medium">{v.label ?? v.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {REASON[v.reason]} · {v.created_by ? names.get(v.created_by) ?? "Alguém" : "Sistema"} ·{" "}
                    <time dateTime={v.created_at}>{relativeTime(v.created_at)}</time>
                  </p>
                </div>
                <div className="flex shrink-0">
                  <Button variant="ghost" size="icon" className="size-8" aria-label="Ver esta versão" aria-pressed={preview?.id === v.id}
                    loading={loadingPreview === v.id} onClick={() => void show(v)}><Eye /></Button>
                  <Button variant="ghost" size="icon" className="size-8" aria-label="Restaurar esta versão" onClick={() => setRestoreId(v.id)}><RotateCcw /></Button>
                </div>
              </div>
              {preview?.id === v.id && (
                <div className="max-h-72 overflow-y-auto rounded-md border bg-background p-3"><VersionPreview content={preview.content} /></div>
              )}
            </li>
          ))}
        </ol>
      )}

      <ConfirmDialog
        open={!!restoreId} onClose={() => setRestoreId(null)} confirmLabel="Restaurar" title="Restaurar esta versão?"
        onConfirm={async () => { if (restoreId && (await onRestore(restoreId))) { setRestoreId(null); await load(); } }}
      >
        O texto atual é substituído pelo da versão, para todos que estão no documento. Antes disso, o estado atual é guardado
        no histórico, então nada se perde e você pode voltar. Os comentários não são afetados.
      </ConfirmDialog>
    </div>
  );
}
