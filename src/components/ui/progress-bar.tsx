import { cn } from "@/lib/utils";
import type { Progress } from "@/lib/data/library-types";

export function ProgressBar({ progress, className, showLabel = true }: { progress: Progress; className?: string; showLabel?: boolean }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress.percent}
        aria-label="Seu progresso"
        className="h-1.5 overflow-hidden rounded-full bg-muted"
      >
        <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${progress.percent}%` }} />
      </div>
      {showLabel && (
        <p className="text-xs text-muted-foreground">
          {progress.total === 0 ? "Nenhuma aula ainda" : `${progress.done} de ${progress.total} aulas · ${progress.percent}%`}
        </p>
      )}
    </div>
  );
}
