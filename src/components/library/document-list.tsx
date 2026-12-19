import Link from "next/link";
import { FileText, NotebookPen } from "lucide-react";
import type { DocumentSummary } from "@/lib/data/library-types";
import { relativeTime } from "@/lib/utils";
import { EmptyState } from "@/components/ui/empty-state";
import { DeleteButton } from "./delete-button";

export function DocumentList({ documents, names }: { documents: DocumentSummary[]; names: Record<string, string> }) {
  if (!documents.length) {
    return (
      <EmptyState icon={NotebookPen} title="Nenhuma anotação ainda">
        Crie uma anotação para registrar o que você aprende. Quem estuda com você também pode editá-la.
      </EmptyState>
    );
  }
  return (
    <ul className="divide-y rounded-lg border bg-card">
      {documents.map((d) => (
        <li key={d.id} className="flex items-center gap-1 pr-1">
          <Link href={`/documentos/${d.id}`} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 hover:bg-muted/50">
            <FileText className="size-4 shrink-0 text-primary" />
            <span className="min-w-0 text-sm">
              <span className="block truncate font-medium">{d.title}</span>
              <span className="block text-muted-foreground">
                {d.updated_by && names[d.updated_by] ? `${names[d.updated_by]} · ` : ""}{relativeTime(d.updated_at)}
              </span>
            </span>
          </Link>
          <DeleteButton table="documents" id={d.id} name={d.title} iconOnly label="Excluir anotação" />
        </li>
      ))}
    </ul>
  );
}
