import { notFound } from "next/navigation";
import Link from "next/link";
import { Sparkles } from "lucide-react";
import type { Metadata } from "next";
import { buttonVariants } from "@/components/ui/button";
import { Breadcrumbs } from "@/components/library/breadcrumbs";
import { DeleteButton } from "@/components/library/delete-button";
import { DisciplineDialog } from "@/components/library/discipline-dialog";
import { DisciplineOutline } from "@/components/library/discipline-outline";
import { DocumentList } from "@/components/library/document-list";
import { MaterialsPanel } from "@/components/library/materials-panel";
import { NewDocumentButton } from "@/components/library/new-document-button";
import { TrackVisit } from "@/components/library/track-visit";
import { ProgressBar } from "@/components/ui/progress-bar";
import { disciplineProgress, getDocumentsFor, getLibraryTree, getMaterialsFor } from "@/lib/data/library";
import { getActiveWorkspace, getCurrentUser, getMembers } from "@/lib/data/workspace";

export const metadata: Metadata = { title: "Disciplina" };

export default async function DisciplinePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [user, active] = await Promise.all([getCurrentUser(), getActiveWorkspace()]);
  if (!user || !active) return null;
  const ws = active.workspace.id;
  const tree = await getLibraryTree(ws, user.id);
  const discipline = tree.disciplines.find((d) => d.id === id);
  if (!discipline) notFound();

  const [documents, materials, members] = await Promise.all([
    getDocumentsFor(ws, { disciplineId: id }),
    getMaterialsFor(ws, { disciplineId: id }),
    getMembers(ws),
  ]);
  const names = Object.fromEntries(members.map((m) => [m.user_id, m.profile?.display_name ?? "Alguém"]));
  const course = discipline.course_id ? tree.courses.find((c) => c.id === discipline.course_id) : null;
  const units = tree.units.filter((u) => u.discipline_id === id);
  const unitIds = new Set(units.map((u) => u.id));
  const lessons = tree.lessons.filter((l) => unitIds.has(l.unit_id));

  return (
    <div className="space-y-10">
      <TrackVisit type="discipline" title={discipline.title} href={`/biblioteca/disciplinas/${id}`} />
      <div>
        <Breadcrumbs
          items={[
            { label: "Biblioteca", href: "/biblioteca" },
            ...(course ? [{ label: course.title, href: `/biblioteca/cursos/${course.id}` }] : []),
            { label: discipline.title },
          ]}
        />
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-2">
            <h1 className="text-3xl font-semibold sm:text-4xl">{discipline.title}</h1>
            {discipline.description && <p className="max-w-prose text-muted-foreground">{discipline.description}</p>}
          </div>
          <div className="flex gap-2">
            <Link href={`/biblioteca/disciplinas/${id}/tutor`} className={buttonVariants({ variant: "soft" })}><Sparkles /> Tutor de IA</Link>
            <DisciplineDialog workspaceId={ws} discipline={discipline} courses={tree.courses} />
            <DeleteButton
              table="disciplines" id={id} name={discipline.title}
              redirectTo={course ? `/biblioteca/cursos/${course.id}` : "/biblioteca"}
              consequence="A disciplina, suas unidades e aulas saem da biblioteca, mas ficam guardadas no histórico."
            />
          </div>
        </div>
        <ProgressBar progress={disciplineProgress(tree, id)} className="mt-6 max-w-sm" />
      </div>

      <section aria-labelledby="estrutura" className="space-y-4">
        <h2 id="estrutura" className="text-lg font-semibold">Unidades e aulas</h2>
        <p className="text-sm text-muted-foreground">Arraste pela alça para reordenar. Duplo clique no título para renomear.</p>
        <DisciplineOutline
          workspaceId={ws} userId={user.id} disciplineId={id}
          units={units} lessons={lessons} completedIds={[...tree.completed]}
        />
      </section>

      <section aria-labelledby="anotacoes" className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2 id="anotacoes" className="text-lg font-semibold">Anotações da disciplina</h2>
          <NewDocumentButton workspaceId={ws} scope={{ disciplineId: id }} />
        </div>
        <DocumentList documents={documents} names={names} />
      </section>

      <section aria-labelledby="materiais" className="space-y-4">
        <h2 id="materiais" className="text-lg font-semibold">Materiais da disciplina</h2>
        <MaterialsPanel workspaceId={ws} scope={{ disciplineId: id }} materials={materials} />
      </section>
    </div>
  );
}
