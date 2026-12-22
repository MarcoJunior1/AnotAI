import { notFound } from "next/navigation";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import { Breadcrumbs } from "@/components/library/breadcrumbs";
import { buttonVariants } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Material" };

/** Abre um material (usado pelas citações da IA). PDFs abrem direto na página citada. */
export default async function MaterialPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ page?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const supabase = await createClient();
  const { data: m } = await supabase.from("materials").select("id, title, kind, url, storage_path, mime_type, discipline_id, lesson_id").eq("id", id).is("deleted_at", null).maybeSingle();
  if (!m) notFound();
  const page = /^\d{1,5}$/.test(sp.page ?? "") ? Number(sp.page) : null;

  let fileUrl: string | null = null;
  if (m.kind === "file" && m.storage_path) {
    const { data } = await supabase.storage.from("materials").createSignedUrl(m.storage_path, 3600);
    fileUrl = data?.signedUrl ?? null;
  }
  const isPdf = m.mime_type === "application/pdf";
  const isImage = m.mime_type?.startsWith("image/");

  let back: { label: string; href: string } | null = null;
  if (m.discipline_id) back = { label: "Voltar à disciplina", href: `/biblioteca/disciplinas/${m.discipline_id}` };
  else if (m.lesson_id) back = { label: "Voltar à aula", href: `/biblioteca/aulas/${m.lesson_id}` };

  return (
    <div className="space-y-5">
      <Breadcrumbs items={[{ label: "Biblioteca", href: "/biblioteca" }, { label: m.title }]} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{m.title}</h1>
        <div className="flex gap-2">
          {back && <Link href={back.href} className={buttonVariants({ variant: "outline", size: "sm" })}>{back.label}</Link>}
          {(fileUrl || m.url) && <a href={(fileUrl ?? m.url)!} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "soft", size: "sm" })}><ExternalLink /> Abrir em nova aba</a>}
        </div>
      </div>
      {page && isPdf && <p className="text-sm text-muted-foreground">Mostrando a página {page}, usada como fonte pela IA.</p>}
      {fileUrl && isPdf ? (
        <iframe title={m.title} src={`${fileUrl}#page=${page ?? 1}`} className="h-[75dvh] w-full rounded-lg border bg-card" />
      ) : fileUrl && isImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={fileUrl} alt={m.title} className="max-h-[75dvh] rounded-lg border" />
      ) : (
        <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">Este material não tem visualização integrada. Use “Abrir em nova aba”.</p>
      )}
    </div>
  );
}
