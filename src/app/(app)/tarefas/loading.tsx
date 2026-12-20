import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Carregando">
      <div className="space-y-2"><Skeleton className="h-9 w-40" /><Skeleton className="h-4 w-80" /></div>
      <Skeleton className="h-9 w-72" />
      <div className="flex gap-3 overflow-hidden">
        {[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-72 w-[17.5rem] shrink-0 rounded-lg lg:w-auto lg:flex-1" />)}
      </div>
    </div>
  );
}
