"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";

interface Props { workspaceId: string; scope: { lessonId: string } | { disciplineId: string } }

export function NewDocumentButton({ workspaceId, scope }: Props) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function create() {
    setLoading(true);
    const { data, error } = await createClient().from("documents")
      .insert({
        workspace_id: workspaceId,
        ...("lessonId" in scope ? { lesson_id: scope.lessonId } : { discipline_id: scope.disciplineId }),
      })
      .select("id").single();
    if (error || !data) { setLoading(false); return toast.error("Não foi possível criar a anotação."); }
    router.push(`/documentos/${data.id}`);
  }

  return <Button variant="outline" size="sm" onClick={create} loading={loading}><Plus /> Nova anotação</Button>;
}
