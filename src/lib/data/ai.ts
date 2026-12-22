import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

/** Cartões que a pessoa deve revisar agora (nunca vistos ou com revisão vencida), por disciplina. */
export const getFlashcardsDue = cache(async (workspaceId: string): Promise<{ total: number; byDiscipline: Record<string, number> }> => {
  const supabase = await createClient();
  const [{ data: cards }, { data: reviews }] = await Promise.all([
    supabase.from("flashcards").select("id, discipline_id").eq("workspace_id", workspaceId).is("deleted_at", null).limit(2000),
    supabase.from("flashcard_reviews").select("card_id, due_at").eq("workspace_id", workspaceId).gt("due_at", new Date().toISOString()).limit(2000),
  ]);
  const later = new Set((reviews ?? []).map((r: { card_id: string }) => r.card_id));
  const byDiscipline: Record<string, number> = {};
  let total = 0;
  for (const c of (cards ?? []) as { id: string; discipline_id: string }[]) {
    if (later.has(c.id)) continue;
    total++;
    byDiscipline[c.discipline_id] = (byDiscipline[c.discipline_id] ?? 0) + 1;
  }
  return { total, byDiscipline };
});
