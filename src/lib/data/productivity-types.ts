// Tipos e rótulos da Etapa 4: tarefas (Kanban), calendário e sessões de foco.

export type TaskPriority = "low" | "medium" | "high" | "urgent";
export type ColumnKind = "inbox" | "todo" | "doing" | "review" | "done";

export const PRIORITY_LABEL: Record<TaskPriority, string> = { low: "Baixa", medium: "Média", high: "Alta", urgent: "Urgente" };
export const PRIORITY_RANK: Record<TaskPriority, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

export interface TaskColumn {
  id: string;
  workspace_id: string;
  name: string;
  kind: ColumnKind | null;
  position: number;
}

export interface Task {
  id: string;
  workspace_id: string;
  column_id: string;
  title: string;
  description: string | null;
  priority: TaskPriority;
  due_date: string | null;
  assignee_id: string | null;
  course_id: string | null;
  discipline_id: string | null;
  lesson_id: string | null;
  position: number;
  completed_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  /** Só chega pelo tempo real (exclusão lógica). */
  deleted_at?: string | null;
}

/** Tarefa + o que o cartão mostra (contadores e etiquetas). */
export interface TaskView extends Task {
  tag_ids: string[];
  checklist_done: number;
  checklist_total: number;
  comment_count: number;
}

export interface Tag { id: string; name: string; color: TagColor }
export type TagColor = "violet" | "blue" | "green" | "amber" | "red" | "pink" | "gray";
export const TAG_COLORS: TagColor[] = ["violet", "blue", "green", "amber", "red", "pink", "gray"];

export interface ChecklistItem { id: string; task_id: string; text: string; done: boolean; position: number }
export interface TaskCommentRow { id: string; task_id: string; body: string; created_by: string | null; created_at: string }
export interface TaskAttachment { id: string; task_id: string; name: string; storage_path: string; mime_type: string | null; size_bytes: number | null; created_by: string | null; created_at: string }

export const TASK_COLUMNS_SQL =
  "id, workspace_id, column_id, title, description, priority, due_date, assignee_id, course_id, discipline_id, lesson_id, position, completed_at, created_by, created_at, updated_at";

/** Opções de vínculo com a biblioteca (selects de curso/disciplina/aula/unidade). */
export interface LibraryOptions {
  disciplines: { id: string; title: string; course_id: string | null; course_title: string | null }[];
  units: { id: string; title: string; discipline_id: string }[];
  lessons: { id: string; title: string; discipline_id: string }[];
}

// ---------------------------------------------------------------------------
// Calendário
// ---------------------------------------------------------------------------
export type EventType = "study_call" | "solo_session" | "review" | "deadline" | "class" | "custom";
export type EventStatus = "scheduled" | "cancelled";
export type RecurrenceFreq = "daily" | "weekly" | "monthly";

export const EVENT_TYPE_LABEL: Record<EventType, string> = {
  study_call: "Chamada de estudo",
  solo_session: "Sessão individual",
  review: "Revisão",
  deadline: "Prazo de entrega",
  class: "Aula",
  custom: "Compromisso",
};
export const EVENT_TYPES = Object.keys(EVENT_TYPE_LABEL) as EventType[];

export const REMINDER_OPTIONS: { minutes: number; label: string }[] = [
  { minutes: 10, label: "10 minutos antes" },
  { minutes: 30, label: "30 minutos antes" },
  { minutes: 60, label: "1 hora antes" },
  { minutes: 1440, label: "1 dia antes" },
];

/** Uma ocorrência (única ou de série recorrente) devolvida por calendar_occurrences(). */
export interface Occurrence {
  event_id: string;
  title: string;
  type: EventType;
  status: EventStatus;
  meeting_url: string | null;
  course_id: string | null;
  discipline_id: string | null;
  unit_id: string | null;
  occurrence_start: string;
  occurrence_end: string;
  original_date: string;
  is_recurring: boolean;
  occurrence_cancelled: boolean;
  participant_ids: string[];
}

export interface EventFull {
  id: string;
  workspace_id: string;
  title: string;
  description: string | null;
  notes: string | null;
  type: EventType;
  status: EventStatus;
  starts_at: string;
  ends_at: string;
  timezone: string;
  meeting_url: string | null;
  course_id: string | null;
  discipline_id: string | null;
  unit_id: string | null;
  reminders: number[];
  recurrence_freq: RecurrenceFreq | null;
  recurrence_interval: number;
  recurrence_weekdays: number[] | null;
  recurrence_until: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  participant_ids: string[];
}

export const EVENT_COLUMNS_SQL =
  "id, workspace_id, title, description, notes, type, status, starts_at, ends_at, timezone, meeting_url, course_id, discipline_id, unit_id, reminders, recurrence_freq, recurrence_interval, recurrence_weekdays, recurrence_until, created_by, updated_by, created_at, updated_at";

// ---------------------------------------------------------------------------
// Foco
// ---------------------------------------------------------------------------
export interface StudySession {
  id: string;
  started_at: string;
  ended_at: string;
  duration_seconds: number;
  mode: "timer" | "stopwatch";
  planned_seconds: number | null;
  goal: string | null;
  summary: string | null;
  discipline_id: string | null;
  lesson_id: string | null;
  document_id: string | null;
}
