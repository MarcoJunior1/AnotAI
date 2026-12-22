type Mark = { type: "bold" | "italic" | "code" };
type Inline = { type: "text"; text: string; marks?: Mark[] };
export interface TiptapNode { type: string; attrs?: Record<string, unknown>; content?: (TiptapNode | Inline)[] }
export interface TiptapDoc { type: "doc"; content: TiptapNode[] }

/** **negrito**, *itálico* e `código` em linha. */
export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  const re = /(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`)/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push({ type: "text", text: text.slice(last, m.index) });
    const tok = m[0];
    if (tok.startsWith("**")) out.push({ type: "text", text: tok.slice(2, -2), marks: [{ type: "bold" }] });
    else if (tok.startsWith("`")) out.push({ type: "text", text: tok.slice(1, -1), marks: [{ type: "code" }] });
    else out.push({ type: "text", text: tok.slice(1, -1), marks: [{ type: "italic" }] });
    last = m.index! + tok.length;
  }
  if (last < text.length) out.push({ type: "text", text: text.slice(last) });
  return out.filter((n) => n.text.length > 0);
}

const para = (text: string): TiptapNode => ({ type: "paragraph", content: parseInline(text) });

/**
 * Markdown simples (títulos #, listas -/1., parágrafos) → JSON do Tiptap compatível com o editor.
 * Só gera nós que o editor conhece. Devolve também o texto simples usado na busca e na IA.
 */
export function markdownToTiptap(md: string): { content: TiptapDoc; text: string } {
  const lines = md.replace(/\r/g, "").split("\n");
  const nodes: TiptapNode[] = [];
  let list: { kind: "bulletList" | "orderedList"; items: string[] } | null = null;
  let buf: string[] = [];
  const flushPara = () => { if (buf.length) { nodes.push(para(buf.join(" "))); buf = []; } };
  const flushList = () => {
    if (!list) return;
    nodes.push({ type: list.kind, content: list.items.map((t) => ({ type: "listItem", content: [para(t)] })) });
    list = null;
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    const h = /^(#{1,3})\s+(.+)$/.exec(line);
    const ul = /^\s*[-*•]\s+(.+)$/.exec(line);
    const ol = /^\s*\d+[.)]\s+(.+)$/.exec(line);
    if (!line.trim()) { flushPara(); flushList(); continue; }
    if (h) { flushPara(); flushList(); nodes.push({ type: "heading", attrs: { level: h[1].length }, content: parseInline(h[2]) }); continue; }
    if (ul || ol) {
      flushPara();
      const kind = ul ? "bulletList" : "orderedList";
      if (list && list.kind !== kind) flushList();
      list ??= { kind, items: [] };
      list.items.push((ul ?? ol)![1]);
      continue;
    }
    flushList();
    buf.push(line.trim());
  }
  flushPara(); flushList();
  if (nodes.length === 0) nodes.push({ type: "paragraph" });

  const text = lines.map((l) => l.replace(/^#{1,3}\s+/, "").replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").replace(/(\*\*|\*|`)/g, "")).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { content: { type: "doc", content: nodes }, text };
}

/** JSON do Tiptap → seções com título, para chunking com contexto ("em qual título está este trecho"). */
export function tiptapToSections(doc: unknown): { heading: string | null; text: string }[] {
  const sections: { heading: string | null; text: string }[] = [];
  let heading: string | null = null;
  let lines: string[] = [];
  const flush = () => { if (lines.join("").trim()) sections.push({ heading, text: lines.join("\n\n") }); lines = []; };
  const textOf = (n: any): string => {
    if (!n) return "";
    if (typeof n.text === "string") return n.text;
    const kids: any[] = n.content ?? [];
    if (n.type === "tableRow") return kids.map(textOf).join(" | ");
    if (n.type === "hardBreak") return "\n";
    return kids.map(textOf).join(["listItem", "tableCell", "tableHeader"].includes(n.type) ? "" : "");
  };
  const walk = (n: any) => {
    if (!n) return;
    if (n.type === "heading") { flush(); heading = textOf(n).trim().slice(0, 200) || null; return; }
    if (n.type === "bulletList" || n.type === "orderedList" || n.type === "taskList") {
      for (const it of n.content ?? []) lines.push(`- ${textOf(it).trim()}`);
      return;
    }
    if (["paragraph", "codeBlock", "blockquote", "callout", "table"].includes(n.type)) {
      const t = n.type === "table" ? (n.content ?? []).map(textOf).join("\n") : textOf(n);
      if (t.trim()) lines.push(t.trim());
      return;
    }
    for (const k of n.content ?? []) walk(k);
  };
  walk(doc);
  flush();
  return sections;
}
