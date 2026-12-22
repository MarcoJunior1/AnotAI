import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";

/** Endereços que um servidor nunca deve visitar a pedido de um usuário (SSRF). */
export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||   // CGNAT
      (a === 169 && b === 254) ||              // link-local e metadados de nuvem
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224                                 // multicast, reservado, broadcast
    );
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v === "::" || v === "::1") return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
    if (mapped) return isPrivateIp(mapped[1]);
    const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(v);
    if (mappedHex) {
      const hi = parseInt(mappedHex[1], 16), lo = parseInt(mappedHex[2], 16);
      return isPrivateIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    return /^(fc|fd)/.test(v) || /^fe[89ab]/.test(v) || /^ff/.test(v) || v.startsWith("64:ff9b:");
  }
  return true; // não é IP válido: bloqueia por segurança
}

export class UnsafeUrlError extends Error {}

export function assertPublicUrl(raw: string): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw new UnsafeUrlError("Endereço inválido."); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new UnsafeUrlError("Só links http/https são permitidos.");
  if (u.username || u.password) throw new UnsafeUrlError("Links com usuário e senha não são permitidos.");
  const port = u.port ? Number(u.port) : u.protocol === "https:" ? 443 : 80;
  if (port !== 80 && port !== 443) throw new UnsafeUrlError("Porta não permitida.");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (/^(localhost|.*\.local|.*\.internal|.*\.localhost)$/i.test(host)) throw new UnsafeUrlError("Endereço interno não permitido.");
  if (net.isIP(host) && isPrivateIp(host)) throw new UnsafeUrlError("Endereço interno não permitido.");
  return u;
}

/** `lookup` que valida o IP NO MOMENTO da conexão (protege também contra DNS rebinding). */
function guardedLookup(hostname: string, options: dns.LookupOptions, cb: (...args: any[]) => void) {
  dns.lookup(hostname, { ...options, all: true, verbatim: true }, (err, addrs) => {
    if (err) return cb(err);
    const list = addrs as dns.LookupAddress[];
    if (list.length === 0 || list.some((a) => isPrivateIp(a.address))) return cb(new UnsafeUrlError("Endereço interno não permitido."));
    if (options.all) return cb(null, list);
    cb(null, list[0].address, list[0].family);
  });
}

export interface FetchedPage { finalUrl: string; contentType: string; body: string }

const TEXT_TYPES = /^(text\/html|text\/plain|text\/markdown|application\/xhtml\+xml)/i;

async function fetchOnce(u: URL, maxBytes: number, timeoutMs: number): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  const mod = u.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const req = mod.request(u, {
      method: "GET", lookup: guardedLookup as any, timeout: timeoutMs,
      headers: { "User-Agent": "AnotAI/1.0 (+leitura de material de estudo)", Accept: "text/html,text/plain;q=0.9,*/*;q=0.1", "Accept-Encoding": "identity" },
    }, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400) { res.resume(); return resolve({ status, headers: res.headers, body: Buffer.alloc(0) }); }
      const type = String(res.headers["content-type"] ?? "");
      if (!TEXT_TYPES.test(type)) { res.resume(); return reject(new UnsafeUrlError("Este link não é uma página de texto que a IA consiga ler.")); }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on("data", (c: Buffer) => {
        size += c.length;
        if (size > maxBytes) { req.destroy(new UnsafeUrlError("A página é grande demais para ser lida.")); return; }
        chunks.push(c);
      });
      res.on("end", () => resolve({ status, headers: res.headers, body: Buffer.concat(chunks) }));
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("Tempo esgotado ao abrir o link.")));
    req.on("error", reject);
    req.end();
  });
}

/** Baixa uma página pública de texto. Redirecionamentos são revalidados a cada salto. */
export async function safeFetchText(raw: string, opts: { maxBytes?: number; timeoutMs?: number; maxRedirects?: number } = {}): Promise<FetchedPage> {
  let url = assertPublicUrl(raw);
  const maxRedirects = opts.maxRedirects ?? 3;
  for (let hop = 0; ; hop++) {
    const r = await fetchOnce(url, opts.maxBytes ?? 2_000_000, opts.timeoutMs ?? 10_000);
    if (r.status >= 300 && r.status < 400) {
      const loc = r.headers.location;
      if (!loc || hop >= maxRedirects) throw new UnsafeUrlError("Redirecionamentos demais ao abrir o link.");
      url = assertPublicUrl(new URL(loc, url).toString());
      continue;
    }
    if (r.status < 200 || r.status >= 300) throw new Error(`O site respondeu ${r.status}.`);
    return { finalUrl: url.toString(), contentType: String(r.headers["content-type"] ?? ""), body: r.body.toString("utf8") };
  }
}
