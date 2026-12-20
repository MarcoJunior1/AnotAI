/** Backend falso (banco + hub de broadcast) usado apenas nos testes do provider colaborativo. */
import type { SupabaseClient } from "@supabase/supabase-js";

type Row = { id: number; data: string; is_snapshot: boolean };
type Handler = (msg: { payload: Record<string, unknown> }) => void;

export class FakeBackend {
  rows: Row[] = [];
  nextId = 1;
  failInserts = 0;
  channels = new Set<FakeChannel>();

  seed(data: string): boolean {
    if (this.rows.length) return false;
    this.rows.push({ id: this.nextId++, data, is_snapshot: true });
    return true;
  }
  compact(ids: number[], data: string): number {
    const before = this.rows.length;
    this.rows = this.rows.filter((r) => !ids.includes(r.id));
    this.rows.push({ id: this.nextId++, data, is_snapshot: true });
    return before - (this.rows.length - 1);
  }
}

export class FakeChannel {
  handlers = new Map<string, Handler[]>();
  statusCb: ((s: string) => void) | null = null;
  connected = false;
  topic: string;
  constructor(private backend: FakeBackend, topic: string) { this.topic = `realtime:${topic}`; }

  on(_type: string, filter: { event: string }, handler: Handler) {
    const list = this.handlers.get(filter.event) ?? [];
    list.push(handler);
    this.handlers.set(filter.event, list);
    return this;
  }
  subscribe(cb: (s: string) => void) {
    this.statusCb = cb;
    this.backend.channels.add(this);
    queueMicrotask(() => this.join());
    return this;
  }
  join() { this.connected = true; this.statusCb?.("SUBSCRIBED"); }
  drop() { this.connected = false; this.statusCb?.("CLOSED"); }
  async send(args: { event: string; payload: Record<string, unknown> }) {
    if (!this.connected) return "error";
    for (const other of this.backend.channels) {
      if (other === this || !other.connected) continue;
      for (const h of other.handlers.get(args.event) ?? []) queueMicrotask(() => h({ payload: args.payload }));
    }
    return "ok";
  }
}

export function makeClient(backend: FakeBackend) {
  const mine: FakeChannel[] = [];
  const client = {
    realtime: { setAuth: async () => undefined },
    getChannels: () => [] as FakeChannel[],
    channel: (topic: string) => { const c = new FakeChannel(backend, topic); mine.push(c); return c; },
    removeChannel: async (c: FakeChannel) => { c.connected = false; backend.channels.delete(c); return "ok"; },
    from: (_table: string) => {
      const q: Record<string, unknown> = {};
      let insertPayload: { data: string } | null = null;
      let range: [number, number] = [0, 999];
      const run = async () => {
        if (insertPayload) {
          if (backend.failInserts > 0) { backend.failInserts--; return { data: null, error: { message: "falha simulada" } }; }
          const row = { id: backend.nextId++, data: insertPayload.data, is_snapshot: false };
          backend.rows.push(row);
          return { data: { id: row.id }, error: null };
        }
        const sorted = [...backend.rows].sort((a, b) => a.id - b.id).slice(range[0], range[1] + 1);
        return { data: sorted.map((r) => ({ id: r.id, data: r.data })), error: null };
      };
      Object.assign(q, {
        select: () => q, eq: () => q, order: () => q, single: () => q,
        range: (a: number, b: number) => { range = [a, b]; return q; },
        insert: (p: { data: string }) => { insertPayload = p; return q; },
        then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => run().then(res, rej),
      });
      return q;
    },
    rpc: async (name: string, args: Record<string, unknown>) => {
      if (name === "seed_document_updates") return { data: backend.seed(args.p_data as string), error: null };
      if (name === "compact_document_updates") return { data: backend.compact(args.p_ids as number[], args.p_data as string), error: null };
      return { data: null, error: { message: `rpc desconhecida: ${name}` } };
    },
  };
  return { client: client as unknown as SupabaseClient, channels: mine };
}
