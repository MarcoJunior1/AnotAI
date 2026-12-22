"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Circle, Loader2, RefreshCw, Subtitles, FileX2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/select";
import { createClient } from "@/lib/supabase/client";
import { AiRequestError, postJson, sleep } from "@/lib/ai/client";
import type { IndexStatus, IndexStepResult, SourceState, SourceStatus } from "@/lib/ai/indexer-types";
import { cn } from "@/lib/utils";

const STATE: Record<SourceState, { label: string; icon: typeof Circle; cls: string }> = {
  ready: { label: "Lido pela IA", icon: CheckCircle2, cls: "text-emerald-600 dark:text-emerald-400" },
  pending: { label: "Aguardando indexação", icon: Circle, cls: "text-muted-foreground" },
  processing: { label: "Indexando…", icon: Loader2, cls: "text-primary animate-spin" },
  failed: { label: "Falhou", icon: AlertCircle, cls: "text-destructive" },
  unsupported: { label: "Não suportado", icon: FileX2, cls: "text-amber-600 dark:text-amber-400" },
};

export function SourcesPanel({ disciplineId, workspaceId, onStatus }: { disciplineId: string; workspaceId: string; onStatus: (s: IndexStatus) => void }) {
  const [status, setStatus] = useState<IndexStatus | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<IndexStepResult["working"] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const stopRef = useRef(false);
  const startedRef = useRef(false);
  const [transcriptFor, setTranscriptFor] = useState<SourceStatus | null>(null);

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/ai/index?disciplineId=${disciplineId}`);
    if (!res.ok) { setStatus({ sources: [], pending: 0, failed: 0, unsupported: 0, ready: 0 }); return null; }
    const s = (await res.json()) as IndexStatus;
    setStatus(s); onStatus(s);
    return s;
  }, [disciplineId, onStatus]);

  const run = useCallback(async (force = false) => {
    if (running) return;
    setRunning(true); stopRef.current = false; setNote(null);
    try {
      for (let i = 0; i < 500 && !stopRef.current; i++) {
        const r = await postJson<IndexStepResult>("/api/ai/index", { disciplineId, force: force && i === 0 });
        setProgress(r.working ?? null);
        if (r.message) setNote(r.message);
        if (i % 3 === 0 || r.done) await refresh();
        if (r.done) { toast.success("Material indexado. A IA já pode consultá-lo."); break; }
        if (r.nextDelayMs > 0) await sleep(Math.min(r.nextDelayMs, 60_000));
      }
    } catch (e) {
      toast.error(e instanceof AiRequestError ? e.message : "A indexação foi interrompida.");
    } finally {
      setRunning(false); setProgress(null); await refresh();
    }
  }, [disciplineId, refresh, running]);

  useEffect(() => {
    void refresh().then((s) => { if (s && s.pending > 0 && !startedRef.current) { startedRef.current = true; void run(); } });
    return () => { stopRef.current = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!status) return <div className="space-y-2"><Skeleton className="h-10" /><Skeleton className="h-10" /><Skeleton className="h-10" /></div>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-prose text-sm text-muted-foreground">
          O tutor só consulta o que está <strong>indexado</strong>. Novas anotações e materiais são lidos automaticamente; arquivos escaneados e imagens ainda não são suportados.
        </p>
        <div className="flex gap-2">
          {running ? <Button variant="outline" size="sm" onClick={() => { stopRef.current = true; }}>Pausar</Button>
            : <Button size="sm" onClick={() => run(false)} disabled={status.pending === 0}><RefreshCw /> Indexar pendentes{status.pending ? ` (${status.pending})` : ""}</Button>}
          {!running && (status.failed > 0 || status.unsupported > 0) && <Button size="sm" variant="ghost" onClick={() => run(true)}>Tentar de novo</Button>}
        </div>
      </div>

      {running && (
        <div className="rounded-md border bg-surface/50 p-3 text-sm" role="status">
          <p className="flex items-center gap-2"><Loader2 className="size-4 animate-spin" /> {progress ? <>Lendo “{progress.title}” — {progress.indexed} de {progress.total} trechos</> : "Preparando…"}</p>
          <p className="mt-1 text-xs text-muted-foreground">O plano gratuito limita a velocidade; fontes grandes podem levar alguns minutos. Pode navegar: o progresso é salvo.</p>
        </div>
      )}
      {note && <p className="text-xs text-amber-700 dark:text-amber-400" role="status">{note}</p>}

      {status.sources.length === 0 ? (
        <p className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">Esta disciplina ainda não tem anotações nem materiais. Adicione conteúdo nas aulas e volte aqui.</p>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {status.sources.map((s) => {
            const st = STATE[s.state];
            return (
              <li key={`${s.type}${s.id}`} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                <st.icon className={cn("size-4 shrink-0", st.cls)} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{s.title}</p>
                  <p className="truncate text-xs text-muted-foreground">{s.label} · {st.label}{s.state === "ready" ? ` · ${s.chunkCount} trechos` : ""}{s.error && s.state !== "ready" ? ` — ${s.error}` : ""}</p>
                </div>
                {s.type === "material" && s.label === "Vídeo" && (
                  <Button size="sm" variant="outline" onClick={() => setTranscriptFor(s)}><Subtitles /> Transcrição</Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <TranscriptDialog source={transcriptFor} workspaceId={workspaceId} onClose={() => setTranscriptFor(null)} onSaved={() => { setTranscriptFor(null); void refresh().then((s) => s && s.pending > 0 && void run()); }} />
    </div>
  );
}

function TranscriptDialog({ source, workspaceId, onClose, onSaved }: { source: SourceStatus | null; workspaceId: string; onClose: () => void; onSaved: () => void }) {
  const supabase = useRef(createClient()).current;
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!source) return;
    setLoading(true); setText("");
    supabase.from("material_transcripts").select("body").eq("material_id", source.id).maybeSingle()
      .then(({ data }) => { setText((data?.body as string) ?? ""); setLoading(false); });
  }, [source, supabase]);

  async function save() {
    if (!source) return;
    setSaving(true);
    const body = text.trim();
    const { error } = body
      ? await supabase.from("material_transcripts").upsert({ material_id: source.id, workspace_id: workspaceId, body }, { onConflict: "material_id" })
      : await supabase.from("material_transcripts").delete().eq("material_id", source.id);
    setSaving(false);
    if (error) { toast.error("Não foi possível salvar a transcrição."); return; }
    toast.success(body ? "Transcrição salva. A IA vai lê-la agora." : "Transcrição removida.");
    onSaved();
  }

  return (
    <Dialog open={!!source} onClose={onClose} title="Transcrição do vídeo" description="Cole a transcrição que você tem acesso (legenda do YouTube, anotações, texto da aula). A IA só estuda o que você colar aqui.">
      <div className="space-y-4">
        {loading ? <Skeleton className="h-48" /> : <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={10} maxLength={400000} placeholder="Cole a transcrição…" aria-label="Transcrição" />}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button onClick={save} loading={saving}>Salvar</Button>
        </div>
      </div>
    </Dialog>
  );
}
