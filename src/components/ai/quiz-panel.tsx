"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, ChevronRight, ClipboardCheck, FileBarChart, Sparkles, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Select } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/client";
import { AiRequestError, postJson } from "@/lib/ai/client";
import { sourceHref } from "@/lib/ai/types";
import { cn } from "@/lib/utils";

export interface UnitOption { id: string; title: string }
interface QuizRow { id: string; title: string; difficulty: string; created_at: string; unit_id: string | null }
interface Question { id: string; position: number; prompt: string; options: string[] }
interface Detail { question_id: string; selected: number | null; correct_index: number; correct: boolean; concept: string; explanation: string; source_type: "document" | "material" | null; source_id: string | null; source_page: number | null }
interface Result { attempt_id: string; score: number; total: number; details: Detail[] }
export interface Report {
  performance: { score: number; total: number; percent: number }; understood: string[];
  review: { concept: string; wrong: number; correct: number; sources: { title: string; page: number | null; href: string }[] }[];
  summary: string; recommendations: string[]; next_activities: string[]; disclaimer: string;
}
const DIFF: Record<string, string> = { easy: "Fácil", medium: "Média", hard: "Difícil" };

export function GenerateForm({ kind, disciplineId, units, initialUnit, onDone }: {
  kind: "quiz" | "flashcards"; disciplineId: string; units: UnitOption[]; initialUnit?: string | null; onDone: (r: { quizId?: string; added?: number }) => void;
}) {
  const [unitId, setUnitId] = useState(initialUnit ?? "");
  const [count, setCount] = useState(kind === "quiz" ? 8 : 10);
  const [difficulty, setDifficulty] = useState("medium");
  const [topic, setTopic] = useState("");
  const [busy, setBusy] = useState(false);

  async function go() {
    setBusy(true);
    try {
      const r = await postJson<{ quizId?: string; count?: number; requested?: number; added?: number; generated?: number }>("/api/ai/quiz", {
        kind, disciplineId, unitId: unitId || null, count, difficulty, topic: topic.trim() || undefined,
      });
      if (kind === "quiz") toast.success(r.count === r.requested ? "Questionário pronto." : `Questionário pronto com ${r.count} perguntas (as demais não passaram na verificação de fontes).`);
      else toast.success(r.added ? `${r.added} ${r.added === 1 ? "cartão novo" : "cartões novos"}.` : "Nenhum cartão novo: esses já existem.");
      onDone(r);
    } catch (e) { toast.error(e instanceof AiRequestError ? e.message : "Não foi possível gerar agora."); }
    finally { setBusy(false); }
  }

  return (
    <div className="space-y-3 rounded-lg border bg-card p-4">
      <p className="flex items-center gap-2 text-sm font-medium"><Sparkles className="size-4 text-primary" /> {kind === "quiz" ? "Gerar questionário" : "Gerar flashcards"} a partir do material</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="space-y-1 text-xs font-medium">Escopo
          <Select value={unitId} onChange={(e) => setUnitId(e.target.value)}><option value="">Toda a disciplina</option>{units.map((u) => <option key={u.id} value={u.id}>{u.title}</option>)}</Select>
        </label>
        <label className="space-y-1 text-xs font-medium">Quantidade
          <Select value={count} onChange={(e) => setCount(Number(e.target.value))}>{(kind === "quiz" ? [5, 8, 10, 15] : [5, 10, 15, 20]).map((n) => <option key={n} value={n}>{n}</option>)}</Select>
        </label>
        {kind === "quiz" && (
          <label className="space-y-1 text-xs font-medium">Dificuldade
            <Select value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>{Object.entries(DIFF).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
          </label>
        )}
        <label className="space-y-1 text-xs font-medium">Tema (opcional)
          <Input value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={200} placeholder="Ex.: flexbox" />
        </label>
      </div>
      <Button onClick={go} loading={busy}>{busy ? "Gerando…" : "Gerar"}</Button>
    </div>
  );
}

export function QuizPanel({ disciplineId, units, initialUnit }: { disciplineId: string; units: UnitOption[]; initialUnit?: string | null }) {
  const supabase = useRef(createClient()).current;
  const [quizzes, setQuizzes] = useState<QuizRow[] | null>(null);
  const [best, setBest] = useState<Record<string, { score: number; total: number }>>({});
  const [active, setActive] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from("quizzes").select("id, title, difficulty, created_at, unit_id").eq("discipline_id", disciplineId).is("deleted_at", null).order("created_at", { ascending: false }).limit(30);
    const rows = (data ?? []) as QuizRow[];
    setQuizzes(rows);
    if (rows.length) {
      const { data: att } = await supabase.from("quiz_attempts").select("quiz_id, score, total").in("quiz_id", rows.map((r) => r.id));
      const m: Record<string, { score: number; total: number }> = {};
      for (const a of (att ?? []) as { quiz_id: string; score: number; total: number }[]) {
        if (!m[a.quiz_id] || a.score / a.total > m[a.quiz_id].score / m[a.quiz_id].total) m[a.quiz_id] = a;
      }
      setBest(m);
    }
  }, [supabase, disciplineId]);
  useEffect(() => { void load(); }, [load]);

  if (active) return <QuizRunner quizId={active} onExit={() => { setActive(null); void load(); }} />;

  return (
    <div className="space-y-4">
      {initialUnit && <p className="rounded-md bg-surface px-3 py-2 text-sm">Você concluiu uma unidade. Esta avaliação é opcional e serve para você enxergar o que vale revisar.</p>}
      <GenerateForm kind="quiz" disciplineId={disciplineId} units={units} initialUnit={initialUnit} onDone={(r) => { void load(); if (r.quizId) setActive(r.quizId); }} />
      <h3 className="pt-2 font-display text-base font-semibold">Questionários da disciplina</h3>
      {quizzes === null ? <Skeleton className="h-16" /> : quizzes.length === 0 ? (
        <p className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">Nenhum questionário ainda. Gere um acima: as perguntas nascem do seu material e cada uma aponta a fonte.</p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {quizzes.map((q) => (
            <li key={q.id}>
              <button onClick={() => setActive(q.id)} className="flex w-full items-center gap-3 rounded-lg border bg-card p-3 text-left transition-colors hover:bg-muted">
                <ClipboardCheck className="size-5 shrink-0 text-primary" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{q.title}</span>
                  <span className="block text-xs text-muted-foreground">{DIFF[q.difficulty]} · {best[q.id] ? `seu melhor: ${best[q.id].score}/${best[q.id].total}` : "ainda não respondido por você"}</span>
                </span>
                <ChevronRight className="size-4 text-muted-foreground" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function QuizRunner({ quizId, onExit }: { quizId: string; onExit: () => void }) {
  const supabase = useRef(createClient()).current;
  const [qs, setQs] = useState<Question[] | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [i, setI] = useState(0);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [reporting, setReporting] = useState(false);

  useEffect(() => {
    supabase.from("quiz_questions").select("id, position, prompt, options").eq("quiz_id", quizId).order("position")
      .then(({ data }) => setQs((data ?? []) as Question[]));
  }, [supabase, quizId]);

  async function finish() {
    setSaving(true);
    const { data, error } = await supabase.rpc("submit_quiz_attempt", { p_quiz: quizId, p_answers: answers });
    setSaving(false);
    if (error) { toast.error("Não foi possível registrar suas respostas."); return; }
    setResult(data as Result);
  }

  async function makeReport() {
    if (!result) return;
    setReporting(true);
    try { setReport((await postJson<{ report: Report }>("/api/ai/diagnostic", { attemptId: result.attempt_id })).report); }
    catch (e) { toast.error(e instanceof AiRequestError ? e.message : "Não foi possível gerar o relatório."); }
    finally { setReporting(false); }
  }

  if (!qs) return <Skeleton className="h-64" />;

  if (result) {
    const byId = new Map(qs.map((q) => [q.id, q]));
    return (
      <div className="space-y-5">
        <div className="rounded-lg border bg-card p-5 text-center">
          <p className="text-sm text-muted-foreground">Seu resultado</p>
          <p className="font-display text-4xl font-semibold">{result.score}<span className="text-xl text-muted-foreground">/{result.total}</span></p>
          <p className="mt-1 text-xs text-muted-foreground">Uma estimativa deste questionário, não uma avaliação definitiva.</p>
          <div className="mt-4 flex justify-center gap-2">
            <Button variant="outline" onClick={onExit}>Voltar</Button>
            {!report && <Button onClick={makeReport} loading={reporting}><FileBarChart /> Gerar relatório</Button>}
          </div>
        </div>
        {report && <ReportView report={report} />}
        <ol className="space-y-3">
          {result.details.map((d, n) => {
            const q = byId.get(d.question_id);
            if (!q) return null;
            return (
              <li key={d.question_id} className="rounded-lg border bg-card p-4">
                <p className="flex items-start gap-2 text-sm font-medium">{d.correct ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" />}<span>{n + 1}. {q.prompt}</span></p>
                <ul className="mt-2 space-y-1 text-sm">
                  {q.options.map((o, k) => (
                    <li key={k} className={cn("rounded px-2 py-1", k === d.correct_index && "bg-emerald-500/10 font-medium", k === d.selected && k !== d.correct_index && "bg-destructive/10 line-through")}>{o}</li>
                  ))}
                </ul>
                {d.explanation && <p className="mt-2 text-sm text-muted-foreground">{d.explanation}</p>}
                {d.source_id && d.source_type && <Link href={sourceHref(d.source_type, d.source_id, d.source_page)} className="mt-2 inline-block text-xs text-primary underline underline-offset-2 dark:text-secondary">Ver a fonte{d.source_page ? ` (página ${d.source_page})` : ""}</Link>}
              </li>
            );
          })}
        </ol>
      </div>
    );
  }

  const q = qs[i];
  const last = i === qs.length - 1;
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <button onClick={onExit} className="hover:text-foreground">← Sair</button><span>Pergunta {i + 1} de {qs.length}</span>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary transition-[width]" style={{ width: `${((i + 1) / qs.length) * 100}%` }} /></div>
      <fieldset className="space-y-3">
        <legend className="font-display text-lg font-semibold leading-snug">{q.prompt}</legend>
        {q.options.map((o, k) => (
          <label key={k} className={cn("flex cursor-pointer items-start gap-3 rounded-lg border bg-card p-3 text-sm transition-colors hover:bg-muted", answers[q.id] === k && "border-primary bg-surface")}>
            <input type="radio" name={q.id} checked={answers[q.id] === k} onChange={() => setAnswers((a) => ({ ...a, [q.id]: k }))} className="mt-0.5 accent-[#6B35C8]" />
            <span>{o}</span>
          </label>
        ))}
      </fieldset>
      <div className="flex justify-between">
        <Button variant="ghost" onClick={() => setI((x) => x - 1)} disabled={i === 0}>Anterior</Button>
        {last ? <Button onClick={finish} loading={saving}>Finalizar{Object.keys(answers).length < qs.length ? ` (${qs.length - Object.keys(answers).length} em branco)` : ""}</Button>
          : <Button onClick={() => setI((x) => x + 1)}>Próxima</Button>}
      </div>
    </div>
  );
}

export function ReportView({ report }: { report: Report }) {
  return (
    <section className="space-y-4 rounded-lg border bg-card p-5" aria-label="Relatório de aprendizagem">
      <h3 className="font-display text-lg font-semibold">Relatório individual · {report.performance.percent}%</h3>
      {report.summary && <p className="text-sm">{report.summary}</p>}
      {report.understood.length > 0 && (
        <div><p className="mb-1.5 text-xs font-semibold text-muted-foreground">Conceitos compreendidos</p>
          <ul className="flex flex-wrap gap-1.5">{report.understood.map((c) => <li key={c} className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs text-emerald-700 dark:text-emerald-300">{c}</li>)}</ul></div>
      )}
      {report.review.length > 0 && (
        <div><p className="mb-1.5 text-xs font-semibold text-muted-foreground">Para revisar</p>
          <ul className="space-y-2">{report.review.map((r) => (
            <li key={r.concept} className="rounded-md bg-amber-500/10 p-2.5 text-sm"><span className="font-medium">{r.concept}</span> <span className="text-xs text-muted-foreground">({r.wrong} {r.wrong === 1 ? "erro" : "erros"})</span>
              {r.sources.length > 0 && <span className="mt-1 flex flex-wrap gap-x-3 text-xs">{r.sources.map((s) => <Link key={s.href} href={s.href} className="text-primary underline underline-offset-2 dark:text-secondary">{s.title}{s.page ? ` · p. ${s.page}` : ""}</Link>)}</span>}
            </li>))}</ul></div>
      )}
      {report.recommendations.length > 0 && <div><p className="mb-1.5 text-xs font-semibold text-muted-foreground">Recomendações</p><ul className="ml-5 list-disc space-y-1 text-sm">{report.recommendations.map((r) => <li key={r}>{r}</li>)}</ul></div>}
      {report.next_activities.length > 0 && <div><p className="mb-1.5 text-xs font-semibold text-muted-foreground">Próximas atividades</p><ul className="ml-5 list-disc space-y-1 text-sm">{report.next_activities.map((r) => <li key={r}>{r}</li>)}</ul></div>}
      <p className="border-t pt-3 text-xs text-muted-foreground">{report.disclaimer}</p>
    </section>
  );
}
