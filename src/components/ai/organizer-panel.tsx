"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, CheckCircle2, ChevronDown, ListChecks, MoveRight, Plus, Pencil, ArrowDownUp, Sparkles, Undo2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Select, Textarea } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { createClient } from "@/lib/supabase/client";
import { AiRequestError, postJson } from "@/lib/ai/client";
import { describePlan, type PreviewGroup, type PreviewItem, type StoredPlan } from "@/lib/ai/plan";
import { cn } from "@/lib/utils";

interface Option { id: string; title: string }
interface Proposal { actionId: string; summary: string; preview: PreviewItem[]; dropped: number; truncated: boolean }
interface ActionRow { id: string; user_id: string; prompt: string; summary: string; plan: StoredPlan; status: string; created_at: string; applied_at: string | null }
interface HistRow { step: number; skipped_reason: string | null; entity_type: string }

const EXAMPLES = [
  "Organize esse curso em módulos, disciplinas e unidades.",
  "Distribua as tarefas abertas entre Marco e Beto.",
  "Crie um cronograma para concluirmos esse curso em dois meses.",
  "Identifique tarefas atrasadas e priorize as urgentes.",
];
const STATUS: Record<string, { label: string; cls: string }> = {
  proposed: { label: "Aguardando confirmação", cls: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  applied: { label: "Aplicada", cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" },
  undone: { label: "Desfeita", cls: "bg-muted text-muted-foreground" },
  partially_undone: { label: "Desfeita em parte", cls: "bg-muted text-muted-foreground" },
  rejected: { label: "Descartada", cls: "bg-muted text-muted-foreground" },
  failed: { label: "Falhou (nada foi alterado)", cls: "bg-destructive/15 text-destructive" },
};
const GROUPS: { id: PreviewGroup; label: string; icon: typeof Plus }[] = [
  { id: "create", label: "Será criado", icon: Plus }, { id: "rename", label: "Será renomeado", icon: Pencil },
  { id: "move", label: "Será movido", icon: MoveRight }, { id: "reorder", label: "Será reordenado", icon: ArrowDownUp },
  { id: "task", label: "Tarefas", icon: ListChecks }, { id: "event", label: "Calendário", icon: CalendarClock },
];

export function OrganizerPanel({ workspaceId, courses, disciplines, names, userId, configured }: {
  workspaceId: string; courses: Option[]; disciplines: Option[]; names: Record<string, string>; userId: string; configured: boolean;
}) {
  const supabase = useRef(createClient()).current;
  const router = useRouter();
  const [text, setText] = useState("");
  const [scope, setScope] = useState("");
  const [busy, setBusy] = useState(false);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [clarification, setClarification] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[] | null>(null);
  const [rows, setRows] = useState<ActionRow[] | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from("ai_actions").select("id, user_id, prompt, summary, plan, status, created_at, applied_at")
      .eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(20);
    setRows((data ?? []) as ActionRow[]);
  }, [supabase, workspaceId]);
  useEffect(() => { void load(); }, [load]);

  async function propose() {
    setBusy(true); setProposal(null); setClarification(null); setErrors(null);
    try {
      const r = await postJson<Proposal & { clarification?: string }>("/api/ai/organize", {
        workspaceId, request: text,
        courseId: scope.startsWith("c:") ? scope.slice(2) : null, disciplineId: scope.startsWith("d:") ? scope.slice(2) : null,
      });
      if (r.clarification) setClarification(r.clarification); else setProposal(r);
      void load();
    } catch (e) {
      if (e instanceof AiRequestError) { toast.error(e.message); } else toast.error("Não foi possível gerar a proposta.");
    } finally { setBusy(false); }
  }

  async function apply(id: string) {
    const { error } = await supabase.rpc("apply_ai_action", { p_action: id });
    if (error) {
      await supabase.rpc("ai_mark_action_failed", { p_action: id, p_error: error.message });
      toast.error("Não foi possível aplicar. Nada foi alterado: tudo é feito de uma vez ou não é feito.");
    } else {
      toast.success("Organização aplicada. Você pode desfazer pelo histórico.");
      setProposal(null); setText(""); router.refresh();
    }
    void load();
  }
  async function reject(id: string) {
    await supabase.rpc("reject_ai_action", { p_action: id });
    if (proposal?.actionId === id) setProposal(null);
    void load();
  }
  async function undo(id: string) {
    const { data, error } = await supabase.rpc("undo_ai_action", { p_action: id });
    if (error) { toast.error("Não foi possível desfazer."); return; }
    const r = data as { reverted: number; skipped: number };
    toast.success(r.skipped ? `Desfeito (${r.reverted}). ${r.skipped} ${r.skipped === 1 ? "item foi mantido" : "itens foram mantidos"} porque mudaram depois da IA.` : "Tudo desfeito.");
    router.refresh(); void load();
  }

  return (
    <div className="space-y-8">
      <section className="space-y-3 rounded-lg border bg-card p-4" aria-label="Pedir uma organização">
        <label htmlFor="org-request" className="flex items-center gap-2 text-sm font-medium"><Sparkles className="size-4 text-primary" /> O que você quer organizar?</label>
        <Textarea id="org-request" value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={2000} disabled={busy || !configured} placeholder="Descreva em linguagem natural…" />
        <div className="flex flex-wrap gap-1.5">{EXAMPLES.map((ex) => <button key={ex} onClick={() => setText(ex)} className="rounded-full border px-2.5 py-1 text-xs transition-colors hover:bg-muted">{ex}</button>)}</div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-52 flex-1 space-y-1 text-xs font-medium sm:max-w-xs">Onde a IA pode mexer
            <Select value={scope} onChange={(e) => setScope(e.target.value)} disabled={busy}>
              <option value="">Todo o espaço</option>
              {courses.length > 0 && <optgroup label="Curso">{courses.map((c) => <option key={c.id} value={`c:${c.id}`}>{c.title}</option>)}</optgroup>}
              {disciplines.length > 0 && <optgroup label="Disciplina">{disciplines.map((d) => <option key={d.id} value={`d:${d.id}`}>{d.title}</option>)}</optgroup>}
            </Select>
          </label>
          <Button onClick={propose} loading={busy} disabled={text.trim().length < 3 || !configured}>{busy ? "Analisando…" : "Propor organização"}</Button>
        </div>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><ShieldCheck className="size-3.5" /> A IA só propõe. Nada muda sem a sua confirmação, e nada é excluído de forma definitiva.</p>
      </section>

      {clarification && <div className="rounded-lg border bg-surface/60 p-4 text-sm" role="status"><p className="font-medium">A IA precisa de um detalhe:</p><p className="mt-1">{clarification}</p></div>}
      {errors && <ul className="text-sm text-destructive">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}

      {proposal && (
        <section className="space-y-4 rounded-lg border-2 border-primary/40 bg-card p-5" aria-label="Prévia da proposta">
          <div><p className="text-xs font-semibold uppercase tracking-wide text-primary dark:text-secondary">Prévia · nada foi alterado ainda</p><p className="mt-1 font-display text-lg font-semibold">{proposal.summary}</p></div>
          <Preview items={proposal.preview} />
          {(proposal.dropped > 0 || proposal.truncated) && (
            <p className="text-xs text-muted-foreground">{proposal.dropped > 0 && `${proposal.dropped} ${proposal.dropped === 1 ? "operação desnecessária foi descartada. " : "operações desnecessárias foram descartadas. "}`}{proposal.truncated && "O espaço é grande: a IA viu só parte dele."}</p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => reject(proposal.actionId)}>Descartar</Button>
            <Confirm label={`Aplicar ${proposal.preview.length} ${proposal.preview.length === 1 ? "alteração" : "alterações"}`} onConfirm={() => apply(proposal.actionId)} />
          </div>
        </section>
      )}

      <section aria-labelledby="hist" className="space-y-3">
        <h2 id="hist" className="font-display text-lg font-semibold">Histórico de organizações</h2>
        {rows === null ? <Skeleton className="h-20" /> : rows.length === 0 ? (
          <p className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">Quando você (ou o Beto, ou o Marco) pedir uma organização, ela fica registrada aqui, com opção de desfazer.</p>
        ) : <ul className="space-y-2">{rows.map((r) => <HistoryItem key={r.id} row={r} mine={r.user_id === userId} who={names[r.user_id] ?? "Alguém"} onApply={() => apply(r.id)} onReject={() => reject(r.id)} onUndo={() => undo(r.id)} />)}</ul>}
      </section>
    </div>
  );
}

function Confirm({ label, onConfirm }: { label: string; onConfirm: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}><CheckCircle2 /> {label}</Button>
      <ConfirmDialog open={open} onClose={() => setOpen(false)} title="Aplicar esta organização?" confirmLabel="Aplicar" onConfirm={async () => { await onConfirm(); setOpen(false); }}>
        Tudo será feito de uma vez: se algo falhar, nada é alterado. Você poderá desfazer pelo histórico, e nada é excluído de forma definitiva. Quem mais está no espaço será avisado.
      </ConfirmDialog>
    </>
  );
}

function Preview({ items }: { items: PreviewItem[] }) {
  return (
    <div className="space-y-4">
      {GROUPS.map((g) => {
        const list = items.filter((i) => i.group === g.id);
        if (list.length === 0) return null;
        return (
          <div key={g.id}>
            <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground"><g.icon className="size-3.5" /> {g.label} ({list.length})</p>
            <ul className="space-y-1.5">{list.map((i, n) => (
              <li key={n} className="rounded-md bg-muted/50 px-3 py-2 text-sm"><span className="font-medium">{i.title}</span>{i.detail && <span className="text-muted-foreground"> · {i.detail}</span>}{i.why && <span className="mt-0.5 block text-xs text-muted-foreground">Por quê: {i.why}</span>}</li>
            ))}</ul>
          </div>
        );
      })}
    </div>
  );
}

function HistoryItem({ row, mine, who, onApply, onReject, onUndo }: { row: ActionRow; mine: boolean; who: string; onApply: () => void; onReject: () => void; onUndo: () => Promise<void> }) {
  const supabase = useRef(createClient()).current;
  const [open, setOpen] = useState(false);
  const [undoOpen, setUndoOpen] = useState(false);
  const [skipped, setSkipped] = useState<HistRow[]>([]);
  const st = STATUS[row.status] ?? STATUS.failed;
  const date = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(row.applied_at ?? row.created_at));

  useEffect(() => {
    if (open && row.status === "partially_undone") {
      supabase.from("ai_action_history").select("step, skipped_reason, entity_type").eq("action_id", row.id).not("skipped_reason", "is", null).then(({ data }) => setSkipped((data ?? []) as HistRow[]));
    }
  }, [open, row.id, row.status, supabase]);

  return (
    <li className="rounded-lg border bg-card">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-start gap-3 p-3 text-left">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{row.summary || row.prompt}</p>
          <p className="truncate text-xs text-muted-foreground">{who} · {date} · “{row.prompt}”</p>
        </div>
        <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium", st.cls)}>{st.label}</span>
        <ChevronDown className={cn("mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="space-y-3 border-t p-3">
          <Preview items={describePlan(row.plan)} />
          {skipped.length > 0 && <p className="rounded-md bg-amber-500/10 p-2 text-xs">{skipped.length} {skipped.length === 1 ? "item foi mantido" : "itens foram mantidos"} porque {skipped.length === 1 ? "foi alterado" : "foram alterados"} depois da IA.</p>}
          <div className="flex flex-wrap justify-end gap-2">
            {row.status === "proposed" && mine && <><Button variant="ghost" size="sm" onClick={onReject}>Descartar</Button><Confirm label="Aplicar" onConfirm={async () => onApply()} /></>}
            {row.status === "proposed" && !mine && <p className="text-xs text-muted-foreground">Só {who} pode aplicar esta proposta.</p>}
            {(row.status === "applied" || row.status === "partially_undone") && <Button variant="outline" size="sm" onClick={() => setUndoOpen(true)}><Undo2 /> Desfazer</Button>}
          </div>
          <ConfirmDialog open={undoOpen} onClose={() => setUndoOpen(false)} title="Desfazer esta organização?" confirmLabel="Desfazer" onConfirm={async () => { await onUndo(); setUndoOpen(false); }}>
            O que a IA criou sai da biblioteca (fica guardado no histórico) e o que ela renomeou, moveu ou reordenou volta como era. Itens que alguém alterou depois da IA são mantidos como estão.
          </ConfirmDialog>
        </div>
      )}
    </li>
  );
}
