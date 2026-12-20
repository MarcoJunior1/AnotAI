import { AlertTriangle, CheckCircle2, Loader2, WifiOff } from "lucide-react";
import type { ProviderStatus, SaveStatus } from "@/lib/collab/supabase-provider";
import { Avatar } from "@/components/ui/avatar";
import type { PresenceUser } from "./use-provider-state";

export function PresenceStack({ users }: { users: PresenceUser[] }) {
  if (!users.length) return null;
  const names = users.map((u) => u.name).join(", ");
  return (
    <div className="flex items-center gap-2" role="status" aria-live="polite">
      <div className="flex -space-x-2">
        {users.slice(0, 4).map((u) => (
          <span key={u.id} title={`${u.name} está neste documento`} className="rounded-full ring-2 ring-background">
            <Avatar name={u.name} className="size-7 border-2 text-[10px]" />
            <span className="sr-only">{u.name}</span>
          </span>
        ))}
      </div>
      <span className="hidden text-xs text-muted-foreground sm:inline">
        {users.length === 1 ? `${names} está aqui` : `${users.length} pessoas aqui`}
      </span>
    </div>
  );
}

export function SaveBadge({ status, save, synced }: { status: ProviderStatus; save: SaveStatus; synced: boolean }) {
  let icon = <CheckCircle2 className="size-3.5" />;
  let text = status === "live" ? "Salvo · ao vivo" : "Salvo";
  let cls = "text-muted-foreground";
  if (!synced) { icon = <Loader2 className="size-3.5 animate-spin" />; text = "Conectando…"; }
  else if (save === "error") { icon = <AlertTriangle className="size-3.5" />; text = "Falha ao salvar. Tentando de novo…"; cls = "text-destructive"; }
  else if (save === "pending") { icon = <Loader2 className="size-3.5 animate-spin" />; text = "Salvando…"; }
  else if (status === "offline") { icon = <WifiOff className="size-3.5" />; text = "Sem tempo real · alterações são salvas"; }
  return (
    <span role="status" aria-live="polite" className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs ${cls}`}>
      {icon}{text}
    </span>
  );
}
