"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { relativeTime } from "@/lib/utils";
import type { MemberLite } from "@/lib/data/collab-types";
import type { TaskCommentRow } from "@/lib/data/productivity-types";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/select";

interface Props { taskId: string; workspaceId: string; userId: string; members: Map<string, MemberLite>; tick: number }

export function TaskComments({ taskId, workspaceId, userId, members, tick }: Props) {
  const supabase = useMemo(() => createClient(), []);
  const [items, setItems] = useState<TaskCommentRow[] | null>(null);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase.from("task_comments").select("id, task_id, body, created_by, created_at")
      .eq("task_id", taskId).is("deleted_at", null).order("created_at");
    setItems((data ?? []) as TaskCommentRow[]);
  }, [supabase, taskId]);
  useEffect(() => { void load(); }, [load, tick]);

  async function send() {
    const value = body.trim();
    if (!value || busy) return;
    setBusy(true);
    const { data, error } = await supabase.from("task_comments")
      .insert({ workspace_id: workspaceId, task_id: taskId, body: value }).select("id, task_id, body, created_by, created_at").single();
    setBusy(false);
    if (error || !data) return toast.error("Não foi possível enviar o comentário.");
    setBody("");
    setItems((p) => (p?.some((c) => c.id === data.id) ? p : [...(p ?? []), data as TaskCommentRow]));
  }

  async function remove(c: TaskCommentRow) {
    setItems((p) => p?.filter((x) => x.id !== c.id) ?? p);
    const { error } = await supabase.from("task_comments").update({ deleted_at: new Date().toISOString() }).eq("id", c.id);
    if (error) { toast.error("Não foi possível excluir o comentário."); void load(); }
  }

  return (
    <div className="space-y-3">
      <h3 className="font-sans text-sm font-semibold">Comentários</h3>
      <ul className="space-y-3">
        {items?.map((c) => {
          const author = c.created_by ? members.get(c.created_by) : null;
          return (
            <li key={c.id} className="group flex gap-2.5">
              <Avatar name={author?.name ?? "?"} src={author?.avatarUrl} className="size-7 text-[10px]" />
              <div className="min-w-0 flex-1 text-sm">
                <p className="flex items-center gap-2">
                  <span className="font-medium">{author?.name ?? "Alguém"}</span>
                  <time dateTime={c.created_at} className="text-xs text-muted-foreground">{relativeTime(c.created_at)}</time>
                  {c.created_by === userId && (
                    <button type="button" onClick={() => void remove(c)} aria-label="Excluir comentário" className="ml-auto text-muted-foreground opacity-0 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100 max-sm:opacity-100">
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </p>
                <p className="whitespace-pre-wrap break-words text-muted-foreground">{c.body}</p>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="space-y-2">
        <Textarea
          value={body} maxLength={4000} rows={2} placeholder="Escreva um comentário (Ctrl+Enter envia)" aria-label="Novo comentário"
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void send(); } }}
        />
        <Button size="sm" onClick={() => void send()} loading={busy} disabled={!body.trim()}>Comentar</Button>
      </div>
    </div>
  );
}
