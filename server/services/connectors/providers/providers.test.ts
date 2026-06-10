// Task #485 — Tester for runde-1-connectors. Fokus: webhook-signatur-
// verifisering (positiv + negativ), parse-event (eventType/eventId-format),
// sync-funksjoner mot mocked fetch, og at action-katalogen registrerer alle
// 7 connectors korrekt. Ingen DB påkrevd — alt kjører in-process.

import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

import {
  shopifyConnector,
  pullOrders as shopifyPullOrders,
  pushOrderStatus as shopifyPushOrderStatus,
  pushProductUpdate as shopifyPushProductUpdate,
  shopifyActions,
  SHOPIFY_PROVIDER_ID,
} from "./shopify";
import {
  hubspotConnector,
  pushContact as hubspotPushContact,
  fetchContact as hubspotFetchContact,
  hubspotActions,
  HUBSPOT_PROVIDER_ID,
} from "./hubspot";
import {
  klaviyoConnector,
  upsertProfile as klaviyoUpsertProfile,
  trackOrderEvent as klaviyoTrackEvent,
  klaviyoActions,
  KLAVIYO_PROVIDER_ID,
} from "./klaviyo";
import {
  slackConnector,
  postMessage as slackPostMessage,
  listChannels as slackListChannels,
  slackActions,
  SLACK_PROVIDER_ID,
} from "./slack";
import {
  notionConnector,
  queryDatabase as notionQueryDatabase,
  notionActions,
  NOTION_PROVIDER_ID,
} from "./notion";
import {
  shipmondoConnector,
  quoteShipment as shipmondoQuote,
  buyLabel as shipmondoBuyLabel,
  shipmondoActions,
  SHIPMONDO_PROVIDER_ID,
} from "./shipmondo";
import {
  docusignConnector,
  sendEnvelope as docusignSend,
  fetchSignedDocument as docusignFetch,
  docusignActions,
  DOCUSIGN_PROVIDER_ID,
} from "./docusign";

import { registerRoundOneProviders } from "./index";
import { listActions, clearActionCatalogForTests, getAction, getActionHandler, executeAction } from "../action-catalog";
import { listConnectors, clearRegistryForTests, getConnector } from "../registry";

// ---------- Hjelpere ----------

interface FetchCall { url: string; init: RequestInit | undefined; }

function makeMockFetch(responses: Array<{ status?: number; body?: unknown; raw?: ArrayBuffer }>) {
  const calls: FetchCall[] = [];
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
      async arrayBuffer() { return r.raw ?? new ArrayBuffer(0); },
    } as unknown as Response;
  };
  return { fn, calls };
}

function ctx(overrides: { config?: Record<string, unknown>; secrets?: Record<string, string> } = {}) {
  return {
    connectorId: "test-installation",
    frontId: "front-1",
    config: overrides.config ?? {},
    secrets: overrides.secrets ?? {},
  };
}

// ============================================================
// Shopify
// ============================================================
describe("shopifyConnector", () => {
  const SECRET = "shpss_supersecret";

  it("verifyWebhookSignature aksepterer korrekt HMAC-SHA256 base64", () => {
    const body = Buffer.from(JSON.stringify({ id: 1234, name: "#1001" }));
    const sig = createHmac("sha256", SECRET).update(body).digest("base64");
    const ok = shopifyConnector.verifyWebhookSignature!({
      rawBody: body,
      headers: { "x-shopify-hmac-sha256": sig, "x-shopify-topic": "orders/create" },
      secrets: { webhook_secret: SECRET },
    });
    assert.equal(ok, true);
  });

  it("verifyWebhookSignature avviser feil signatur", () => {
    const body = Buffer.from("{}");
    const ok = shopifyConnector.verifyWebhookSignature!({
      rawBody: body,
      headers: { "x-shopify-hmac-sha256": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" },
      secrets: { webhook_secret: SECRET },
    });
    assert.equal(ok, false);
  });

  it("verifyWebhookSignature avviser uten secret", () => {
    const body = Buffer.from("{}");
    const ok = shopifyConnector.verifyWebhookSignature!({
      rawBody: body,
      headers: { "x-shopify-hmac-sha256": "anything" },
      secrets: {},
    });
    assert.equal(ok, false);
  });

  it("parseWebhookEvent ekstraherer topic + id fra headers", () => {
    const body = Buffer.from(JSON.stringify({ id: 99 }));
    const ev = shopifyConnector.parseWebhookEvent!(body, {
      "x-shopify-topic": "orders/paid",
      "x-shopify-webhook-id": "evt_abc",
    }, ctx());
    // parseWebhookEvent returns sync ParsedWebhookEvent here
    const parsed = ev as { eventId: string; eventType: string };
    assert.equal(parsed.eventId, "evt_abc");
    assert.equal(parsed.eventType, "shopify.orders.paid");
  });

  it("pullOrders kaller riktig URL og mapper response", async () => {
    const { fn, calls } = makeMockFetch([{
      status: 200,
      body: { orders: [{ id: 1, order_number: 1001, email: "a@b.no", total_price: "199.00", currency: "NOK", financial_status: "paid", fulfillment_status: null, created_at: "2026-04-30T12:00:00Z" }] },
    }]);
    const res = await shopifyPullOrders(
      ctx({ config: { shop_domain: "test.myshopify.com" }, secrets: { access_token: "shpat_x" } }),
      { limit: 10, fetchImpl: fn },
    );
    assert.equal(res.ok, true);
    assert.equal(res.orders.length, 1);
    assert.equal(res.orders[0].id, "1");
    assert.equal(res.orders[0].totalPrice, "199.00");
    assert.match(calls[0].url, /test\.myshopify\.com\/admin\/api\/2024-10\/orders\.json/);
    assert.equal((calls[0].init?.headers as Record<string, string>)["X-Shopify-Access-Token"], "shpat_x");
  });

  it("pullOrders feiler stille uten secrets", async () => {
    const res = await shopifyPullOrders(ctx({ config: { shop_domain: "x.myshopify.com" } }), {});
    assert.equal(res.ok, false);
    assert.match(res.errorMessage ?? "", /access_token/);
  });

  it("pushOrderStatus 'fulfilled' poster fulfillment med tracking", async () => {
    const { fn, calls } = makeMockFetch([{ status: 201, body: {} }]);
    const res = await shopifyPushOrderStatus(
      ctx({ config: { shop_domain: "x.myshopify.com" }, secrets: { access_token: "tk" } }),
      { orderId: "42", status: "fulfilled", trackingNumber: "TRK123", fetchImpl: fn },
    );
    assert.equal(res.ok, true);
    assert.match(calls[0].url, /orders\/42\/fulfillments\.json$/);
    const body = JSON.parse(String(calls[0].init?.body));
    assert.equal(body.fulfillment.tracking_number, "TRK123");
  });

  it("pushOrderStatus 'cancelled' poster cancel", async () => {
    const { fn, calls } = makeMockFetch([{ status: 200, body: {} }]);
    const res = await shopifyPushOrderStatus(
      ctx({ config: { shop_domain: "x.myshopify.com" }, secrets: { access_token: "tk" } }),
      { orderId: "42", status: "cancelled", fetchImpl: fn },
    );
    assert.equal(res.ok, true);
    assert.match(calls[0].url, /orders\/42\/cancel\.json$/);
  });

  it("pushProductUpdate poster til graphql API", async () => {
    const { fn, calls } = makeMockFetch([{ status: 200, body: { data: { productUpdate: { product: { id: "gid://shopify/Product/123", title: "New Title" } } } } }]);
    const res = await shopifyPushProductUpdate(
      ctx({ config: { shop_domain: "x.myshopify.com" }, secrets: { access_token: "tk" } }),
      { productId: "123", title: "New Title", seoTitle: "SEO", fetchImpl: fn },
    );
    assert.equal(res.ok, true);
    assert.match(calls[0].url, /graphql\.json$/);
    const body = JSON.parse(String(calls[0].init?.body));
    assert.equal(body.variables.input.title, "New Title");
    assert.equal(body.variables.input.seo.title, "SEO");
  });
});

// ============================================================
// HubSpot
// ============================================================
describe("hubspotConnector", () => {
  const SECRET = "client-secret-xyz";

  it("verifyWebhookSignature v3 aksepterer korrekt signatur", () => {
    const body = Buffer.from(JSON.stringify([{ eventId: 1, subscriptionType: "contact.creation" }]));
    const ts = String(Date.now());
    const method = "POST";
    const uri = "https://example.com/api/webhooks/connector/crm/abc";
    const message = `${method}${uri}${body.toString("utf8")}${ts}`;
    const sig = createHmac("sha256", SECRET).update(message).digest("base64");
    const ok = hubspotConnector.verifyWebhookSignature!({
      rawBody: body,
      headers: {
        "x-hubspot-signature-v3": sig,
        "x-hubspot-request-timestamp": ts,
        "x-hubspot-request-method": method,
        "x-hubspot-request-uri": uri,
      },
      secrets: { client_secret: SECRET },
    });
    assert.equal(ok, true);
  });

  it("verifyWebhookSignature avviser gammel timestamp (replay)", () => {
    const body = Buffer.from("[]");
    const oldTs = String(Date.now() - 10 * 60 * 1000);
    const ok = hubspotConnector.verifyWebhookSignature!({
      rawBody: body,
      headers: {
        "x-hubspot-signature-v3": "x",
        "x-hubspot-request-timestamp": oldTs,
      },
      secrets: { client_secret: SECRET },
    });
    assert.equal(ok, false);
  });

  it("parseWebhookEvent leser første event fra batch-array", () => {
    const body = Buffer.from(JSON.stringify([{ eventId: 555, subscriptionType: "contact.propertyChange", occurredAt: 1700000000000 }]));
    const ev = hubspotConnector.parseWebhookEvent!(body, {}, ctx());
    const parsed = ev as { eventId: string; eventType: string };
    assert.equal(parsed.eventId, "555");
    assert.equal(parsed.eventType, "hubspot.contact.propertyChange");
  });

  it("pushContact uten externalId oppretter ny kontakt", async () => {
    const { fn, calls } = makeMockFetch([{ status: 201, body: { id: "111" } }]);
    const res = await hubspotPushContact(
      ctx({ secrets: { access_token: "pat-na1-x" } }),
      { customer: { email: "k@eks.no", firstName: "Kari" }, fetchImpl: fn },
    );
    assert.equal(res.ok, true);
    assert.equal(res.action, "created");
    assert.equal(res.externalId, "111");
    assert.equal((calls[0].init as RequestInit).method, "POST");
  });

  it("pushContact med externalId oppdaterer", async () => {
    const { fn, calls } = makeMockFetch([{ status: 200, body: { id: "999" } }]);
    const res = await hubspotPushContact(
      ctx({ secrets: { access_token: "tk" } }),
      { customer: { email: "k@eks.no" }, externalId: "999", fetchImpl: fn },
    );
    assert.equal(res.action, "updated");
    assert.equal((calls[0].init as RequestInit).method, "PATCH");
  });

  it("fetchContact mapper properties", async () => {
    const { fn } = makeMockFetch([{
      status: 200,
      body: { id: "42", properties: { email: "k@eks.no", firstname: "Kari", lastname: "Nordmann", phone: "+4790000000", company: "Acme" }, updatedAt: "2026-04-30T12:00:00Z" },
    }]);
    const res = await hubspotFetchContact(ctx({ secrets: { access_token: "tk" } }), { externalId: "42", fetchImpl: fn });
    assert.equal(res.ok, true);
    assert.equal(res.contact?.firstName, "Kari");
    assert.equal(res.contact?.company, "Acme");
  });
});

// ============================================================
// Klaviyo
// ============================================================
describe("klaviyoConnector", () => {
  const SECRET = "klaviyo-webhook-secret";

  it("verifyWebhookSignature aksepterer korrekt HMAC base64", () => {
    const body = Buffer.from(JSON.stringify({ data: { id: "evt_1" } }));
    const sig = createHmac("sha256", SECRET).update(body).digest("base64");
    const ok = klaviyoConnector.verifyWebhookSignature!({
      rawBody: body,
      headers: { "klaviyo-signature": sig },
      secrets: { webhook_secret: SECRET },
    });
    assert.equal(ok, true);
  });

  it("verifyWebhookSignature avviser uten signatur-header", () => {
    const body = Buffer.from("{}");
    const ok = klaviyoConnector.verifyWebhookSignature!({
      rawBody: body, headers: {}, secrets: { webhook_secret: SECRET },
    });
    assert.equal(ok, false);
  });

  it("upsertProfile poster til profile-import + legger til liste hvis listId", async () => {
    const { fn, calls } = makeMockFetch([
      { status: 200, body: { data: { id: "profile_99" } } },
      { status: 200, body: {} },
    ]);
    const res = await klaviyoUpsertProfile(
      ctx({ secrets: { private_api_key: "pk_test" } }),
      { email: "x@y.no", listId: "L1", fetchImpl: fn },
    );
    assert.equal(res.ok, true);
    assert.equal(res.profileId, "profile_99");
    assert.equal(calls.length, 2);
    assert.match(calls[1].url, /lists\/L1\/relationships\/profiles$/);
  });

  it("upsertProfile bruker default_list_id når listId mangler", async () => {
    const { fn, calls } = makeMockFetch([
      { status: 200, body: { data: { id: "p1" } } },
      { status: 200, body: {} },
    ]);
    await klaviyoUpsertProfile(
      ctx({ config: { default_list_id: "DEFAULT_L" }, secrets: { private_api_key: "pk_test" } }),
      { email: "x@y.no", fetchImpl: fn },
    );
    assert.match(calls[1].url, /lists\/DEFAULT_L\/relationships/);
  });

  it("trackOrderEvent konverterer øre → kroner i $value", async () => {
    const { fn, calls } = makeMockFetch([{ status: 202, body: {} }]);
    await klaviyoTrackEvent(
      ctx({ secrets: { private_api_key: "pk_test" } }),
      { email: "x@y.no", orderId: "ORDER-1", totalOre: 19900, currency: "NOK", fetchImpl: fn },
    );
    const body = JSON.parse(String(calls[0].init?.body));
    assert.equal(body.data.attributes.properties.$value, 199);
    assert.equal(body.data.attributes.metric.data.attributes.name, "Placed Order");
  });
});

// ============================================================
// Slack
// ============================================================
describe("slackConnector", () => {
  const SECRET = "slack-signing-secret";

  it("verifyWebhookSignature aksepterer korrekt v0= signatur", () => {
    const body = Buffer.from(JSON.stringify({ event: { type: "message" } }));
    const ts = String(Math.floor(Date.now() / 1000));
    const base = `v0:${ts}:${body.toString("utf8")}`;
    const sig = "v0=" + createHmac("sha256", SECRET).update(base).digest("hex");
    const ok = slackConnector.verifyWebhookSignature!({
      rawBody: body,
      headers: { "x-slack-signature": sig, "x-slack-request-timestamp": ts },
      secrets: { signing_secret: SECRET },
    });
    assert.equal(ok, true);
  });

  it("verifyWebhookSignature avviser feil prefix", () => {
    const body = Buffer.from("{}");
    const ts = String(Math.floor(Date.now() / 1000));
    const ok = slackConnector.verifyWebhookSignature!({
      rawBody: body,
      headers: { "x-slack-signature": "v1=abcdef", "x-slack-request-timestamp": ts },
      secrets: { signing_secret: SECRET },
    });
    assert.equal(ok, false);
  });

  it("verifyWebhookSignature avviser gammel timestamp", () => {
    const body = Buffer.from("{}");
    const oldTs = String(Math.floor(Date.now() / 1000) - 10 * 60);
    const base = `v0:${oldTs}:`;
    const sig = "v0=" + createHmac("sha256", SECRET).update(base).digest("hex");
    const ok = slackConnector.verifyWebhookSignature!({
      rawBody: body,
      headers: { "x-slack-signature": sig, "x-slack-request-timestamp": oldTs },
      secrets: { signing_secret: SECRET },
    });
    assert.equal(ok, false);
  });

  it("postMessage bruker default_channel når channel mangler", async () => {
    const { fn, calls } = makeMockFetch([{ status: 200, body: { ok: true, ts: "1700.0001" } }]);
    const res = await slackPostMessage(
      ctx({ config: { default_channel: "#drift" }, secrets: { bot_token: "xoxb-x" } }),
      { text: "hei", fetchImpl: fn },
    );
    assert.equal(res.ok, true);
    assert.equal(res.ts, "1700.0001");
    const body = JSON.parse(String(calls[0].init?.body));
    assert.equal(body.channel, "#drift");
  });

  it("postMessage feiler hvis ingen kanal er tilgjengelig", async () => {
    const { fn } = makeMockFetch([{ status: 200, body: {} }]);
    const res = await slackPostMessage(
      ctx({ secrets: { bot_token: "xoxb" } }),
      { text: "hei", fetchImpl: fn },
    );
    assert.equal(res.ok, false);
    assert.match(res.errorMessage ?? "", /kanal/i);
  });

  it("listChannels mapper svar til { id, name, isPrivate }", async () => {
    const { fn } = makeMockFetch([{
      status: 200,
      body: { ok: true, channels: [{ id: "C1", name: "drift", is_private: false }, { id: "C2", name: "vip", is_private: true }] },
    }]);
    const res = await slackListChannels(ctx({ secrets: { bot_token: "xoxb" } }), { fetchImpl: fn });
    assert.equal(res.ok, true);
    assert.equal(res.channels.length, 2);
    assert.equal(res.channels[1].isPrivate, true);
  });
});

// ============================================================
// Notion
// ============================================================
describe("notionConnector", () => {
  it("er markert supportsWebhooks: false (Notion har ikke åpne webhooks)", () => {
    assert.equal(notionConnector.supportsWebhooks, false);
    assert.equal(notionConnector.verifyWebhookSignature, undefined);
  });

  it("queryDatabase mapper Notion-pages til summary", async () => {
    const { fn, calls } = makeMockFetch([{
      status: 200,
      body: { results: [{
        id: "page_1",
        url: "https://notion.so/page_1",
        last_edited_time: "2026-04-30T10:00:00Z",
        properties: { Name: { title: [{ plain_text: "Velkommen" }] } },
      }] },
    }]);
    const res = await notionQueryDatabase(
      ctx({ config: { database_id: "DB123" }, secrets: { integration_token: "secret_x" } }),
      { since: "2026-01-01", fetchImpl: fn },
    );
    assert.equal(res.ok, true);
    assert.equal(res.pages.length, 1);
    assert.equal(res.pages[0].title, "Velkommen");
    assert.match(calls[0].url, /databases\/DB123\/query/);
    const body = JSON.parse(String(calls[0].init?.body));
    assert.ok(body.filter);
  });

  it("queryDatabase respekterer custom title_property", async () => {
    const { fn } = makeMockFetch([{
      status: 200,
      body: { results: [{ id: "p", properties: { Spørsmål: { title: [{ plain_text: "Hva?" }] } } }] },
    }]);
    const res = await notionQueryDatabase(
      ctx({ config: { database_id: "DB", title_property: "Spørsmål" }, secrets: { integration_token: "x" } }),
      { fetchImpl: fn },
    );
    assert.equal(res.pages[0].title, "Hva?");
  });
});

// ============================================================
// Shipmondo
// ============================================================
describe("shipmondoConnector", () => {
  const SECRET = "shipmondo-secret";

  it("verifyWebhookSignature aksepterer hex HMAC", () => {
    const body = Buffer.from(JSON.stringify({ id: 1, status: "delivered" }));
    const sig = createHmac("sha256", SECRET).update(body).digest("hex");
    const ok = shipmondoConnector.verifyWebhookSignature!({
      rawBody: body,
      headers: { "x-shipmondo-signature": sig },
      secrets: { webhook_secret: SECRET },
    });
    assert.equal(ok, true);
  });

  it("verifyWebhookSignature avviser feil hex", () => {
    const body = Buffer.from("{}");
    const ok = shipmondoConnector.verifyWebhookSignature!({
      rawBody: body,
      headers: { "x-shipmondo-signature": "deadbeef".repeat(8) },
      secrets: { webhook_secret: SECRET },
    });
    assert.equal(ok, false);
  });

  it("quoteShipment feiler tidlig uten api_user i config", async () => {
    const { fn, calls } = makeMockFetch([{ status: 200, body: { quotes: [] } }]);
    const res = await shipmondoQuote(
      ctx({ config: { default_sender_country: "NO" }, secrets: { api_key: "k" } }),
      { toCountry: "NO", toPostalCode: "0150", weightGrams: 1500, fetchImpl: fn },
    );
    assert.equal(res.ok, false);
    assert.match(res.errorMessage ?? "", /api_user/);
    assert.equal(calls.length, 0);
  });

  it("quoteShipment med korrekt config kaller quotes-endpoint", async () => {
    const { fn, calls } = makeMockFetch([{
      status: 200,
      body: { quotes: [{ carrier_code: "bring", product_code: "BPN", product_name: "Bring Pakke", price: 89.5, price_currency: "NOK", delivery_days: 2 }] },
    }]);
    const res = await shipmondoQuote(
      ctx({ config: { api_user: "u", default_sender_country: "NO" }, secrets: { api_key: "k" } }),
      { toCountry: "NO", toPostalCode: "0150", weightGrams: 1500, fetchImpl: fn },
    );
    assert.equal(res.ok, true);
    assert.equal(res.quotes[0].priceOre, 8950);
    assert.equal(res.quotes[0].deliveryDays, 2);
    assert.match(calls[0].url, /\/quotes$/);
    const auth = (calls[0].init?.headers as Record<string, string>).Authorization;
    assert.match(auth, /^Basic /);
  });

  it("buyLabel returnerer trackingNumber + labelUrl", async () => {
    const { fn } = makeMockFetch([{
      status: 201,
      body: { tracking_number: "TRK-001", label_url: "https://shipmondo.com/labels/abc.pdf" },
    }]);
    const res = await shipmondoBuyLabel(
      ctx({ config: { api_user: "u" }, secrets: { api_key: "k" } }),
      {
        productCode: "BPN", orderId: "O-1",
        receiver: { name: "Ola", address: "Storgata 1", city: "Oslo", postalCode: "0150", country: "NO" },
        weightGrams: 500, fetchImpl: fn,
      },
    );
    assert.equal(res.ok, true);
    assert.equal(res.trackingNumber, "TRK-001");
    assert.equal(res.labelUrl, "https://shipmondo.com/labels/abc.pdf");
  });
});

// ============================================================
// DocuSign
// ============================================================
describe("docusignConnector", () => {
  const SECRET = "docusign-connect-secret";

  it("verifyWebhookSignature aksepterer korrekt base64 HMAC", () => {
    const body = Buffer.from(JSON.stringify({ event: "envelope-completed", data: { envelopeId: "E1" } }));
    const sig = createHmac("sha256", SECRET).update(body).digest("base64");
    const ok = docusignConnector.verifyWebhookSignature!({
      rawBody: body,
      headers: { "x-docusign-signature-1": sig },
      secrets: { connect_secret: SECRET },
    });
    assert.equal(ok, true);
  });

  it("verifyWebhookSignature avviser feil signatur", () => {
    const body = Buffer.from("{}");
    const ok = docusignConnector.verifyWebhookSignature!({
      rawBody: body,
      headers: { "x-docusign-signature-1": Buffer.from("nope").toString("base64") },
      secrets: { connect_secret: SECRET },
    });
    assert.equal(ok, false);
  });

  it("parseWebhookEvent ekstraherer envelope status", () => {
    const body = Buffer.from(JSON.stringify({
      event: "envelope-completed",
      data: { envelopeId: "ENV-42", envelopeSummary: { status: "completed", statusDateTime: "2026-04-30T12:00:00Z" } },
    }));
    const ev = docusignConnector.parseWebhookEvent!(body, {}, ctx());
    const parsed = ev as { eventId: string; eventType: string };
    assert.match(parsed.eventId, /ENV-42/);
    assert.equal(parsed.eventType, "docusign.envelope-completed");
  });

  it("sendEnvelope returnerer envelopeId", async () => {
    const { fn, calls } = makeMockFetch([{
      status: 201,
      body: { envelopeId: "env_abc", status: "sent" },
    }]);
    const res = await docusignSend(
      ctx({
        config: { account_id: "A1", base_uri: "https://demo.docusign.net/restapi" },
        secrets: { access_token: "tk" },
      }),
      { documentName: "kontrakt.pdf", documentBase64: "JVBERi0xLjQ=", signerEmail: "k@eks.no", signerName: "Kari", fetchImpl: fn },
    );
    assert.equal(res.ok, true);
    assert.equal(res.envelopeId, "env_abc");
    assert.match(calls[0].url, /\/envelopes$/);
  });

  it("fetchSignedDocument returnerer base64 PDF", async () => {
    const pdf = Buffer.from("%PDF-1.4 fake");
    const { fn, calls } = makeMockFetch([{ status: 200, raw: pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.byteLength) as ArrayBuffer }]);
    const res = await docusignFetch(
      ctx({
        config: { account_id: "A1", base_uri: "https://demo.docusign.net/restapi" },
        secrets: { access_token: "tk" },
      }),
      { envelopeId: "env_abc", fetchImpl: fn },
    );
    assert.equal(res.ok, true);
    assert.equal(res.pdfBase64, pdf.toString("base64"));
    assert.match(calls[0].url, /envelopes\/env_abc\/documents\/combined$/);
  });
});

// ============================================================
// Action-katalog + provider-registrering (sluttest)
// ============================================================
describe("registerRoundOneProviders", () => {
  beforeEach(() => {
    clearActionCatalogForTests();
    clearRegistryForTests();
  });

  it("registrerer alle 7 connectors i base-registry-en", () => {
    registerRoundOneProviders();
    const all = listConnectors();
    const providers = new Set(all.map((c) => `${c.kind}:${c.provider}`));
    assert.ok(providers.has(`data:${SHOPIFY_PROVIDER_ID}`), "shopify mangler");
    assert.ok(providers.has(`crm:${HUBSPOT_PROVIDER_ID}`), "hubspot mangler");
    assert.ok(providers.has(`email_marketing:${KLAVIYO_PROVIDER_ID}`), "klaviyo mangler");
    assert.ok(providers.has(`notification:${SLACK_PROVIDER_ID}`), "slack mangler");
    assert.ok(providers.has(`data:${NOTION_PROVIDER_ID}`), "notion mangler");
    assert.ok(providers.has(`shipping:${SHIPMONDO_PROVIDER_ID}`), "shipmondo mangler");
    assert.ok(providers.has(`esign:${DOCUSIGN_PROVIDER_ID}`), "docusign mangler");
  });

  it("registrerer alle action-IDer i action-katalogen", () => {
    registerRoundOneProviders();
    const expected = [
      ...shopifyActions, ...hubspotActions, ...klaviyoActions, ...slackActions,
      ...notionActions, ...shipmondoActions, ...docusignActions,
    ].map((a) => a.id);
    for (const id of expected) {
      assert.ok(getAction(id), `mangler action ${id}`);
    }
    assert.ok(listActions().length >= expected.length);
  });

  it("er idempotent — kan kalles flere ganger uten duplikater", () => {
    registerRoundOneProviders();
    const beforeCount = listActions().length;
    registerRoundOneProviders();
    assert.equal(listActions().length, beforeCount);
  });

  it("listActions(filter={provider}) filtrerer korrekt", () => {
    registerRoundOneProviders();
    const slackOnly = listActions({ provider: SLACK_PROVIDER_ID });
    assert.ok(slackOnly.length >= 1);
    assert.ok(slackOnly.every((a) => a.connectorProvider === SLACK_PROVIDER_ID));
  });

  it("hver provider har minst én action med gyldig kind=step", () => {
    registerRoundOneProviders();
    for (const provider of [SHOPIFY_PROVIDER_ID, HUBSPOT_PROVIDER_ID, KLAVIYO_PROVIDER_ID, SLACK_PROVIDER_ID, NOTION_PROVIDER_ID, SHIPMONDO_PROVIDER_ID, DOCUSIGN_PROVIDER_ID]) {
      const acts = listActions({ provider });
      assert.ok(acts.length >= 1, `${provider} har ingen actions`);
      assert.ok(acts.every((a) => a.kind === "step"));
    }
  });

  it("hver registrert connector har required config-felter", () => {
    registerRoundOneProviders();
    for (const c of listConnectors()) {
      assert.ok(c.requiredConfigFields.length > 0, `${c.provider} har ingen config-felter`);
      // Hver connector som støtter webhooks må ha verifyWebhookSignature
      if (c.supportsWebhooks) {
        assert.ok(typeof c.verifyWebhookSignature === "function", `${c.provider} mangler verifyWebhookSignature`);
      }
    }
  });

  it("getConnector oppslag fungerer for hver provider", () => {
    registerRoundOneProviders();
    assert.ok(getConnector("data", SHOPIFY_PROVIDER_ID));
    assert.ok(getConnector("crm", HUBSPOT_PROVIDER_ID));
    assert.ok(getConnector("email_marketing", KLAVIYO_PROVIDER_ID));
    assert.ok(getConnector("notification", SLACK_PROVIDER_ID));
    assert.ok(getConnector("data", NOTION_PROVIDER_ID));
    assert.ok(getConnector("shipping", SHIPMONDO_PROVIDER_ID));
    assert.ok(getConnector("esign", DOCUSIGN_PROVIDER_ID));
  });

  it("hver registrert action har en tilhørende runtime-handler", () => {
    registerRoundOneProviders();
    const allActionIds = [
      ...shopifyActions, ...hubspotActions, ...klaviyoActions, ...slackActions,
      ...notionActions, ...shipmondoActions, ...docusignActions,
    ].map((a) => a.id);
    for (const id of allActionIds) {
      assert.ok(getActionHandler(id), `mangler handler for ${id}`);
    }
  });
});

// ============================================================
// executeAction — runtime-binding via katalog
// ============================================================

describe("executeAction", () => {
  beforeEach(() => {
    clearActionCatalogForTests();
    clearRegistryForTests();
    registerRoundOneProviders();
  });

  it("returnerer ok=false for ukjent handling", async () => {
    const r = await executeAction("does.not.exist", ctx(), {});
    assert.equal(r.ok, false);
    assert.match(r.errorMessage ?? "", /Ukjent handling/);
  });

  it("returnerer ok=false hvis required input mangler", async () => {
    // shopify.push_order_status krever orderId + status
    const r = await executeAction("shopify.push_order_status", ctx({
      config: { shop_domain: "x.myshopify.com", api_version: "2024-10" },
      secrets: { access_token: "t" },
    }), {});
    assert.equal(r.ok, false);
    assert.match(r.errorMessage ?? "", /Mangler påkrevde input-felt/);
  });

  it("kaller riktig provider-handler og returnerer dens output (slack.list_channels)", async () => {
    // Vi binder en stub-handler over default-handler for å unngå nettverk;
    // dette beviser at executeAction faktisk kaller registerActionHandler-en.
    const { registerActionHandler } = await import("../action-catalog");
    registerActionHandler("slack.list_channels", async () => ({
      ok: true,
      output: { channels: [{ id: "C1", name: "general", isPrivate: false }] },
    }));
    const r = await executeAction("slack.list_channels", ctx({ secrets: { bot_token: "xoxb" } }), {});
    assert.equal(r.ok, true);
    assert.deepEqual(r.output, { channels: [{ id: "C1", name: "general", isPrivate: false }] });
  });

  it("fanger handler-exceptions og returnerer ok=false med errorMessage", async () => {
    const { registerActionHandler } = await import("../action-catalog");
    registerActionHandler("notion.sync_database", async () => {
      throw new Error("boom");
    });
    const r = await executeAction("notion.sync_database", ctx(), {});
    assert.equal(r.ok, false);
    assert.equal(r.errorMessage, "boom");
  });
});
