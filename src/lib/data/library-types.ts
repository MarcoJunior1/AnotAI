export type CourseStatus = "planned" | "in_progress" | "paused" | "completed";
export type MaterialKind = "file" | "link" | "youtube";

export interface Course {
  id: string;
  workspace_id: string;
  title: string;
  description: string | null;
  category: string | null;
  provider: string | null;
  external_url: string | null;
  start_date: string | null;
  target_end_date: string | null;
  status: CourseStatus;
  position: number;
}

export interface Discipline {
  id: string;
  workspace_id: string;
  course_id: string | null;
  title: string;
  description: string | null;
  position: number;
}

export interface Unit {
  id: string;
  workspace_id: string;
  discipline_id: string;
  title: string;
  position: number;
}

export interface Lesson {
  id: string;
  workspace_id: string;
  unit_id: string;
  title: string;
  description: string | null;
  position: number;
}

export interface DocumentSummary {
  id: string;
  title: string;
  lesson_id: string | null;
  discipline_id: string | null;
  updated_at: string;
  updated_by: string | null;
}

export interface DocumentFull extends DocumentSummary {
  workspace_id: string;
  content: Record<string, unknown>;
  version: number;
  created_at: string;
  created_by: string | null;
}

export interface Material {
  id: string;
  workspace_id: string;
  lesson_id: string | null;
  discipline_id: string | null;
  kind: MaterialKind;
  title: string;
  url: string | null;
  storage_path: string | null;
  mime_type: string | null;
  size_bytes: number | null;
  metadata: { video_id?: string; channel?: string; thumbnail_url?: string };
  created_at: string;
  created_by: string | null;
}

export interface Progress { done: number; total: number; percent: number }

export const COURSE_STATUS_LABEL: Record<CourseStatus, string> = {
  planned: "Planejado",
  in_progress: "Em andamento",
  paused: "Pausado",
  completed: "Concluído",
};
