import { readFileSync, existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chunkSections } from "./chunking";
import { extractFile } from "./extract";

const FIX = new URL("./__fixtures__", import.meta.url).pathname;
const has = (f: string) => existsSync(`${FIX}/${f}`);

describe("extractFile", () => {
  it.runIf(has("aula.pdf"))("PDF: texto por página, para citar a página certa", async () => {
    const r = await extractFile(new Uint8Array(readFileSync(`${FIX}/aula.pdf`)), "application/pdf");
    expect("sections" in r).toBe(true);
    if (!("sections" in r)) return;
    expect(r.sections.map((s) => s.page)).toEqual([1, 2]);
    const chunks = chunkSections(r.sections);
    expect(chunks.find((c) => c.content.includes("Flexbox"))?.page).toBe(2);
    expect(chunks.find((c) => c.content.includes("semantico"))?.page).toBe(1);
  });
  it.runIf(has("notas.docx"))("Word (.docx)", async () => {
    const r = await extractFile(new Uint8Array(readFileSync(`${FIX}/notas.docx`)), "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    expect("sections" in r && r.sections[0].text).toContain("Seletores de classe");
  });
  it("PDF sem texto (escaneado) é marcado como não suportado, sem fingir leitura", async () => {
    // PDF mínimo válido com página em branco
    const blank = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R/Size 4>>\n%%EOF";
    const r = await extractFile(new TextEncoder().encode(blank), "application/pdf");
    expect("unsupported" in r).toBe(true);
  });
  it("imagens e formatos desconhecidos são recusados com motivo claro", async () => {
    expect(await extractFile(new Uint8Array([1, 2, 3]), "image/png")).toMatchObject({ unsupported: expect.stringContaining("OCR") });
    expect(await extractFile(new Uint8Array([1, 2, 3]), "application/vnd.ms-powerpoint")).toHaveProperty("unsupported");
  });
  it("texto puro e markdown", async () => {
    const r = await extractFile(new TextEncoder().encode("# Título\n\nConteúdo de estudo suficiente para indexar."), "text/markdown");
    expect("sections" in r).toBe(true);
  });
});
