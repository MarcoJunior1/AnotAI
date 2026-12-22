import { Activity, Bell, Sparkles, CalendarDays, Home, Library, ListChecks, Settings, Timer, type LucideIcon } from "lucide-react";

export interface NavItem {
  href: string; label: string; shortLabel?: string; icon: LucideIcon; badge?: "notifications";
  /** Aparece direto na barra inferior do celular; os demais ficam no menu "Mais". */
  primary?: boolean;
}

/** Novos módulos entram aqui conforme as etapas forem concluídas. */
export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Início", icon: Home, primary: true },
  { href: "/biblioteca", label: "Biblioteca", icon: Library, primary: true },
  { href: "/tarefas", label: "Tarefas", icon: ListChecks, primary: true },
  { href: "/calendario", label: "Calendário", shortLabel: "Agenda", icon: CalendarDays, primary: true },
  { href: "/organizador", label: "Organizador IA", shortLabel: "IA", icon: Sparkles },
  { href: "/foco", label: "Modo concentração", shortLabel: "Foco", icon: Timer },
  { href: "/atividade", label: "Atividade", shortLabel: "Atividade", icon: Activity },
  { href: "/notificacoes", label: "Notificações", shortLabel: "Avisos", icon: Bell, badge: "notifications" },
  { href: "/configuracoes", label: "Configurações", shortLabel: "Config.", icon: Settings },
];

/** Telas de trabalho que precisam de mais largura (quadro e grade do calendário). */
export const WIDE_ROUTES = ["/tarefas", "/calendario"];
