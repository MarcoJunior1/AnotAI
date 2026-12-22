"use client";

import { useCallback, useState } from "react";
import { ClipboardCheck, Layers, Library, MessageCircle } from "lucide-react";
import { FlashcardsPanel } from "./flashcards-panel";
import { QuizPanel, type UnitOption } from "./quiz-panel";
import { SourcesPanel } from "./sources-panel";
import { TutorChat } from "./tutor-chat";
import type { IndexStatus } from "@/lib/ai/indexer-types";
import { cn } from "@/lib/utils";

type Tab = "conversa" | "questionarios" | "flashcards" | "fontes";
const TABS: { id: Tab; label: string; icon: typeof Library }[] = [
  { id: "conversa", label: "Conversa", icon: MessageCircle },
  { id: "questionarios", label: "Questionários", icon: ClipboardCheck },
  { id: "flashcards", label: "Flashcards", icon: Layers },
  { id: "fontes", label: "Fontes", icon: Library },
];

export function TutorWorkspace({ disciplineId, disciplineTitle, workspaceId, units, initialTab, initialUnit, initialPending }: {
  disciplineId: string; disciplineTitle: string; workspaceId: string; units: UnitOption[];
  initialTab: Tab; initialUnit: string | null; initialPending: number;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [pending, setPending] = useState(initialPending);
  const onStatus = useCallback((s: IndexStatus) => setPending(s.pending), []);

  return (
    <div className="space-y-5">
      <div role="tablist" aria-label="Recursos do tutor" className="flex gap-1 overflow-x-auto border-b">
        {TABS.map((t) => (
          <button
            key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={cn("-mb-px flex shrink-0 items-center gap-2 border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors", tab === t.id ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            <t.icon className="size-4" /> {t.label}
            {t.id === "fontes" && pending > 0 && <span className="rounded-full bg-amber-500 px-1.5 text-[10px] font-semibold text-white">{pending}</span>}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === "conversa" && <TutorChat disciplineId={disciplineId} disciplineTitle={disciplineTitle} pending={pending} onOpenSources={() => setTab("fontes")} />}
        {tab === "questionarios" && <QuizPanel disciplineId={disciplineId} units={units} initialUnit={initialUnit} />}
        {tab === "flashcards" && <FlashcardsPanel disciplineId={disciplineId} units={units} />}
        {tab === "fontes" && <SourcesPanel disciplineId={disciplineId} workspaceId={workspaceId} onStatus={onStatus} />}
      </div>
    </div>
  );
}
