"use client";

import type { LibraryOptions } from "@/lib/data/productivity-types";
import { Select } from "@/components/ui/select";

export interface LibraryLink { discipline_id: string | null; lesson_id: string | null; course_id: string | null }

interface Props {
  value: { discipline_id: string | null; lesson_id: string | null };
  options: LibraryOptions;
  onChange: (v: LibraryLink) => void;
  idPrefix: string;
}

/** Vínculo com a biblioteca: disciplina (agrupada por curso) e, opcionalmente, uma aula dela. */
export function LibrarySelect({ value, options, onChange, idPrefix }: Props) {
  const lessons = options.lessons.filter((l) => l.discipline_id === value.discipline_id);
  const groups = new Map<string, typeof options.disciplines>();
  for (const d of options.disciplines) {
    const key = d.course_title ?? "Disciplinas independentes";
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }
  const courseOf = (id: string | null) => options.disciplines.find((d) => d.id === id)?.course_id ?? null;
  return (
    <>
      <div className="space-y-1.5">
        <label htmlFor={`${idPrefix}-disc`} className="text-sm font-medium">Disciplina</label>
        <Select
          id={`${idPrefix}-disc`} value={value.discipline_id ?? ""}
          onChange={(e) => { const id = e.target.value || null; onChange({ discipline_id: id, lesson_id: null, course_id: courseOf(id) }); }}
        >
          <option value="">Nenhuma</option>
          {[...groups.entries()].map(([course, list]) => (
            <optgroup key={course} label={course}>{list.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}</optgroup>
          ))}
        </Select>
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`${idPrefix}-lesson`} className="text-sm font-medium">Aula</label>
        <Select
          id={`${idPrefix}-lesson`} value={value.lesson_id ?? ""} disabled={!value.discipline_id || lessons.length === 0}
          onChange={(e) => onChange({ discipline_id: value.discipline_id, lesson_id: e.target.value || null, course_id: courseOf(value.discipline_id) })}
        >
          <option value="">{value.discipline_id && lessons.length === 0 ? "Sem aulas nesta disciplina" : "Nenhuma"}</option>
          {lessons.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
        </Select>
      </div>
    </>
  );
}
