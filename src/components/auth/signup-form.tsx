"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { MailCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { signupSchema, firstError } from "@/lib/validations/auth";
import { authErrorMessage } from "@/lib/auth-errors";
import { siteUrl } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { FormError } from "./form-error";

export function SignupForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const parsed = signupSchema.safeParse(Object.fromEntries(new FormData(e.currentTarget)));
    if (!parsed.success) return setError(firstError(parsed.error));
    setLoading(true);
    const { data, error } = await createClient().auth.signUp({
      email: parsed.data.email,
      password: parsed.data.password,
      options: {
        data: { display_name: parsed.data.displayName },
        emailRedirectTo: `${siteUrl()}/auth/callback`,
      },
    });
    setLoading(false);
    if (error) return setError(authErrorMessage(error.message));
    if (data.session) {
      router.replace("/");
      router.refresh();
    } else {
      setSentTo(parsed.data.email);
    }
  }

  if (sentTo) {
    return (
      <div className="space-y-3">
        <MailCheck className="size-6 text-primary" />
        <h1 className="text-2xl font-semibold">Confirme seu e-mail</h1>
        <p className="text-sm text-muted-foreground">
          Enviamos um link de confirmação para <strong className="text-foreground">{sentTo}</strong>.
          Depois de confirmar, volte e entre na sua conta.
        </p>
        <Button asChild variant="outline"><Link href="/login">Ir para o login</Link></Button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Criar conta</h1>
        <p className="text-sm text-muted-foreground">Leva menos de um minuto.</p>
      </div>
      <FormError message={error} />
      <Field label="Nome" htmlFor="displayName">
        <Input id="displayName" name="displayName" autoComplete="name" required />
      </Field>
      <Field label="E-mail" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </Field>
      <Field label="Senha" htmlFor="password" hint="Mínimo de 8 caracteres.">
        <Input id="password" name="password" type="password" autoComplete="new-password" required />
      </Field>
      <Button type="submit" className="w-full" loading={loading}>Criar conta</Button>
      <p className="text-center text-sm text-muted-foreground">
        Já tem conta? <Link href="/login" className="text-primary hover:underline">Entrar</Link>
      </p>
    </form>
  );
}
