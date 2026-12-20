"use client";

import { useState } from "react";
import { toast } from "sonner";
import { PRIORITY_LABEL, type LibraryOptions, type TaskColumn, type TaskPriority } from "@/lib/data/productivity-types";
import type { MemberLite } from "@/lib/data/collab-types";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { LibrarySelect, type LibraryLink } from "./library-select";
import type { TaskStore } from "./use-task-store";

interface Props {
  open: boolean; onClose: () => void; store: TaskStore; columns: TaskColumn[]; members: MemberLite[]; library: LibraryOptions;
  userId: string; defaultColumnId: string; onCreated: (id: string) => void;
}

function Form({ onClose, store, columns, members, library, userId, defaultColumnId, onCreated }: Omit<Props, "open">) {
  const [title, setTitle] = useState("");
  const [columnId, setColumnId] = useState(defaultColumnId);
  const [assignee, setAssignee] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [due, setDue] = useState("");
  const [link, setLink] = useState<LibraryLink>({ discipline_id: null, lesson_id: null, course_id: null });
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return toast.error("Dê um título à tarefa.");
    setBusy(true);
    const created = await store.create({
      title, column_id: columnId, assignee_id: assignee || null, priority, due_date: due || null,
      discipline_id: link.discipline_id, lesson_id: link.lesson_id,
    });
    setBusy(false);
    if (created) { toast.success("Tarefa criada"); onCreated(created.id); onClose(); }
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Field label="Título" htmlFor="nt-title">
        <Input id="nt-title" autoFocus value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder="O que precisa ser feito?" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Coluna" htmlFor="nt-col">
          <Select id="nt-col" value={columnId} onChange={(e) => setColumnId(e.target.value)}>
            {columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Responsável" htmlFor="nt-assignee">
          <Select id="nt-assignee" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
            <option value="">Sem responsável</option>
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}{m.id === userId ? " (você)" : ""}</option>)}
          </Select>
        </Field>
        <Field label="Prioridade" htmlFor="nt-priority">
          <Select id="nt-priority" value={priority} onChange={(e) => setPriority(e.target.value as TaskPriority)}>
            {(Object.keys(PRIORITY_LABEL) as TaskPriority[]).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
          </Select>
        </Field>
        <Field label="Prazo" htmlFor="nt-due"><Input id="nt-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
        <LibrarySelect idPrefix="nt" value={link} options={library} onChange={setLink} />
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
        <Button type="submit" loading={busy}>Criar tarefa</Button>
      </div>
    </form>
  );
}

export function TaskCreateDialog({ open, onClose, ...rest }: Props) {
  return (
    <Dialog open={open} onClose={onClose} title="Nova tarefa" description="Comentários, checklist, etiquetas e anexos ficam disponíveis ao abrir a tarefa.">
      {open && <Form onClose={onClose} {...rest} />}
    </Dialog>
  );
}
