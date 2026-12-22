import Link from "next/link";
import type { Metadata } from "next";
import { Activity, BookOpen, Compass, GraduationCap, NotebookPen, Sparkles, Users } from "lucide-react";
import { AgendaAndTasks } from "@/components/dashboard/agenda-and-tasks";
import { LiveActivity } from "@/components/activity/live-activity";
import { Avatar } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/empty-state";
import { ProgressBar } from "@/components/ui/progress-bar";
import { getFlashcardsDue } from "@/lib/data/ai";
import { getUpcoming } from "@/lib/data/calendar";
import { getMyOpenTasks, getOpenTaskCounts } from "@/lib/data/tasks";
import { todayIn } from "@/lib/time";
import { courseProgress, getLibraryTree, getRecentDocuments } from "@/lib/data/library";
import { getActiveWorkspace, getCurrentUser, getMembers, getProfile, getRecentActivity } from "@/lib/data/workspace";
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
  const [user, profile, active] = await Promise.all([getCurrentUser(), getProfile(), getActiveWorkspace()]);
  if (!user || !profile || !active) return null;
  const ws = active.workspace.id;
  const [members, activity, tree, recentDocs, calls, myTasks, counts, due] = await Promise.all([
    getMembers(active.workspace.id),
    getRecentActivity(active.workspace.id),
    getLibraryTree(active.workspace.id, user.id),
    getRecentDocuments(active.workspace.id, 5),
    getUpcoming(ws, { days: 30, limit: 4, types: ["study_call"], participantId: user.id }),
    getMyOpenTasks(ws, user.id, 5),
    getOpenTaskCounts(ws, user.id, todayIn(profile.timezone)),
    getFlashcardsDue(ws),
  ]);
  const inProgress = tree.courses.filter((c) => c.status === "in_progress");

  const firstName = profile.display_name.split(" ")[0];
  // Cada pessoa vê onde ela parou e onde quem estuda com ela parou
  const resumes = members
    .map((m) => ({ member: m, last: m.profile?.last_visited ?? null }))
    .filter((r) => r.last)
    .sort((a, b) => (a.member.user_id === profile.id ? -1 : b.member.user_id === profile.id ? 1 : 0));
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
                <Link href={last!.href} className="flex items-center justify-between gap-4 rounded-md bg-card px-4 py-3 text-sm transition-colors hover:bg-muted">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{last!.title}</span>
                    <span className="block text-muted-foreground">
                      {member.user_id === profile.id ? "Você" : nameById.get(member.user_id)}
                    </span>
                  </span>
                  <span className="shrink-0 text-muted-foreground">{relativeTime(last!.at)}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={BookOpen} title="Nada em andamento por aqui" className="border-border bg-card">
            O último curso, disciplina, aula ou anotação que você abrir aparecerá aqui. Comece criando um curso na{" "}
            <Link href="/biblioteca" className="text-primary underline-offset-4 hover:underline">Biblioteca</Link>.
          </EmptyState>
        )}
      </section>

      <AgendaAndTasks
        calls={calls} tasks={myTasks} overdue={counts.overdue} openCount={counts.open} timezone={profile.timezone}
        members={members.map((m) => ({ id: m.user_id, name: m.profile?.display_name ?? "Alguém", avatarUrl: m.profile?.avatar_url ?? null }))}
      />

      <section aria-labelledby="ia" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="ia" className="flex items-center gap-2 text-lg font-semibold">
            <Sparkles className="size-5 text-primary dark:text-secondary" /> Estudar com IA
          </h2>
          <Link href="/organizador" className="text-sm text-primary underline-offset-4 hover:underline dark:text-secondary">Organizador IA</Link>
        </div>
        {tree.disciplines.length ? (
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {tree.disciplines.slice(0, 4).map((d) => (
              <li key={d.id}>
                <Link href={`/biblioteca/disciplinas/${d.id}/tutor`} className="block rounded-lg border p-3 transition-colors hover:border-primary/50">
                  <span className="block truncate text-sm font-medium">Tutor de {d.title}</span>
                  <span className="block text-xs text-muted-foreground">{due.byDiscipline[d.id] ? `${due.byDiscipline[d.id]} ${due.byDiscipline[d.id] === 1 ? "cartão" : "cartões"} para revisar` : "Perguntar ao material"}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Crie uma disciplina na Biblioteca para ter um tutor de IA dedicado a ela.</p>
        )}
      </section>

      {(inProgress.length > 0 || recentDocs.length > 0) && (
        <div className="grid gap-8 lg:grid-cols-2">
          <section aria-labelledby="andamento">
            <h2 id="andamento" className="mb-4 flex items-center gap-2 text-lg font-semibold">
              <GraduationCap className="size-5 text-primary dark:text-secondary" /> Cursos em andamento
            </h2>
            {inProgress.length ? (
              <ul className="space-y-3">
                {inProgress.map((c) => (
                  <li key={c.id}>
                    <Link href={`/biblioteca/cursos/${c.id}`} className="block space-y-2 rounded-lg border p-4 transition-colors hover:border-primary/50">
                      <p className="font-medium">{c.title}</p>
                      <ProgressBar progress={courseProgress(tree, c.id)} />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Nenhum curso com status “Em andamento”.</p>
            )}
          </section>

          <section aria-labelledby="recentes">
            <h2 id="recentes" className="mb-4 flex items-center gap-2 text-lg font-semibold">
              <NotebookPen className="size-5 text-primary dark:text-secondary" /> Anotações recentes
            </h2>
            {recentDocs.length ? (
              <ul className="divide-y rounded-lg border">
                {recentDocs.map((d) => (
                  <li key={d.id}>
                    <Link href={`/documentos/${d.id}`} className="flex items-center justify-between gap-4 px-4 py-3 text-sm hover:bg-muted/50">
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{d.title}</span>
                        {d.lesson_title && <span className="block truncate text-muted-foreground">{d.lesson_title}</span>}
                      </span>
                      <time dateTime={d.updated_at} className="shrink-0 text-muted-foreground">{relativeTime(d.updated_at)}</time>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">As anotações que vocês criarem aparecem aqui.</p>
            )}
          </section>
        </div>
      )}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section aria-labelledby="atividade">
          <h2 id="atividade" className="mb-4 flex items-center gap-2 text-lg font-semibold">
            <Activity className="size-5 text-primary dark:text-secondary" /> Atividade recente
          </h2>
          <LiveActivity
            workspaceId={active.workspace.id} initial={activity}
            members={members.map((m) => ({ id: m.user_id, name: m.profile?.display_name ?? "Alguém" }))}
          />
          <Link href="/atividade" className="mt-3 inline-block text-sm text-primary underline-offset-4 hover:underline dark:text-secondary">
            Ver toda a atividade
          </Link>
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
