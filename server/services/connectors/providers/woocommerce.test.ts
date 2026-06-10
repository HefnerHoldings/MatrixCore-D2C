import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { woocommerceConnector, pushProductUpdate, pushSeoUpdate, woocommerceHandlers } from "./woocommerce";
import type { ConnectorContext } from "../base-connector";

function ctx(overrides: { config?: Record<string, unknown>; secrets?: Record<string, string> } = {}): ConnectorContext {
  return {
    connectorId: "woo-123",
    frontId: "front-1",
    config: { shop_url: "https://test.local", ...overrides.config },
    secrets: {
      consumer_key: "ck_test",
      consumer_secret: "cs_test",
      webhook_secret: "wh_sec",
      ...overrides.secrets,
    },
  };
}

function makeMockFetch(responses: Array<{ status?: number; body?: unknown; raw?: string }>) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  let i = 0;
  const fn: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : (input as URL).toString();
    calls.push({ url, init });
    const r = responses[Math.min(i++, responses.length - 1)] ?? { status: 200, body: {} };
    const status = r.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      async json() { return r.body ?? {}; },
      async text() { return r.raw ?? ""; },
    } as unknown as Response;
  };
  return { fn, calls };
}

describe("WooCommerce Connector", () => {
  describe("testConnection", () => {
    it("returnerer ok: true hvis system_status gir 200", async () => {
      globalThis.fetch = makeMockFetch([{ status: 200, body: { environment: { site_url: "https://test.local", version: "8.0.0" } } }]).fn;
      const res = await woocommerceConnector.testConnection!(ctx());
      assert.equal(res.ok, true);
      assert.match(res.message ?? "", /Tilkoblet WooCommerce/);
    });

    it("returnerer ok: false hvis config mangler", async () => {
      const res = await woocommerceConnector.testConnection!(ctx({ config: { shop_url: "" } }));
      assert.equal(res.ok, false);
    });
  });

  describe("verifyWebhookSignature", () => {
    it("validerer korrekt HMAC-SHA256 signatur", () => {
      const body = Buffer.from("test payload");
      const sig = createHmac("sha256", "wh_sec").update(body).digest("base64");
      
      const isValid = woocommerceConnector.verifyWebhookSignature!({
        headers: { "x-wc-webhook-signature": sig },
        rawBody: body,
        secrets: ctx().secrets,
      });
      assert.equal(isValid, true);
    });

    it("avviser feil signatur", () => {
      const body = Buffer.from("test payload");
      const isValid = woocommerceConnector.verifyWebhookSignature!({
        headers: { "x-wc-webhook-signature": "wrong-sig" },
        rawBody: body,
        secrets: ctx().secrets,
      });
      assert.equal(isValid, false);
    });
  });

  describe("pushProductUpdate", () => {
    it("sender PUT forespørsel for å oppdatere produkt", async () => {
      const { fn, calls } = makeMockFetch([{ status: 200, body: {} }]);
      const res = await pushProductUpdate(ctx(), {
        productId: 123,
        name: "Nytt navn",
        fetchImpl: fn,
      });
      assert.equal(res.ok, true);
      assert.match(calls[0].url, /\/wp-json\/wc\/v3\/products\/123$/);
      assert.equal(calls[0].init?.method, "PUT");
      const body = JSON.parse(String(calls[0].init?.body));
      assert.equal(body.name, "Nytt navn");
    });
  });

  describe("pushSeoUpdate", () => {
    it("sender POST forespørsel til MatrixCore REST API", async () => {
      const { fn, calls } = makeMockFetch([{ status: 200, body: {} }]);
      const res = await pushSeoUpdate(ctx(), {
        productId: 123,
        seoTitle: "Best product",
        fetchImpl: fn,
      });
      assert.equal(res.ok, true);
      assert.match(calls[0].url, /\/wp-json\/matrixcore\/v1\/seo\/product\/123$/);
      assert.equal(calls[0].init?.method, "POST");
      const body = JSON.parse(String(calls[0].init?.body));
      assert.equal(body.seo_title, "Best product");
    });
  });
});
