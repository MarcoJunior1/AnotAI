import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Metadados públicos de um vídeo do YouTube via oEmbed (sem chave de API).
 * Só aceita o ID (11 caracteres) e monta a URL aqui: o cliente nunca escolhe o destino da requisição.
 * Duração não está disponível no oEmbed; exigiria a YouTube Data API (YOUTUBE_API_KEY), ainda não configurada.
 */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const id = request.nextUrl.searchParams.get("id") ?? "";
  if (!/^[\w-]{11}$/.test(id)) return NextResponse.json({ error: "invalid_id" }, { status: 400 });

  const target = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}&format=json`;
  try {
    const res = await fetch(target, { signal: AbortSignal.timeout(6000), next: { revalidate: 86400 } });
    if (!res.ok) return NextResponse.json({ error: "not_found" }, { status: 404 });
    const meta = (await res.json()) as { title?: string; author_name?: string };
    return NextResponse.json({
      video_id: id,
      title: meta.title ?? "Vídeo do YouTube",
      channel: meta.author_name ?? null,
      thumbnail_url: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    });
  } catch {
    return NextResponse.json({ error: "unavailable" }, { status: 502 });
  }
}
