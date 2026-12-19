import Link from "next/link";
import type { Metadata } from "next";
import { BookMarked, GraduationCap, Library } from "lucide-react";
import { CourseDialog } from "@/components/library/course-dialog";
import { DisciplineDialog } from "@/components/library/discipline-dialog";
import { StatusBadge } from "@/components/library/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ProgressBar } from "@/components/ui/progress-bar";
import { courseProgress, disciplineProgress, getLibraryTree } from "@/lib/data/library";
import { getActiveWorkspace, getCurrentUser } from "@/lib/data/workspace";

export const metadata: Metadata = { title: "Biblioteca" };

export default async function LibraryPage() {
  const [user, active] = await Promise.all([getCurrentUser(), getActiveWorkspace()]);
  if (!user || !active) return null;
  const ws = active.workspace.id;
  const tree = await getLibraryTree(ws, user.id);
  const standalone = tree.disciplines.filter((d) => d.course_id === null);

  return (
    <div className="space-y-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-3xl font-semibold sm:text-4xl">Biblioteca</h1>
          <p className="text-muted-foreground">Cursos, disciplinas e tudo o que vocês estudam juntos.</p>
        </div>
        <div className="flex gap-2">
          <DisciplineDialog workspaceId={ws} courses={tree.courses} />
          <CourseDialog workspaceId={ws} />
        </div>
      </header>

      <section aria-labelledby="cursos" className="space-y-4">
        <h2 id="cursos" className="flex items-center gap-2 text-lg font-semibold">
          <GraduationCap className="size-5 text-primary dark:text-secondary" /> Cursos
        </h2>
        {tree.courses.length === 0 ? (
          <EmptyState icon={Library} title="Sua biblioteca está vazia">
            Crie o primeiro curso para organizar disciplinas, unidades e aulas. Quem estiver neste espaço verá e poderá editar tudo.
          </EmptyState>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {tree.courses.map((c) => {
              const discCount = tree.disciplines.filter((d) => d.course_id === c.id).length;
              return (
                <li key={c.id}>
                  <Link href={`/biblioteca/cursos/${c.id}`} className="flex h-full flex-col gap-4 rounded-lg border bg-card p-5 transition-colors hover:border-primary/50">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="font-display text-lg font-semibold leading-snug">{c.title}</h3>
                      <StatusBadge status={c.status} />
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {[c.category, c.provider].filter(Boolean).join(" · ") || "Sem categoria"}
                      {" · "}{discCount} {discCount === 1 ? "disciplina" : "disciplinas"}
                    </p>
                    <ProgressBar progress={courseProgress(tree, c.id)} className="mt-auto" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {standalone.length > 0 && (
        <section aria-labelledby="independentes" className="space-y-4">
          <h2 id="independentes" className="flex items-center gap-2 text-lg font-semibold">
            <BookMarked className="size-5 text-primary dark:text-secondary" /> Disciplinas independentes
          </h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {standalone.map((d) => (
              <li key={d.id}>
                <Link href={`/biblioteca/disciplinas/${d.id}`} className="flex h-full flex-col gap-4 rounded-lg border bg-card p-5 transition-colors hover:border-primary/50">
                  <h3 className="font-display text-lg font-semibold leading-snug">{d.title}</h3>
                  {d.description && <p className="line-clamp-2 text-sm text-muted-foreground">{d.description}</p>}
                  <ProgressBar progress={disciplineProgress(tree, d.id)} className="mt-auto" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
