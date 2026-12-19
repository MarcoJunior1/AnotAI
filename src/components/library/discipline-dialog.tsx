"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Pencil, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { disciplineSchema } from "@/lib/validations/library";
import { firstError } from "@/lib/validations/auth";
import type { Course, Discipline } from "@/lib/data/library-types";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { Select, Textarea } from "@/components/ui/select";
import { FormError } from "@/components/auth/form-error";

interface Props {
  workspaceId: string;
  discipline?: Discipline;
  /** Curso pré-selecionado ao criar a partir da página do curso. */
  courseId?: string | null;
  courses?: Pick<Course, "id" | "title">[];
  variant?: "default" | "outline" | "ghost" | "soft";
  label?: string;
}

export function DisciplineDialog({ workspaceId, discipline, courseId = null, courses = [], variant = "outline", label }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const raw = Object.fromEntries(new FormData(e.currentTarget));
    const parsed = disciplineSchema.safeParse({ ...raw, course_id: raw.course_id || null });
    if (!parsed.success) return setError(firstError(parsed.error));
    setLoading(true);
    const supabase = createClient();
    const { data, error } = discipline
      ? await supabase.from("disciplines").update(parsed.data).eq("id", discipline.id).select("id").single()
      : await supabase.from("disciplines").insert({ ...parsed.data, workspace_id: workspaceId }).select("id").single();
    setLoading(false);
    if (error || !data) return setError("Não foi possível salvar a disciplina. Tente novamente.");
    toast.success(discipline ? "Disciplina atualizada" : "Disciplina criada");
    setOpen(false);
    if (discipline) router.refresh();
    else router.push(`/biblioteca/disciplinas/${data.id}`);
  }

  return (
    <>
      <Button variant={variant} size={discipline ? "sm" : "default"} onClick={() => setOpen(true)}>
        {discipline ? <><Pencil /> Editar</> : <><Plus /> {label ?? "Nova disciplina"}</>}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={discipline ? "Editar disciplina" : "Nova disciplina"}
        description="Cada disciplina tem unidades, aulas, anotações e materiais próprios.">
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <FormError message={error} />
          <Field label="Nome" htmlFor="disc-title">
            <Input id="disc-title" name="title" defaultValue={discipline?.title} maxLength={160} required autoFocus />
          </Field>
          <Field label="Descrição (opcional)" htmlFor="disc-desc">
            <Textarea id="disc-desc" name="description" defaultValue={discipline?.description ?? ""} maxLength={2000} />
          </Field>
          <Field label="Curso" htmlFor="disc-course" hint="Deixe em “Independente” para estudar uma disciplina fora de um curso.">
            <Select id="disc-course" name="course_id" defaultValue={discipline?.course_id ?? courseId ?? ""}>
              <option value="">Independente (sem curso)</option>
              {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </Select>
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button type="submit" loading={loading}>{discipline ? "Salvar" : "Criar disciplina"}</Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
