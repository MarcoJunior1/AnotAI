import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Calendar, ExternalLink } from "lucide-react";
import { Breadcrumbs } from "@/components/library/breadcrumbs";
import { CourseDialog } from "@/components/library/course-dialog";
import { DeleteButton } from "@/components/library/delete-button";
import { DisciplineDialog } from "@/components/library/discipline-dialog";
import { StatusBadge } from "@/components/library/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ProgressBar } from "@/components/ui/progress-bar";
import { courseProgress, disciplineProgress, getLibraryTree } from "@/lib/data/library";
import { getActiveWorkspace, getCurrentUser } from "@/lib/data/workspace";
import { BookOpen } from "lucide-react";

export const metadata: Metadata = { title: "Curso" };

const fmt = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR");

export default async function CoursePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [user, active] = await Promise.all([getCurrentUser(), getActiveWorkspace()]);
  if (!user || !active) return null;
  const tree = await getLibraryTree(active.workspace.id, user.id);
  const course = tree.courses.find((c) => c.id === id);
  if (!course) notFound();
  const disciplines = tree.disciplines.filter((d) => d.course_id === id);

  return (
    <div className="space-y-8">
      <div>
        <Breadcrumbs items={[{ label: "Biblioteca", href: "/biblioteca" }, { label: course.title }]} />
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-3xl font-semibold sm:text-4xl">{course.title}</h1>
              <StatusBadge status={course.status} />
            </div>
            {course.description && <p className="max-w-prose text-muted-foreground">{course.description}</p>}
            <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              {[course.category, course.provider].filter(Boolean).join(" · ")}
              {(course.start_date || course.target_end_date) && (
                <span className="inline-flex items-center gap-1">
                  <Calendar className="size-3.5" />
                  {course.start_date ? fmt(course.start_date) : "—"} → {course.target_end_date ? fmt(course.target_end_date) : "—"}
                </span>
              )}
              {course.external_url && (
                <a href={course.external_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                  <ExternalLink className="size-3.5" /> Abrir curso
                </a>
              )}
            </p>
          </div>
          <div className="flex gap-2">
            <CourseDialog workspaceId={course.workspace_id} course={course} />
            <DeleteButton
              table="courses" id={course.id} name={course.title} redirectTo="/biblioteca"
              consequence="O curso e tudo o que há dentro dele saem da biblioteca, mas ficam guardados no histórico."
            />
          </div>
        </div>
        <ProgressBar progress={courseProgress(tree, course.id)} className="mt-6 max-w-sm" />
      </div>

      <section aria-labelledby="disciplinas" className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2 id="disciplinas" className="text-lg font-semibold">Disciplinas</h2>
          <DisciplineDialog workspaceId={course.workspace_id} courseId={course.id} courses={tree.courses} />
        </div>
        {disciplines.length === 0 ? (
          <EmptyState icon={BookOpen} title="Nenhuma disciplina neste curso">
            Crie a primeira disciplina para começar a montar unidades e aulas.
          </EmptyState>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2">
            {disciplines.map((d) => (
              <li key={d.id}>
                <Link href={`/biblioteca/disciplinas/${d.id}`} className="flex h-full flex-col gap-3 rounded-lg border bg-card p-5 transition-colors hover:border-primary/50">
                  <h3 className="font-display text-lg font-semibold leading-snug">{d.title}</h3>
                  {d.description && <p className="line-clamp-2 text-sm text-muted-foreground">{d.description}</p>}
                  <ProgressBar progress={disciplineProgress(tree, d.id)} className="mt-auto" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
