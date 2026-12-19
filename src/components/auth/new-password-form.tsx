"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { newPasswordSchema, firstError } from "@/lib/validations/auth";
import { authErrorMessage } from "@/lib/auth-errors";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { FormError } from "./form-error";

export function NewPasswordForm({ heading = true }: { heading?: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const form = e.currentTarget;
    const parsed = newPasswordSchema.safeParse(Object.fromEntries(new FormData(form)));
    if (!parsed.success) return setError(firstError(parsed.error));
    setLoading(true);
    const { error } = await createClient().auth.updateUser({ password: parsed.data.password });
    setLoading(false);
    if (error) return setError(authErrorMessage(error.message));
    toast.success("Senha atualizada");
    form.reset();
    if (heading) {
      router.replace("/");
      router.refresh();
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      {heading && (
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold">Nova senha</h1>
          <p className="text-sm text-muted-foreground">Escolha uma senha com ao menos 8 caracteres.</p>
        </div>
      )}
      <FormError message={error} />
      <Field label="Nova senha" htmlFor="password">
        <Input id="password" name="password" type="password" autoComplete="new-password" required />
      </Field>
      <Field label="Confirmar senha" htmlFor="confirm">
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required />
      </Field>
      <Button type="submit" className={heading ? "w-full" : ""} loading={loading}>Salvar nova senha</Button>
    </form>
  );
}
