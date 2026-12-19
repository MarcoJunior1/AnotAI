"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Check, CircleCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

interface Props {
  lessonId: string;
  workspaceId: string;
  userId: string;
  done: boolean;
  variant?: "icon" | "button";
  title?: string;
}

/** Marca/desmarca a aula como concluída para a pessoa logada (progresso individual). */
export function LessonCheck({ lessonId, workspaceId, userId, done, variant = "icon", title }: Props) {
  const router = useRouter();
  const [value, setValue] = useState(done);
  const [busy, setBusy] = useState(false);
  useEffect(() => setValue(done), [done]);

  async function toggle() {
    if (busy) return;
    setBusy(true);
    const next = !value;
    setValue(next);
    const supabase = createClient();
    const { error } = next
      ? await supabase.from("lesson_completions").insert({ lesson_id: lessonId, user_id: userId, workspace_id: workspaceId })
      : await supabase.from("lesson_completions").delete().eq("lesson_id", lessonId).eq("user_id", userId);
    setBusy(false);
    // 23505 = já estava concluída (outra aba); o estado desejado já vale
    if (error && error.code !== "23505") {
      setValue(!next);
      return toast.error("Não foi possível atualizar a aula.");
    }
    if (next) toast.success("Aula concluída");
    router.refresh();
  }

  if (variant === "button") {
    return (
      <Button variant={value ? "soft" : "default"} onClick={toggle} loading={busy} aria-pressed={value}>
        {value ? <><CircleCheck /> Concluída</> : <><Check /> Marcar como concluída</>}
      </Button>
    );
  }
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={value}
      aria-label={`${value ? "Desmarcar" : "Concluir"} aula${title ? ` ${title}` : ""}`}
      onClick={toggle}
      className={cn(
        "inline-flex size-5 shrink-0 items-center justify-center rounded-full border transition-colors",
        value ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40 hover:border-primary",
      )}
    >
      {value && <Check className="size-3" strokeWidth={3} />}
    </button>
  );
}
