import { cn } from "@/lib/utils";

export function Logo({ className, showWord = true }: { className?: string; showWord?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden>
        <rect width="28" height="28" rx="8" fill="hsl(var(--primary))" />
        {/* linha de anotação + ponto de conexão */}
        <path d="M8 19.5 13.2 8.5a.9.9 0 0 1 1.6 0L20 19.5" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="14" cy="17.2" r="1.7" fill="#F4F0FA" />
      </svg>
      {showWord && <span className="font-display text-lg font-semibold tracking-tight">AnotAI</span>}
    </span>
  );
}
