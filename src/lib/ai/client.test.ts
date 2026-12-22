import { describe, expect, it } from "vitest";
import { readNdjson } from "./client";

function res(chunks: string[]) {
  const enc = new TextEncoder();
  return new Response(new ReadableStream({ start(c) { chunks.forEach((x) => c.enqueue(enc.encode(x))); c.close(); } }));
}

describe("readNdjson", () => {
  it("junta linhas partidas entre pedaços e aceita o último sem quebra", async () => {
    const out: unknown[] = [];
    for await (const ev of readNdjson(res(['{"t":"delta","te', 'xt":"a"}\n{"t":"delta","text":"b"}\n', '{"t":"done"}']))) out.push(ev);
    expect(out).toEqual([{ t: "delta", text: "a" }, { t: "delta", text: "b" }, { t: "done" }]);
  });
  it("ignora linha corrompida sem derrubar o fluxo", async () => {
    const out: unknown[] = [];
    for await (const ev of readNdjson(res(['lixo\n{"ok":1}\n']))) out.push(ev);
    expect(out).toEqual([{ ok: 1 }]);
  });
  it("preserva acentos divididos no meio de um caractere", async () => {
    const bytes = new TextEncoder().encode('{"t":"delta","text":"ação"}\n');
    const out: any[] = [];
    const r = new Response(new ReadableStream({ start(c) { c.enqueue(bytes.slice(0, 22)); c.enqueue(bytes.slice(22)); c.close(); } }));
    for await (const ev of readNdjson<any>(r)) out.push(ev);
    expect(out[0].text).toBe("ação");
  });
});
