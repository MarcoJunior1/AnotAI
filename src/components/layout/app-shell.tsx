"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LogOut, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { Logo } from "@/components/logo";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { useUnreadNotifications } from "@/components/notifications/use-unread";
import { NAV_ITEMS } from "./nav";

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
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);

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

        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 pb-24 sm:px-8 md:py-10 md:pb-10">{children}</main>

        {/* Mobile: navegação inferior */}
        <nav
          aria-label="Principal"
          className="pb-safe fixed inset-x-0 bottom-0 z-20 flex border-t bg-background/95 backdrop-blur md:hidden"
        >
          {NAV_ITEMS.map(({ href, label, shortLabel, icon: Icon, badge }) => (
            <Link
              key={href}
              href={href}
              aria-current={isActive(href) ? "page" : undefined}
              aria-label={badge && unread > 0 ? `${label}, ${unread} não lidas` : label}
              className={cn(
                "flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-medium",
                isActive(href) ? "text-primary dark:text-secondary" : "text-muted-foreground",
              )}
            >
              <span className="relative">
                <Icon className="size-5" />
                {badge && unread > 0 && <Dot />}
              </span>
              {shortLabel ?? label}
            </Link>
          ))}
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
