import Link from "next/link";
import type { Metadata } from "next";
import { Activity, BookOpen, Compass, Users } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/empty-state";
import { describeActivity } from "@/lib/data/activity-labels";
import { getActiveWorkspace, getMembers, getProfile, getRecentActivity } from "@/lib/data/workspace";
import { relativeTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Início" };

const ROLE_LABEL = { owner: "Proprietário", admin: "Administrador", member: "Membro" } as const;

function greeting(timezone: string) {
  const hour = Number(new Intl.DateTimeFormat("pt-BR", { hour: "numeric", hour12: false, timeZone: timezone }).format(new Date()));
  if (hour < 5) return "Boa madrugada";
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}

export default async function DashboardPage() {
  const [profile, active] = await Promise.all([getProfile(), getActiveWorkspace()]);
  if (!profile || !active) return null;
  const [members, activity] = await Promise.all([
    getMembers(active.workspace.id),
    getRecentActivity(active.workspace.id),
  ]);

  const firstName = profile.display_name.split(" ")[0];
  const resumes = members
    .map((m) => ({ member: m, last: (m.user_id === profile.id ? profile.last_visited : null) }))
    .filter((r) => r.last);
  const nameById = new Map(members.map((m) => [m.user_id, m.profile?.display_name ?? "Alguém"]));

  return (
    <div className="space-y-10">
      <header className="space-y-1">
        <h1 className="text-3xl font-semibold sm:text-4xl">{greeting(profile.timezone)}, {firstName}</h1>
        <p className="text-muted-foreground">{active.workspace.name}</p>
      </header>

      <section aria-labelledby="continuar" className="rounded-lg bg-surface p-6">
        <h2 id="continuar" className="mb-4 flex items-center gap-2 text-lg font-semibold">
          <Compass className="size-5 text-primary dark:text-secondary" /> Continuar de onde parei
        </h2>
        {resumes.length ? (
          <ul className="space-y-2">
            {resumes.map(({ member, last }) => (
              <li key={member.user_id}>
                <Link href={last!.href} className="flex items-center justify-between rounded-md bg-card px-4 py-3 text-sm transition-colors hover:bg-muted">
                  <span className="font-medium">{last!.title}</span>
                  <span className="text-muted-foreground">{relativeTime(last!.at)}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={BookOpen} title="Nada em andamento por aqui" className="border-border bg-card">
            Quando a biblioteca de cursos estiver disponível (próxima etapa), o último curso, aula ou documento que você abrir aparecerá aqui.
          </EmptyState>
        )}
      </section>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section aria-labelledby="atividade">
          <h2 id="atividade" className="mb-4 flex items-center gap-2 text-lg font-semibold">
            <Activity className="size-5 text-primary dark:text-secondary" /> Atividade recente
          </h2>
          {activity.length ? (
            <ol className="divide-y rounded-lg border">
              {activity.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
                  <span>
                    <strong className="font-medium">{a.actor?.display_name ?? "Alguém"}</strong>{" "}
                    {describeActivity(a.action, a.metadata)}
                  </span>
                  <time dateTime={a.created_at} className="shrink-0 text-muted-foreground">{relativeTime(a.created_at)}</time>
                </li>
              ))}
            </ol>
          ) : (
            <EmptyState icon={Activity} title="Sem atividade ainda">
              Criações, edições e convites feitos por quem estuda aqui aparecem neste histórico.
            </EmptyState>
          )}
        </section>

        <section aria-labelledby="membros">
          <h2 id="membros" className="mb-4 flex items-center gap-2 text-lg font-semibold">
            <Users className="size-5 text-primary dark:text-secondary" /> Quem estuda aqui
          </h2>
          <ul className="space-y-3">
            {members.map((m) => (
              <li key={m.user_id} className="flex items-center gap-3">
                <Avatar name={m.profile?.display_name ?? "?"} src={m.profile?.avatar_url} className="size-9" />
                <div className="min-w-0 text-sm">
                  <p className="truncate font-medium">{nameById.get(m.user_id)}{m.user_id === profile.id && " (você)"}</p>
                  <p className="text-muted-foreground">{ROLE_LABEL[m.role]}</p>
                </div>
              </li>
            ))}
          </ul>
          {members.length < 2 && (
            <p className="mt-4 text-sm text-muted-foreground">
              Para estudar em dupla, convide alguém em{" "}
              <Link href="/configuracoes#membros" className="text-primary underline-offset-4 hover:underline">Configurações → Membros</Link>.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
