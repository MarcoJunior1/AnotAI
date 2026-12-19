"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { workspaceSchema, firstError } from "@/lib/validations/auth";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { FormError } from "@/components/auth/form-error";
import { Logo } from "@/components/logo";

export function CreateWorkspace({ defaultName }: { defaultName: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const parsed = workspaceSchema.safeParse(Object.fromEntries(new FormData(e.currentTarget)));
    if (!parsed.success) return setError(firstError(parsed.error));
    setLoading(true);
    const { error } = await createClient().rpc("create_workspace", { p_name: parsed.data.name });
    if (error) {
      setLoading(false);
      return setError("Não foi possível criar o espaço. Tente novamente.");
    }
    router.refresh();
  }

  return (
    <div className="flex min-h-dvh items-center justify-center px-6">
      <form onSubmit={onSubmit} className="w-full max-w-sm space-y-5" noValidate>
        <Logo />
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold">Crie seu espaço de estudos</h1>
          <p className="text-sm text-muted-foreground">
            É onde ficam cursos, anotações e tarefas compartilhados. Você poderá convidar outras pessoas depois.
          </p>
        </div>
        <FormError message={error} />
        <Field label="Nome do espaço" htmlFor="name">
          <Input id="name" name="name" defaultValue={defaultName} required />
        </Field>
        <Button type="submit" className="w-full" loading={loading}>Criar espaço</Button>
      </form>
    </div>
  );
}
