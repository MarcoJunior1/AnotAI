"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { relativeTime } from "@/lib/utils";
import { PRIORITY_LABEL, type LibraryOptions, type TaskPriority, type TaskView } from "@/lib/data/productivity-types";
import type { MemberLite } from "@/lib/data/collab-types";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, Textarea } from "@/components/ui/select";
import { LibrarySelect } from "./library-select";
import { TagPicker } from "./tag-picker";
import { TaskAttachments } from "./task-attachments";
import { TaskChecklist } from "./task-checklist";
import { TaskComments } from "./task-comments";
import { PriorityFlag } from "./task-ui";
import type { TaskStore } from "./use-task-store";

interface Props {
  task: TaskView | null;
  store: TaskStore;
  members: MemberLite[];
  library: LibraryOptions;
  userId: string;
  workspaceId: string;
  onClose: () => void;
}

function Labeled({ label, htmlFor, children }: { label: string; htmlFor: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium">{label}</label>
      {children}
    </div>
  );
}

function Body({ task, store, members, library, userId, workspaceId, onClose }: Omit<Props, "task"> & { task: TaskView }) {
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description ?? "");
  const [confirming, setConfirming] = useState(false);
  const memberMap = new Map(members.map((m) => [m.id, m]));
  const author = task.created_by ? memberMap.get(task.created_by) : null;

  const saveTitle = () => {
    const value = title.trim();
    if (!value) return setTitle(task.title);
    if (value !== task.title) void store.patch(task.id, { title: value });
  };
  const saveDescription = () => {
    const value = description.trim();
    if (value !== (task.description ?? "")) void store.patch(task.id, { description: value || null });
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <Input
          value={title} maxLength={200} aria-label="Título da tarefa" onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle}
          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
          className="h-11 border-transparent bg-transparent px-2 font-display text-xl font-semibold hover:border-border focus-visible:border-border"
        />
        <p className="px-2 text-xs text-muted-foreground">
          Criada {author ? `por ${author.name} ` : ""}{relativeTime(task.created_at)}
          {task.completed_at && ` · concluída ${relativeTime(task.completed_at)}`}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Labeled label="Coluna" htmlFor="t-col">
          <Select id="t-col" value={task.column_id} onChange={(e) => void store.patch(task.id, { column_id: e.target.value })}>
            {store.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Labeled>
        <Labeled label="Responsável" htmlFor="t-assignee">
          <Select id="t-assignee" value={task.assignee_id ?? ""} onChange={(e) => void store.patch(task.id, { assignee_id: e.target.value || null })}>
            <option value="">Sem responsável</option>
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}{m.id === userId ? " (você)" : ""}</option>)}
          </Select>
        </Labeled>
        <Labeled label="Prioridade" htmlFor="t-priority">
          <Select id="t-priority" value={task.priority} onChange={(e) => void store.patch(task.id, { priority: e.target.value as TaskPriority })}>
            {(Object.keys(PRIORITY_LABEL) as TaskPriority[]).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
          </Select>
        </Labeled>
        <Labeled label="Prazo" htmlFor="t-due">
          <div className="flex gap-2">
            <Input id="t-due" type="date" value={task.due_date ?? ""} onChange={(e) => void store.patch(task.id, { due_date: e.target.value || null })} />
            {task.due_date && <Button variant="ghost" size="sm" className="h-10" onClick={() => void store.patch(task.id, { due_date: null })}>Limpar</Button>}
          </div>
        </Labeled>
        <LibrarySelect idPrefix="t" value={task} options={library} onChange={(v) => void store.patch(task.id, v)} />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="t-desc" className="text-sm font-medium">Descrição</label>
        <Textarea id="t-desc" value={description} maxLength={10000} rows={4} placeholder="Detalhes, links, o que precisa ficar pronto…"
          onChange={(e) => setDescription(e.target.value)} onBlur={saveDescription} />
      </div>

      <TagPicker
        tags={store.tags} selected={task.tag_ids} onCreate={store.createTag}
        onToggle={(tagId, on) => void store.toggleTag(task.id, tagId, on)}
      />
      <TaskChecklist taskId={task.id} workspaceId={workspaceId} tick={store.childTick} />
      <TaskAttachments taskId={task.id} workspaceId={workspaceId} tick={store.childTick} />
      <TaskComments taskId={task.id} workspaceId={workspaceId} userId={userId} members={memberMap} tick={store.childTick} />

      <div className="flex items-center justify-between border-t pt-4">
        <PriorityFlag priority={task.priority} withLabel />
        <Button variant="outline" size="sm" onClick={() => setConfirming(true)}><Trash2 /> Excluir tarefa</Button>
      </div>

      <ConfirmDialog
        open={confirming} onClose={() => setConfirming(false)} title={`Excluir “${task.title}”?`}
        onConfirm={async () => { if (await store.remove(task.id)) { setConfirming(false); onClose(); } }}
      >
        A tarefa sai do quadro, mas fica guardada no histórico do espaço.
      </ConfirmDialog>
    </div>
  );
}

export function TaskDialog({ task, onClose, ...rest }: Props) {
  return (
    <Dialog open={task !== null} onClose={onClose} title={task ? "Tarefa" : ""} className="max-w-2xl">
      {task && <Body key={task.id} task={task} onClose={onClose} {...rest} />}
    </Dialog>
  );
}
