import type { Metadata } from "next";
import { CalendarView, type CalView, type ListMode } from "@/components/calendar/calendar-view";
import { toMemberLite } from "@/lib/data/collab";
import { getOccurrences } from "@/lib/data/calendar";
import { getLibraryTree } from "@/lib/data/library";
import { toLibraryOptions } from "@/lib/data/tasks";
import { getActiveWorkspace, getCurrentUser, getMembers, getProfile } from "@/lib/data/workspace";
import { addDays, monthGrid, startOfDayUtc, todayIn, weekDays } from "@/lib/time";

export const metadata: Metadata = { title: "Calendário" };

type SP = { v?: string; d?: string; l?: string; evento?: string };
const VIEWS: CalView[] = ["month", "week", "day", "list"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f-]{36}$/i;

export default async function CalendarPage({ searchParams }: { searchParams: Promise<SP> }) {
  const [user, profile, active, sp] = await Promise.all([getCurrentUser(), getProfile(), getActiveWorkspace(), searchParams]);
  if (!user || !profile || !active) return null;
  const tz = profile.timezone;
  const today = todayIn(tz);
  const view: CalView = VIEWS.includes(sp.v as CalView) ? (sp.v as CalView) : "month";
  const date = sp.d && DATE.test(sp.d) && !Number.isNaN(Date.parse(sp.d)) ? sp.d : today;
  const listMode: ListMode = sp.l === "past" ? "past" : "next";

  let from: Date, to: Date, includeCancelled = true;
  if (view === "month") { const g = monthGrid(date); from = startOfDayUtc(g[0], tz); to = startOfDayUtc(addDays(g[41], 1), tz); }
  else if (view === "week") { const w = weekDays(date); from = startOfDayUtc(w[0], tz); to = startOfDayUtc(addDays(w[6], 1), tz); }
  else if (view === "day") { from = startOfDayUtc(date, tz); to = startOfDayUtc(addDays(date, 1), tz); }
  else if (listMode === "next") { from = new Date(); to = new Date(Date.now() + 90 * 86400000); includeCancelled = false; }
  else { from = new Date(Date.now() - 90 * 86400000); to = new Date(); }

  const wantedEvent = sp.evento && UUID.test(sp.evento) ? sp.evento : null;
  const [occurrences, members, tree, around] = await Promise.all([
    getOccurrences(active.workspace.id, from, to, includeCancelled),
    getMembers(active.workspace.id),
    getLibraryTree(active.workspace.id, user.id),
    // evento pedido por link (notificação/feed): procura a ocorrência mais próxima para abrir
    wantedEvent ? getOccurrences(active.workspace.id, new Date(Date.now() - 30 * 86400000), new Date(Date.now() + 120 * 86400000), true) : Promise.resolve([]),
  ]);
  const mine = around.filter((o) => o.event_id === wantedEvent);
  const initialOpen = mine.find((o) => new Date(o.occurrence_end) >= new Date()) ?? mine[mine.length - 1] ?? null;
  const shown = view === "list" && listMode === "past" ? occurrences.filter((o) => new Date(o.occurrence_start) < new Date()) : occurrences;

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-3xl font-semibold">Calendário</h1>
        <p className="text-muted-foreground">Chamadas de estudo, revisões e prazos de {active.workspace.name}.</p>
      </header>
      <CalendarView
        workspaceId={active.workspace.id} userId={user.id} timezone={tz} members={toMemberLite(members)} library={toLibraryOptions(tree)}
        view={view} date={date} listMode={listMode} occurrences={shown} initialOpen={initialOpen}
      />
    </div>
  );
}
