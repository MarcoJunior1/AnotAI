import Link from "next/link";
import { ChevronRight } from "lucide-react";

export function Breadcrumbs({ items }: { items: { label: string; href?: string }[] }) {
  return (
    <nav aria-label="Você está em" className="mb-4 flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
      {items.map((item, i) => (
        <span key={`${item.label}-${i}`} className="flex min-w-0 items-center gap-1">
          {i > 0 && <ChevronRight className="size-3.5 shrink-0" aria-hidden />}
          {item.href ? (
            <Link href={item.href} className="max-w-[16ch] truncate hover:text-foreground sm:max-w-[28ch]">{item.label}</Link>
          ) : (
            <span aria-current="page" className="max-w-[20ch] truncate text-foreground sm:max-w-[36ch]">{item.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}
