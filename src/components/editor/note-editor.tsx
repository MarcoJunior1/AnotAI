"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import { common, createLowlight } from "lowlight";
import { toast } from "sonner";
import {
  AlertTriangle, Bold, CheckCircle2, CheckSquare, Code, Italic, Link2, List, ListOrdered, Loader2, Quote, Strikethrough, Underline as UnderlineIcon,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { titleSchema } from "@/lib/validations/library";
import { cn, relativeTime } from "@/lib/utils";
import type { DocumentFull } from "@/lib/data/library-types";
import { Button } from "@/components/ui/button";
import { Callout } from "./callout";
import { SlashCommand } from "./slash-command";

const lowlight = createLowlight(common);
const AUTOSAVE_MS = 1200;

type SaveState = "saved" | "dirty" | "saving" | "error" | "conflict";

interface Props {
  doc: DocumentFull;
  lastEditor: string | null;
}

export function NoteEditor({ doc, lastEditor }: Props) {
  const [title, setTitle] = useState(doc.title);
  const [state, setState] = useState<SaveState>("saved");
  const [savedAt, setSavedAt] = useState(doc.updated_at);

  // Valores mutáveis lidos pelo salvamento sem recriar callbacks
  const version = useRef(doc.version);
  const titleRef = useRef(doc.title);
  const dirty = useRef(false);
  const saving = useRef(false);
  const stopped = useRef(false); // true após conflito: não sobrescreve nada automaticamente
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const editorRef = useRef<Editor | null>(null);

  const save = useCallback(async () => {
    const editor = editorRef.current;
    if (!editor || editor.isDestroyed || saving.current || stopped.current || !dirty.current) return;
    saving.current = true;
    dirty.current = false;
    setState("saving");
    const { data, error } = await createClient().rpc("save_document", {
      p_id: doc.id,
      p_expected_version: version.current,
      p_title: titleRef.current,
      p_content: editor.getJSON(),
      p_text: editor.getText({ blockSeparator: "\n" }),
    });
    saving.current = false;
    if (error) {
      dirty.current = true;
      if (error.message.includes("conflict")) {
        stopped.current = true;
        setState("conflict");
      } else {
        setState("error");
        timer.current = setTimeout(save, 5000); // tenta de novo sozinho
      }
      return;
    }
    version.current = data as number;
    setSavedAt(new Date().toISOString());
    // Se houve edição durante o salvamento, agenda outro; senão, está salvo.
    if (dirty.current) { setState("dirty"); timer.current = setTimeout(save, AUTOSAVE_MS); }
    else setState("saved");
  }, [doc.id]);

  const schedule = useCallback(() => {
    if (stopped.current) return;
    dirty.current = true;
    setState((s) => (s === "saving" ? s : "dirty"));
    clearTimeout(timer.current);
    timer.current = setTimeout(save, AUTOSAVE_MS);
  }, [save]);

  const editor = useEditor({
    immediatelyRender: false,
    content: doc.content,
    extensions: [
      StarterKit.configure({ codeBlock: false, link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: "noopener noreferrer nofollow", target: "_blank" } } }),
      CodeBlockLowlight.configure({ lowlight }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Table.configure({ resizable: false }),
      TableRow, TableHeader, TableCell,
      Callout,
      SlashCommand,
      Placeholder.configure({ placeholder: "Escreva algo ou digite “/” para inserir um bloco…" }),
    ],
    editorProps: { attributes: { class: "note-prose focus:outline-none", "aria-label": "Conteúdo da anotação" } },
    onUpdate: schedule,
  });
  editorRef.current = editor;

  // Salva ao sair da aba e avisa se houver alterações não salvas
  useEffect(() => {
    const flush = () => { clearTimeout(timer.current); void save(); };
    const onVisibility = () => { if (document.visibilityState === "hidden") flush(); };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirty.current || saving.current) { flush(); e.preventDefault(); }
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("beforeunload", onBeforeUnload);
      clearTimeout(timer.current);
      if (dirty.current) void save(); // navegação interna: tenta gravar o que faltou
    };
  }, [save]);

  function onTitleChange(value: string) {
    setTitle(value);
    const parsed = titleSchema.safeParse(value);
    if (parsed.success) { titleRef.current = parsed.data; schedule(); }
  }

  async function copyMine() {
    try {
      await navigator.clipboard.writeText(editorRef.current?.getText({ blockSeparator: "\n" }) ?? "");
      toast.success("Seu texto foi copiado");
    } catch { toast.error("Não foi possível copiar automaticamente."); }
  }

  return (
    <div className="space-y-4">
      {state === "conflict" && (
        <div role="alert" className="flex flex-col gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
          <p>
            <strong className="font-medium">Esta anotação foi alterada por outra pessoa.</strong>{" "}
            Para não perder o trabalho de ninguém, o salvamento automático foi pausado.
          </p>
          <div className="flex shrink-0 gap-2">
            <Button variant="outline" size="sm" onClick={copyMine}>Copiar meu texto</Button>
            <Button size="sm" onClick={() => window.location.reload()}>Carregar versão mais recente</Button>
          </div>
        </div>
      )}

      <div className="flex items-start justify-between gap-4">
        <input
          value={title}
          onChange={(e) => onTitleChange(e.target.value)}
          maxLength={160}
          aria-label="Título da anotação"
          placeholder="Sem título"
          className="w-full bg-transparent font-display text-3xl font-semibold outline-none placeholder:text-muted-foreground/50 sm:text-4xl"
        />
        <SaveBadge state={state} />
      </div>
      <p className="text-xs text-muted-foreground">
        {lastEditor ? `Última edição por ${lastEditor} · ` : ""}salvo {relativeTime(savedAt)}
      </p>

      {editor && <Toolbar editor={editor} />}
      <EditorContent editor={editor} />
    </div>
  );
}

function SaveBadge({ state }: { state: SaveState }) {
  const map = {
    saved: { icon: <CheckCircle2 className="size-3.5" />, text: "Salvo", cls: "text-muted-foreground" },
    dirty: { icon: <Loader2 className="size-3.5" />, text: "Editando…", cls: "text-muted-foreground" },
    saving: { icon: <Loader2 className="size-3.5 animate-spin" />, text: "Salvando…", cls: "text-muted-foreground" },
    error: { icon: <AlertTriangle className="size-3.5" />, text: "Falha ao salvar. Tentando de novo…", cls: "text-destructive" },
    conflict: { icon: <AlertTriangle className="size-3.5" />, text: "Conflito", cls: "text-destructive" },
  }[state];
  return (
    <span role="status" aria-live="polite" className={cn("mt-3 inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs", map.cls)}>
      {map.icon}{map.text}
    </span>
  );
}

function Toolbar({ editor }: { editor: Editor }) {
  const [linkOpen, setLinkOpen] = useState(false);
  const [href, setHref] = useState("");

  const btn = (label: string, icon: React.ReactNode, active: boolean, run: () => void) => (
    <Button
      type="button" variant="ghost" size="icon" aria-label={label} title={label} aria-pressed={active}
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

  return (
    <div className="sticky top-14 z-10 -mx-1 flex flex-wrap items-center gap-0.5 rounded-lg border bg-background/95 p-1 backdrop-blur md:top-0">
      {btn("Negrito", <Bold />, editor.isActive("bold"), () => editor.chain().focus().toggleBold().run())}
      {btn("Itálico", <Italic />, editor.isActive("italic"), () => editor.chain().focus().toggleItalic().run())}
      {btn("Sublinhado", <UnderlineIcon />, editor.isActive("underline"), () => editor.chain().focus().toggleUnderline().run())}
      {btn("Tachado", <Strikethrough />, editor.isActive("strike"), () => editor.chain().focus().toggleStrike().run())}
      {btn("Código em linha", <Code />, editor.isActive("code"), () => editor.chain().focus().toggleCode().run())}
      <span className="mx-1 h-5 w-px bg-border" aria-hidden />
      {btn("Lista", <List />, editor.isActive("bulletList"), () => editor.chain().focus().toggleBulletList().run())}
      {btn("Lista numerada", <ListOrdered />, editor.isActive("orderedList"), () => editor.chain().focus().toggleOrderedList().run())}
      {btn("Checklist", <CheckSquare />, editor.isActive("taskList"), () => editor.chain().focus().toggleTaskList().run())}
      {btn("Citação", <Quote />, editor.isActive("blockquote"), () => editor.chain().focus().toggleBlockquote().run())}
      <span className="mx-1 h-5 w-px bg-border" aria-hidden />
      {btn("Link", <Link2 />, editor.isActive("link"), () => { setHref(editor.getAttributes("link").href ?? ""); setLinkOpen((o) => !o); })}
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
