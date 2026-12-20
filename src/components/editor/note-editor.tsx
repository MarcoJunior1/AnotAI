"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EditorContent, useEditor, type Editor, type JSONContent } from "@tiptap/react";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCaret from "@tiptap/extension-collaboration-caret";
import Placeholder from "@tiptap/extension-placeholder";
import { toast } from "sonner";
import { AlertTriangle, History, MessageSquare } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { SupabaseYjsProvider } from "@/lib/collab/supabase-provider";
import { userColor } from "@/lib/collab/colors";
import { titleSchema } from "@/lib/validations/library";
import { cn, relativeTime } from "@/lib/utils";
import type { DocumentFull } from "@/lib/data/library-types";
import type { CommentRow, CommentThread, MemberLite } from "@/lib/data/collab-types";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { CommentsPanel, type Draft } from "./comments-panel";
import { HistoryPanel } from "./history-panel";
import { PresenceStack, SaveBadge } from "./presence-bar";
import { SlashCommand } from "./slash-command";
import { Toolbar } from "./toolbar";
import { contentExtensions, createSeedFromJson } from "./extensions";
import { useContentSync } from "./use-content-sync";
import { useDocumentComments } from "./use-document-comments";
import { useMediaQuery } from "./use-media-query";
import { usePresence, useProviderState } from "./use-provider-state";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Props {
  doc: DocumentFull;
  workspaceId: string;
  user: { id: string; name: string };
  members: MemberLite[];
  initialComments: CommentRow[];
  initialThreadId: string | null;
  lastEditor: string | null;
}

/** Cria o provider no cliente e só monta o editor quando ele existe (o ciclo de vida fica no efeito). */
export function NoteEditor(props: Props) {
  const [provider, setProvider] = useState<SupabaseYjsProvider | null>(null);
  const seedContent = useRef(props.doc.content);
  const { id: userId, name: userName } = props.user;

  useEffect(() => {
    const p = new SupabaseYjsProvider({
      supabase: createClient(),
      workspaceId: props.workspaceId,
      documentId: props.doc.id,
      user: { id: userId, name: userName, color: userColor(userId) },
      createSeed: () => createSeedFromJson(seedContent.current),
    });
    setProvider(p);
    void p.connect();
    return () => { p.destroy(); setProvider(null); };
  }, [props.workspaceId, props.doc.id, userId, userName]);

  if (!provider) return <EditorSkeleton />;
  return <Surface key={props.doc.id} provider={provider} {...props} />;
}

function EditorSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Carregando anotação">
      <Skeleton className="h-10 w-2/3" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-5/6" /><Skeleton className="h-4 w-4/6" />
    </div>
  );
}

type Panel = "comments" | "history" | null;

function Surface({ provider, doc, workspaceId, user, members, initialComments, initialThreadId, lastEditor }: Props & { provider: SupabaseYjsProvider }) {
  const { status, save, synced, loadError } = useProviderState(provider);
  const presence = usePresence(provider);
  const wide = useMediaQuery("(min-width: 1280px)");

  const [title, setTitle] = useState(doc.title);
  const titleRef = useRef(doc.title);
  const titleFocused = useRef(false);
  const titleTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [savedAt, setSavedAt] = useState(doc.updated_at);
  const [panel, setPanel] = useState<Panel>(initialThreadId ? "comments" : null);
  const [draft, setDraft] = useState<(Draft & { from: number; to: number }) | null>(null);
  const [activeAnchor, setActiveAnchor] = useState<string | null>(null);
  const [liveAnchors, setLiveAnchors] = useState<Set<string>>(new Set());

  const editorRef = useRef<Editor | null>(null);
  const clickRef = useRef<(id: string) => void>(() => undefined);

  const comments = useDocumentComments({ documentId: doc.id, workspaceId, initial: initialComments });

  const editor = useEditor({
    immediatelyRender: false,
    editable: false, // só libera depois de carregar o estado do banco (evita duplicar a semeadura)
    extensions: [
      ...contentExtensions(),
      Collaboration.configure({ document: provider.doc }),
      CollaborationCaret.configure({ provider, user: { id: user.id, name: user.name, color: userColor(user.id) } }),
      SlashCommand,
      Placeholder.configure({ placeholder: "Escreva algo ou digite “/” para inserir um bloco…" }),
    ],
    editorProps: {
      attributes: { class: "note-prose focus:outline-none", "aria-label": "Conteúdo da anotação" },
      handleClick: (_view, _pos, event) => {
        const el = (event.target as HTMLElement | null)?.closest?.("[data-comment-thread]");
        const id = el?.getAttribute("data-comment-thread");
        if (id) clickRef.current(id);
        return false;
      },
    },
  }, [provider]);
  editorRef.current = editor;

  useEffect(() => { editor?.setEditable(synced); }, [editor, synced]);

  const sync = useContentSync({
    provider, editor, documentId: doc.id, getTitle: () => titleRef.current,
    onSaved: () => setSavedAt(new Date().toISOString()),
  });

  // título: vem de outra pessoa pelo canal; a gravação sai junto com o conteúdo
  useEffect(() => provider.on("title", (t) => {
    if (titleFocused.current) return;
    titleRef.current = t; setTitle(t);
  }), [provider]);

  function onTitleChange(value: string) {
    setTitle(value);
    const parsed = titleSchema.safeParse(value);
    if (!parsed.success) return;
    titleRef.current = parsed.data;
    sync.schedule();
    clearTimeout(titleTimer.current);
    titleTimer.current = setTimeout(() => provider.broadcastTitle(parsed.data), 300);
  }

  // âncoras de comentário que existem no texto
  useEffect(() => {
    if (!editor) return;
    const collect = () => {
      const ids = new Set<string>();
      editor.state.doc.descendants((node) => {
        node.marks.forEach((m) => { if (m.type.name === "commentAnchor" && m.attrs.threadId) ids.add(m.attrs.threadId); });
      });
      setLiveAnchors((prev) => (prev.size === ids.size && [...ids].every((i) => prev.has(i)) ? prev : ids));
    };
    collect();
    editor.on("update", collect);
    return () => { editor.off("update", collect); };
  }, [editor, synced]);

  const rangeOf = useCallback((anchorId: string) => {
    const ed = editorRef.current;
    if (!ed) return null;
    let from = Infinity, to = -Infinity;
    ed.state.doc.descendants((node, pos) => {
      if (node.marks.some((m) => m.type.name === "commentAnchor" && m.attrs.threadId === anchorId)) {
        from = Math.min(from, pos); to = Math.max(to, pos + node.nodeSize);
      }
    });
    return from === Infinity ? null : { from, to };
  }, []);

  const selectAnchor = useCallback((anchorId: string) => {
    setActiveAnchor(anchorId);
    const r = rangeOf(anchorId);
    if (r) editorRef.current?.chain().setTextSelection(r).scrollIntoView().run();
  }, [rangeOf]);

  const openThread = useCallback((anchorId: string) => {
    setPanel("comments");
    setActiveAnchor(anchorId);
    const t = comments.threads.find((x) => x.root.anchor_id === anchorId);
    if (t) requestAnimationFrame(() => document.getElementById(`thread-${t.root.id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  }, [comments.threads]);
  clickRef.current = openThread;

  // abre a thread indicada pelo link da notificação
  const openedFromLink = useRef(false);
  useEffect(() => {
    if (!initialThreadId || openedFromLink.current || !synced) return;
    const t = comments.threads.find((x) => x.root.id === initialThreadId);
    if (!t) return;
    openedFromLink.current = true;
    if (t.root.anchor_id) openThread(t.root.anchor_id);
    else requestAnimationFrame(() => document.getElementById(`thread-${t.root.id}`)?.scrollIntoView({ block: "center" }));
  }, [initialThreadId, synced, comments.threads, openThread]);

  function startComment() {
    if (!editor) return;
    const { from, to, empty } = editor.state.selection;
    const text = editor.state.doc.textBetween(from, to, " ").trim();
    if (empty || !text) { toast.info("Selecione um trecho do texto para comentar."); return; }
    setDraft({ from, to, text });
    setPanel("comments");
  }

  async function submitDraft(body: string, mentions: string[]) {
    const ed = editorRef.current;
    if (!draft || !ed) return false;
    const anchorId = crypto.randomUUID();
    const row = await comments.createThread({ body, mentions, anchorId, quotedText: draft.text.slice(0, 500) });
    if (!row) return false;
    // o texto pode ter mudado enquanto o comentário era escrito: confere antes de marcar
    let range: { from: number; to: number } | null = null;
    if (ed.state.doc.textBetween(draft.from, draft.to, " ").trim() === draft.text) range = { from: draft.from, to: draft.to };
    else {
      ed.state.doc.descendants((node, pos) => {
        if (range || !node.isTextblock) return;
        const i = node.textContent.indexOf(draft.text);
        if (i >= 0) range = { from: pos + 1 + i, to: pos + 1 + i + draft.text.length };
      });
    }
    if (range) {
      ed.chain().setTextSelection(range).setMark("commentAnchor", { threadId: anchorId }).run();
      setActiveAnchor(anchorId);
    } else {
      toast.warning("O trecho mudou enquanto você escrevia. O comentário foi salvo sem marcação no texto.");
    }
    setDraft(null);
    return true;
  }

  const removeAnchor = useCallback((anchorId: string) => {
    editorRef.current?.commands.command(({ tr, state }) => {
      state.doc.descendants((node, pos) => {
        node.marks.forEach((m) => {
          if (m.type.name === "commentAnchor" && m.attrs.threadId === anchorId) tr.removeMark(pos, pos + node.nodeSize, m);
        });
      });
      return true;
    });
  }, []);

  async function restoreVersion(versionId: string): Promise<boolean> {
    const ed = editorRef.current;
    if (!ed) return false;
    const supabase = createClient();
    if (!(await sync.flush())) { toast.error("Não foi possível gravar o estado atual antes de restaurar."); return false; }
    const guard = await supabase.rpc("create_document_version", { p_doc: doc.id, p_reason: "before_restore" });
    if (guard.error) { toast.error("Não foi possível guardar o estado atual. Nada foi alterado."); return false; }
    const { data, error } = await supabase.from("document_versions").select("title, content").eq("id", versionId).single();
    if (error || !data) { toast.error("Não foi possível abrir a versão."); return false; }
    ed.chain().setContent(data.content as JSONContent, { emitUpdate: true }).run();
    onTitleChange(data.title as string);
    await supabase.rpc("log_document_restore", { p_version: versionId });
    toast.success("Versão restaurada. O estado anterior ficou guardado no histórico.");
    return true;
  }

  // avisa antes de fechar a aba com alterações ainda não confirmadas pelo banco
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (provider.hasUnsaved || sync.isDirty()) { void provider.flush(); e.preventDefault(); }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [provider, sync]);

  // realce das âncoras: só threads conhecidas e em aberto (ids validados antes de entrar no CSS)
  const anchorCss = useMemo(() => {
    const css: string[] = [];
    for (const t of comments.threads) {
      const a = t.root.anchor_id;
      if (!a || !UUID.test(a) || t.root.resolved_at) continue;
      css.push(`.note-prose [data-comment-thread="${a}"]{background:hsl(var(--primary)/.14);border-bottom:2px solid hsl(var(--primary)/.5);cursor:pointer}`);
    }
    if (activeAnchor && UUID.test(activeAnchor)) {
      css.push(`.note-prose [data-comment-thread="${activeAnchor}"]{background:hsl(var(--primary)/.32)!important}`);
    }
    return css.join("\n");
  }, [comments.threads, activeAnchor]);

  const openCount = comments.threads.filter((t) => !t.root.resolved_at).length;
  const togglePanel = (p: Exclude<Panel, null>) => setPanel((cur) => (cur === p ? null : p));

  const panelBody = panel === "comments" ? (
    <CommentsPanel
      api={comments} members={members} userId={user.id} draft={draft} liveAnchors={liveAnchors} activeId={activeAnchor}
      onSelect={(t: CommentThread) => { if (t.root.anchor_id) { if (!wide) setPanel(null); selectAnchor(t.root.anchor_id); } }}
      onSubmitDraft={submitDraft} onCancelDraft={() => setDraft(null)} onThreadRemoved={removeAnchor}
    />
  ) : panel === "history" ? (
    <HistoryPanel documentId={doc.id} members={members} flushContent={sync.flush} onRestore={restoreVersion} />
  ) : null;

  const panelTitle = panel === "comments" ? "Comentários" : "Histórico de versões";

  return (
    <div className={cn("gap-8", panel && wide && "grid grid-cols-[minmax(0,1fr)_340px] items-start")}>
      <style>{anchorCss}</style>
      <div className="min-w-0 space-y-4">
        {loadError && !synced && (
          <div role="alert" className="flex flex-col gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
            <p><AlertTriangle className="mr-1 inline size-4" /> Não foi possível abrir a anotação agora. Nada foi perdido.</p>
            <Button size="sm" onClick={() => void provider.retry()}>Tentar de novo</Button>
          </div>
        )}

        <div className="flex items-start justify-between gap-4">
          <input
            value={title} onChange={(e) => onTitleChange(e.target.value)} maxLength={160}
            onFocus={() => { titleFocused.current = true; }} onBlur={() => { titleFocused.current = false; }}
            aria-label="Título da anotação" placeholder="Sem título"
            className="w-full bg-transparent font-display text-3xl font-semibold outline-none placeholder:text-muted-foreground/50 sm:text-4xl"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="text-xs text-muted-foreground">
            {lastEditor ? `Última edição por ${lastEditor} · ` : ""}gravado {relativeTime(savedAt)}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <PresenceStack users={presence} />
            <SaveBadge status={status} save={save} synced={synced} />
            <Button variant={panel === "comments" ? "soft" : "outline"} size="sm" aria-pressed={panel === "comments"} onClick={() => togglePanel("comments")}>
              <MessageSquare /> Comentários{openCount > 0 && ` (${openCount})`}
            </Button>
            <Button variant={panel === "history" ? "soft" : "outline"} size="sm" aria-pressed={panel === "history"} onClick={() => togglePanel("history")}>
              <History /> Histórico
            </Button>
          </div>
        </div>

        {editor && <Toolbar editor={editor} disabled={!synced} onComment={startComment} />}
        {synced ? <EditorContent editor={editor} /> : !loadError && <EditorSkeleton />}
      </div>

      {panel && wide && (
        <aside aria-label={panelTitle} className="sticky top-6 max-h-[calc(100dvh-3rem)] space-y-3 overflow-y-auto rounded-lg border bg-background p-4">
          <h2 className="text-base font-semibold">{panelTitle}</h2>
          {panelBody}
        </aside>
      )}
      {!wide && (
        <Dialog open={panel !== null} onClose={() => { setPanel(null); setDraft(null); }} title={panelTitle} className="max-w-xl">
          {panelBody}
        </Dialog>
      )}
    </div>
  );
}
