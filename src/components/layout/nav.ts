import { Activity, Bell, Home, Library, Settings, type LucideIcon } from "lucide-react";

export interface NavItem { href: string; label: string; shortLabel?: string; icon: LucideIcon; badge?: "notifications" }

/** Novos módulos entram aqui conforme as etapas forem concluídas. */
export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Início", icon: Home },
  { href: "/biblioteca", label: "Biblioteca", icon: Library },
  { href: "/atividade", label: "Atividade", shortLabel: "Atividade", icon: Activity },
  { href: "/notificacoes", label: "Notificações", shortLabel: "Avisos", icon: Bell, badge: "notifications" },
  { href: "/configuracoes", label: "Configurações", shortLabel: "Config.", icon: Settings },
];
