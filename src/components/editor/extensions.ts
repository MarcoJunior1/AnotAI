import * as Y from "yjs";
import { getSchema, type JSONContent } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import { prosemirrorJSONToYDoc } from "@tiptap/y-tiptap";
import { common, createLowlight } from "lowlight";
import { Callout } from "./callout";
import { CommentAnchor } from "./comment-anchor";

const lowlight = createLowlight(common);

/** Nome do fragmento Yjs usado pelo Tiptap (padrão da extensão Collaboration). */
export const YJS_FIELD = "default";

/** Extensões de conteúdo, iguais no editor ao vivo, na prévia de versões e na geração do estado inicial. */
export function contentExtensions() {
  return [
    // undoRedo fora: com colaboração, desfazer/refazer vem do Yjs e só desfaz as alterações da própria pessoa.
    StarterKit.configure({
      codeBlock: false,
      undoRedo: false,
      link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: "noopener noreferrer nofollow", target: "_blank" } },
    }),
    CodeBlockLowlight.configure({ lowlight }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Table.configure({ resizable: false }),
    TableRow, TableHeader, TableCell,
    Callout,
    CommentAnchor,
  ];
}

const EMPTY_DOC: JSONContent = { type: "doc", content: [{ type: "paragraph" }] };

/** Converte o JSON salvo (Etapa 2) no estado Yjs inicial. Usado só na 1ª abertura colaborativa. */
export function createSeedFromJson(json: unknown): Uint8Array {
  const schema = getSchema(contentExtensions());
  try {
    return Y.encodeStateAsUpdate(prosemirrorJSONToYDoc(schema, json, YJS_FIELD));
  } catch {
    return Y.encodeStateAsUpdate(prosemirrorJSONToYDoc(schema, EMPTY_DOC, YJS_FIELD));
  }
}
