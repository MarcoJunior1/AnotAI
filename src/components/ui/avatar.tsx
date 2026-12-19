import { cn, initials } from "@/lib/utils";

export function Avatar({
  name, src, className,
}: { name: string; src?: string | null; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface text-xs font-semibold text-primary dark:text-secondary",
        className,
      )}
      aria-label={name}
    >
      {src ? <img src={src} alt="" className="size-full object-cover" /> : initials(name)}
    </span>
  );
}
