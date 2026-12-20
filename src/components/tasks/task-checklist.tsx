"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import type { ChecklistItem } from "@/lib/data/productivity-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function TaskChecklist({ taskId, workspaceId, tick }: { taskId: string; workspaceId: string; tick: number }) {
  const supabase = useMemo(() => createClient(), []);
  const [items, setItems] = useState<ChecklistItem[] | null>(null);
  const [text, setText] = useState("");

  const load = useCallback(async () => {
    const { data } = await supabase.from("task_checklist_items").select("id, task_id, text, done, position")
      .eq("task_id", taskId).is("deleted_at", null).order("position");
    setItems((data ?? []) as ChecklistItem[]);
  }, [supabase, taskId]);
  useEffect(() => { void load(); }, [load, tick]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const value = text.trim();
    if (!value) return;
    setText("");
    const { data, error } = await supabase.from("task_checklist_items")
      .insert({ workspace_id: workspaceId, task_id: taskId, text: value }).select("id, task_id, text, done, position").single();
    if (error || !data) { setText(value); return toast.error("Não foi possível adicionar o item."); }
    setItems((p) => (p?.some((i) => i.id === data.id) ? p : [...(p ?? []), data as ChecklistItem]));
  }

  async function toggle(item: ChecklistItem) {
    setItems((p) => p?.map((i) => (i.id === item.id ? { ...i, done: !i.done } : i)) ?? p);
    const { error } = await supabase.from("task_checklist_items").update({ done: !item.done }).eq("id", item.id);
    if (error) { toast.error("Não foi possível atualizar o item."); void load(); }
  }

  async function remove(item: ChecklistItem) {
    setItems((p) => p?.filter((i) => i.id !== item.id) ?? p);
    const { error } = await supabase.from("task_checklist_items").update({ deleted_at: new Date().toISOString() }).eq("id", item.id);
    if (error) { toast.error("Não foi possível remover o item."); void load(); }
  }

  const done = items?.filter((i) => i.done).length ?? 0;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="font-sans text-sm font-semibold">Checklist</h3>
        {items && items.length > 0 && <span className="text-xs text-muted-foreground">{done}/{items.length}</span>}
      </div>
      {items && items.length > 0 && (
        <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div className="h-full bg-primary transition-all" style={{ width: `${(done / items.length) * 100}%` }} />
        </div>
      )}
      <ul className="space-y-1">
        {items?.map((i) => (
          <li key={i.id} className="group flex items-center gap-2 rounded-md px-1 py-1 hover:bg-muted/50">
            <input type="checkbox" checked={i.done} onChange={() => void toggle(i)} aria-label={i.text} className="size-4 accent-[hsl(var(--primary))]" />
            <span className={cn("flex-1 text-sm", i.done && "text-muted-foreground line-through")}>{i.text}</span>
            <Button variant="ghost" size="icon" className="size-7 opacity-0 focus-visible:opacity-100 group-hover:opacity-100 max-sm:opacity-100" aria-label={`Remover item ${i.text}`} onClick={() => void remove(i)}>
              <Trash2 />
            </Button>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="flex gap-2">
        <Input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} placeholder="Adicionar item" aria-label="Novo item do checklist" className="h-9" />
        <Button type="submit" size="sm" variant="outline" className="h-9" disabled={!text.trim()}><Plus /> Adicionar</Button>
      </form>
    </div>
  );
}
