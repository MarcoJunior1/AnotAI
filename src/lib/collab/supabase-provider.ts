import * as Y from "yjs";
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from "y-protocols/awareness";
import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import { fromBase64, toBase64 } from "./base64";

/**
 * Provider Yjs sobre Supabase.
 *
 *  - Tempo real: cada atualização local é enviada por Realtime Broadcast (canal PRIVADO, protegido por RLS).
 *  - Durabilidade: as mesmas atualizações são gravadas, em lotes, no log `document_updates`. É o log que
 *    manda: ao abrir ou reconectar, o cliente relê tudo e aplica (Yjs é idempotente, aplicar duas vezes
 *    não faz mal). Assim ninguém perde alterações mesmo se o broadcast falhar.
 *  - Compactação: quando o log cresce, o cliente troca as linhas que conhece por um único snapshot.
 *  - Presença: protocolo de awareness do Yjs (cursores, seleção e quem está no documento).
 */

export type ProviderStatus = "connecting" | "live" | "offline";
export type SaveStatus = "saved" | "pending" | "error";

interface Events {
  status: ProviderStatus;
  save: SaveStatus;
  synced: boolean;
  title: string;
  "local-change": void;
  "load-error": string;
}
type Handler<K extends keyof Events> = (value: Events[K]) => void;

export interface ProviderOptions {
  supabase: SupabaseClient;
  workspaceId: string;
  documentId: string;
  user: { id: string; name: string; color: string };
  /** Estado Yjs inicial, gerado do JSON do Tiptap. Só é usado na 1ª abertura de um documento antigo. */
  createSeed: () => Uint8Array;
}

const FLUSH_DELAY_MS = 400;
const MAX_BROADCAST_CHARS = 200_000;     // acima disso o broadcast pode ser recusado; o banco cobre
const COMPACT_ON_LOAD = 50;               // linhas
const COMPACT_DURING_SESSION = 300;       // linhas conhecidas
const PAGE = 1000;

export class SupabaseYjsProvider {
  readonly doc = new Y.Doc();
  readonly awareness = new Awareness(this.doc);

  status: ProviderStatus = "connecting";
  saveStatus: SaveStatus = "saved";
  /** true depois que o estado do banco foi carregado: só então o documento pode ser editado. */
  synced = false;

  private readonly o: ProviderOptions;
  private channel: RealtimeChannel | null = null;
  private joined = false;
  private destroyed = false;

  private pending: Uint8Array[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | undefined;
  private flushing = false;
  private retryMs = 1000;
  private resyncHint = false;
  private knownIds = new Set<number>();
  private compacting = false;
  private loading: Promise<void> | null = null;
  private reloadRequested = false;
  private listeners = new Map<keyof Events, Set<(v: never) => void>>();

  constructor(options: ProviderOptions) {
    this.o = options;
    this.doc.on("update", this.onDocUpdate);
    this.awareness.on("update", this.onAwarenessUpdate);
    this.awareness.setLocalStateField("user", options.user);
  }

  // ------------------------------------------------------------------ eventos
  on<K extends keyof Events>(event: K, handler: Handler<K>): () => void {
    let set = this.listeners.get(event);
    if (!set) this.listeners.set(event, (set = new Set()));
    set.add(handler as (v: never) => void);
    return () => set!.delete(handler as (v: never) => void);
  }

  private emit<K extends keyof Events>(event: K, value: Events[K]) {
    this.listeners.get(event)?.forEach((h) => (h as Handler<K>)(value));
  }

  private setStatus(s: ProviderStatus) {
    if (this.status === s) return;
    this.status = s;
    this.emit("status", s);
  }

  private setSave(s: SaveStatus) {
    if (this.saveStatus === s) return;
    this.saveStatus = s;
    this.emit("save", s);
  }

  /** Há alterações locais ainda não confirmadas pelo banco? */
  get hasUnsaved() {
    return this.pending.length > 0 || this.flushing;
  }

  // ----------------------------------------------------------------- conexão
  async connect(): Promise<void> {
    const { supabase, workspaceId, documentId } = this.o;
    try { await supabase.realtime.setAuth(); } catch { /* sem sessão: o canal vai falhar e o status mostra offline */ }
    if (this.destroyed) return;

    // supabase-js devolve o canal existente quando o tópico se repete (ex.: reabrir o documento logo
    // após sair); como não dá para registrar handlers após subscribe(), limpamos o antigo primeiro.
    const topic = `doc:${workspaceId}:${documentId}`;
    for (const old of supabase.getChannels().filter((c) => c.topic === `realtime:${topic}`)) {
      await supabase.removeChannel(old).catch(() => undefined);
    }
    if (this.destroyed) return;

    const channel = supabase.channel(topic, {
      config: { private: true, broadcast: { self: false, ack: false } },
    });
    this.channel = channel;

    channel
      .on("broadcast", { event: "update" }, ({ payload }) => this.applyRemote(payload?.u))
      .on("broadcast", { event: "awareness" }, ({ payload }) => {
        try { applyAwarenessUpdate(this.awareness, fromBase64(payload.a), "remote"); } catch { /* ignora lixo */ }
      })
      .on("broadcast", { event: "awareness-query" }, () => this.sendOwnAwareness())
      .on("broadcast", { event: "title" }, ({ payload }) => {
        if (typeof payload?.t === "string") this.emit("title", payload.t);
      })
      .on("broadcast", { event: "resync" }, () => void this.load().catch(() => undefined))
      .subscribe((state) => {
        if (this.destroyed) return;
        if (state === "SUBSCRIBED") {
          this.joined = true;
          void this.onJoined();
        } else if (state === "CHANNEL_ERROR" || state === "TIMED_OUT" || state === "CLOSED") {
          this.joined = false;
          if (this.synced) this.setStatus("offline");
        }
      });

    // O banco não depende do canal: carrega já, em paralelo.
    void this.load().catch((e) => this.emit("load-error", errorMessage(e)));
  }

  /** Nova tentativa manual de carregar (botão "Tentar de novo"). */
  async retry(): Promise<void> {
    await this.load().catch((e) => this.emit("load-error", errorMessage(e)));
  }

  private async onJoined() {
    // Entrou (ou voltou) ao canal: confirma o que ficou pendente, atualiza o estado e avisa os demais.
    await this.flush();
    try {
      await this.load();
    } catch (e) {
      this.emit("load-error", errorMessage(e));
      return;
    }
    this.sendOwnAwareness();
    this.broadcast("awareness-query", {});
    this.broadcast("resync", {});
  }

  // ------------------------------------------------------ leitura do banco
  /** Lê o log inteiro e aplica. Se o documento nunca foi aberto de forma colaborativa, semeia o log. */
  load(): Promise<void> {
    // Pedido que chega durante uma leitura em andamento (ex.: "resync" de outra pessoa) agenda outra
    // leitura em seguida, para não perder linhas gravadas depois que a primeira começou.
    if (this.loading) { this.reloadRequested = true; return this.loading; }
    this.loading = (async () => {
      do {
        this.reloadRequested = false;
        await this.doLoad();
      } while (this.reloadRequested && !this.destroyed);
    })().finally(() => { this.loading = null; });
    return this.loading;
  }

  private async doLoad() {
    let rows = await this.fetchRows();
    if (this.destroyed) return;

    if (rows.length === 0) {
      const seed = this.o.createSeed();
      const { data: inserted, error } = await this.o.supabase.rpc("seed_document_updates", {
        p_doc: this.o.documentId,
        p_data: toBase64(seed),
      });
      if (error) throw error;
      if (inserted) Y.applyUpdate(this.doc, seed, this);
      rows = await this.fetchRows(); // traz a linha semeada (por nós ou por quem chegou primeiro)
    }

    this.knownIds = new Set(rows.map((r) => r.id));
    Y.transact(this.doc, () => {
      for (const r of rows) {
        try { Y.applyUpdate(this.doc, fromBase64(r.data), this); } catch { /* linha corrompida: ignora */ }
      }
    }, this);

    if (!this.synced) {
      this.synced = true;
      this.emit("synced", true);
    }
    if (this.joined) this.setStatus("live");
    else setTimeout(() => { if (!this.joined && this.synced && !this.destroyed) this.setStatus("offline"); }, 4000);
    if (rows.length > COMPACT_ON_LOAD) void this.compact();
  }

  private async fetchRows(): Promise<{ id: number; data: string }[]> {
    const out: { id: number; data: string }[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.o.supabase
        .from("document_updates")
        .select("id, data")
        .eq("document_id", this.o.documentId)
        .order("id", { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) throw error;
      const rows = (data ?? []) as { id: number; data: string }[];
      out.push(...rows);
      if (rows.length < PAGE) break;
    }
    return out;
  }

  // --------------------------------------------------- alterações locais
  private onDocUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === this) return;               // veio do banco ou de outra pessoa
    this.pending.push(update);
    this.setSave("pending");
    const b64 = toBase64(update);
    if (b64.length <= MAX_BROADCAST_CHARS) this.broadcast("update", { u: b64 });
    else this.resyncHint = true;               // grande demais: os demais releem do banco
    this.scheduleFlush(FLUSH_DELAY_MS);
    this.emit("local-change", undefined);
  };

  private applyRemote(b64: unknown) {
    if (typeof b64 !== "string") return;
    try { Y.applyUpdate(this.doc, fromBase64(b64), this); } catch { /* ignora lixo */ }
  }

  private scheduleFlush(ms: number) {
    clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => void this.flush(), ms);
  }

  /** Grava no banco o que está pendente. Em caso de falha mantém tudo e tenta de novo com espera crescente. */
  async flush(): Promise<boolean> {
    if (this.flushing) return false;
    if (!this.pending.length) { this.setSave("saved"); return true; }
    this.flushing = true;
    const batch = this.pending;
    this.pending = [];
    const merged = batch.length === 1 ? batch[0] : Y.mergeUpdates(batch);

    const { data, error } = await this.o.supabase
      .from("document_updates")
      .insert({ workspace_id: this.o.workspaceId, document_id: this.o.documentId, data: toBase64(merged) })
      .select("id")
      .single();
    this.flushing = false;

    if (error || !data) {
      this.pending = [...batch, ...this.pending];
      this.setSave("error");
      this.retryMs = Math.min(this.retryMs * 2, 30_000);
      if (!this.destroyed) this.scheduleFlush(this.retryMs);
      return false;
    }

    this.retryMs = 1000;
    this.knownIds.add((data as { id: number }).id);
    if (this.resyncHint) { this.resyncHint = false; this.broadcast("resync", {}); }
    if (this.pending.length) { this.scheduleFlush(0); return true; }
    this.setSave("saved");
    if (this.knownIds.size > COMPACT_DURING_SESSION) void this.compact();
    return true;
  }

  // ------------------------------------------------------------ compactação
  /**
   * Troca as linhas conhecidas por um único snapshot do estado atual. Só remove ids que este cliente
   * realmente aplicou (carregou ou gravou), então nunca descarta atualização que ele não viu.
   */
  private async compact() {
    if (this.compacting || this.destroyed || !this.synced) return;
    this.compacting = true;
    try {
      const ids = [...this.knownIds];
      if (ids.length < 2) return;
      const { error } = await this.o.supabase.rpc("compact_document_updates", {
        p_doc: this.o.documentId,
        p_ids: ids,
        p_data: toBase64(Y.encodeStateAsUpdate(this.doc)),
      });
      if (!error) await this.load(); // releitura: passa a conhecer o id do novo snapshot
    } finally {
      this.compacting = false;
    }
  }

  // --------------------------------------------------------------- broadcast
  private broadcast(event: string, payload: Record<string, unknown>) {
    if (!this.channel || !this.joined) return;
    void this.channel.send({ type: "broadcast", event, payload }).catch(() => undefined);
  }

  private onAwarenessUpdate = (
    { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown,
  ) => {
    if (origin === "remote") return;
    const changed = added.concat(updated, removed);
    this.broadcast("awareness", { a: toBase64(encodeAwarenessUpdate(this.awareness, changed)) });
  };

  private sendOwnAwareness() {
    if (this.awareness.getLocalState() === null) return;
    this.broadcast("awareness", { a: toBase64(encodeAwarenessUpdate(this.awareness, [this.doc.clientID])) });
  }

  /** Propaga o título digitado para quem está no documento (a gravação é feita pelo editor). */
  broadcastTitle(title: string) {
    this.broadcast("title", { t: title });
  }

  // ---------------------------------------------------------------- encerrar
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    clearTimeout(this.flushTimer);
    // Última tentativa de gravar o que faltou (sem novas tentativas depois); a requisição segue em
    // andamento mesmo após o componente sair da tela.
    if (this.pending.length) void this.flush();
    this.awareness.destroy();
    this.doc.off("update", this.onDocUpdate);
    if (this.channel) void this.o.supabase.removeChannel(this.channel);
    this.channel = null;
    this.joined = false;
    this.listeners.clear();
  }
}

function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : "erro desconhecido";
}
