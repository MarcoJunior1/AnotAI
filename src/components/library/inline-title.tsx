"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { titleSchema } from "@/lib/validations/library";
import { cn } from "@/lib/utils";

interface Props {
  table: "units" | "lessons";
  id: string;
  value: string;
  className?: string;
}

/** Título editável no próprio lugar: duplo clique (ou F2) para renomear, Enter salva, Esc cancela. */
export function InlineTitle({ table, id, value, className }: Props) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(value);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => setText(value), [value]);
  useEffect(() => { if (editing) input.current?.select(); }, [editing]);

  async function save() {
    setEditing(false);
    if (text.trim() === value) return;
    const parsed = titleSchema.safeParse(text);
    if (!parsed.success) { setText(value); return toast.error(parsed.error.issues[0].message); }
    const { error } = await createClient().from(table).update({ title: parsed.data }).eq("id", id);
    if (error) { setText(value); return toast.error("Não foi possível renomear."); }
    router.refresh();
  }

  if (editing) {
    return (
      <input
        ref={input}
        value={text}
        maxLength={160}
        aria-label="Novo título"
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") save();
          if (e.key === "Escape") { setText(value); setEditing(false); }
        }}
        className={cn("w-full rounded-sm border bg-card px-2 py-0.5", className)}
      />
    );
  }
  return (
    <span
      tabIndex={0}
      role="button"
      title="Duplo clique para renomear"
      onDoubleClick={() => setEditing(true)}
      onKeyDown={(e) => { if (e.key === "F2") setEditing(true); }}
      className={cn("cursor-text truncate", className)}
    >
      {value}
    </span>
  );
}
