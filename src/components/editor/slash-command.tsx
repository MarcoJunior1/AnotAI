"use client";

import { Extension, type Editor, type Range } from "@tiptap/core";
import { ReactRenderer } from "@tiptap/react";
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from "@tiptap/suggestion";
import { forwardRef, useEffect, useImperativeHandle, useState } from "react";
import {
  AlertCircle, CheckSquare, Code2, Heading1, Heading2, Heading3, List, ListOrdered, Minus, Quote, Table2, Type,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface Command { title: string; hint: string; keywords: string; icon: LucideIcon; run: (editor: Editor, range: Range) => void }

const COMMANDS: Command[] = [
  { title: "Texto", hint: "Parágrafo comum", keywords: "texto paragrafo p", icon: Type, run: (e, r) => e.chain().focus().deleteRange(r).setParagraph().run() },
  { title: "Título 1", hint: "Seção grande", keywords: "titulo h1 heading", icon: Heading1, run: (e, r) => e.chain().focus().deleteRange(r).setNode("heading", { level: 1 }).run() },
  { title: "Título 2", hint: "Seção média", keywords: "titulo subtitulo h2", icon: Heading2, run: (e, r) => e.chain().focus().deleteRange(r).setNode("heading", { level: 2 }).run() },
  { title: "Título 3", hint: "Seção pequena", keywords: "titulo h3", icon: Heading3, run: (e, r) => e.chain().focus().deleteRange(r).setNode("heading", { level: 3 }).run() },
  { title: "Lista", hint: "Marcadores", keywords: "lista bullet marcadores ul", icon: List, run: (e, r) => e.chain().focus().deleteRange(r).toggleBulletList().run() },
  { title: "Lista numerada", hint: "1, 2, 3…", keywords: "lista numerada ol", icon: ListOrdered, run: (e, r) => e.chain().focus().deleteRange(r).toggleOrderedList().run() },
  { title: "Checklist", hint: "Itens para marcar", keywords: "checklist tarefa todo", icon: CheckSquare, run: (e, r) => e.chain().focus().deleteRange(r).toggleTaskList().run() },
  { title: "Citação", hint: "Trecho em destaque", keywords: "citacao quote", icon: Quote, run: (e, r) => e.chain().focus().deleteRange(r).toggleBlockquote().run() },
  { title: "Código", hint: "Bloco com realce de sintaxe", keywords: "codigo code", icon: Code2, run: (e, r) => e.chain().focus().deleteRange(r).toggleCodeBlock().run() },
  { title: "Tabela", hint: "3 × 3 com cabeçalho", keywords: "tabela table", icon: Table2, run: (e, r) => e.chain().focus().deleteRange(r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { title: "Caixa de destaque", hint: "Chame atenção para algo", keywords: "destaque callout aviso nota", icon: AlertCircle, run: (e, r) => e.chain().focus().deleteRange(r).toggleCallout().run() },
  { title: "Separador", hint: "Linha horizontal", keywords: "separador divisor hr linha", icon: Minus, run: (e, r) => e.chain().focus().deleteRange(r).setHorizontalRule().run() },
];

const normalize = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

interface ListHandle { onKeyDown: (p: SuggestionKeyDownProps) => boolean }

const SlashList = forwardRef<ListHandle, SuggestionProps<Command, Command>>(function SlashList({ items, command }, ref) {
  const [selected, setSelected] = useState(0);
  useEffect(() => setSelected(0), [items]);

  useImperativeHandle(ref, () => ({
    onKeyDown({ event }) {
      if (event.key === "ArrowDown") { setSelected((s) => (s + 1) % Math.max(items.length, 1)); return true; }
      if (event.key === "ArrowUp") { setSelected((s) => (s - 1 + items.length) % Math.max(items.length, 1)); return true; }
      if (event.key === "Enter") { if (items[selected]) command(items[selected]); return true; }
      return false;
    },
  }));

  if (!items.length) {
    return <div className="rounded-lg border bg-card p-3 text-sm text-muted-foreground shadow-lg">Nenhum bloco encontrado</div>;
  }
  return (
    <div role="listbox" aria-label="Inserir bloco" className="max-h-72 w-64 overflow-y-auto rounded-lg border bg-card p-1 shadow-lg">
      {items.map((item, i) => (
        <button
          key={item.title}
          type="button"
          role="option"
          aria-selected={i === selected}
          onMouseEnter={() => setSelected(i)}
          onMouseDown={(e) => { e.preventDefault(); command(item); }}
          className={cn("flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left", i === selected && "bg-muted")}
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md border bg-background"><item.icon className="size-4" /></span>
          <span className="min-w-0 text-sm"><span className="block font-medium">{item.title}</span><span className="block truncate text-xs text-muted-foreground">{item.hint}</span></span>
        </button>
      ))}
    </div>
  );
});

/** Digite “/” para abrir o menu de blocos. */
export const SlashCommand = Extension.create({
  name: "slashCommand",
  addProseMirrorPlugins() {
    return [
      Suggestion<Command, Command>({
        editor: this.editor,
        char: "/",
        allowSpaces: false,
        startOfLine: false,
        command: ({ editor, range, props }) => props.run(editor, range),
        items: ({ query }) => {
          const q = normalize(query);
          return COMMANDS.filter((c) => !q || normalize(`${c.title} ${c.keywords}`).includes(q));
        },
        render: () => {
          let renderer: ReactRenderer<ListHandle, SuggestionProps<Command, Command>> | null = null;
          const place = (props: SuggestionProps<Command, Command>) => {
            const rect = props.clientRect?.();
            if (!rect || !renderer) return;
            const el = renderer.element as HTMLElement;
            el.style.position = "fixed";
            el.style.zIndex = "50";
            const below = rect.bottom + 8;
            el.style.left = `${Math.min(rect.left, window.innerWidth - 272)}px`;
            // se não couber abaixo, abre acima do cursor
            el.style.top = `${below + 300 > window.innerHeight ? Math.max(8, rect.top - 308) : below}px`;
          };
          return {
            onStart: (props) => {
              renderer = new ReactRenderer(SlashList, { props, editor: props.editor });
              document.body.appendChild(renderer.element);
              place(props);
            },
            onUpdate: (props) => { renderer?.updateProps(props); place(props); },
            onKeyDown: (props) => {
              if (props.event.key === "Escape") { renderer?.element.remove(); renderer?.destroy(); renderer = null; return true; }
              return renderer?.ref?.onKeyDown(props) ?? false;
            },
            onExit: () => { renderer?.element.remove(); renderer?.destroy(); renderer = null; },
          };
        },
      }),
    ];
  },
});
