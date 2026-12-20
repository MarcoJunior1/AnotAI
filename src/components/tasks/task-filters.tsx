"use client";

import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { EMPTY_FILTERS, hasActiveFilters, type Filters, type Scope } from "@/lib/tasks/filters";
import { PRIORITY_LABEL, type Tag, type TaskPriority } from "@/lib/data/productivity-types";
import type { MemberLite } from "@/lib/data/collab-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

const SCOPES: { id: Scope; label: string }[] = [
  { id: "all", label: "Todas" }, { id: "mine", label: "Minhas" }, { id: "overdue", label: "Atrasadas" }, { id: "done", label: "Concluídas" },
];

interface Props {
  filters: Filters;
  onChange: (f: Filters) => void;
  members: MemberLite[];
  userId: string;
  disciplines: { id: string; title: string }[];
  tags: Tag[];
  counts: Record<Scope, number>;
}

export function TaskFilters({ filters, onChange, members, userId, disciplines, tags, counts }: Props) {
  const set = (patch: Partial<Filters>) => onChange({ ...filters, ...patch });
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Quais tarefas mostrar" className="flex flex-wrap gap-1">
          {SCOPES.map((s) => (
            <Button key={s.id} size="sm" variant={filters.scope === s.id ? "soft" : "ghost"} aria-pressed={filters.scope === s.id} onClick={() => set({ scope: s.id })}>
              {s.label}
              <span className={cn("rounded-full px-1.5 text-xs", s.id === "overdue" && counts.overdue > 0 ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground")}>
                {counts[s.id]}
              </span>
            </Button>
          ))}
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={filters.q} onChange={(e) => set({ q: e.target.value })} placeholder="Buscar tarefas" aria-label="Buscar tarefas" className="h-9 pl-9" />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Select aria-label="Filtrar por responsável" value={filters.assignee} onChange={(e) => set({ assignee: e.target.value })} className="h-9 w-auto min-w-36">
          <option value="">Qualquer responsável</option>
          <option value="me">Eu</option>
          {members.filter((m) => m.id !== userId).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          <option value="none">Sem responsável</option>
        </Select>
        <Select aria-label="Filtrar por prioridade" value={filters.priority} onChange={(e) => set({ priority: e.target.value })} className="h-9 w-auto min-w-32">
          <option value="">Qualquer prioridade</option>
          {(Object.keys(PRIORITY_LABEL) as TaskPriority[]).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
        </Select>
        <Select aria-label="Filtrar por prazo" value={filters.due} onChange={(e) => set({ due: e.target.value })} className="h-9 w-auto min-w-28">
          <option value="">Qualquer prazo</option>
          <option value="overdue">Atrasadas</option><option value="today">Vencem hoje</option>
          <option value="week">Próximos 7 dias</option><option value="none">Sem prazo</option>
        </Select>
        {disciplines.length > 0 && (
          <Select aria-label="Filtrar por disciplina" value={filters.discipline} onChange={(e) => set({ discipline: e.target.value })} className="h-9 w-auto min-w-36">
            <option value="">Qualquer disciplina</option>
            {disciplines.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
          </Select>
        )}
        {tags.length > 0 && (
          <Select aria-label="Filtrar por etiqueta" value={filters.tag} onChange={(e) => set({ tag: e.target.value })} className="h-9 w-auto min-w-32">
            <option value="">Qualquer etiqueta</option>
            {tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
        )}
        {hasActiveFilters(filters) && (
          <Button variant="ghost" size="sm" onClick={() => onChange({ ...EMPTY_FILTERS, scope: filters.scope })}><X /> Limpar filtros</Button>
        )}
      </div>
    </div>
  );
}
