"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LogOut, MoreHorizontal, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { Logo } from "@/components/logo";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { useUnreadNotifications } from "@/components/notifications/use-unread";
import { NAV_ITEMS, WIDE_ROUTES } from "./nav";
import { useReminders } from "./use-reminders";

interface Props {
  user: { name: string; avatarUrl: string | null };
  workspaceName: string;
  userId: string;
  workspaceId: string;
  initialUnread: number;
  children: React.ReactNode;
}

export function AppShell({ user, workspaceName, userId, workspaceId, initialUnread, children }: Props) {
  const unread = useUnreadNotifications(userId, workspaceId, initialUnread);
  useReminders(userId);
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => { setMoreOpen(false); }, [pathname]);
  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMoreOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [moreOpen]);

  useEffect(() => {
    try { setCollapsed(localStorage.getItem("anotai:sidebar") === "1"); } catch {}
  }, []);

  function toggle() {
    setCollapsed((c) => {
      try { localStorage.setItem("anotai:sidebar", c ? "0" : "1"); } catch {}
      return !c;
    });
  }

  async function signOut() {
    await createClient().auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  const secondary = NAV_ITEMS.filter((i) => !i.primary);
  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  return (
    <div className="min-h-dvh md:flex">
      {/* Desktop / tablet: navegação lateral recolhível */}
      <aside
        className={cn(
          "sticky top-0 hidden h-dvh shrink-0 flex-col border-r bg-surface/60 transition-[width] duration-200 md:flex",
          collapsed ? "w-[68px]" : "w-60",
        )}
      >
        <div className={cn("flex h-16 items-center", collapsed ? "justify-center" : "justify-between px-4")}>
          {collapsed ? <Logo showWord={false} /> : <Logo />}
          {!collapsed && (
            <Button variant="ghost" size="icon" onClick={toggle} aria-label="Recolher menu"><PanelLeftClose /></Button>
          )}
        </div>
        {collapsed && (
          <Button variant="ghost" size="icon" onClick={toggle} aria-label="Expandir menu" className="mx-auto mb-2">
            <PanelLeftOpen />
          </Button>
        )}

        {!collapsed && (
          <div className="mx-3 mb-3 rounded-md border bg-card px-3 py-2">
            <p className="text-xs text-muted-foreground">Espaço</p>
            <p className="truncate text-sm font-medium">{workspaceName}</p>
          </div>
        )}

        <nav className="flex-1 space-y-1 px-3" aria-label="Principal">
          {NAV_ITEMS.map(({ href, label, icon: Icon, badge }) => (
            <Link
              key={href}
              href={href}
              title={collapsed ? label : undefined}
              aria-current={isActive(href) ? "page" : undefined}
              className={cn(
                "flex h-10 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors",
                collapsed && "justify-center px-0",
                isActive(href) ? "bg-card text-primary shadow-[inset_2px_0_0_hsl(var(--primary))] dark:text-secondary" : "text-muted-foreground hover:bg-card hover:text-foreground",
              )}
            >
              <span className="relative shrink-0">
                <Icon className="size-[18px]" />
                {badge && unread > 0 && collapsed && <Dot />}
              </span>
              {!collapsed && label}
              {!collapsed && badge && unread > 0 && <Count n={unread} />}
            </Link>
          ))}
        </nav>

        <div className={cn("flex items-center gap-2 border-t p-3", collapsed && "flex-col")}>
          <Avatar name={user.name} src={user.avatarUrl} />
          {!collapsed && <span className="min-w-0 flex-1 truncate text-sm font-medium">{user.name}</span>}
          <Button variant="ghost" size="icon" onClick={signOut} aria-label="Sair"><LogOut /></Button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile: barra superior */}
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b bg-background/90 px-4 backdrop-blur md:hidden">
          <Logo />
          <Button variant="ghost" size="icon" onClick={signOut} aria-label="Sair"><LogOut /></Button>
        </header>

        <main className={cn("mx-auto w-full flex-1 px-4 py-6 pb-24 sm:px-8 md:py-10 md:pb-10", WIDE_ROUTES.some((r) => pathname.startsWith(r)) ? "max-w-7xl" : "max-w-5xl")}>{children}</main>

        {/* Mobile: navegação inferior (principais + "Mais") */}
        {moreOpen && <button type="button" aria-label="Fechar menu" className="fixed inset-0 z-20 bg-foreground/20 md:hidden" onClick={() => setMoreOpen(false)} />}
        {moreOpen && (
          <div id="more-menu" role="menu" aria-label="Mais opções" className="pb-safe fixed inset-x-3 bottom-[4.25rem] z-30 rounded-lg border bg-card p-2 shadow-lg md:hidden">
            {secondary.map(({ href, label, icon: Icon, badge }) => (
              <Link key={href} href={href} role="menuitem" aria-current={isActive(href) ? "page" : undefined}
                className={cn("flex h-11 items-center gap-3 rounded-md px-3 text-sm font-medium", isActive(href) ? "bg-surface text-primary dark:text-secondary" : "hover:bg-muted")}>
                <Icon className="size-[18px]" />{label}
                {badge && unread > 0 && <Count n={unread} />}
              </Link>
            ))}
          </div>
        )}
        <nav aria-label="Principal" className="pb-safe fixed inset-x-0 bottom-0 z-30 flex border-t bg-background/95 backdrop-blur md:hidden">
          {NAV_ITEMS.filter((i) => i.primary).map(({ href, label, shortLabel, icon: Icon }) => (
            <Link
              key={href} href={href} aria-current={isActive(href) ? "page" : undefined} aria-label={label}
              className={cn("flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-medium", isActive(href) ? "text-primary dark:text-secondary" : "text-muted-foreground")}
            >
              <Icon className="size-5" />
              {shortLabel ?? label}
            </Link>
          ))}
          <button
            type="button" aria-expanded={moreOpen} aria-controls="more-menu" aria-label={unread > 0 ? `Mais, ${unread} notificações não lidas` : "Mais"}
            onClick={() => setMoreOpen((o) => !o)}
            className={cn("flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-medium", secondary.some((i) => isActive(i.href)) || moreOpen ? "text-primary dark:text-secondary" : "text-muted-foreground")}
          >
            <span className="relative"><MoreHorizontal className="size-5" />{unread > 0 && <Dot />}</span>
            Mais
          </button>
        </nav>
      </div>
    </div>
  );
}

function Dot() {
  return <span aria-hidden className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-primary ring-2 ring-background" />;
}

function Count({ n }: { n: number }) {
  return (
    <span className="ml-auto rounded-full bg-primary px-1.5 text-[11px] font-semibold leading-5 text-primary-foreground" aria-label={`${n} não lidas`}>
      {n > 99 ? "99+" : n}
    </span>
  );
}
