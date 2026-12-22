import { chunkSections, type Section } from "./chunking";
import { tiptapToSections } from "./tiptap";

export type Extracted = { sections: Section[] } | { unsupported: string };

const ENTITIES: Record<string, string> = { "&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&apos;": "'" };
const decode = (s: string) => s.replace(/&(nbsp|amp|lt|gt|quot|apos|#39);/g, (m) => ENTITIES[m] ?? m)
  .replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(Number(d)));

/** HTML → texto legível, com títulos preservados como seções. Remove scripts, menus e rodapés. */
export function htmlToSections(html: string): { title: string | null; sections: Section[] } {
  const title = decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "").trim() || null;
  let body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html;
  body = body.replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form|iframe)[\s\S]*?<\/\1>/gi, " ");
  const main = /<(main|article)[^>]*>([\s\S]*?)<\/\1>/i.exec(body)?.[2];
  if (main && main.length > 400) body = main;

  const sections: Section[] = [];
  let heading: string | null = title;
  let acc: string[] = [];
  const flush = () => { const t = acc.join("\n\n").trim(); if (t) sections.push({ heading, text: t }); acc = []; };
  const parts = body.split(/(<h[1-3][^>]*>[\s\S]*?<\/h[1-3]>)/i);
  for (const part of parts) {
    const h = /^<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>$/i.exec(part);
    if (h) { flush(); heading = decode(h[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 200) || heading; continue; }
    const text = decode(part
      .replace(/<\/(p|div|li|tr|section|blockquote|pre|h[4-6])>/gi, "\n\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " "))
      .replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    if (text) acc.push(text);
  }
  flush();
  return { title, sections };
}

export async function extractPdf(data: Uint8Array): Promise<Extracted> {
  const { getDocumentProxy, extractText } = await import("unpdf");
  const pdf = await getDocumentProxy(data);
  const { text } = await extractText(pdf, { mergePages: false });
  const pages = Array.isArray(text) ? text : [text];
  const sections: Section[] = pages.map((t, i) => ({ heading: null, text: t, page: i + 1 })).filter((s) => s.text.trim().length > 0);
  const total = sections.reduce((n, s) => n + s.text.length, 0);
  if (total < 50) return { unsupported: "Este PDF não tem camada de texto (provavelmente é escaneado). A IA ainda não faz OCR." };
  return { sections };
}

export async function extractDocx(data: Uint8Array): Promise<Extracted> {
  const mammoth = await import("mammoth");
  const { value } = await mammoth.extractRawText({ buffer: Buffer.from(data) });
  if (value.trim().length < 20) return { unsupported: "Não encontrei texto neste documento." };
  return { sections: [{ heading: null, text: value }] };
}

export async function extractFile(data: Uint8Array, mime: string | null): Promise<Extracted> {
  switch (mime) {
    case "application/pdf": return extractPdf(data);
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document": return extractDocx(data);
    case "text/plain": case "text/markdown": case "text/csv": {
      const text = new TextDecoder("utf-8").decode(data);
      return text.trim().length < 20 ? { unsupported: "Arquivo sem texto suficiente." } : { sections: [{ heading: null, text }] };
    }
    case "image/png": case "image/jpeg": case "image/webp": case "image/gif":
      return { unsupported: "Imagens ainda não são lidas pela IA (sem OCR)." };
    default:
      return { unsupported: "Este formato ainda não é lido pela IA. Use PDF, .docx ou texto." };
  }
}

export function documentSections(content: unknown, contentText: string): Section[] {
  const sections = tiptapToSections(content);
  if (sections.length) return sections;
  return contentText.trim() ? [{ heading: null, text: contentText }] : [];
}

export { chunkSections };
