"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Copy, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { inviteSchema, firstError } from "@/lib/validations/auth";
import { relativeTime, siteUrl } from "@/lib/utils";
import type { Member, PendingInvite, WorkspaceRole } from "@/lib/data/types";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { FormError } from "@/components/auth/form-error";

const ROLE_LABEL: Record<WorkspaceRole, string> = { owner: "Proprietário", admin: "Administrador", member: "Membro" };

interface Props {
  workspaceId: string;
  currentUserId: string;
  canManage: boolean;
  members: Member[];
  invites: PendingInvite[];
}

export function MembersPanel({ workspaceId, currentUserId, canManage, members, invites }: Props) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function copyLink(token: string) {
    const link = `${siteUrl()}/convite/${token}`;
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Link do convite copiado");
    } catch {
      toast.message("Copie o link manualmente", { description: link });
    }
  }

  async function onInvite(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const form = e.currentTarget;
    const parsed = inviteSchema.safeParse(Object.fromEntries(new FormData(form)));
    if (!parsed.success) return setError(firstError(parsed.error));
    setLoading(true);
    const supabase = createClient();
    const { data, error } = await supabase
      .from("invitations")
      .insert({ workspace_id: workspaceId, email: parsed.data.email, role: parsed.data.role, invited_by: currentUserId })
      .select("token")
      .single();
    if (error || !data) {
      setLoading(false);
      return setError(
        error?.code === "23505" ? "Já existe um convite pendente para este e-mail." : "Não foi possível criar o convite.",
      );
    }
    await supabase.rpc("log_activity", {
      p_workspace: workspaceId, p_action: "member.invited", p_entity_type: "invitation",
      p_metadata: { email: parsed.data.email },
    });
    setLoading(false);
    form.reset();
    await copyLink(data.token);
    router.refresh();
  }

  async function revoke(id: string) {
    const { error } = await createClient().from("invitations").delete().eq("id", id);
    if (error) return toast.error("Não foi possível cancelar o convite.");
    toast.success("Convite cancelado");
    router.refresh();
  }

  return (
    <div className="space-y-8">
      <ul className="divide-y rounded-lg border">
        {members.map((m) => (
          <li key={m.user_id} className="flex items-center gap-3 px-4 py-3">
            <Avatar name={m.profile?.display_name ?? "?"} src={m.profile?.avatar_url} className="size-9" />
            <div className="min-w-0 flex-1 text-sm">
              <p className="truncate font-medium">{m.profile?.display_name ?? "Membro"}{m.user_id === currentUserId && " (você)"}</p>
              <p className="text-muted-foreground">Desde {new Date(m.joined_at).toLocaleDateString("pt-BR")}</p>
            </div>
            <span className="rounded-full bg-surface px-2.5 py-1 text-xs font-medium">{ROLE_LABEL[m.role]}</span>
          </li>
        ))}
      </ul>

      {canManage ? (
        <div className="space-y-4">
          <h3 className="font-display text-base font-semibold">Convidar alguém</h3>
          <form onSubmit={onInvite} className="space-y-4" noValidate>
            <FormError message={error} />
            <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
              <Field label="E-mail da pessoa" htmlFor="invite-email">
                <Input id="invite-email" name="email" type="email" required />
              </Field>
              <Field label="Função" htmlFor="invite-role">
                <select id="invite-role" name="role" defaultValue="member" className="h-10 w-full rounded-md border bg-card px-3 text-sm">
                  <option value="member">Membro</option>
                  <option value="admin">Administrador</option>
                </select>
              </Field>
            </div>
            <Button type="submit" loading={loading}>Criar convite</Button>
            <p className="text-xs text-muted-foreground">
              O envio de e-mail não é automático: o link é copiado para você mandar. Ele só funciona para quem entrar com o e-mail convidado e expira em 7 dias.
            </p>
          </form>

          {invites.length > 0 && (
            <ul className="divide-y rounded-lg border">
              {invites.map((i) => (
                <li key={i.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{i.email}</p>
                    <p className="text-muted-foreground">{ROLE_LABEL[i.role]} · expira {relativeTime(i.expires_at)}</p>
                  </div>
                  <Button variant="ghost" size="icon" onClick={() => copyLink(i.token)} aria-label={`Copiar link do convite de ${i.email}`}><Copy /></Button>
                  <Button variant="ghost" size="icon" onClick={() => revoke(i.id)} aria-label={`Cancelar convite de ${i.email}`}><Trash2 /></Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Somente proprietários e administradores podem convidar pessoas.</p>
      )}
    </div>
  );
}
