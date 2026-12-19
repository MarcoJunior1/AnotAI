"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { titleSchema } from "@/lib/validations/library";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface Props {
  table: "units" | "lessons";
  workspaceId: string;
  parentColumn: "discipline_id" | "unit_id";
  parentId: string;
  label: string;
  placeholder: string;
}

/** Campo para adicionar um item no fim da lista (Enter confirma, Esc cancela). */
export function AddInline({ table, workspaceId, parentColumn, parentId, label, placeholder }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = titleSchema.safeParse(text);
    if (!parsed.success) return toast.error(parsed.error.issues[0].message);
    setBusy(true);
    const { error } = await createClient()
      .from(table)
      .insert({ title: parsed.data, workspace_id: workspaceId, [parentColumn]: parentId });
    setBusy(false);
    if (error) return toast.error("Não foi possível adicionar. Tente novamente.");
    setText("");
    router.refresh();
    requestAnimationFrame(() => ref.current?.focus());
  }

  if (!open) {
    return (
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)} className="text-muted-foreground"><Plus /> {label}</Button>
    );
  }
  return (
    <form onSubmit={submit} className="flex items-center gap-2">
      <Input
        ref={ref}
        autoFocus
        value={text}
        maxLength={160}
        placeholder={placeholder}
        aria-label={label}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape") { setOpen(false); setText(""); } }}
        className="h-9"
      />
      <Button type="submit" size="sm" loading={busy}>Adicionar</Button>
    </form>
  );
}
