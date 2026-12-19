"use client";

import Link from "next/link";
import { useState } from "react";
import { MailCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { resetRequestSchema, firstError } from "@/lib/validations/auth";
import { authErrorMessage } from "@/lib/auth-errors";
import { siteUrl } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { FormError } from "./form-error";

export function ResetRequestForm() {
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const parsed = resetRequestSchema.safeParse(Object.fromEntries(new FormData(e.currentTarget)));
    if (!parsed.success) return setError(firstError(parsed.error));
    setLoading(true);
    const { error } = await createClient().auth.resetPasswordForEmail(parsed.data.email, {
      redirectTo: `${siteUrl()}/auth/callback?next=/redefinir-senha`,
    });
    setLoading(false);
    if (error) return setError(authErrorMessage(error.message));
    setSent(true);
  }

  if (sent) {
    return (
      <div className="space-y-3">
        <MailCheck className="size-6 text-primary" />
        <h1 className="text-2xl font-semibold">Verifique seu e-mail</h1>
        <p className="text-sm text-muted-foreground">
          Se existir uma conta com esse endereço, enviamos um link para redefinir a senha.
        </p>
        <Button asChild variant="outline"><Link href="/login">Voltar ao login</Link></Button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Recuperar senha</h1>
        <p className="text-sm text-muted-foreground">Enviaremos um link para criar uma nova senha.</p>
      </div>
      <FormError message={error} />
      <Field label="E-mail" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </Field>
      <Button type="submit" className="w-full" loading={loading}>Enviar link</Button>
      <p className="text-center text-sm">
        <Link href="/login" className="text-primary hover:underline">Voltar ao login</Link>
      </p>
    </form>
  );
}
