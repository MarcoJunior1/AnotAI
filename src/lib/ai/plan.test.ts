import { describe, expect, it } from "vitest";
import { conceptStats, shuffle, validateCards, validateQuiz } from "./generation";
import { describePlan, validatePlan, type PlanContext } from "./plan";
import type { RetrievedChunk } from "./retrieval";

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const A = U(1), B = U(2), COURSE = U(10), DISC = U(20), DISC2 = U(21), UNIT = U(30), LESSON = U(40), DOC = U(50), TASK = U(60);

function ctx(): PlanContext {
  return {
    ids: {
      course: new Set([COURSE]), discipline: new Set([DISC, DISC2]), unit: new Set([UNIT]), lesson: new Set([LESSON]),
      document: new Set([DOC]), task: new Set([TASK]),
    },
    members: new Set([A, B]),
    titles: new Map([[COURSE, "Web"], [DISC, "HTML"], [DISC2, "CSS"], [UNIT, "Base"], [LESSON, "Tags"], [DOC, "Notas"], [TASK, "Estudar"]]),
    parents: new Map([[DISC, COURSE], [UNIT, DISC], [LESSON, UNIT]]),
  };
}

describe("validatePlan", () => {
  it("aceita plano com itens temporários referenciados depois de criados", () => {
    const r = validatePlan([
      { op: "create_discipline", temp: "$d", title: "JS", course: COURSE, why: "novo assunto" },
      { op: "create_unit", temp: "$u", title: "Intro", discipline: "$d" },
      { op: "create_lesson", title: "Variáveis", unit: "$u" },
      { op: "move", entity: "lesson", id: LESSON, parent: "$u" },
      { op: "create_task", title: "Revisar", assignee: B, due_date: "2027-02-01", discipline: "$d" },
    ], ctx());
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.plan.labels[COURSE]).toBe("Web");
  });
  it("recusa referência a temp criado DEPOIS ou de tipo errado", () => {
    expect(validatePlan([{ op: "create_unit", title: "X", discipline: "$d" }, { op: "create_discipline", temp: "$d", title: "D" }], ctx()).ok).toBe(false);
    const r = validatePlan([{ op: "create_course", temp: "$c", title: "C" }, { op: "create_unit", title: "X", discipline: "$c" }], ctx());
    expect(r.ok).toBe(false);
  });
  it("recusa ids que não pertencem ao espaço, tipos trocados e membros de fora", () => {
    expect(validatePlan([{ op: "rename", entity: "course", id: U(999), title: "x" }], ctx()).ok).toBe(false);
    expect(validatePlan([{ op: "rename", entity: "course", id: DISC, title: "x" }], ctx()).ok).toBe(false);
    expect(validatePlan([{ op: "create_task", title: "t", assignee: U(777) }], ctx()).ok).toBe(false);
    expect(validatePlan([{ op: "update_task", id: TASK, assignee: U(777) }], ctx()).ok).toBe(false);
  });
  it("não existe operação de exclusão", () => {
    for (const op of ["delete_course", "delete", "drop_discipline", "purge"]) {
      expect(validatePlan([{ op, id: COURSE }], ctx()).ok).toBe(false);
    }
  });
  it("valida eventos: fim antes do início, duração e participantes", () => {
    const base = { op: "create_event", title: "Chamada", starts_at: "2027-01-20T19:00:00-03:00" };
    expect(validatePlan([{ ...base, ends_at: "2027-01-20T18:00:00-03:00" }], ctx()).ok).toBe(false);
    expect(validatePlan([{ ...base, ends_at: "2027-01-21T19:00:00-03:00" }], ctx()).ok).toBe(false);
    expect(validatePlan([{ ...base, ends_at: "2027-01-20T20:30:00-03:00", participants: [A, U(5)] }], ctx()).ok).toBe(false);
    expect(validatePlan([{ ...base, ends_at: "2027-01-20T20:30:00-03:00", participants: [A, B] }], ctx()).ok).toBe(true);
  });
  it("descarta operações inúteis e avisa quando não sobra nada", () => {
    const r = validatePlan([{ op: "rename", entity: "discipline", id: DISC, title: "HTML" }, { op: "move", entity: "unit", id: UNIT, parent: DISC }], ctx());
    expect(r.ok).toBe(false);
    const r2 = validatePlan([{ op: "rename", entity: "discipline", id: DISC, title: "HTML" }, { op: "rename", entity: "discipline", id: DISC2, title: "CSS 3" }], ctx());
    expect(r2.ok && r2.dropped).toBe(1);
  });
  it("converte o texto da anotação em JSON do Tiptap no servidor", () => {
    const r = validatePlan([{ op: "create_document", title: "Resumo", text: "# A\n\nTexto", lesson: LESSON }], ctx());
    expect(r.ok).toBe(true);
    if (r.ok) {
      const op = r.plan.operations[0] as any;
      expect(op.content.type).toBe("doc");
      expect(op.text).toContain("Texto");
    }
  });
  it("limita a 60 operações e exige anotação em UM pai", () => {
    const many = Array.from({ length: 61 }, (_, i) => ({ op: "create_course", title: `C${i}` }));
    expect(validatePlan(many, ctx()).ok).toBe(false);
    expect(validatePlan([{ op: "create_document", title: "x", text: "y", lesson: LESSON, discipline: DISC }], ctx()).ok).toBe(false);
  });
  it("move de anotação exige parent_kind", () => {
    expect(validatePlan([{ op: "move", entity: "document", id: DOC, parent: LESSON }], ctx()).ok).toBe(false);
    expect(validatePlan([{ op: "move", entity: "document", id: DOC, parent: LESSON, parent_kind: "lesson" }], ctx()).ok).toBe(true);
  });
});

describe("describePlan", () => {
  it("gera prévia legível com nomes de itens existentes e novos", () => {
    const r = validatePlan([
      { op: "create_unit", temp: "$u", title: "Intro", discipline: DISC, why: "separar fundamentos" },
      { op: "move", entity: "lesson", id: LESSON, parent: "$u" },
      { op: "create_event", title: "Revisão", starts_at: "2027-01-20T22:00:00Z", ends_at: "2027-01-20T23:00:00Z" },
    ], ctx());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const items = describePlan(r.plan);
    expect(items[0]).toMatchObject({ group: "create", title: "Criar unidade “Intro”", detail: "em HTML", why: "separar fundamentos" });
    expect(items[1]).toMatchObject({ group: "move", title: "Mover aula “Tags”", detail: "para Intro" });
    expect(items[2].group).toBe("event");
  });
});

// ---------------------------------------------------------------------------
const chunk = (n: number): RetrievedChunk => ({
  embedding_id: n, source_type: "document", source_id: U(100 + n), source_title: `Doc ${n}`, page: n, heading: null,
  content: `conteúdo do trecho ${n}`, similarity: null, material_kind: null, mime_type: null,
});
const q = (o: Record<string, unknown> = {}) => ({ prompt: "Qual é a tag semântica?", options: ["div", "span", "article", "b"], correctIndex: 2, explanation: "x", concept: "Semântica", sourceN: 1, ...o });

describe("geração: validação do que o modelo devolve", () => {
  const seq = (n: number) => { let i = 0; return () => (i++ % n); };
  it("descarta pergunta com fonte inventada, alternativas repetidas ou prompt duplicado", () => {
    const r = validateQuiz({ title: "T", questions: [q(), q({ sourceN: 9 }), q({ options: ["a", "A", "b", "c"] }), q({ prompt: "qual é a tag semântica?" })] }, [chunk(1), chunk(2)]);
    expect(r.questions).toHaveLength(1);
    expect(r.questions[0]).toMatchObject({ source_id: U(101), source_page: 1 });
  });
  it("embaralha mantendo a resposta correta apontando para o mesmo texto", () => {
    for (let k = 0; k < 20; k++) {
      const r = validateQuiz({ questions: [q()] }, [chunk(1)], (n) => Math.floor(Math.random() * n));
      expect(r.questions[0].options[r.questions[0].correct_index]).toBe("article");
    }
    expect(shuffle([1, 2, 3, 4], seq(4))).toHaveLength(4);
  });
  it("resposta fora do formato vira lista vazia, sem estourar", () => {
    expect(validateQuiz("lixo", [chunk(1)]).questions).toEqual([]);
    expect(validateQuiz({ questions: [{ prompt: "x" }] }, [chunk(1)]).questions).toEqual([]);
    expect(validateCards({ cards: "nada" }, [chunk(1)])).toEqual([]);
  });
  it("flashcards: sem duplicatas e só com fonte válida", () => {
    const cards = validateCards({ cards: [
      { front: "O que é flexbox?", back: "Layout em eixo", concept: "Layout", sourceN: 1 },
      { front: "o que é flexbox?", back: "dup", sourceN: 1 },
      { front: "O que é grid?", back: "Layout em grade", sourceN: 5 },
    ] }, [chunk(1)]);
    expect(cards).toHaveLength(1);
  });
  it("estatísticas por conceito", () => {
    expect(conceptStats([{ concept: "A", correct: true }, { concept: "A", correct: false }, { concept: "B", correct: false }]))
      .toEqual([{ concept: "A", correct: 1, wrong: 1 }, { concept: "B", correct: 0, wrong: 1 }]);
  });
});
