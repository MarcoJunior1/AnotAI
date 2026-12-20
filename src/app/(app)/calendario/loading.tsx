import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Carregando">
      <div className="space-y-2"><Skeleton className="h-9 w-48" /><Skeleton className="h-4 w-80" /></div>
      <div className="flex justify-between"><Skeleton className="h-9 w-56" /><Skeleton className="h-9 w-64" /></div>
      <Skeleton className="h-[34rem] rounded-lg" />
    </div>
  );
}
