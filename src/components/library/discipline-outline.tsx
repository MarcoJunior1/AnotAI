"use client";

import Link from "next/link";
import { useMemo } from "react";
import { FileText } from "lucide-react";
import type { Lesson, Unit } from "@/lib/data/library-types";
import { AddInline } from "./add-inline";
import { DeleteButton } from "./delete-button";
import { InlineTitle } from "./inline-title";
import { LessonCheck } from "./lesson-check";
import { SortableList } from "./sortable-list";
import { EmptyState } from "@/components/ui/empty-state";
import { Layers } from "lucide-react";

interface Props {
  workspaceId: string;
  userId: string;
  disciplineId: string;
  units: Unit[];
  lessons: Lesson[];
  completedIds: string[];
}

export function DisciplineOutline({ workspaceId, userId, disciplineId, units, lessons, completedIds }: Props) {
  const completed = useMemo(() => new Set(completedIds), [completedIds]);
  const byUnit = useMemo(() => {
    const map = new Map<string, Lesson[]>();
    for (const l of lessons) map.set(l.unit_id, [...(map.get(l.unit_id) ?? []), l]);
    return map;
  }, [lessons]);

  return (
    <div className="space-y-4">
      {units.length === 0 && (
        <EmptyState icon={Layers} title="Comece pela primeira unidade">
          Unidades agrupam aulas por tema ou módulo. Crie uma e adicione as aulas dentro dela.
        </EmptyState>
      )}

      <SortableList
        items={units}
        table="units"
        className="space-y-4"
        renderItem={(unit, unitHandle) => {
          const unitLessons = byUnit.get(unit.id) ?? [];
          const done = unitLessons.filter((l) => completed.has(l.id)).length;
          return (
            <section aria-label={`Unidade ${unit.title}`} className="rounded-lg border bg-card">
              <header className="flex items-center gap-1 border-b px-2 py-2">
                {unitHandle}
                <InlineTitle table="units" id={unit.id} value={unit.title} className="flex-1 font-display font-semibold" />
                {unitLessons.length > 0 && done === unitLessons.length && (
                  <Link
                    href={`/biblioteca/disciplinas/${disciplineId}/tutor?aba=questionarios&unidade=${unit.id}`}
                    className="shrink-0 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/20 dark:text-secondary"
                    title="Avaliação opcional gerada a partir do material desta unidade"
                  >
                    Unidade concluída · avaliar
                  </Link>
                )}
                <span className="shrink-0 px-2 text-xs text-muted-foreground">{done}/{unitLessons.length}</span>
                <DeleteButton
                  table="units" id={unit.id} name={unit.title} iconOnly label="Excluir unidade"
                  consequence="A unidade e suas aulas saem da biblioteca, mas ficam guardadas no histórico."
                />
              </header>

              <SortableList
                items={unitLessons}
                table="lessons"
                className="divide-y"
                renderItem={(lesson, lessonHandle) => (
                  <div className="flex items-center gap-1 px-2 py-1.5">
                    {lessonHandle}
                    <LessonCheck lessonId={lesson.id} workspaceId={workspaceId} userId={userId} done={completed.has(lesson.id)} title={lesson.title} />
                    <Link
                      href={`/biblioteca/aulas/${lesson.id}`}
                      className="mx-2 flex min-w-0 flex-1 items-center gap-2 rounded-sm py-1 text-sm hover:text-primary"
                    >
                      <FileText className="size-4 shrink-0 text-muted-foreground" />
                      <span className="truncate">{lesson.title}</span>
                    </Link>
                    <DeleteButton table="lessons" id={lesson.id} name={lesson.title} iconOnly label="Excluir aula" />
                  </div>
                )}
              />

              <div className="px-3 py-2">
                <AddInline
                  table="lessons" workspaceId={workspaceId} parentColumn="unit_id" parentId={unit.id}
                  label="Adicionar aula" placeholder="Título da aula"
                />
              </div>
            </section>
          );
        }}
      />

      <AddInline
        table="units" workspaceId={workspaceId} parentColumn="discipline_id" parentId={disciplineId}
        label="Nova unidade" placeholder="Título da unidade"
      />
    </div>
  );
}
