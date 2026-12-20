import { Mark, mergeAttributes } from "@tiptap/core";

/**
 * Marca que liga um trecho do texto a uma thread de comentários (threadId = comments.anchor_id).
 * Fica dentro do próprio documento, então viaja junto com o texto na edição colaborativa e acompanha
 * o trecho quando ele é movido ou editado. Se o trecho for apagado, a thread aparece como "trecho removido".
 */
export const CommentAnchor = Mark.create({
  name: "commentAnchor",
  inclusive: false,
  excludes: "", // trechos podem ter mais de uma thread sobreposta
  addAttributes() {
    return {
      threadId: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-comment-thread"),
        renderHTML: (attrs) => (attrs.threadId ? { "data-comment-thread": attrs.threadId } : {}),
      },
    };
  },
  parseHTML() { return [{ tag: "span[data-comment-thread]" }]; },
  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { class: "comment-anchor" }), 0];
  },
});
