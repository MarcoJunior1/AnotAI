import Link from "next/link";
import { CalendarDays, ExternalLink, ListChecks, Video } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { DueBadge, PriorityFlag } from "@/components/tasks/task-ui";
import { diffDays, formatCivil, formatTime, localDate, todayIn } from "@/lib/time";
import type { Occurrence, Task } from "@/lib/data/productivity-types";

interface Member { id: string; name: string; avatarUrl: string | null }

function dayLabel(date: string, today: string) {
  const d = diffDays(date, today);
  if (d === 0) return "Hoje";
  if (d === 1) return "Amanhã";
  return formatCivil(date, { weekday: "short", day: "numeric", month: "short" }).replace(".", "");
}

/** Dashboard: próximas chamadas de estudo e tarefas pendentes da pessoa (dados reais do espaço). */
export function AgendaAndTasks({ calls, tasks, overdue, openCount, members, timezone }: {
  calls: Occurrence[]; tasks: Task[]; overdue: number; openCount: number; members: Member[]; timezone: string;
}) {
  const today = todayIn(timezone);
  const byId = new Map(members.map((m) => [m.id, m]));
  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <section aria-labelledby="chamadas">
        <h2 id="chamadas" className="mb-4 flex items-center gap-2 text-lg font-semibold">
          <Video className="size-5 text-primary dark:text-secondary" /> Próximas chamadas de estudo
        </h2>
        {calls.length ? (
          <ul className="divide-y rounded-lg border">
            {calls.map((o) => {
              const date = localDate(o.occurrence_start, timezone);
              const people = o.participant_ids.map((id) => byId.get(id)).filter((m): m is Member => Boolean(m));
              return (
                <li key={o.event_id + o.original_date} className="flex items-center gap-3 px-4 py-3 text-sm">
                  <Link href={`/calendario?evento=${o.event_id}`} className="flex min-w-0 flex-1 items-center gap-3 hover:underline">
                    <span className="w-20 shrink-0 text-xs capitalize text-muted-foreground">
                      <span className="block font-medium text-foreground">{dayLabel(date, today)}</span>
                      {formatTime(o.occurrence_start, timezone)}
                    </span>
                    <span className="truncate font-medium">{o.title}</span>
                  </Link>
                  <span className="hidden -space-x-1.5 sm:flex">
                    {people.slice(0, 3).map((m) => <Avatar key={m.id} name={m.name} src={m.avatarUrl} className="size-6 text-[10px] ring-2 ring-background" />)}
                  </span>
                  {o.meeting_url && (
                    <a href={o.meeting_url} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline dark:text-secondary">
                      Entrar <ExternalLink className="size-3" aria-hidden />
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            Nenhuma chamada marcada nos próximos 30 dias.{" "}
            <Link href="/calendario" className="text-primary underline-offset-4 hover:underline dark:text-secondary">Agendar uma chamada</Link>.
          </p>
        )}
        <Link href="/calendario?v=list" className="mt-3 inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline dark:text-secondary">
          <CalendarDays className="size-4" aria-hidden /> Abrir calendário
        </Link>
      </section>

      <section aria-labelledby="pendentes">
        <h2 id="pendentes" className="mb-4 flex items-center gap-2 text-lg font-semibold">
          <ListChecks className="size-5 text-primary dark:text-secondary" /> Tarefas pendentes
          {openCount > 0 && <span className="rounded-full bg-muted px-2 text-xs font-medium text-muted-foreground">{openCount}</span>}
          {overdue > 0 && <span className="rounded-full bg-destructive/10 px-2 text-xs font-medium text-destructive">{overdue} {overdue === 1 ? "atrasada" : "atrasadas"}</span>}
        </h2>
        {tasks.length ? (
          <ul className="divide-y rounded-lg border">
            {tasks.map((t) => (
              <li key={t.id}>
                <Link href={`/tarefas?tarefa=${t.id}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-muted/50">
                  <span className="min-w-0 truncate font-medium">{t.title}</span>
                  <span className="flex shrink-0 items-center gap-3"><PriorityFlag priority={t.priority} /><DueBadge due={t.due_date} today={today} completed={false} /></span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            Nenhuma tarefa atribuída a você.{" "}
            <Link href="/tarefas" className="text-primary underline-offset-4 hover:underline dark:text-secondary">Ver o quadro</Link>.
          </p>
        )}
        {openCount > tasks.length && (
          <Link href="/tarefas" className="mt-3 inline-block text-sm text-primary underline-offset-4 hover:underline dark:text-secondary">Ver todas as {openCount} tarefas</Link>
        )}
      </section>
    </div>
  );
}
