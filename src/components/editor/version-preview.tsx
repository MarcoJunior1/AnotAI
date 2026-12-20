"use client";

import { EditorContent, useEditor, type JSONContent } from "@tiptap/react";
import { contentExtensions } from "./extensions";

/** Prévia somente leitura de uma versão antiga. */
export function VersionPreview({ content }: { content: JSONContent }) {
  const editor = useEditor({
    immediatelyRender: false,
    editable: false,
    content,
    extensions: contentExtensions(),
    editorProps: { attributes: { class: "note-prose text-sm", "aria-label": "Prévia da versão" } },
  }, [content]);
  return <EditorContent editor={editor} />;
}
