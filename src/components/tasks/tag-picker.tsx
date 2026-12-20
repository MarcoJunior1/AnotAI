"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { TAG_COLORS, type Tag, type TagColor } from "@/lib/data/productivity-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TAG_DOT, TAG_STYLE } from "./task-ui";

interface Props {
  tags: Tag[]; selected: string[];
  onToggle: (tagId: string, on: boolean) => void;
  onCreate: (name: string, color: TagColor) => Promise<Tag | null>;
}

export function TagPicker({ tags, selected, onToggle, onCreate }: Props) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [color, setColor] = useState<TagColor>("violet");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const tag = await onCreate(name, color);
    if (tag) { onToggle(tag.id, true); setName(""); setCreating(false); }
  }

  return (
    <div className="space-y-2">
      <h3 className="font-sans text-sm font-semibold">Etiquetas</h3>
      <div className="flex flex-wrap items-center gap-1.5">
        {tags.map((t) => {
          const on = selected.includes(t.id);
          return (
            <button
              key={t.id} type="button" aria-pressed={on} onClick={() => onToggle(t.id, !on)}
              className={cn("rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset transition-colors", on ? cn(TAG_STYLE[t.color], "ring-current/40") : "text-muted-foreground ring-border hover:bg-muted")}
            >
              {t.name}
            </button>
          );
        })}
        {!creating && <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setCreating(true)}><Plus /> Nova etiqueta</Button>}
      </div>
      {creating && (
        <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
          <Input autoFocus value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Nome da etiqueta" aria-label="Nome da nova etiqueta" className="h-9 w-44"
            onKeyDown={(e) => { if (e.key === "Escape") setCreating(false); }} />
          <div role="radiogroup" aria-label="Cor" className="flex gap-1">
            {TAG_COLORS.map((c) => (
              <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={c} onClick={() => setColor(c)}
                className={cn("size-5 rounded-full", TAG_DOT[c], color === c && "ring-2 ring-foreground ring-offset-2 ring-offset-background")} />
            ))}
          </div>
          <Button type="submit" size="sm" disabled={!name.trim()}>Criar</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setCreating(false)}>Cancelar</Button>
        </form>
      )}
    </div>
  );
}
