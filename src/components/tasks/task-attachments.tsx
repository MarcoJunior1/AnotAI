"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Paperclip, Trash2, Upload } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { validateFile } from "@/lib/validations/library";
import type { TaskAttachment } from "@/lib/data/productivity-types";
import { Button } from "@/components/ui/button";

const safeName = (n: string) => n.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w.-]+/g, "_").slice(-100);
const size = (b: number | null) => (!b ? "" : b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`);

export function TaskAttachments({ taskId, workspaceId, tick }: { taskId: string; workspaceId: string; tick: number }) {
  const supabase = useMemo(() => createClient(), []);
  const input = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<TaskAttachment[] | null>(null);
  const [uploading, setUploading] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase.from("task_attachments").select("id, task_id, name, storage_path, mime_type, size_bytes, created_by, created_at")
      .eq("task_id", taskId).is("deleted_at", null).order("created_at");
    setItems((data ?? []) as TaskAttachment[]);
  }, [supabase, taskId]);
  useEffect(() => { void load(); }, [load, tick]);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    for (const file of Array.from(files)) {
      const problem = validateFile(file);
      if (problem) { toast.error(problem); continue; }
      const path = `${workspaceId}/tasks/${taskId}/${crypto.randomUUID()}-${safeName(file.name)}`;
      const up = await supabase.storage.from("materials").upload(path, file, { contentType: file.type, upsert: false });
      if (up.error) { toast.error(`Falha ao enviar “${file.name}”.`); continue; }
      const { error } = await supabase.from("task_attachments")
        .insert({ workspace_id: workspaceId, task_id: taskId, name: file.name, storage_path: path, mime_type: file.type, size_bytes: file.size });
      if (error) {
        await supabase.storage.from("materials").remove([path]);   // não deixa arquivo órfão
        toast.error(`“${file.name}” foi enviado, mas não pôde ser registrado.`);
      }
    }
    setUploading(false);
    if (input.current) input.current.value = "";
    void load();
  }

  async function open(a: TaskAttachment) {
    const { data, error } = await supabase.storage.from("materials").createSignedUrl(a.storage_path, 120);
    if (error || !data) return toast.error("Não foi possível abrir o arquivo.");
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }

  async function remove(a: TaskAttachment) {
    setItems((p) => p?.filter((x) => x.id !== a.id) ?? p);
    const { error } = await supabase.from("task_attachments").update({ deleted_at: new Date().toISOString() }).eq("id", a.id);
    if (error) { toast.error("Não foi possível remover o anexo."); void load(); }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="font-sans text-sm font-semibold">Anexos</h3>
        <input ref={input} type="file" multiple className="sr-only" aria-label="Escolher arquivos para anexar" onChange={(e) => void upload(e.target.files)} />
        <Button size="sm" variant="outline" loading={uploading} onClick={() => input.current?.click()}><Upload /> Anexar</Button>
      </div>
      {items && items.length === 0 && <p className="text-sm text-muted-foreground">PDFs, imagens e documentos de até 25 MB.</p>}
      <ul className="space-y-1">
        {items?.map((a) => (
          <li key={a.id} className="group flex items-center gap-2 rounded-md px-1 py-1 hover:bg-muted/50">
            <Paperclip className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <button type="button" onClick={() => void open(a)} className="min-w-0 flex-1 truncate text-left text-sm hover:underline">{a.name}</button>
            <span className="shrink-0 text-xs text-muted-foreground">{size(a.size_bytes)}</span>
            <Button variant="ghost" size="icon" className="size-7 opacity-0 focus-visible:opacity-100 group-hover:opacity-100 max-sm:opacity-100" aria-label={`Remover anexo ${a.name}`} onClick={() => void remove(a)}><Trash2 /></Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
