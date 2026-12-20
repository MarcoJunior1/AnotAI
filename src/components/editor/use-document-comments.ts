"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { uniqueChannel } from "@/lib/realtime";
import { COMMENT_COLUMNS, type CommentRow, type CommentThread } from "@/lib/data/collab-types";

interface Args { documentId: string; workspaceId: string; initial: CommentRow[] }

export interface NewThread { body: string; mentions: string[]; anchorId: string | null; quotedText: string | null }

/** Estado dos comentários do documento, sincronizado em tempo real (RLS vale também para o Realtime). */
export function useDocumentComments({ documentId, workspaceId, initial }: Args) {
  const supabase = useMemo(() => createClient(), []);
  const [rows, setRows] = useState<CommentRow[]>(initial);

  const upsert = useCallback((row: CommentRow) => {
    setRows((prev) => {
      const i = prev.findIndex((r) => r.id === row.id);
      if (i === -1) return [...prev, row];
      const next = prev.slice();
      next[i] = row;
      return next;
    });
  }, []);

  useEffect(() => {
    const channel = uniqueChannel(supabase, `comments:${documentId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "comments", filter: `document_id=eq.${documentId}` },
        (payload) => { const row = payload.new as CommentRow; if (row?.id) upsert(row); },
      )
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [supabase, documentId, upsert]);

  const threads: CommentThread[] = useMemo(() => {
    const live = rows.filter((r) => !r.deleted_at);
    return live
      .filter((r) => !r.parent_id)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((root) => ({
        root,
        replies: live.filter((r) => r.parent_id === root.id).sort((a, b) => a.created_at.localeCompare(b.created_at)),
      }));
  }, [rows]);

  async function insert(values: Record<string, unknown>): Promise<CommentRow | null> {
    const { data, error } = await supabase
      .from("comments").insert({ workspace_id: workspaceId, document_id: documentId, ...values })
      .select(COMMENT_COLUMNS).single();
    if (error || !data) { toast.error("Não foi possível enviar o comentário. Tente novamente."); return null; }
    upsert(data as CommentRow);
    return data as CommentRow;
  }

  const createThread = (t: NewThread) =>
    insert({ body: t.body, mentions: t.mentions, anchor_id: t.anchorId, quoted_text: t.quotedText });

  const reply = (threadId: string, body: string, mentions: string[]) =>
    insert({ body, mentions, parent_id: threadId });

  async function edit(id: string, body: string, mentions: string[]) {
    const { data, error } = await supabase.from("comments").update({ body, mentions }).eq("id", id)
      .select(COMMENT_COLUMNS).single();
    if (error || !data) { toast.error("Não foi possível salvar a edição."); return false; }
    upsert(data as CommentRow);
    return true;
  }

  async function remove(id: string) {
    const { error } = await supabase.from("comments").update({ deleted_at: new Date().toISOString() }).eq("id", id);
    if (error) { toast.error("Não foi possível excluir o comentário."); return false; }
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, deleted_at: new Date().toISOString() } : r)));
    return true;
  }

  async function setResolved(id: string, resolved: boolean) {
    const { error } = await supabase.rpc("set_comment_resolved", { p_id: id, p_resolved: resolved });
    if (error) { toast.error("Não foi possível atualizar a thread."); return false; }
    setRows((prev) => prev.map((r) => (r.id === id
      ? { ...r, resolved_at: resolved ? new Date().toISOString() : null } : r)));
    return true;
  }

  return { threads, createThread, reply, edit, remove, setResolved };
}
