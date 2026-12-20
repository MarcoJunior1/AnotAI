"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ExternalLink, FileText, Link2, Youtube } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { Material } from "@/lib/data/library-types";
import { Button } from "@/components/ui/button";

type Row = Pick<Material, "id" | "kind" | "title" | "url" | "storage_path" | "mime_type" | "metadata">;
type Viewer = { kind: "pdf" | "image" | "youtube"; title: string; src: string } | null;

/** Material de estudo ao lado do cronômetro: lista os materiais da aula/disciplina e mostra PDF, imagem ou vídeo ali mesmo. */
export function MaterialPane({ lessonId, disciplineId }: { lessonId: string | null; disciplineId: string | null }) {
  const supabase = useMemo(() => createClient(), []);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [viewer, setViewer] = useState<Viewer>(null);

  useEffect(() => {
    setViewer(null);
    if (!lessonId && !disciplineId) return setRows(null);
    let alive = true;
    const q = supabase.from("materials").select("id, kind, title, url, storage_path, mime_type, metadata").is("deleted_at", null).order("created_at", { ascending: false });
    void (lessonId ? q.eq("lesson_id", lessonId) : q.eq("discipline_id", disciplineId!)).then(({ data }) => { if (alive) setRows((data ?? []) as Row[]); });
    return () => { alive = false; };
  }, [supabase, lessonId, disciplineId]);

  async function open(m: Row) {
    if (m.kind === "youtube" && m.metadata.video_id) return setViewer({ kind: "youtube", title: m.title, src: `https://www.youtube-nocookie.com/embed/${m.metadata.video_id}` });
    if (m.kind === "link" && m.url) return void window.open(m.url, "_blank", "noopener,noreferrer");
    if (m.kind === "file" && m.storage_path) {
      const { data, error } = await supabase.storage.from("materials").createSignedUrl(m.storage_path, 600);
      if (error || !data) return void toast.error("Não foi possível abrir o arquivo.");
      if (m.mime_type === "application/pdf") return setViewer({ kind: "pdf", title: m.title, src: data.signedUrl });
      if (m.mime_type?.startsWith("image/")) return setViewer({ kind: "image", title: m.title, src: data.signedUrl });
      window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    }
  }

  if (!lessonId && !disciplineId) {
    return <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">Nenhuma aula ou disciplina escolhida. Escolha uma ao iniciar para ter os materiais por perto.</p>;
  }
  const href = lessonId ? `/biblioteca/aulas/${lessonId}` : `/biblioteca/disciplinas/${disciplineId}`;
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-sans text-sm font-semibold">Material</h3>
        <Link href={href} target="_blank" className="inline-flex items-center gap-1 text-xs text-primary hover:underline dark:text-secondary">Abrir {lessonId ? "a aula" : "a disciplina"} <ExternalLink className="size-3" aria-hidden /></Link>
      </div>
      {rows === null ? <p className="text-sm text-muted-foreground">Carregando…</p>
        : rows.length === 0 ? <p className="text-sm text-muted-foreground">Ainda não há materiais aqui.</p>
        : (
          <ul className="space-y-1">
            {rows.map((m) => (
              <li key={m.id}>
                <button type="button" onClick={() => void open(m)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted">
                  {m.kind === "youtube" ? <Youtube className="size-4 shrink-0 text-primary" /> : m.kind === "link" ? <Link2 className="size-4 shrink-0 text-primary" /> : <FileText className="size-4 shrink-0 text-primary" />}
                  <span className="truncate">{m.title}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      {viewer && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-muted-foreground"><span className="truncate">{viewer.title}</span><Button variant="ghost" size="sm" onClick={() => setViewer(null)}>Fechar</Button></div>
          {viewer.kind === "image" && <img src={viewer.src} alt={viewer.title} className="max-h-[50dvh] w-full rounded-md object-contain" />}
          {viewer.kind === "pdf" && <iframe src={viewer.src} title={viewer.title} className="h-[55dvh] w-full rounded-md border" />}
          {viewer.kind === "youtube" && (
            <div className="aspect-video overflow-hidden rounded-md">
              <iframe src={viewer.src} title={viewer.title} className="size-full" allow="accelerometer; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
