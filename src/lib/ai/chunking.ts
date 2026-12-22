export interface TextChunk { content: string; page: number | null; heading: string | null }
export interface Section { heading: string | null; text: string; page?: number | null }

const clean = (s: string) => s.replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
const alnum = (s: string) => (s.match(/[\p{L}\p{N}]/gu) ?? []).length;

/** Quebra um parágrafo grande em frases e, se ainda sobrar, em pedaços de tamanho fixo. */
function splitLong(par: string, max: number): string[] {
  if (par.length <= max) return [par];
  const sentences = par.split(/(?<=[.!?…])\s+/);
  const out: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if (s.length > max) {
      if (cur) { out.push(cur); cur = ""; }
      for (let i = 0; i < s.length; i += max) out.push(s.slice(i, i + max));
      continue;
    }
    if ((cur + " " + s).trim().length > max) { out.push(cur); cur = s; } else cur = (cur ? cur + " " : "") + s;
  }
  if (cur) out.push(cur);
  return out;
}

/** Cauda do trecho anterior, cortada em limite de palavra, para dar continuidade ao próximo. */
function tail(text: string, n: number): string {
  if (n <= 0 || text.length <= n) return "";
  const slice = text.slice(-n);
  const sp = slice.indexOf(" ");
  return sp > 0 ? slice.slice(sp + 1) : slice;
}

export function chunkSections(sections: Section[], opts: { maxChars?: number; overlap?: number } = {}): TextChunk[] {
  const max = opts.maxChars ?? 1000;
  const overlap = opts.overlap ?? 150;
  const out: TextChunk[] = [];
  for (const sec of sections) {
    const pars = clean(sec.text).split(/\n{2,}/).flatMap((p) => splitLong(p.trim(), max)).filter(Boolean);
    const pieces: string[] = [];
    let cur = "";
    for (const p of pars) {
      if (cur && cur.length + 2 + p.length > max) { pieces.push(cur); cur = p; }
      else cur = cur ? `${cur}\n\n${p}` : p;
    }
    if (cur) pieces.push(cur);
    pieces.forEach((piece, i) => {
      const prefix = i > 0 ? tail(pieces[i - 1], overlap) : "";
      const content = (prefix ? `${prefix}\n\n` : "") + piece;
      if (alnum(content) >= 20) out.push({ content, page: sec.page ?? null, heading: sec.heading });
    });
  }
  return out;
}

export function chunkText(text: string, opts?: { maxChars?: number; overlap?: number; page?: number | null; heading?: string | null }): TextChunk[] {
  return chunkSections([{ heading: opts?.heading ?? null, text, page: opts?.page ?? null }], opts);
}

/** Estimativa grosseira de tokens (português ≈ 3,6 caracteres por token). */
export const estimateTokens = (chars: number) => Math.ceil(chars / 3.6);
