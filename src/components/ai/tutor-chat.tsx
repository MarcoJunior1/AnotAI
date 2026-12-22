"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowUp, BookOpen, FileText, Globe, Library, MessageSquarePlus, Square, Video } from "lucide-react";
import { AnswerMarkdown } from "./answer-markdown";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { createClient } from "@/lib/supabase/client";
import { readNdjson } from "@/lib/ai/client";
import type { ChatEvent } from "@/lib/ai/stream";
import type { ExternalSource, SourceRef } from "@/lib/ai/types";
import { cn } from "@/lib/utils";

type Mode = "library" | "external";
interface Conversation { id: string; title: string; updated_at: string }
interface Msg { key: string; role: "user" | "assistant"; content: string; mode: Mode; sources: SourceRef[] | null; external: ExternalSource[]; error?: boolean }

const SUGGESTIONS = [
  "Faça um resumo desta disciplina com os conceitos principais.",
  "Quais são as ideias mais importantes para eu revisar antes de uma prova?",
  "Explique com uma analogia o conceito que mais costuma gerar dúvida.",
];

export function TutorChat({ disciplineId, disciplineTitle, pending, onOpenSources }: {
  disciplineId: string; disciplineTitle: string; pending: number; onOpenSources: () => void;
}) {
  const supabase = useRef(createClient()).current;
  const [convs, setConvs] = useState<Conversation[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [mode, setMode] = useState<Mode>("library");      // sempre começa restrito à biblioteca
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<string | null>(null);
  activeRef.current = activeId;

  const loadConvs = useCallback(async () => {
    const { data } = await supabase.from("ai_conversations").select("id, title, updated_at")
      .eq("discipline_id", disciplineId).is("deleted_at", null).order("updated_at", { ascending: false }).limit(30);
    setConvs((data ?? []) as Conversation[]);
  }, [supabase, disciplineId]);
  useEffect(() => { void loadConvs(); }, [loadConvs]);

  async function open(id: string | null) {
    if (busy) return;
    setActiveId(id);
    setMessages([]);
    if (!id) return;
    setLoadingMsgs(true);
    const { data } = await supabase.from("ai_messages").select("id, role, content, mode, sources, external_sources").eq("conversation_id", id).order("id");
    setMessages(((data ?? []) as { id: number; role: "user" | "assistant"; content: string; mode: Mode; sources: SourceRef[]; external_sources: ExternalSource[] }[])
      .map((m) => ({ key: `m${m.id}`, role: m.role, content: m.content, mode: m.mode, sources: m.sources ?? [], external: m.external_sources ?? [] })));
    setLoadingMsgs(false);
  }

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [messages]);

  async function send(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    setInput("");
    setBusy(true);
    const sentMode = mode;
    const pendingKey = `a${Date.now()}`;
    setMessages((m) => [...m, { key: `u${Date.now()}`, role: "user", content: message, mode: sentMode, sources: [], external: [] },
      { key: pendingKey, role: "assistant", content: "", mode: sentMode, sources: null, external: [] }]);
    const patch = (p: Partial<Msg>) => setMessages((ms) => ms.map((x) => (x.key === pendingKey ? { ...x, ...p } : x)));

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let text_ = "";
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: ctrl.signal,
        body: JSON.stringify({ disciplineId, conversationId: activeRef.current ?? undefined, message, mode: sentMode }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        patch({ content: j.error ?? "Não foi possível obter a resposta.", sources: [], error: true });
        return;
      }
      for await (const ev of readNdjson<ChatEvent>(res)) {
        if (ev.t === "meta") { if (!activeRef.current) { setActiveId(ev.conversationId); activeRef.current = ev.conversationId; } }
        else if (ev.t === "delta") { text_ += ev.text; patch({ content: text_ }); }
        else if (ev.t === "done") patch({ content: ev.content, sources: ev.sources, external: ev.externalSources });
        else if (ev.t === "error") patch({ content: text_ ? `${text_}\n\n${ev.message}` : ev.message, sources: [], error: !text_ });
      }
    } catch (e) {
      if ((e as Error).name === "AbortError") patch({ content: (text_ || "") + "\n\n_(interrompido)_", sources: [] });
      else patch({ content: "A conexão foi interrompida. Tente enviar de novo.", sources: [], error: true });
    } finally {
      setBusy(false);
      abortRef.current = null;
      setMessages((ms) => ms.map((x) => (x.sources === null ? { ...x, sources: [] } : x)));
      void loadConvs();
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[220px_1fr]">
      <aside className="space-y-2 lg:max-h-[calc(100dvh-16rem)] lg:overflow-y-auto" aria-label="Conversas">
        <Button variant="outline" size="sm" className="w-full justify-start" onClick={() => open(null)} disabled={busy}>
          <MessageSquarePlus /> Nova conversa
        </Button>
        {convs === null ? <Skeleton className="h-16" /> : convs.length === 0 ? (
          <p className="px-1 text-xs text-muted-foreground">Suas conversas aparecem aqui. Só você as vê.</p>
        ) : (
          <ul className="space-y-1">
            {convs.map((c) => (
              <li key={c.id}>
                <button onClick={() => open(c.id)} className={cn("w-full truncate rounded-md px-2.5 py-2 text-left text-sm transition-colors hover:bg-muted", c.id === activeId && "bg-surface font-medium")}>
                  {c.title}
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>

      <section className="flex min-h-[28rem] flex-col rounded-lg border bg-card" aria-label={`Tutor de ${disciplineTitle}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
          <ModeSwitch mode={mode} onChange={setMode} disabled={busy} />
          <p className={cn("flex items-center gap-1.5 text-xs", mode === "external" ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>
            {mode === "library" ? <><Library className="size-3.5" /> Respondo só com o material desta disciplina</> : <><Globe className="size-3.5" /> Pesquisa externa ligada: a web também será consultada</>}
          </p>
        </div>

        {pending > 0 && (
          <div className="flex items-start gap-2 border-b bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200" role="status">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <span>
              {pending} {pending === 1 ? "fonte ainda não foi indexada" : "fontes ainda não foram indexadas"}: a IA <strong>ainda não leu</strong> {pending === 1 ? "esse material" : "esses materiais"}.{" "}
              <button className="underline underline-offset-2" onClick={onOpenSources}>Ver fontes</button>
            </span>
          </div>
        )}

        <div className="flex-1 space-y-5 overflow-y-auto p-4" aria-live="polite">
          {loadingMsgs ? <><Skeleton className="h-12 w-2/3" /><Skeleton className="h-24" /></> : messages.length === 0 ? (
            <div className="space-y-3 py-4">
              <p className="font-display text-lg font-semibold">Tutor de {disciplineTitle}</p>
              <p className="max-w-prose text-sm text-muted-foreground">Pergunte sobre o que está nas suas anotações, PDFs e materiais. Cada resposta traz as fontes: clique no número para abrir o trecho usado.</p>
              <div className="flex flex-wrap gap-2">
                {SUGGESTIONS.map((s) => <button key={s} onClick={() => send(s)} className="rounded-full border px-3 py-1.5 text-left text-xs transition-colors hover:bg-muted">{s}</button>)}
              </div>
            </div>
          ) : messages.map((m) => <Bubble key={m.key} m={m} />)}
          <div ref={endRef} />
        </div>

        <form onSubmit={(e) => { e.preventDefault(); void send(input); }} className="flex items-end gap-2 border-t p-3">
          <label htmlFor="tutor-input" className="sr-only">Pergunta ao tutor</label>
          <textarea
            id="tutor-input" value={input} onChange={(e) => setInput(e.target.value)} rows={1} maxLength={4000} disabled={busy}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(input); } }}
            placeholder={mode === "library" ? "Pergunte sobre o material da disciplina…" : "Pergunte (a web também será consultada)…"}
            className="max-h-40 min-h-10 flex-1 resize-none rounded-md border bg-background px-3 py-2 text-sm placeholder:text-muted-foreground/70"
          />
          {busy ? (
            <Button type="button" variant="outline" size="icon" onClick={() => abortRef.current?.abort()} aria-label="Parar resposta"><Square /></Button>
          ) : (
            <Button type="submit" size="icon" disabled={!input.trim()} aria-label="Enviar"><ArrowUp /></Button>
          )}
        </form>
      </section>
    </div>
  );
}

function ModeSwitch({ mode, onChange, disabled }: { mode: Mode; onChange: (m: Mode) => void; disabled: boolean }) {
  const opts: { v: Mode; label: string; icon: typeof Library }[] = [{ v: "library", label: "Biblioteca", icon: Library }, { v: "external", label: "Pesquisa externa", icon: Globe }];
  return (
    <div role="radiogroup" aria-label="Modo do tutor" className="inline-flex rounded-md bg-muted p-0.5">
      {opts.map((o) => (
        <button
          key={o.v} role="radio" aria-checked={mode === o.v} disabled={disabled} onClick={() => onChange(o.v)}
          className={cn("flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-60", mode === o.v ? (o.v === "external" ? "bg-amber-500 text-white" : "bg-card shadow-sm") : "text-muted-foreground hover:text-foreground")}
        >
          <o.icon className="size-3.5" /> {o.label}
        </button>
      ))}
    </div>
  );
}

function Bubble({ m }: { m: Msg }) {
  if (m.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-primary px-3.5 py-2 text-sm text-primary-foreground">{m.content}</div>
      </div>
    );
  }
  const streaming = m.sources === null;
  const split = m.mode === "external" ? m.content.split(/^##\s*Pesquisa externa\s*$/im) : [m.content];
  const [lib, ext] = split.length > 1 ? [split[0], split.slice(1).join("\n")] : [m.content, null];
  if (streaming && !m.content) return <div className="flex gap-1 py-2" aria-label="Pensando"><span className="size-1.5 animate-bounce rounded-full bg-muted-foreground/50" /><span className="size-1.5 animate-bounce rounded-full bg-muted-foreground/50 [animation-delay:120ms]" /><span className="size-1.5 animate-bounce rounded-full bg-muted-foreground/50 [animation-delay:240ms]" /></div>;
  return (
    <div className={cn("max-w-[95%] space-y-3", m.error && "text-destructive")}>
      <AnswerMarkdown text={lib} sources={m.sources} />
      {ext !== null && (
        <div className="rounded-md border border-amber-300/60 bg-amber-50/60 p-3 dark:border-amber-700/50 dark:bg-amber-950/20">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300"><Globe className="size-3.5" /> Pesquisa externa — não vem da sua biblioteca</p>
          <AnswerMarkdown text={ext} sources={[]} />
          {m.external.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-1.5">
              {m.external.map((s) => (
                <li key={s.uri}><a href={s.uri} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex max-w-56 items-center gap-1 truncate rounded-full border bg-card px-2 py-0.5 text-[11px] hover:bg-muted"><Globe className="size-3 shrink-0" /><span className="truncate">{s.title}</span></a></li>
              ))}
            </ul>
          )}
        </div>
      )}
      {m.sources && m.sources.length > 0 && (
        <div>
          <p className="mb-1.5 text-xs font-medium text-muted-foreground">Fontes da biblioteca</p>
          <ul className="flex flex-wrap gap-1.5">
            {m.sources.map((s) => (
              <li key={s.n}>
                <Link href={s.href} className="inline-flex max-w-64 items-center gap-1.5 rounded-md border bg-card px-2 py-1 text-xs transition-colors hover:bg-muted" title={s.excerpt}>
                  <span className="grid size-4 shrink-0 place-items-center rounded bg-primary/10 text-[10px] font-semibold text-primary dark:text-secondary">{s.n}</span>
                  {s.type === "document" ? <FileText className="size-3.5 shrink-0" /> : s.kind === "youtube" ? <Video className="size-3.5 shrink-0" /> : <BookOpen className="size-3.5 shrink-0" />}
                  <span className="truncate">{s.title}{s.page ? ` · p. ${s.page}` : ""}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

