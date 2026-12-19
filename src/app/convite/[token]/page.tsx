import type { Metadata } from "next";
import { z } from "zod";
import { redirect } from "next/navigation";
import { AcceptInvite } from "@/components/settings/accept-invite";
import { Logo } from "@/components/logo";
import { getCurrentUser } from "@/lib/data/workspace";

export const metadata: Metadata = { title: "Convite" };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!z.string().uuid().safeParse(token).success) redirect("/");
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/convite/${token}`)}`);

  return (
    <div className="flex min-h-dvh items-center justify-center px-6">
      <div className="w-full max-w-sm space-y-6">
        <Logo />
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold">Você foi convidado</h1>
          <p className="text-sm text-muted-foreground">
            Entrando como <strong className="text-foreground">{user.email}</strong>. Aceite para participar do espaço de estudos compartilhado.
          </p>
        </div>
        <AcceptInvite token={token} />
      </div>
    </div>
  );
}
