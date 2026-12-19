"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { ExternalLink, File as FileIcon, FileImage, FileText, Link2, Paperclip, Play, Upload, Youtube } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ALLOWED_MIME, linkMaterialSchema, parseYouTubeId, validateFile } from "@/lib/validations/library";
import type { Material } from "@/lib/data/library-types";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input } from "@/components/ui/input";
import { DeleteButton } from "./delete-button";

interface Props {
  workspaceId: string;
  scope: { lessonId: string } | { disciplineId: string };
  materials: Material[];
}

type Mode = null | "link" | "youtube";

function formatSize(bytes: number | null) {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function safeName(name: string) {
  return name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w.-]+/g, "_").slice(-100);
}

export function MaterialsPanel({ workspaceId, scope, materials }: Props) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<Mode>(null);
  const [uploading, setUploading] = useState(false);
  const [viewer, setViewer] = useState<{ kind: "pdf" | "image" | "youtube"; title: string; src: string } | null>(null);

  const scopeColumn = "lessonId" in scope ? { lesson_id: scope.lessonId } : { discipline_id: scope.disciplineId };
  const scopeId = "lessonId" in scope ? scope.lessonId : scope.disciplineId;

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    const supabase = createClient();
    let ok = 0;
    for (const file of Array.from(files)) {
      const problem = validateFile(file);
      if (problem) { toast.error(problem); continue; }
      const path = `${workspaceId}/${scopeId}/${crypto.randomUUID()}-${safeName(file.name)}`;
      const up = await supabase.storage.from("materials").upload(path, file, { contentType: file.type, upsert: false });
      if (up.error) { toast.error(`Falha ao enviar “${file.name}”.`); continue; }
      const { error } = await supabase.from("materials").insert({
        workspace_id: workspaceId, ...scopeColumn, kind: "file", title: file.name,
        storage_path: path, mime_type: file.type, size_bytes: file.size,
      });
      if (error) {
        await supabase.storage.from("materials").remove([path]); // não deixa arquivo órfão
        toast.error(`“${file.name}” foi enviado, mas não pôde ser registrado.`);
        continue;
      }
      ok++;
    }
    setUploading(false);
    if (fileInput.current) fileInput.current.value = "";
    if (ok) { toast.success(ok === 1 ? "Arquivo adicionado" : `${ok} arquivos adicionados`); router.refresh(); }
  }

  async function open(m: Material) {
    if (m.kind === "youtube" && m.metadata.video_id) {
      return setViewer({ kind: "youtube", title: m.title, src: `https://www.youtube-nocookie.com/embed/${m.metadata.video_id}` });
    }
    if (m.kind === "link" && m.url) return void window.open(m.url, "_blank", "noopener,noreferrer");
    if (m.kind === "file" && m.storage_path) {
      const { data, error } = await createClient().storage.from("materials").createSignedUrl(m.storage_path, 300);
      if (error || !data) return toast.error("Não foi possível abrir o arquivo.");
      if (m.mime_type === "application/pdf") return setViewer({ kind: "pdf", title: m.title, src: data.signedUrl });
      if (m.mime_type?.startsWith("image/")) return setViewer({ kind: "image", title: m.title, src: data.signedUrl });
      window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <input
          ref={fileInput} type="file" multiple hidden
          accept={Object.keys(ALLOWED_MIME).join(",")}
          onChange={(e) => onFiles(e.target.files)}
        />
        <Button variant="outline" size="sm" onClick={() => fileInput.current?.click()} loading={uploading}><Upload /> Enviar arquivo</Button>
        <Button variant="outline" size="sm" onClick={() => setMode("link")}><Link2 /> Link</Button>
        <Button variant="outline" size="sm" onClick={() => setMode("youtube")}><Youtube /> Vídeo do YouTube</Button>
      </div>
      <p className="text-xs text-muted-foreground">PDFs, imagens, textos e documentos do Office, até 25 MB cada.</p>

      {materials.length === 0 ? (
        <EmptyState icon={Paperclip} title="Nenhum material ainda">
          Envie PDFs e imagens, salve links ou adicione vídeos do YouTube para estudar neste lugar.
        </EmptyState>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {materials.map((m) => (
            <li key={m.id} className="group flex overflow-hidden rounded-lg border bg-card">
              {m.kind === "youtube" && m.metadata.thumbnail_url ? (
                <button type="button" onClick={() => open(m)} className="relative hidden w-28 shrink-0 sm:block" aria-label={`Assistir ${m.title}`}>
                  <img src={m.metadata.thumbnail_url} alt="" className="size-full object-cover" loading="lazy" />
                  <span className="absolute inset-0 flex items-center justify-center bg-foreground/30 text-white opacity-0 transition-opacity group-hover:opacity-100"><Play className="size-6" /></span>
                </button>
              ) : null}
              <button type="button" onClick={() => open(m)} className="flex min-w-0 flex-1 items-center gap-3 p-3 text-left hover:bg-muted/50">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-surface text-primary">
                  {m.kind === "youtube" ? <Youtube className="size-4" /> : m.kind === "link" ? <Link2 className="size-4" />
                    : m.mime_type?.startsWith("image/") ? <FileImage className="size-4" />
                    : m.mime_type === "application/pdf" ? <FileText className="size-4" /> : <FileIcon className="size-4" />}
                </span>
                <span className="min-w-0 text-sm">
                  <span className="block truncate font-medium">{m.title}</span>
                  <span className="block truncate text-muted-foreground">
                    {m.kind === "youtube" ? (m.metadata.channel ?? "YouTube")
                      : m.kind === "link" ? new URL(m.url ?? "https://-").hostname
                      : `${ALLOWED_MIME[m.mime_type ?? ""] ?? "Arquivo"} · ${formatSize(m.size_bytes)}`}
                  </span>
                </span>
              </button>
              <div className="flex items-center pr-1">
                <DeleteButton table="materials" id={m.id} name={m.title} iconOnly label="Remover"
                  consequence="O material sai desta lista. O arquivo continua guardado e pode ser restaurado pelo histórico." />
              </div>
            </li>
          ))}
        </ul>
      )}

      <LinkDialog open={mode === "link"} onClose={() => setMode(null)} workspaceId={workspaceId} scopeColumn={scopeColumn} />
      <YouTubeDialog open={mode === "youtube"} onClose={() => setMode(null)} workspaceId={workspaceId} scopeColumn={scopeColumn} />

      <Dialog open={!!viewer} onClose={() => setViewer(null)} title={viewer?.title ?? ""} className="max-w-4xl">
        {viewer?.kind === "image" && <img src={viewer.src} alt={viewer.title} className="mx-auto max-h-[70dvh] rounded-md" />}
        {viewer?.kind === "pdf" && (
          <div className="space-y-3">
            <iframe src={viewer.src} title={viewer.title} className="h-[70dvh] w-full rounded-md border" />
            <a href={viewer.src} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
              <ExternalLink className="size-3.5" /> Abrir em nova aba
            </a>
          </div>
        )}
        {viewer?.kind === "youtube" && (
          <div className="aspect-video overflow-hidden rounded-md">
            <iframe
              src={viewer.src} title={viewer.title} className="size-full"
              allow="accelerometer; encrypted-media; picture-in-picture; fullscreen" allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </div>
        )}
      </Dialog>
    </div>
  );
}

type ScopeColumn = { lesson_id: string } | { discipline_id: string };

function LinkDialog({ open, onClose, workspaceId, scopeColumn }: { open: boolean; onClose: () => void; workspaceId: string; scopeColumn: ScopeColumn }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const parsed = linkMaterialSchema.safeParse(Object.fromEntries(new FormData(e.currentTarget)));
    if (!parsed.success) return setError(parsed.error.issues[0].message);
    setLoading(true);
    const { error } = await createClient().from("materials")
      .insert({ workspace_id: workspaceId, ...scopeColumn, kind: "link", title: parsed.data.title, url: parsed.data.url });
    setLoading(false);
    if (error) return setError("Não foi possível salvar o link.");
    toast.success("Link adicionado");
    onClose();
    router.refresh();
  }

  return (
    <Dialog open={open} onClose={onClose} title="Adicionar link">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Field label="Endereço" htmlFor="mat-url"><Input id="mat-url" name="url" type="url" placeholder="https://" autoFocus required /></Field>
        <Field label="Título" htmlFor="mat-title"><Input id="mat-title" name="title" maxLength={200} required /></Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" loading={loading}>Salvar</Button>
        </div>
      </form>
    </Dialog>
  );
}

interface YtMeta { video_id: string; title: string; channel: string | null; thumbnail_url: string }

function YouTubeDialog({ open, onClose, workspaceId, scopeColumn }: { open: boolean; onClose: () => void; workspaceId: string; scopeColumn: ScopeColumn }) {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [meta, setMeta] = useState<YtMeta | null>(null);
  const [title, setTitle] = useState("");
  const [fetching, setFetching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function reset() { setUrl(""); setMeta(null); setTitle(""); setError(null); }
  function close() { reset(); onClose(); }

  async function lookup(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const id = parseYouTubeId(url);
    if (!id) return setError("Não reconheci esse link. Cole o endereço de um vídeo do YouTube.");
    setFetching(true);
    try {
      const res = await fetch(`/api/youtube?id=${id}`);
      if (res.ok) {
        const data = (await res.json()) as YtMeta;
        setMeta(data);
        setTitle(data.title);
      } else {
        // Vídeo privado/indisponível ou serviço fora do ar: permite salvar mesmo assim, com título manual.
        setMeta({ video_id: id, title: "", channel: null, thumbnail_url: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` });
        setError("Não consegui buscar os dados do vídeo. Você ainda pode salvá-lo informando um título.");
      }
    } catch {
      setError("Sem conexão para buscar o vídeo. Tente novamente.");
    } finally {
      setFetching(false);
    }
  }

  async function save() {
    if (!meta) return;
    const finalTitle = title.trim();
    if (!finalTitle) return setError("Informe um título para o vídeo.");
    setSaving(true);
    const { error } = await createClient().from("materials").insert({
      workspace_id: workspaceId, ...scopeColumn, kind: "youtube", title: finalTitle,
      url: `https://www.youtube.com/watch?v=${meta.video_id}`,
      metadata: { video_id: meta.video_id, channel: meta.channel, thumbnail_url: meta.thumbnail_url },
    });
    setSaving(false);
    if (error) return setError("Não foi possível salvar o vídeo.");
    toast.success("Vídeo adicionado");
    close();
    router.refresh();
  }

  return (
    <Dialog open={open} onClose={close} title="Adicionar vídeo do YouTube" description="O vídeo é incorporado pelo player oficial do YouTube.">
      <div className="space-y-4">
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <form onSubmit={lookup} className="flex gap-2">
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" aria-label="Link do vídeo" autoFocus />
          <Button type="submit" variant="outline" loading={fetching}>Buscar</Button>
        </form>
        {meta && (
          <div className="space-y-3 rounded-lg border p-3">
            <div className="flex gap-3">
              <img src={meta.thumbnail_url} alt="" className="h-20 w-36 shrink-0 rounded-md object-cover" />
              <div className="min-w-0 flex-1 space-y-1 text-sm">
                <p className="text-muted-foreground">{meta.channel ?? "Canal não identificado"}</p>
                <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} aria-label="Título" placeholder="Título" />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={close}>Cancelar</Button>
              <Button onClick={save} loading={saving}>Adicionar</Button>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}
