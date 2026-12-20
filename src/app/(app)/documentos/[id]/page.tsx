import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Breadcrumbs } from "@/components/library/breadcrumbs";
import { DeleteButton } from "@/components/library/delete-button";
import { TrackVisit } from "@/components/library/track-visit";
import { NoteEditor } from "@/components/editor/note-editor";
import { getDocument, getLibraryTree } from "@/lib/data/library";
import { getDocumentComments, toMemberLite } from "@/lib/data/collab";
import { getActiveWorkspace, getCurrentUser, getMembers, getProfile } from "@/lib/data/workspace";

export const metadata: Metadata = { title: "Anotação" };

export default async function DocumentPage({
  params, searchParams,
}: { params: Promise<{ id: string }>; searchParams: Promise<{ comentario?: string }> }) {
  const [{ id }, { comentario }] = await Promise.all([params, searchParams]);
  const [user, profile, active] = await Promise.all([getCurrentUser(), getProfile(), getActiveWorkspace()]);
  if (!user || !active) return null;
  const doc = await getDocument(id);
  // O documento pode existir em outro espaço do qual a pessoa também faz parte
  if (!doc || doc.workspace_id !== active.workspace.id) notFound();

  const [tree, members, comments] = await Promise.all([
    getLibraryTree(doc.workspace_id, user.id), getMembers(doc.workspace_id), getDocumentComments(doc.id),
  ]);
  const lesson = doc.lesson_id ? tree.lessons.find((l) => l.id === doc.lesson_id) : null;
  const unit = lesson ? tree.units.find((u) => u.id === lesson.unit_id) : null;
  const discipline = doc.discipline_id
    ? tree.disciplines.find((d) => d.id === doc.discipline_id)
    : unit ? tree.disciplines.find((d) => d.id === unit.discipline_id) : null;
  const course = discipline?.course_id ? tree.courses.find((c) => c.id === discipline.course_id) : null;
  const editor = members.find((m) => m.user_id === doc.updated_by)?.profile?.display_name ?? null;

  const backHref = lesson ? `/biblioteca/aulas/${lesson.id}` : discipline ? `/biblioteca/disciplinas/${discipline.id}` : "/biblioteca";
  const threadId = comentario && /^[0-9a-f-]{36}$/i.test(comentario) ? comentario : null;

  return (
    <div className="space-y-6">
      <TrackVisit type="document" title={doc.title} href={`/documentos/${id}`} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Breadcrumbs
          items={[
            { label: "Biblioteca", href: "/biblioteca" },
            ...(course ? [{ label: course.title, href: `/biblioteca/cursos/${course.id}` }] : []),
            ...(discipline ? [{ label: discipline.title, href: `/biblioteca/disciplinas/${discipline.id}` }] : []),
            ...(lesson ? [{ label: lesson.title, href: `/biblioteca/aulas/${lesson.id}` }] : []),
            { label: "Anotação" },
          ]}
        />
        <DeleteButton table="documents" id={id} name={doc.title} redirectTo={backHref} />
      </div>
      <NoteEditor
        doc={doc}
        workspaceId={doc.workspace_id}
        user={{ id: user.id, name: profile?.display_name ?? user.email ?? "Você" }}
        members={toMemberLite(members)}
        initialComments={comments}
        initialThreadId={threadId}
        lastEditor={editor}
      />
    </div>
  );
}
