"use client";

import { Fragment, useMemo, useState } from "react";
import { Check, CornerDownRight, MessageSquare, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { cn, relativeTime } from "@/lib/utils";
import type { CommentRow, CommentThread, MemberLite } from "@/lib/data/collab-types";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { CommentComposer } from "./comment-composer";
import type { useDocumentComments } from "./use-document-comments";

type Api = ReturnType<typeof useDocumentComments>;

export interface Draft { text: string }

interface Props {
  api: Api;
  members: MemberLite[];
  userId: string;
  draft: Draft | null;
  /** ids de âncora que ainda existem no texto */
  liveAnchors: Set<string>;
  activeId: string | null;
  onSelect: (thread: CommentThread) => void;
  onSubmitDraft: (body: string, mentions: string[]) => Promise<boolean>;
  onCancelDraft: () => void;
  onThreadRemoved: (anchorId: string) => void;
}

/** Realça @Nome de membros no corpo do comentário. */
function Body({ text, members }: { text: string; members: MemberLite[] }) {
  const parts = useMemo(() => {
    const names = members.map((m) => m.name).sort((a, b) => b.length - a.length)
      .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    if (!names.length) return [text];
    return text.split(new RegExp(`(@(?:${names.join("|")}))`, "g"));
  }, [text, members]);
  return (
    <p className="whitespace-pre-wrap break-words text-sm">
      {parts.map((p, i) => (p.startsWith("@") && i % 2 === 1
        ? <span key={i} className="font-medium text-primary dark:text-secondary">{p}</span>
        : <Fragment key={i}>{p}</Fragment>))}
    </p>
  );
}

export function CommentsPanel({ api, members, userId, draft, liveAnchors, activeId, onSelect, onSubmitDraft, onCancelDraft, onThreadRemoved }: Props) {
  const [showResolved, setShowResolved] = useState(false);
  const byId = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const others = useMemo(() => members.filter((m) => m.id !== userId), [members, userId]);

  const open = api.threads.filter((t) => !t.root.resolved_at);
  const resolved = api.threads.filter((t) => t.root.resolved_at);

  return (
    <div className="space-y-4" id="comentarios">
      {draft && (
        <section aria-label="Novo comentário no trecho" className="space-y-2 rounded-lg border border-primary/40 bg-surface p-3">
          <blockquote className="line-clamp-3 border-l-2 border-primary/50 pl-2 text-xs text-muted-foreground">{draft.text}</blockquote>
          <CommentComposer
            members={others} placeholder="Comente este trecho…" submitLabel="Comentar" autoFocus
            onSubmit={onSubmitDraft} onCancel={onCancelDraft}
          />
        </section>
      )}

      {open.length === 0 && !draft && (
        <EmptyState icon={MessageSquare} title="Nenhum comentário em aberto">
          Selecione um trecho do texto e use o botão de comentário na barra, ou escreva um comentário geral abaixo.
        </EmptyState>
      )}

      <ul className="space-y-3">
        {open.map((t) => (
          <ThreadCard key={t.root.id} thread={t} api={api} byId={byId} members={members} others={others} userId={userId}
            active={!!t.root.anchor_id && t.root.anchor_id === activeId}
            orphan={!!t.root.anchor_id && !liveAnchors.has(t.root.anchor_id)}
            onSelect={onSelect} onThreadRemoved={onThreadRemoved} />
        ))}
      </ul>

      {resolved.length > 0 && (
        <div>
          <Button variant="ghost" size="sm" onClick={() => setShowResolved((v) => !v)} aria-expanded={showResolved}>
            {showResolved ? "Ocultar" : "Mostrar"} resolvidos ({resolved.length})
          </Button>
          {showResolved && (
            <ul className="mt-2 space-y-3">
              {resolved.map((t) => (
                <ThreadCard key={t.root.id} thread={t} api={api} byId={byId} members={members} others={others} userId={userId}
                  active={false} orphan={!!t.root.anchor_id && !liveAnchors.has(t.root.anchor_id)}
                  onSelect={onSelect} onThreadRemoved={onThreadRemoved} />
              ))}
            </ul>
          )}
        </div>
      )}

      <GeneralComposer api={api} others={others} />
    </div>
  );
}

function GeneralComposer({ api, others }: { api: Api; others: MemberLite[] }) {
  return (
    <section aria-label="Comentário geral" className="space-y-2 border-t pt-4">
      <h3 className="text-sm font-medium">Comentário geral</h3>
      <CommentComposer
        members={others} placeholder="Escreva um comentário sobre o documento…" submitLabel="Comentar"
        onSubmit={async (body, mentions) => !!(await api.createThread({ body, mentions, anchorId: null, quotedText: null }))}
      />
    </section>
  );
}

interface CardProps {
  thread: CommentThread; api: Api; byId: Map<string, MemberLite>; members: MemberLite[]; others: MemberLite[];
  userId: string; active: boolean; orphan: boolean;
  onSelect: (t: CommentThread) => void; onThreadRemoved: (anchorId: string) => void;
}

function ThreadCard({ thread, api, byId, members, others, userId, active, orphan, onSelect, onThreadRemoved }: CardProps) {
  const { root, replies } = thread;
  const [replying, setReplying] = useState(false);
  const isResolved = !!root.resolved_at;
  const anchored = !!root.anchor_id;

  return (
    <li
      id={`thread-${root.id}`}
      className={cn("space-y-3 rounded-lg border bg-card p-3", active && "border-primary ring-1 ring-primary/40", isResolved && "opacity-75")}
    >
      {anchored && (
        <button
          type="button" onClick={() => !orphan && onSelect(thread)} disabled={orphan}
          className="block w-full text-left text-xs text-muted-foreground enabled:hover:text-foreground"
          title={orphan ? "O trecho comentado foi removido do texto" : "Ir para o trecho"}
        >
          <span className="line-clamp-2 border-l-2 border-primary/50 pl-2">{root.quoted_text}</span>
          {orphan && <span className="mt-1 block italic">Trecho removido do texto</span>}
        </button>
      )}

      <Entry row={root} byId={byId} members={members} others={others} userId={userId} api={api}
        onDeleted={() => root.anchor_id && onThreadRemoved(root.anchor_id)} isRoot />
      {replies.map((r) => (
        <div key={r.id} className="ml-3 border-l pl-3">
          <Entry row={r} byId={byId} members={members} others={others} userId={userId} api={api} />
        </div>
      ))}

      <div className="flex flex-wrap items-center gap-1">
        {!replying && !isResolved && (
          <Button variant="ghost" size="sm" onClick={() => setReplying(true)}><CornerDownRight /> Responder</Button>
        )}
        <Button variant="ghost" size="sm" onClick={() => api.setResolved(root.id, !isResolved)}>
          {isResolved ? <><RotateCcw /> Reabrir</> : <><Check /> Resolver</>}
        </Button>
      </div>
      {replying && (
        <CommentComposer
          members={others} placeholder="Responder…" submitLabel="Responder" autoFocus
          onSubmit={async (body, mentions) => {
            const ok = !!(await api.reply(root.id, body, mentions));
            if (ok) setReplying(false);
            return ok;
          }}
          onCancel={() => setReplying(false)}
        />
      )}
    </li>
  );
}

function Entry({ row, byId, members, others, userId, api, isRoot, onDeleted }: {
  row: CommentRow; byId: Map<string, MemberLite>; members: MemberLite[]; others: MemberLite[]; userId: string; api: Api;
  isRoot?: boolean; onDeleted?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const author = row.created_by ? byId.get(row.created_by) : null;
  const mine = row.created_by === userId;

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Avatar name={author?.name ?? "?"} src={author?.avatarUrl} className="size-6 text-[10px]" />
        <span className="font-medium text-foreground">{author?.name ?? "Alguém"}</span>
        <time dateTime={row.created_at}>{relativeTime(row.created_at)}</time>
        {row.resolved_at && isRoot && <span className="rounded-sm bg-muted px-1.5 py-0.5">Resolvido</span>}
        {mine && !editing && (
          <span className="ml-auto flex">
            <Button variant="ghost" size="icon" className="size-7" aria-label="Editar comentário" onClick={() => setEditing(true)}><Pencil /></Button>
            <Button variant="ghost" size="icon" className="size-7" aria-label="Excluir comentário" onClick={() => setConfirm(true)}><Trash2 /></Button>
          </span>
        )}
      </div>
      {editing ? (
        <CommentComposer
          members={others} placeholder="Editar comentário" submitLabel="Salvar" initialBody={row.body} autoFocus
          onSubmit={async (body, mentions) => { const ok = await api.edit(row.id, body, mentions); if (ok) setEditing(false); return ok; }}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <Body text={row.body} members={members} />
      )}
      <ConfirmDialog
        open={confirm} onClose={() => setConfirm(false)} title="Excluir comentário?"
        onConfirm={async () => { if (await api.remove(row.id)) { setConfirm(false); onDeleted?.(); } }}
      >
        {isRoot ? "A thread inteira deixa de aparecer, inclusive as respostas, e a marcação no texto é removida." : "A resposta deixa de aparecer na thread."}
      </ConfirmDialog>
    </div>
  );
}
