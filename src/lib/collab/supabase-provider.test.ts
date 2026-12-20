import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { SupabaseYjsProvider } from "./supabase-provider";
import { FakeBackend, makeClient, type FakeChannel } from "./fake-supabase";

const text = (p: SupabaseYjsProvider) => p.doc.getText("t").toString();
const settle = (ms = 600) => vi.advanceTimersByTimeAsync(ms);

function seedFor(content: string) {
  return () => {
    const d = new Y.Doc();
    d.getText("t").insert(0, content);
    return Y.encodeStateAsUpdate(d);
  };
}

describe("SupabaseYjsProvider", () => {
  let backend: FakeBackend;
  let providers: SupabaseYjsProvider[];
  let channelsOf: Map<SupabaseYjsProvider, FakeChannel[]>;

  async function open(id: string, seed = "") {
    const { client, channels } = makeClient(backend);
    const p = new SupabaseYjsProvider({
      supabase: client, workspaceId: "ws", documentId: "doc",
      user: { id, name: id, color: "#000" }, createSeed: seedFor(seed),
    });
    providers.push(p);
    channelsOf.set(p, channels);
    await p.connect();
    return p;
  }

  beforeEach(() => { vi.useFakeTimers(); backend = new FakeBackend(); providers = []; channelsOf = new Map(); });
  afterEach(() => { providers.forEach((p) => p.destroy()); vi.useRealTimers(); });

  it("semeia o log uma única vez quando duas pessoas abrem um documento antigo ao mesmo tempo", async () => {
    const [a, b] = await Promise.all([open("a", "texto do A"), open("b", "texto do B")]);
    await settle();
    expect(a.synced && b.synced).toBe(true);
    expect(text(a)).toBe(text(b));
    expect(["texto do A", "texto do B"]).toContain(text(a));   // um dos dois, nunca os dois concatenados
    expect(backend.rows).toHaveLength(1);
  });

  it("propaga edições por broadcast e as grava no banco", async () => {
    const a = await open("a", "base");
    const b = await open("b", "base");
    await settle();
    expect(a.status).toBe("live");

    a.doc.getText("t").insert(4, " + A");
    await settle(50);
    expect(text(b)).toBe("base + A");              // chegou antes mesmo de ir ao banco
    expect(a.saveStatus).toBe("pending");
    await settle();
    expect(a.saveStatus).toBe("saved");

    const c = await open("c");                      // quem abre depois lê só do banco
    await settle();
    expect(text(c)).toBe("base + A");
  });

  it("converge quando duas pessoas editam ao mesmo tempo", async () => {
    const a = await open("a", "meio");
    const b = await open("b", "meio");
    await settle();
    a.doc.getText("t").insert(0, "[A]");
    b.doc.getText("t").insert(4, "[B]");
    await settle();
    expect(text(a)).toBe(text(b));
    expect(text(a)).toContain("[A]");
    expect(text(a)).toContain("[B]");
    const fresh = await open("fresh");
    await settle();
    expect(text(fresh)).toBe(text(a));
  });

  it("não perde alterações quando a gravação falha: mantém pendente e reenvia", async () => {
    const a = await open("a", "x");
    await settle();
    backend.failInserts = 2;
    a.doc.getText("t").insert(1, "yz");
    await settle(500);
    expect(a.saveStatus).toBe("error");
    expect(a.hasUnsaved).toBe(true);
    await settle(10_000);                           // espera crescente: 2 s, 4 s
    expect(a.saveStatus).toBe("saved");
    expect(a.hasUnsaved).toBe(false);
    const fresh = await open("fresh");
    await settle();
    expect(text(fresh)).toBe("xyz");
  });

  it("sem canal Realtime a edição ainda vai ao banco; ao reconectar os demais recebem", async () => {
    const a = await open("a", "base");
    const b = await open("b", "base");
    await settle();
    const chA = channelsOf.get(a)![0];

    chA.drop();                                     // A perde a conexão em tempo real
    await settle(10);
    expect(a.status).toBe("offline");

    a.doc.getText("t").insert(4, " offline");
    await settle();
    expect(text(b)).toBe("base");                   // B não viu (sem broadcast)...
    expect(a.saveStatus).toBe("saved");             // ...mas o banco guardou

    chA.join();                                     // A volta: grava, relê e avisa com "resync"
    await settle();
    expect(a.status).toBe("live");
    expect(text(b)).toBe("base offline");
  });

  it("compacta o log sem perder conteúdo nem apagar linhas que não conhece", async () => {
    const a = await open("a", "0");
    const b = await open("b", "0");
    await settle();
    for (let i = 1; i <= 5; i++) {
      a.doc.getText("t").insert(a.doc.getText("t").length, String(i));
      await settle();
    }
    expect(backend.rows.length).toBeGreaterThanOrEqual(6);

    // B grava uma linha que A recebeu por broadcast, mas cujo id A não conhece
    b.doc.getText("t").insert(0, "B:");
    await settle();
    const bRowId = backend.rows[backend.rows.length - 1].id;

    await (a as unknown as { compact(): Promise<void> }).compact();
    await settle();
    expect(backend.rows.some((r) => r.id === bRowId)).toBe(true);
    expect(backend.rows.filter((r) => r.is_snapshot)).toHaveLength(1);
    expect(backend.rows.length).toBeLessThan(5);

    const fresh = await open("fresh");
    await settle();
    expect(text(fresh)).toBe("B:012345");
    expect(text(fresh)).toBe(text(a));
  });

  it("reporta o título alterado por outra pessoa", async () => {
    const a = await open("a");
    const b = await open("b");
    await settle();
    const seen: string[] = [];
    b.on("title", (t) => seen.push(t));
    a.broadcastTitle("Novo título");
    await settle(50);
    expect(seen).toEqual(["Novo título"]);
  });
});
