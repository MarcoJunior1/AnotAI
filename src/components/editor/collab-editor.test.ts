// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { Editor, type JSONContent } from "@tiptap/core";
import Collaboration from "@tiptap/extension-collaboration";
import { contentExtensions, createSeedFromJson } from "./extensions";

const SAMPLE: JSONContent = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Fundamentos" }] },
    { type: "paragraph", content: [{ type: "text", text: "HTML e " }, { type: "text", marks: [{ type: "bold" }], text: "CSS" }] },
    { type: "taskList", content: [{ type: "taskItem", attrs: { checked: true }, content: [{ type: "paragraph", content: [{ type: "text", text: "Ler" }] }] }] },
    { type: "callout", content: [{ type: "paragraph", content: [{ type: "text", text: "Atenção" }] }] },
  ],
};

function makeEditor(doc: Y.Doc) {
  return new Editor({ element: document.createElement("div"), extensions: [...contentExtensions(), Collaboration.configure({ document: doc })] });
}
/** liga dois Y.Docs como o provider faz: cada atualização local vai ao outro */
function link(a: Y.Doc, b: Y.Doc) {
  const origin = {};
  a.on("update", (u: Uint8Array, o: unknown) => { if (o !== origin) Y.applyUpdate(b, u, origin); });
  b.on("update", (u: Uint8Array, o: unknown) => { if (o !== origin) Y.applyUpdate(a, u, origin); });
}

describe("editor colaborativo (Tiptap + Yjs)", () => {
  it("converte o JSON salvo na Etapa 2 para Yjs sem perder blocos nem marcas", () => {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, createSeedFromJson(SAMPLE));
    const ed = makeEditor(doc);
    // o Tiptap acrescenta um parágrafo vazio no fim quando o último bloco não é parágrafo (comportamento do editor)
    const json = ed.getJSON();
    const last = json.content?.[json.content.length - 1];
    if (last?.type === "paragraph" && !last.content) json.content!.pop();
    expect(json).toEqual(SAMPLE);
    ed.destroy();
  });

  it("JSON inválido cai para um documento vazio em vez de quebrar a abertura", () => {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, createSeedFromJson({ type: "doc", content: [{ type: "naoexiste" }] }));
    const ed = makeEditor(doc);
    expect(ed.getJSON().content?.[0]?.type).toBe("paragraph");
    ed.destroy();
  });

  it("dois editores convergem e a marca de comentário chega ao outro", () => {
    const d1 = new Y.Doc(), d2 = new Y.Doc();
    Y.applyUpdate(d1, createSeedFromJson(SAMPLE));
    Y.applyUpdate(d2, createSeedFromJson(SAMPLE)); // mesmo estado inicial só para o teste; no app vem do log
    // estados iniciais independentes duplicariam o texto: o app evita isso semeando uma única vez
    const d3 = new Y.Doc();
    Y.applyUpdate(d3, Y.encodeStateAsUpdate(d1));
    link(d1, d3);
    const e1 = makeEditor(d1), e3 = makeEditor(d3);

    e1.commands.insertContentAt(1, "Novo ");
    e3.commands.insertContentAt(e3.state.doc.content.size - 1, "fim");
    expect(e1.getText()).toBe(e3.getText());
    expect(e1.getText()).toContain("Novo Fundamentos");

    // comentário em "Novo": marca criada em e1 aparece em e3
    e1.chain().setTextSelection({ from: 1, to: 5 }).setMark("commentAnchor", { threadId: "11111111-1111-1111-1111-111111111111" }).run();
    const marked = JSON.stringify(e3.getJSON());
    expect(marked).toContain("11111111-1111-1111-1111-111111111111");
    expect(e1.getJSON()).toEqual(e3.getJSON());

    // duas threads sobrepostas no mesmo trecho convivem
    e3.chain().setTextSelection({ from: 1, to: 5 }).setMark("commentAnchor", { threadId: "22222222-2222-2222-2222-222222222222" }).run();
    const ids = JSON.stringify(e1.getJSON());
    expect(ids).toContain("11111111-1111-1111-1111-111111111111");
    expect(ids).toContain("22222222-2222-2222-2222-222222222222");
    [e1, e3].forEach((e) => e.destroy());
    void d2;
  });

  it("restaurar versão (setContent) propaga a todos", () => {
    const d1 = new Y.Doc(), d2 = new Y.Doc();
    Y.applyUpdate(d1, createSeedFromJson(SAMPLE));
    Y.applyUpdate(d2, Y.encodeStateAsUpdate(d1));
    link(d1, d2);
    const e1 = makeEditor(d1), e2 = makeEditor(d2);
    const old: JSONContent = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "versão antiga" }] }] };
    e1.chain().setContent(old, { emitUpdate: true }).run();
    expect(e2.getJSON()).toEqual(old);
    [e1, e2].forEach((e) => e.destroy());
  });
});
