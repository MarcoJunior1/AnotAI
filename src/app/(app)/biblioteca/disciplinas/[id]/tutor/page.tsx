import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Breadcrumbs } from "@/components/library/breadcrumbs";
import { ConfigNotice } from "@/components/ai/config-notice";
import { TutorWorkspace } from "@/components/ai/tutor-workspace";
import { geminiKey } from "@/lib/ai/config";
import { getIndexStatus } from "@/lib/ai/indexer";
import { getLibraryTree } from "@/lib/data/library";
import { getActiveWorkspace, getCurrentUser } from "@/lib/data/workspace";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Tutor de IA" };

const TABS = ["conversa", "questionarios", "flashcards", "fontes"] as const;

export default async function TutorPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ aba?: string; unidade?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const [user, active] = await Promise.all([getCurrentUser(), getActiveWorkspace()]);
  if (!user || !active) return null;
  const ws = active.workspace.id;
  const tree = await getLibraryTree(ws, user.id);
  const discipline = tree.disciplines.find((d) => d.id === id);
  if (!discipline) notFound();

  const units = tree.units.filter((u) => u.discipline_id === id).map((u) => ({ id: u.id, title: u.title }));
  const course = discipline.course_id ? tree.courses.find((c) => c.id === discipline.course_id) : null;
  const supabase = await createClient();
  const status = await getIndexStatus(supabase, ws, id).catch(() => null);
  const tab = (TABS as readonly string[]).includes(sp.aba ?? "") ? (sp.aba as (typeof TABS)[number]) : "conversa";
  const unit = units.some((u) => u.id === sp.unidade) ? sp.unidade! : null;

  return (
    <div className="space-y-6">
      <div>
        <Breadcrumbs items={[
          { label: "Biblioteca", href: "/biblioteca" },
          ...(course ? [{ label: course.title, href: `/biblioteca/cursos/${course.id}` }] : []),
          { label: discipline.title, href: `/biblioteca/disciplinas/${id}` },
          { label: "Tutor de IA" },
        ]} />
        <h1 className="text-3xl font-semibold sm:text-4xl">Tutor de IA</h1>
        <p className="mt-1 max-w-prose text-muted-foreground">Um assistente só desta disciplina: ele conhece apenas o material dela e nunca mistura com outras. Suas conversas, resultados e revisões são só seus.</p>
      </div>
      {!geminiKey() && <ConfigNotice />}
      <TutorWorkspace
        disciplineId={id} disciplineTitle={discipline.title} workspaceId={ws} units={units}
        initialTab={tab} initialUnit={unit} initialPending={status?.pending ?? 0}
      />
    </div>
  );
}
