"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Pencil, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { courseSchema } from "@/lib/validations/library";
import { firstError } from "@/lib/validations/auth";
import { COURSE_STATUS_LABEL, type Course } from "@/lib/data/library-types";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { Select, Textarea } from "@/components/ui/select";
import { FormError } from "@/components/auth/form-error";

interface Props { workspaceId: string; course?: Course; variant?: "default" | "outline" | "ghost" | "soft" }

export function CourseDialog({ workspaceId, course, variant = "default" }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const parsed = courseSchema.safeParse(Object.fromEntries(new FormData(e.currentTarget)));
    if (!parsed.success) return setError(firstError(parsed.error));
    setLoading(true);
    const supabase = createClient();
    const { data, error } = course
      ? await supabase.from("courses").update(parsed.data).eq("id", course.id).select("id").single()
      : await supabase.from("courses").insert({ ...parsed.data, workspace_id: workspaceId }).select("id").single();
    setLoading(false);
    if (error || !data) return setError("Não foi possível salvar o curso. Tente novamente.");
    toast.success(course ? "Curso atualizado" : "Curso criado");
    setOpen(false);
    if (course) router.refresh();
    else router.push(`/biblioteca/cursos/${data.id}`);
  }

  return (
    <>
      <Button variant={course ? "outline" : variant} size={course ? "sm" : "default"} onClick={() => setOpen(true)}>
        {course ? <><Pencil /> Editar</> : <><Plus /> Novo curso</>}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={course ? "Editar curso" : "Novo curso"}
        description="Um curso reúne disciplinas, unidades e aulas.">
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <FormError message={error} />
          <Field label="Nome" htmlFor="course-title">
            <Input id="course-title" name="title" defaultValue={course?.title} maxLength={160} required autoFocus />
          </Field>
          <Field label="Descrição (opcional)" htmlFor="course-desc">
            <Textarea id="course-desc" name="description" defaultValue={course?.description ?? ""} maxLength={2000} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Categoria" htmlFor="course-cat">
              <Input id="course-cat" name="category" defaultValue={course?.category ?? ""} placeholder="Ex.: Programação" maxLength={80} />
            </Field>
            <Field label="Instituição ou plataforma" htmlFor="course-prov">
              <Input id="course-prov" name="provider" defaultValue={course?.provider ?? ""} placeholder="Ex.: Alura, USP" maxLength={120} />
            </Field>
          </div>
          <Field label="Link externo" htmlFor="course-url">
            <Input id="course-url" name="external_url" type="url" defaultValue={course?.external_url ?? ""} placeholder="https://" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Início" htmlFor="course-start">
              <Input id="course-start" name="start_date" type="date" defaultValue={course?.start_date ?? ""} />
            </Field>
            <Field label="Conclusão prevista" htmlFor="course-end">
              <Input id="course-end" name="target_end_date" type="date" defaultValue={course?.target_end_date ?? ""} />
            </Field>
            <Field label="Status" htmlFor="course-status">
              <Select id="course-status" name="status" defaultValue={course?.status ?? "planned"}>
                {Object.entries(COURSE_STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button type="submit" loading={loading}>{course ? "Salvar" : "Criar curso"}</Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
