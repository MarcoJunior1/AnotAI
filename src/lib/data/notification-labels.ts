import { DEFAULT_TZ, formatCivil, formatTime, localDate } from "@/lib/time";
import type { NotificationItem } from "./collab-types";

export interface NotificationView { title: string; detail: string | null; href: string | null }

const q = (v: unknown) => (v ? `“${String(v)}”` : "");
const str = (v: unknown) => (typeof v === "string" ? v : null);

/** "qua., 20 de jan. às 19:00" — fuso padrão do produto até as preferências de fuso chegarem às notificações. */
function when(iso: unknown): string | null {
  const s = str(iso);
  if (!s || Number.isNaN(Date.parse(s))) return null;
  return `${formatCivil(localDate(s, DEFAULT_TZ), { weekday: "short", day: "numeric", month: "short" })} às ${formatTime(s, DEFAULT_TZ)}`;
}
const eventHref = (n: NotificationItem) => (n.entity_id ? `/calendario?evento=${n.entity_id}` : "/calendario");
const taskHref = (n: NotificationItem) => (n.entity_id ? `/tarefas?tarefa=${n.entity_id}` : "/tarefas");

/** Texto e destino de cada tipo de notificação. Novos módulos acrescentam seus tipos aqui. */
export function describeNotification(n: NotificationItem, actor: string): NotificationView {
  const d = n.data;
  const docHref = (comment?: boolean) => {
    const doc = str(d.document_id);
    return doc ? `/documentos/${doc}${comment && str(d.comment_id) ? `?comentario=${d.comment_id}` : ""}` : null;
  };
  switch (n.type) {
    case "document.created":
      return { title: `${actor} criou a anotação ${q(d.title)}`, detail: null, href: n.entity_id ? `/documentos/${n.entity_id}` : null };
    case "material.created": {
      const href = str(d.lesson_id) ? `/biblioteca/aulas/${d.lesson_id}`
        : str(d.discipline_id) ? `/biblioteca/disciplinas/${d.discipline_id}` : "/biblioteca";
      return { title: `${actor} adicionou o material ${q(d.title)}`, detail: null, href };
    }
    case "comment.created":
      return { title: `${actor} comentou em ${q(d.document_title)}`, detail: str(d.excerpt), href: docHref(true) };
    case "comment.reply":
      return { title: `${actor} respondeu em ${q(d.document_title)}`, detail: str(d.excerpt), href: docHref(true) };
    case "comment.mention":
      return { title: `${actor} mencionou você em ${q(d.document_title)}`, detail: str(d.excerpt), href: docHref(true) };
    case "task.assigned":
      return { title: `${actor} atribuiu a tarefa ${q(d.title)} a você`, detail: null, href: taskHref(n) };
    case "task.comment":
      return { title: `${actor} comentou na tarefa ${q(d.title)}`, detail: str(d.excerpt), href: taskHref(n) };
    case "task.due": {
      const phrase = d.moment === "overdue" ? "está atrasada" : d.moment === "today" ? "vence hoje" : "vence amanhã";
      return { title: `A tarefa ${q(d.title)} ${phrase}`, detail: null, href: taskHref(n) };
    }
    case "event.invited":
      return { title: `${actor} agendou ${q(d.title)} com você`, detail: d.recurring ? "Evento recorrente" : when(d.starts_at), href: eventHref(n) };
    case "event.updated":
      return { title: `${actor} alterou ${q(d.title)}`, detail: d.recurring ? "Evento recorrente" : when(d.starts_at), href: eventHref(n) };
    case "event.cancelled": {
      const date = str(d.occurrence_date);
      return { title: `${actor} cancelou ${date ? "uma ocorrência de " : ""}${q(d.title)}`, detail: date ? formatCivil(date, { day: "numeric", month: "long" }) : null, href: eventHref(n) };
    }
    case "event.reminder": {
      const m = Number(d.minutes);
      const lead = m >= 1440 ? "amanhã" : m >= 60 ? `em ${Math.round(m / 60)} h` : `em ${m} min`;
      return { title: `${q(d.title)} começa ${lead}`, detail: when(d.starts_at), href: eventHref(n) };
    }
    case "ai.action_applied":
      return { title: `${actor} aplicou uma organização da IA`, detail: str(d.summary), href: "/organizador" };
    case "member.joined":
      return { title: `${actor} entrou no espaço`, detail: null, href: "/configuracoes#membros" };
    default:
      return { title: "Nova notificação", detail: null, href: null };
  }
}
