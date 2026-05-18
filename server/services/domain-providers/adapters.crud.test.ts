// Task #2581 — Tester for per-record CRUD i Domeneshop/Cloudflare/GoDaddy-adaptere.
// Vi mocker `globalThis.fetch` så vi aldri snakker mot ekte API-er.

import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

import { domeneshopAdapter } from "./domeneshop-adapter";
import { cloudflareAdapter } from "./cloudflare-adapter";
import { godaddyAdapter } from "./godaddy-adapter";

const originalFetch = globalThis.fetch;

interface MockCall { url: string; method: string; body?: unknown }

function installFetchMock(handler: (call: MockCall) => unknown | Promise<unknown>): MockCall[] {
  const calls: MockCall[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? "GET").toUpperCase();
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const call: MockCall = { url, method, body };
    calls.push(call);
    const payload = await handler(call);
    return new Response(JSON.stringify(payload ?? {}), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof globalThis.fetch;
  return calls;
}

afterEach(() => { globalThis.fetch = originalFetch; });

describe("DomeneshopAdapter CRUD", () => {
  const creds = { token: "tokvalue", secret: "secvalue" };

  it("listDnsRecords mapper Domeneshop-format til DnsRecord[]", async () => {
    installFetchMock(() => [
      { id: 42, host: "@", type: "A", data: "1.2.3.4", ttl: 3600 },
      { id: 43, host: "www", type: "CNAME", data: "host.example.com.", ttl: 600 },
    ]);
    const recs = await domeneshopAdapter.listDnsRecords("100", creds);
    assert.equal(recs.length, 2);
    assert.equal(recs[0].id, "42");
    assert.equal(recs[1].type, "CNAME");
  });

  it("createDnsRecord POSTer riktig body", async () => {
    const calls = installFetchMock(() => ({ id: 99 }));
    const created = await domeneshopAdapter.createDnsRecord("100", {
      host: "shop", type: "CNAME", data: "fronts.matrixcore.no", ttl: 3600,
    }, creds);
    assert.equal(calls[0].method, "POST");
    assert.match(calls[0].url, /\/domains\/100\/dns$/);
    assert.equal(created.id, "99");
    assert.equal(created.host, "shop");
  });

  it("deleteDnsRecord DELETEr riktig endpoint", async () => {
    const calls = installFetchMock(() => ({}));
    await domeneshopAdapter.deleteDnsRecord("100", "42", creds);
    assert.equal(calls[0].method, "DELETE");
    assert.match(calls[0].url, /\/domains\/100\/dns\/42$/);
  });
});

describe("CloudflareAdapter CRUD", () => {
  const creds = { apiToken: "cf-token-with-min-twenty-chars-1234" };

  it("listDnsRecords henter sone og normaliserer host-suffix", async () => {
    let zoneCall = 0;
    installFetchMock((c) => {
      if (c.url.includes("/zones?per_page=")) {
        zoneCall += 1;
        return { success: true, result: [{ id: "zone1", name: "example.com" }], result_info: { total_pages: 1 } };
      }
      if (c.url.includes("/dns_records")) {
        return { success: true, result: [
          { id: "r1", type: "A", name: "example.com", content: "1.1.1.1", ttl: 3600 },
          { id: "r2", type: "CNAME", name: "www.example.com", content: "h.example.com", ttl: 1 },
        ] };
      }
      return { success: true, result: [] };
    });
    const recs = await cloudflareAdapter.listDnsRecords("zone1", creds);
    assert.ok(zoneCall >= 1);
    assert.equal(recs.find((r) => r.id === "r1")?.host, "@");
    assert.equal(recs.find((r) => r.id === "r2")?.host, "www");
  });

  it("createDnsRecord bygger fullt navn fra host-suffix", async () => {
    const calls: MockCall[] = installFetchMock((c) => {
      if (c.url.includes("/zones?per_page=")) {
        return { success: true, result: [{ id: "zone1", name: "example.com" }], result_info: { total_pages: 1 } };
      }
      return { success: true, result: { id: "new1", type: "A", name: "shop.example.com", content: "1.2.3.4", ttl: 3600 } };
    });
    const created = await cloudflareAdapter.createDnsRecord("zone1", { host: "shop", type: "A", data: "1.2.3.4" }, creds);
    const post = calls.find((c) => c.method === "POST");
    assert.ok(post, "skal ha gjort POST");
    assert.equal((post!.body as { name: string }).name, "shop.example.com");
    assert.equal(created.host, "shop");
  });
});

describe("GoDaddyAdapter CRUD", () => {
  const creds = { apiKey: "godaddy-key-1234", apiSecret: "godaddy-secret-1234" };

  it("listDnsRecords syntetiserer id som type:host:data", async () => {
    installFetchMock(() => [
      { type: "A", name: "@", data: "1.2.3.4", ttl: 3600 },
      { type: "CNAME", name: "www", data: "host.example.com", ttl: 3600 },
    ]);
    const recs = await godaddyAdapter.listDnsRecords("example.com", creds);
    assert.equal(recs[0].id, "A:@:1.2.3.4");
    assert.equal(recs[1].id, "CNAME:www:host.example.com");
  });

  it("createDnsRecord bruker PATCH for å legge til uten å overskrive", async () => {
    const calls = installFetchMock(() => ({}));
    await godaddyAdapter.createDnsRecord("example.com", { type: "TXT", host: "@", data: "v=spf1 -all" }, creds);
    assert.equal(calls[0].method, "PATCH");
    assert.match(calls[0].url, /\/v1\/domains\/example\.com\/records$/);
    assert.equal((calls[0].body as Array<{ type: string }>)[0].type, "TXT");
  });

  it("deleteDnsRecord avviser ukjent id", async () => {
    installFetchMock(() => []);
    await assert.rejects(
      () => godaddyAdapter.deleteDnsRecord("example.com", "A:@:1.2.3.4", creds),
      /Fant ingen GoDaddy-record/,
    );
  });
});
