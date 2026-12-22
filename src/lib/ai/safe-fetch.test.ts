import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertPublicUrl, isPrivateIp, safeFetchText, UnsafeUrlError } from "./safe-fetch";

describe("isPrivateIp", () => {
  it.each(["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.0.10", "169.254.169.254", "0.0.0.0", "100.64.0.1", "224.0.0.1", "::1", "fe80::1", "fc00::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "64:ff9b::1"])
    ("bloqueia %s", (ip) => expect(isPrivateIp(ip)).toBe(true));
  it.each(["8.8.8.8", "1.1.1.1", "172.15.0.1", "172.32.0.1", "93.184.216.34", "2606:4700:4700::1111"])
    ("permite %s", (ip) => expect(isPrivateIp(ip)).toBe(false));
});

describe("assertPublicUrl", () => {
  it.each([
    "ftp://example.com/a", "file:///etc/passwd", "http://localhost/x", "http://127.0.0.1/", "http://[::1]/",
    "http://169.254.169.254/latest/meta-data", "http://user:pw@example.com/", "https://example.com:8443/", "http://servidor.internal/", "http://impressora.local/",
  ])("recusa %s", (u) => expect(() => assertPublicUrl(u)).toThrow(UnsafeUrlError));
  it("aceita https público", () => expect(assertPublicUrl("https://example.com/aula").hostname).toBe("example.com"));
});

describe("safeFetchText contra servidor local (nunca deve conectar)", () => {
  let server: http.Server; let port = 0; let hits = 0;
  beforeAll(async () => {
    server = http.createServer((_q, r) => { hits++; r.setHeader("content-type", "text/html"); r.end("<p>segredo interno</p>"); });
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => server.close());
  it("bloqueia IP literal, porta alta e hostname que resolve para loopback", async () => {
    await expect(safeFetchText(`http://127.0.0.1:${port}/`)).rejects.toBeInstanceOf(UnsafeUrlError);
    await expect(safeFetchText(`http://localhost:${port}/`)).rejects.toBeInstanceOf(UnsafeUrlError);
    // nip.io-style: hostname público que aponta para 127.0.0.1 só seria barrado na conexão (lookup guardado)
    await expect(safeFetchText("http://127.0.0.1.nip.io/")).rejects.toBeTruthy();
    expect(hits).toBe(0);
  });
});
