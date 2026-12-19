"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

type Table = "courses" | "disciplines" | "units" | "lessons" | "documents" | "materials";

interface Props {
  table: Table;
  id: string;
  /** Nome para exibir na confirmação. */
  name: string;
  consequence?: string;
  redirectTo?: string;
  iconOnly?: boolean;
  label?: string;
}

/** Exclusão lógica (deleted_at) com confirmação. Nada é apagado definitivamente. */
export function DeleteButton({ table, id, name, consequence, redirectTo, iconOnly, label = "Excluir" }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  async function confirm() {
    const { error } = await createClient().from(table).update({ deleted_at: new Date().toISOString() }).eq("id", id);
    if (error) {
      toast.error("Não foi possível excluir. Tente novamente.");
      return;
    }
    toast.success(`“${name}” foi excluído`);
    setOpen(false);
    if (redirectTo) router.push(redirectTo);
    router.refresh();
  }

  return (
    <>
      {iconOnly ? (
        <Button variant="ghost" size="icon" onClick={() => setOpen(true)} aria-label={`${label} ${name}`}><Trash2 /></Button>
      ) : (
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}><Trash2 /> {label}</Button>
      )}
      <ConfirmDialog open={open} onClose={() => setOpen(false)} onConfirm={confirm} title={`Excluir “${name}”?`}>
        {consequence ?? "O item sai da biblioteca, mas fica guardado no histórico e pode ser restaurado."}
      </ConfirmDialog>
    </>
  );
}
