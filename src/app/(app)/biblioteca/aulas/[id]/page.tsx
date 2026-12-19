import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Breadcrumbs } from "@/components/library/breadcrumbs";
import { DeleteButton } from "@/components/library/delete-button";
import { DocumentList } from "@/components/library/document-list";
import { InlineTitle } from "@/components/library/inline-title";
import { LessonCheck } from "@/components/library/lesson-check";
import { MaterialsPanel } from "@/components/library/materials-panel";
import { NewDocumentButton } from "@/components/library/new-document-button";
import { TrackVisit } from "@/components/library/track-visit";
import { getDocumentsFor, getLibraryTree, getMaterialsFor } from "@/lib/data/library";
import { getActiveWorkspace, getCurrentUser, getMembers } from "@/lib/data/workspace";

export const metadata: Metadata = { title: "Aula" };

export default async function LessonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [user, active] = await Promise.all([getCurrentUser(), getActiveWorkspace()]);
  if (!user || !active) return null;
  const ws = active.workspace.id;
  const tree = await getLibraryTree(ws, user.id);
  const lesson = tree.lessons.find((l) => l.id === id);
  if (!lesson) notFound();
  const unit = tree.units.find((u) => u.id === lesson.unit_id)!;
  const discipline = tree.disciplines.find((d) => d.id === unit.discipline_id)!;
  const course = discipline.course_id ? tree.courses.find((c) => c.id === discipline.course_id) : null;

  // Ordem de estudo da disciplina: unidades por posição e, dentro delas, aulas por posição
  const orderedUnits = tree.units.filter((u) => u.discipline_id === discipline.id);
  const sequence = orderedUnits.flatMap((u) => tree.lessons.filter((l) => l.unit_id === u.id));
  const index = sequence.findIndex((l) => l.id === id);
  const prev = sequence[index - 1];
  const next = sequence[index + 1];

  const [documents, materials, members] = await Promise.all([
    getDocumentsFor(ws, { lessonId: id }),
    getMaterialsFor(ws, { lessonId: id }),
    getMembers(ws),
  ]);
  const names = Object.fromEntries(members.map((m) => [m.user_id, m.profile?.display_name ?? "Alguém"]));

  return (
    <div className="space-y-10">
      <TrackVisit type="lesson" title={`${lesson.title} · ${discipline.title}`} href={`/biblioteca/aulas/${id}`} />
      <div>
        <Breadcrumbs
          items={[
            { label: "Biblioteca", href: "/biblioteca" },
            ...(course ? [{ label: course.title, href: `/biblioteca/cursos/${course.id}` }] : []),
            { label: discipline.title, href: `/biblioteca/disciplinas/${discipline.id}` },
            { label: lesson.title },
          ]}
        />
        <p className="mb-1 text-sm text-muted-foreground">{unit.title}</p>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <h1 className="min-w-0 flex-1 text-3xl font-semibold sm:text-4xl">
            <InlineTitle table="lessons" id={id} value={lesson.title} className="block" />
          </h1>
          <div className="flex gap-2">
            <LessonCheck variant="button" lessonId={id} workspaceId={ws} userId={user.id} done={tree.completed.has(id)} />
            <DeleteButton table="lessons" id={id} name={lesson.title} redirectTo={`/biblioteca/disciplinas/${discipline.id}`} />
          </div>
        </div>
      </div>

      <section aria-labelledby="anotacoes" className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2 id="anotacoes" className="text-lg font-semibold">Anotações</h2>
          <NewDocumentButton workspaceId={ws} scope={{ lessonId: id }} />
        </div>
        <DocumentList documents={documents} names={names} />
      </section>

      <section aria-labelledby="materiais" className="space-y-4">
        <h2 id="materiais" className="text-lg font-semibold">Materiais</h2>
        <MaterialsPanel workspaceId={ws} scope={{ lessonId: id }} materials={materials} />
      </section>

      <nav aria-label="Navegação entre aulas" className="flex items-center justify-between gap-4 border-t pt-6 text-sm">
        {prev ? (
          <Link href={`/biblioteca/aulas/${prev.id}`} className="flex min-w-0 items-center gap-1 text-muted-foreground hover:text-foreground">
            <ChevronLeft className="size-4 shrink-0" /><span className="truncate">{prev.title}</span>
          </Link>
        ) : <span />}
        {next ? (
          <Link href={`/biblioteca/aulas/${next.id}`} className="flex min-w-0 items-center gap-1 text-muted-foreground hover:text-foreground">
            <span className="truncate">{next.title}</span><ChevronRight className="size-4 shrink-0" />
          </Link>
        ) : <span />}
      </nav>
    </div>
  );
}
