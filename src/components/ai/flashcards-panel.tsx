"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Layers, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { GenerateForm, type UnitOption } from "./quiz-panel";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { createClient } from "@/lib/supabase/client";
import { sourceHref } from "@/lib/ai/types";

interface Card { id: string; front: string; back: string; concept: string | null; source_type: "document" | "material" | null; source_id: string | null; source_page: number | null }
const RATINGS = [
  { v: 1, label: "Errei", cls: "border-destructive/40 hover:bg-destructive/10" },
  { v: 2, label: "Difícil", cls: "border-amber-500/40 hover:bg-amber-500/10" },
  { v: 3, label: "Bom", cls: "border-emerald-500/40 hover:bg-emerald-500/10" },
  { v: 4, label: "Fácil", cls: "border-primary/40 hover:bg-primary/10" },
] as const;

export function FlashcardsPanel({ disciplineId, units }: { disciplineId: string; units: UnitOption[] }) {
  const supabase = useRef(createClient()).current;
  const [cards, setCards] = useState<Card[] | null>(null);
  const [due, setDue] = useState<Card[]>([]);
  const [session, setSession] = useState<Card[] | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from("flashcards").select("id, front, back, concept, source_type, source_id, source_page").eq("discipline_id", disciplineId).is("deleted_at", null).order("created_at");
    const all = (data ?? []) as Card[];
    setCards(all);
    const { data: rev } = await supabase.from("flashcard_reviews").select("card_id, due_at").in("card_id", all.map((c) => c.id).concat("00000000-0000-0000-0000-000000000000"));
    const dueAt = new Map(((rev ?? []) as { card_id: string; due_at: string }[]).map((r) => [r.card_id, Date.parse(r.due_at)]));
    setDue(all.filter((c) => !dueAt.has(c.id) || dueAt.get(c.id)! <= Date.now()));
  }, [supabase, disciplineId]);
  useEffect(() => { void load(); }, [load]);

  if (session) return <Review cards={session} onExit={() => { setSession(null); void load(); }} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4">
        <div className="flex items-center gap-3">
          <Layers className="size-6 text-primary" />
          <div><p className="font-display text-lg font-semibold">{due.length} para revisar agora</p><p className="text-xs text-muted-foreground">{cards?.length ?? 0} cartões na disciplina · seu ritmo de revisão é só seu</p></div>
        </div>
        <Button onClick={() => setSession(due)} disabled={due.length === 0}><RotateCcw /> Revisar</Button>
      </div>
      <GenerateForm kind="flashcards" disciplineId={disciplineId} units={units} onDone={() => void load()} />
      {cards === null ? <Skeleton className="h-24" /> : cards.length > 0 && (
        <details className="rounded-lg border bg-card">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium">Ver todos os cartões ({cards.length})</summary>
          <ul className="divide-y border-t">{cards.map((c) => <li key={c.id} className="px-4 py-2.5 text-sm"><p className="font-medium">{c.front}</p><p className="text-muted-foreground">{c.back}</p></li>)}</ul>
        </details>
      )}
    </div>
  );
}

function Review({ cards, onExit }: { cards: Card[]; onExit: () => void }) {
  const supabase = useRef(createClient()).current;
  const [i, setI] = useState(0);
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const card = cards[i];

  async function rate(v: number) {
    setBusy(true);
    const { data, error } = await supabase.rpc("review_flashcard", { p_card: card.id, p_rating: v });
    setBusy(false);
    if (error) { toast.error("Não foi possível registrar."); return; }
    const d = (data as { interval_days: number }).interval_days;
    toast(d === 0 ? "Volta em alguns minutos" : `Volta em ${d} ${d === 1 ? "dia" : "dias"}`, { duration: 1200 });
    setShown(false); setI((x) => x + 1);
  }

  if (!card) return (
    <div className="mx-auto max-w-md space-y-3 rounded-lg border bg-card p-8 text-center">
      <p className="font-display text-xl font-semibold">Revisão concluída</p>
      <p className="text-sm text-muted-foreground">Você revisou {cards.length} {cards.length === 1 ? "cartão" : "cartões"}. A repetição espaçada cuida de quando cada um volta.</p>
      <Button onClick={onExit}>Voltar</Button>
    </div>
  );

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div className="flex items-center justify-between text-xs text-muted-foreground"><button onClick={onExit} className="hover:text-foreground">← Sair</button><span>{i + 1} de {cards.length}</span></div>
      <div className="grid min-h-56 place-items-center rounded-xl border bg-card p-6 text-center">
        <div className="space-y-4">
          {card.concept && <p className="text-xs font-medium uppercase tracking-wide text-primary dark:text-secondary">{card.concept}</p>}
          <p className="font-display text-xl font-semibold">{card.front}</p>
          {shown && (
            <div className="space-y-2 border-t pt-4"><p className="text-[15px]">{card.back}</p>
              {card.source_id && card.source_type && <Link href={sourceHref(card.source_type, card.source_id, card.source_page)} className="text-xs text-primary underline underline-offset-2 dark:text-secondary">Ver a fonte</Link>}</div>
          )}
        </div>
      </div>
      {shown ? (
        <div className="grid grid-cols-4 gap-2">{RATINGS.map((r) => <button key={r.v} disabled={busy} onClick={() => rate(r.v)} className={`rounded-md border py-2.5 text-sm font-medium transition-colors disabled:opacity-50 ${r.cls}`}>{r.label}</button>)}</div>
      ) : <Button className="w-full" onClick={() => setShown(true)}>Mostrar resposta</Button>}
    </div>
  );
}
