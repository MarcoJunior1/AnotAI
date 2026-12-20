"use client";

import { useState } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import { toast } from "sonner";
import {
  Bold, Code, Italic, Link2, List, ListOrdered, MessageSquarePlus, Quote, Redo2, Strikethrough, CheckSquare,
  Underline as UnderlineIcon, Undo2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

interface Props {
  editor: Editor;
  disabled?: boolean;
  onComment: () => void;
}

export function Toolbar({ editor, disabled, onComment }: Props) {
  const [linkOpen, setLinkOpen] = useState(false);
  const [href, setHref] = useState("");

  // O editor não re-renderiza a cada transação: lemos o estado da seleção por aqui.
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"), italic: e.isActive("italic"), underline: e.isActive("underline"),
      strike: e.isActive("strike"), code: e.isActive("code"), bulletList: e.isActive("bulletList"),
      orderedList: e.isActive("orderedList"), taskList: e.isActive("taskList"), blockquote: e.isActive("blockquote"),
      link: e.isActive("link"), hasSelection: !e.state.selection.empty,
    }),
  });

  const btn = (label: string, icon: React.ReactNode, active: boolean, run: () => void, off = false) => (
    <Button
      type="button" variant="ghost" size="icon" aria-label={label} title={label} aria-pressed={active}
      disabled={disabled || off}
      onMouseDown={(e) => e.preventDefault()} onClick={run}
      className={cn("size-8", active && "bg-surface text-primary")}
    >{icon}</Button>
  );

  function applyLink(e: React.FormEvent) {
    e.preventDefault();
    const value = href.trim();
    if (!value) editor.chain().focus().extendMarkRange("link").unsetLink().run();
    else if (/^https?:\/\//i.test(value)) editor.chain().focus().extendMarkRange("link").setLink({ href: value }).run();
    else return toast.error("Use um endereço começando com http:// ou https://");
    setLinkOpen(false);
  }

  const sep = <span className="mx-1 h-5 w-px bg-border" aria-hidden />;

  return (
    <div className="sticky top-14 z-10 -mx-1 flex flex-wrap items-center gap-0.5 rounded-lg border bg-background/95 p-1 backdrop-blur md:top-0">
      {btn("Desfazer", <Undo2 />, false, () => editor.chain().focus().undo().run())}
      {btn("Refazer", <Redo2 />, false, () => editor.chain().focus().redo().run())}
      {sep}
      {btn("Negrito", <Bold />, s.bold, () => editor.chain().focus().toggleBold().run())}
      {btn("Itálico", <Italic />, s.italic, () => editor.chain().focus().toggleItalic().run())}
      {btn("Sublinhado", <UnderlineIcon />, s.underline, () => editor.chain().focus().toggleUnderline().run())}
      {btn("Tachado", <Strikethrough />, s.strike, () => editor.chain().focus().toggleStrike().run())}
      {btn("Código em linha", <Code />, s.code, () => editor.chain().focus().toggleCode().run())}
      {sep}
      {btn("Lista", <List />, s.bulletList, () => editor.chain().focus().toggleBulletList().run())}
      {btn("Lista numerada", <ListOrdered />, s.orderedList, () => editor.chain().focus().toggleOrderedList().run())}
      {btn("Checklist", <CheckSquare />, s.taskList, () => editor.chain().focus().toggleTaskList().run())}
      {btn("Citação", <Quote />, s.blockquote, () => editor.chain().focus().toggleBlockquote().run())}
      {sep}
      {btn("Link", <Link2 />, s.link, () => { setHref(editor.getAttributes("link").href ?? ""); setLinkOpen((o) => !o); })}
      {btn("Comentar o trecho selecionado", <MessageSquarePlus />, false, onComment, !s.hasSelection)}
      {linkOpen && (
        <form onSubmit={applyLink} className="ml-1 flex items-center gap-1">
          <input
            autoFocus value={href} onChange={(e) => setHref(e.target.value)} placeholder="https://"
            aria-label="Endereço do link" className="h-8 w-48 rounded-md border bg-card px-2 text-sm"
            onKeyDown={(e) => { if (e.key === "Escape") setLinkOpen(false); }}
          />
          <Button type="submit" size="sm">Aplicar</Button>
        </form>
      )}
    </div>
  );
}
