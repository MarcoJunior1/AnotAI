"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/auth/form-error";

export function AcceptInvite({ token }: { token: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function accept() {
    setError(null);
    setLoading(true);
    const { error } = await createClient().rpc("accept_invitation", { p_token: token });
    if (error) {
      setLoading(false);
      return setError(error.message.includes("outro e-mail")
        ? "Este convite foi enviado para outro e-mail. Entre com a conta convidada."
        : "Convite inválido ou expirado. Peça um novo link.");
    }
    router.replace("/");
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <FormError message={error} />
      <Button onClick={accept} loading={loading} className="w-full">Aceitar convite</Button>
    </div>
  );
}
