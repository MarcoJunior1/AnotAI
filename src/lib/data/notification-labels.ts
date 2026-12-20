import type { NotificationItem } from "./collab-types";

export interface NotificationView { title: string; detail: string | null; href: string | null }

const q = (v: unknown) => (v ? `“${String(v)}”` : "");
const str = (v: unknown) => (typeof v === "string" ? v : null);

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
    case "member.joined":
      return { title: `${actor} entrou no espaço`, detail: null, href: "/configuracoes#membros" };
    default:
      return { title: "Nova notificação", detail: null, href: null };
  }
}
