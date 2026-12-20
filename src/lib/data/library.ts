import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type {
  Course, Discipline, DocumentFull, DocumentSummary, Lesson, Material, Progress, Unit,
} from "./library-types";

const PAGE = 1000; // limite padrão de linhas por requisição do PostgREST

/** Busca todas as linhas de uma consulta, paginando para não esbarrar no limite do PostgREST. */
export async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data } = await build(from, from + PAGE - 1);
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

export function toProgress(done: number, total: number): Progress {
  return { done, total, percent: total === 0 ? 0 : Math.round((done / total) * 100) };
}

export interface LibraryTree {
  courses: Course[];
  disciplines: Discipline[];
  units: Unit[];
  lessons: Lesson[];
  /** ids das aulas concluídas pela pessoa logada */
  completed: Set<string>;
}

/**
 * Hierarquia completa do espaço (somente colunas leves). Para um espaço de estudo em dupla isso é
 * pequeno e permite calcular progresso sem N+1 consultas. Revisitar se o volume crescer muito.
 */
export const getLibraryTree = cache(async (workspaceId: string, userId: string): Promise<LibraryTree> => {
  const supabase = await createClient();
  const [courses, disciplines, units, lessons, completions] = await Promise.all([
    fetchAll<Course>((a, b) =>
      supabase.from("courses")
        .select("id, workspace_id, title, description, category, provider, external_url, start_date, target_end_date, status, position")
        .eq("workspace_id", workspaceId).is("deleted_at", null).order("position").range(a, b)),
    fetchAll<Discipline>((a, b) =>
      supabase.from("disciplines").select("id, workspace_id, course_id, title, description, position")
        .eq("workspace_id", workspaceId).is("deleted_at", null).order("position").range(a, b)),
    fetchAll<Unit>((a, b) =>
      supabase.from("units").select("id, workspace_id, discipline_id, title, position")
        .eq("workspace_id", workspaceId).is("deleted_at", null).order("position").range(a, b)),
    fetchAll<Lesson>((a, b) =>
      supabase.from("lessons").select("id, workspace_id, unit_id, title, description, position")
        .eq("workspace_id", workspaceId).is("deleted_at", null).order("position").range(a, b)),
    fetchAll<{ lesson_id: string }>((a, b) =>
      supabase.from("lesson_completions").select("lesson_id")
        .eq("workspace_id", workspaceId).eq("user_id", userId).range(a, b)),
  ]);

  // Itens cujo pai foi removido logicamente ficam fora da árvore
  const liveDisciplines = disciplines.filter((d) => d.course_id === null || courses.some((c) => c.id === d.course_id));
  const liveUnits = units.filter((u) => liveDisciplines.some((d) => d.id === u.discipline_id));
  const liveLessons = lessons.filter((l) => liveUnits.some((u) => u.id === l.unit_id));
  const liveIds = new Set(liveLessons.map((l) => l.id));

  return {
    courses,
    disciplines: liveDisciplines,
    units: liveUnits,
    lessons: liveLessons,
    completed: new Set(completions.map((c) => c.lesson_id).filter((id) => liveIds.has(id))),
  };
});

export function disciplineProgress(tree: LibraryTree, disciplineId: string): Progress {
  const unitIds = new Set(tree.units.filter((u) => u.discipline_id === disciplineId).map((u) => u.id));
  const lessons = tree.lessons.filter((l) => unitIds.has(l.unit_id));
  return toProgress(lessons.filter((l) => tree.completed.has(l.id)).length, lessons.length);
}

export function courseProgress(tree: LibraryTree, courseId: string): Progress {
  const discIds = new Set(tree.disciplines.filter((d) => d.course_id === courseId).map((d) => d.id));
  const unitIds = new Set(tree.units.filter((u) => discIds.has(u.discipline_id)).map((u) => u.id));
  const lessons = tree.lessons.filter((l) => unitIds.has(l.unit_id));
  return toProgress(lessons.filter((l) => tree.completed.has(l.id)).length, lessons.length);
}

export async function getDocumentsFor(
  workspaceId: string, scope: { lessonId?: string; disciplineId?: string },
): Promise<DocumentSummary[]> {
  const supabase = await createClient();
  let q = supabase.from("documents")
    .select("id, title, lesson_id, discipline_id, updated_at, updated_by")
    .eq("workspace_id", workspaceId).is("deleted_at", null).order("updated_at", { ascending: false });
  if (scope.lessonId) q = q.eq("lesson_id", scope.lessonId);
  else if (scope.disciplineId) q = q.eq("discipline_id", scope.disciplineId);
  const { data } = await q;
  return (data ?? []) as DocumentSummary[];
}

export async function getRecentDocuments(workspaceId: string, limit = 5): Promise<(DocumentSummary & { lesson_title: string | null })[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("documents")
    .select("id, title, lesson_id, discipline_id, updated_at, updated_by, lesson:lessons(title)")
    .eq("workspace_id", workspaceId).is("deleted_at", null)
    .order("updated_at", { ascending: false }).limit(limit);
  return ((data ?? []) as unknown as (DocumentSummary & { lesson: { title: string } | null })[]).map(({ lesson, ...d }) => ({
    ...d, lesson_title: lesson?.title ?? null,
  }));
}

export async function getDocument(id: string): Promise<DocumentFull | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("documents")
    .select("id, workspace_id, title, lesson_id, discipline_id, content, version, created_at, created_by, updated_at, updated_by")
    .eq("id", id).is("deleted_at", null).maybeSingle();
  return (data as DocumentFull | null) ?? null;
}

export async function getMaterialsFor(
  workspaceId: string, scope: { lessonId?: string; disciplineId?: string },
): Promise<Material[]> {
  const supabase = await createClient();
  let q = supabase.from("materials")
    .select("id, workspace_id, lesson_id, discipline_id, kind, title, url, storage_path, mime_type, size_bytes, metadata, created_at, created_by")
    .eq("workspace_id", workspaceId).is("deleted_at", null).order("created_at", { ascending: false });
  if (scope.lessonId) q = q.eq("lesson_id", scope.lessonId);
  else if (scope.disciplineId) q = q.eq("discipline_id", scope.disciplineId);
  const { data } = await q;
  return (data ?? []) as Material[];
}
