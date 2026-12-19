import type { Metadata } from "next";
import { Appearance } from "@/components/settings/appearance";
import { MembersPanel } from "@/components/settings/members-panel";
import { NewPasswordForm } from "@/components/auth/new-password-form";
import { ProfileForm } from "@/components/settings/profile-form";
import { getActiveWorkspace, getCurrentUser, getMembers, getPendingInvites, getProfile } from "@/lib/data/workspace";

export const metadata: Metadata = { title: "Configurações" };

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-t`} className="grid scroll-mt-8 gap-6 border-t pt-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div>
        <h2 id={`${id}-t`} className="text-lg font-semibold">{title}</h2>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      <div>{children}</div>
    </section>
  );
}

export default async function SettingsPage() {
  const [user, profile, active] = await Promise.all([getCurrentUser(), getProfile(), getActiveWorkspace()]);
  if (!user || !profile || !active) return null;
  const canManage = active.role === "owner" || active.role === "admin";
  const [members, invites] = await Promise.all([
    getMembers(active.workspace.id),
    canManage ? getPendingInvites(active.workspace.id) : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-10">
      <h1 className="text-3xl font-semibold">Configurações</h1>
      <Section id="perfil" title="Perfil" description="Como você aparece para quem estuda com você.">
        <ProfileForm userId={user.id} displayName={profile.display_name} avatarUrl={profile.avatar_url} dailyGoal={profile.daily_goal_minutes} email={user.email ?? ""} />
      </Section>
      <Section id="aparencia" title="Aparência" description="Escolha o tema da interface.">
        <Appearance userId={user.id} />
      </Section>
      <Section id="membros" title="Membros" description={`Quem participa de “${active.workspace.name}”.`}>
        <MembersPanel workspaceId={active.workspace.id} currentUserId={user.id} canManage={canManage} members={members} invites={invites} />
      </Section>
      <Section id="seguranca" title="Segurança" description="Altere a senha da sua conta.">
        <div className="max-w-sm"><NewPasswordForm heading={false} /></div>
      </Section>
    </div>
  );
}
