import { z } from "zod";

const optionalText = (max: number) =>
  z.string().trim().max(max, `Máximo de ${max} caracteres`).optional().transform((v) => (v ? v : null));

const optionalUrl = z
  .string()
  .trim()
  .max(500, "Endereço muito longo")
  .optional()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || /^https?:\/\/\S+$/i.test(v), "Use um endereço começando com http:// ou https://");

const optionalDate = z
  .string()
  .optional()
  .transform((v) => (v ? v : null));

export const courseSchema = z
  .object({
    title: z.string().trim().min(1, "Dê um nome ao curso").max(160, "Nome muito longo"),
    description: optionalText(2000),
    category: optionalText(80),
    provider: optionalText(120),
    external_url: optionalUrl,
    start_date: optionalDate,
    target_end_date: optionalDate,
    status: z.enum(["planned", "in_progress", "paused", "completed"]),
  })
  .refine((v) => !v.start_date || !v.target_end_date || v.target_end_date >= v.start_date, {
    message: "A data prevista de conclusão não pode ser anterior ao início",
    path: ["target_end_date"],
  });

export const disciplineSchema = z.object({
  title: z.string().trim().min(1, "Dê um nome à disciplina").max(160, "Nome muito longo"),
  description: optionalText(2000),
  course_id: z.string().uuid().nullable().optional().transform((v) => v ?? null),
});

export const titleSchema = z.string().trim().min(1, "O título não pode ficar vazio").max(160, "Título muito longo");

export const linkMaterialSchema = z.object({
  title: z.string().trim().min(1, "Dê um título ao link").max(200, "Título muito longo"),
  url: z.string().trim().regex(/^https?:\/\/\S+$/i, "Use um endereço começando com http:// ou https://").max(500),
});

/** Extrai o ID de um vídeo do YouTube de formatos comuns de URL. */
export function parseYouTubeId(input: string): string | null {
  try {
    const url = new URL(input.trim());
    const host = url.hostname.replace(/^www\.|^m\./, "");
    let id: string | null = null;
    if (host === "youtu.be") id = url.pathname.slice(1).split("/")[0];
    else if (host === "youtube.com" || host === "youtube-nocookie.com") {
      if (url.pathname === "/watch") id = url.searchParams.get("v");
      else {
        const m = url.pathname.match(/^\/(embed|shorts|live|v)\/([^/?]+)/);
        if (m) id = m[2];
      }
    }
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const ALLOWED_MIME: Record<string, string> = {
  "application/pdf": "PDF",
  "image/png": "Imagem",
  "image/jpeg": "Imagem",
  "image/webp": "Imagem",
  "image/gif": "Imagem",
  "text/plain": "Texto",
  "text/markdown": "Texto",
  "text/csv": "Planilha",
  "application/msword": "Documento",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "Documento",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "Apresentação",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "Planilha",
};

export function validateFile(file: File): string | null {
  if (file.size > MAX_FILE_BYTES) return `“${file.name}” passa de 25 MB.`;
  if (file.size === 0) return `“${file.name}” está vazio.`;
  if (!ALLOWED_MIME[file.type]) return `“${file.name}”: tipo de arquivo não permitido.`;
  return null;
}
