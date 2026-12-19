import { Home, Library, Settings, type LucideIcon } from "lucide-react";

export interface NavItem { href: string; label: string; icon: LucideIcon }

/** Novos módulos entram aqui conforme as etapas forem concluídas. */
export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Início", icon: Home },
  { href: "/biblioteca", label: "Biblioteca", icon: Library },
  { href: "/configuracoes", label: "Configurações", icon: Settings },
];
