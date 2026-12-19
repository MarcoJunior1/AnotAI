import { cn } from "@/lib/utils";

export function EmptyState({
  icon: Icon, title, children, className,
}: { icon: React.ComponentType<{ className?: string }>; title: string; children?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-start gap-2 rounded-lg border border-dashed p-5", className)}>
      <Icon className="size-5 text-primary dark:text-secondary" />
      <p className="font-medium">{title}</p>
      {children && <p className="max-w-prose text-sm text-muted-foreground">{children}</p>}
    </div>
  );
}
