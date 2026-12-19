"use client";

import { useEffect, useState } from "react";
import {
  DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { arrayMove, computeReorder } from "@/lib/position";
import { cn } from "@/lib/utils";

interface Item { id: string; position: number }

function Row({ id, children, className }: { id: string; className?: string; children: (handle: React.ReactNode) => React.ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id });
  const handle = (
    <button
      type="button"
      ref={setActivatorNodeRef as unknown as React.Ref<HTMLButtonElement>}
      {...attributes}
      {...listeners}
      aria-label="Arrastar para reordenar"
      className="inline-flex size-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-sm text-muted-foreground hover:bg-muted active:cursor-grabbing"
    >
      <GripVertical className="size-4" />
    </button>
  );
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(isDragging && "relative z-10 opacity-80 shadow-lg", className)}
    >
      {children(handle)}
    </li>
  );
}

interface Props<T extends Item> {
  items: T[];
  table: "units" | "lessons" | "disciplines";
  renderItem: (item: T, handle: React.ReactNode) => React.ReactNode;
  className?: string;
  itemClassName?: string;
}

/** Lista reordenável por arrastar e soltar (mouse, toque e teclado) que grava a posição no banco. */
export function SortableList<T extends Item>({ items, table, renderItem, className, itemClassName }: Props<T>) {
  const [list, setList] = useState(items);
  useEffect(() => setList(items), [items]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  async function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const from = list.findIndex((i) => i.id === active.id);
    const to = list.findIndex((i) => i.id === over.id);
    if (from < 0 || to < 0) return;

    const moved = arrayMove(list, from, to);
    const updates = computeReorder(moved, String(active.id));
    const posById = new Map(updates.map((u) => [u.id, u.position]));
    const previous = list;
    setList(moved.map((i) => (posById.has(i.id) ? { ...i, position: posById.get(i.id)! } : i)));

    const supabase = createClient();
    const results = await Promise.all(
      updates.map((u) => supabase.from(table).update({ position: u.position }).eq("id", u.id)),
    );
    if (results.some((r) => r.error)) {
      setList(previous);
      toast.error("Não foi possível salvar a nova ordem.");
    }
  }

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={list.map((i) => i.id)} strategy={verticalListSortingStrategy}>
        <ul className={className}>
          {list.map((item) => (
            <Row key={item.id} id={item.id} className={itemClassName}>{(handle) => renderItem(item, handle)}</Row>
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}
