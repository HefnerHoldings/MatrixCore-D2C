// Task #2126 — Enhetstester for Google Ads-publisher.
// Mocker globalThis.fetch og db.select-kjeden, samt env-vars for OAuth-
// kreds. Dekker happy path + alle AdPublishError-koder publisheren kan
// kaste:
//   - missing_config (ingen client-id/secret/developer-token)
//   - missing_connection (ingen connected-rad / refresh-token mangler /
//     OAuth-refresh feiler)
//   - invalid_input (manglende ad-group, ad-group ikke funnet, ad-group
//     hører til annen kampanje, search-API feiler)
//   - api_error (mutate-endepunkt 4xx/5xx)

import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

import { db } from "../../db";
import { googleAdPublisher } from "./google-publisher";
import { AdPublishError, type PublishInput } from "./types";
import type { AdCreative, AdCampaign, AdCreativeVariant } from "@shared/schema";

const ENV_KEYS = [
  "GOOGLE_ADS_CLIENT_ID",
  "GOOGLE_ADS_CLIENT_SECRET",
  "GOOGLE_ADS_DEVELOPER_TOKEN",
  "GOOGLE_ADS_REFRESH_TOKEN",
  "GOOGLE_ADS_CUSTOMER_ID",
] as const;

const originalFetch = globalThis.fetch;
const originalSelect = db.select;
let envSnapshot: Record<string, string | undefined> = {};

function setBaseEnv(): void {
  process.env.GOOGLE_ADS_CLIENT_ID = "client-id";
  process.env.GOOGLE_ADS_CLIENT_SECRET = "client-secret";
  process.env.GOOGLE_ADS_DEVELOPER_TOKEN = "dev-token";
}

interface MockCall { url: string; init?: RequestInit }

function installFetchMock(handler: (call: MockCall) => Response | Promise<Response>): MockCall[] {
  const calls: MockCall[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const call: MockCall = { url, init };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
  return calls;
}

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
}

interface ConnectionRow {
  status: string;
  accessToken?: string | null;
  refreshToken?: string | null;
  accountId?: string | null;
}

function stubDbConnection(row: ConnectionRow | null): void {
  const limit = (_n: number) => Promise.resolve(row ? [row] : []);
  const where = (_w: unknown) => ({ limit });
  const from = (_t: unknown) => ({ where });
  (db as unknown as { select: (cols?: unknown) => { from: typeof from } }).select = () => ({ from });
}

const baseCreative = {
  id: "c1",
  campaignId: "camp1",
  name: "Test-kreativ",
  primaryText: "Brødtekst",
  headline: "Overskrift",
  description: "Beskrivelse",
  callToAction: "SHOP_NOW",
  imageUrl: "https://cdn.example.com/img.jpg",
  landingPageUrl: "https://betakaroten.plus",
} as unknown as AdCreative;

const baseCampaign = { id: "camp1", name: "Camp" } as unknown as AdCampaign;
const baseVariant = {
  id: "v1",
  creativeId: "c1",
  campaignId: "camp1",
  variantLabel: "A",
  trackingUrl: "https://betakaroten.plus/?utm_content=A",
  headline: "V-overskrift",
  description: "V-beskrivelse",
} as unknown as AdCreativeVariant;

function input(overrides: Partial<PublishInput> = {}): PublishInput {
  return {
    creative: baseCreative,
    campaign: baseCampaign,
    variant: baseVariant,
    externalCampaignId: "999",
    externalAdsetId: "555",
    ...overrides,
  };
}

beforeEach(() => {
  envSnapshot = {};
  for (const k of ENV_KEYS) envSnapshot[k] = process.env[k];
  setBaseEnv();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  (db as unknown as { select: typeof originalSelect }).select = originalSelect;
  for (const k of ENV_KEYS) {
    if (envSnapshot[k] === undefined) delete process.env[k];
    else process.env[k] = envSnapshot[k]!;
  }
});

describe("googleAdPublisher.publish — happy path", () => {
  it("refresher token, verifiserer ad-group og oppretter responsive search ad", async () => {
    stubDbConnection({
      status: "connected",
      refreshToken: "refresh-tok",
      accountId: "123-456-7890",
    });
    const calls = installFetchMock((call) => {
      if (call.url.includes("oauth2.googleapis.com/token")) {
        return jsonResponse({ access_token: "access-xyz" });
      }
      if (call.url.endsWith(":search")) {
        return jsonResponse({ results: [{ campaign: { id: "999" } }] });
      }
      if (call.url.endsWith("adGroupAds:mutate")) {
        return jsonResponse({
          results: [{ resourceName: "customers/1234567890/adGroupAds/555~888" }],
        });
      }
      throw new Error(`Uventet URL: ${call.url}`);
    });

    const result = await googleAdPublisher.publish(input());
    assert.equal(result.externalCampaignId, "999");
    assert.equal(result.externalAdId, "555~888");
    assert.equal(result.status, "PAUSED");
    assert.equal(calls.length, 3);
  });
});

describe("googleAdPublisher.publish — feilbaner", () => {
  it("missing_config når client-id mangler", async () => {
    delete process.env.GOOGLE_ADS_CLIENT_ID;
    await assert.rejects(
      () => googleAdPublisher.publish(input()),
      (err: AdPublishError) => err.code === "missing_config",
    );
  });

  it("missing_config når developer-token mangler", async () => {
    delete process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
    await assert.rejects(
      () => googleAdPublisher.publish(input()),
      (err: AdPublishError) => err.code === "missing_config",
    );
  });

  it("missing_connection når ingen rad finnes", async () => {
    stubDbConnection(null);
    await assert.rejects(
      () => googleAdPublisher.publish(input()),
      (err: AdPublishError) => err.code === "missing_connection",
    );
  });

  it("missing_connection når refresh-token og env-fallback mangler", async () => {
    stubDbConnection({ status: "connected", refreshToken: null, accountId: "123" });
    await assert.rejects(
      () => googleAdPublisher.publish(input()),
      (err: AdPublishError) => err.code === "missing_connection",
    );
  });

  it("missing_connection når OAuth-refresh feiler", async () => {
    stubDbConnection({ status: "connected", refreshToken: "rt", accountId: "123" });
    installFetchMock(() => new Response("invalid_grant", { status: 400 }));
    await assert.rejects(
      () => googleAdPublisher.publish(input()),
      (err: AdPublishError) =>
        err.code === "missing_connection" && /OAuth-token-refresh feilet/.test(err.userMessage),
    );
  });

  it("invalid_input når ad-group mangler", async () => {
    stubDbConnection({ status: "connected", refreshToken: "rt", accountId: "123" });
    installFetchMock((call) => {
      if (call.url.includes("oauth2")) return jsonResponse({ access_token: "a" });
      throw new Error(`Uventet URL: ${call.url}`);
    });
    await assert.rejects(
      () => googleAdPublisher.publish(input({ externalAdsetId: null })),
      (err: AdPublishError) => err.code === "invalid_input",
    );
  });

  it("invalid_input når searchStream ikke finner ad-group", async () => {
    stubDbConnection({ status: "connected", refreshToken: "rt", accountId: "123" });
    installFetchMock((call) => {
      if (call.url.includes("oauth2")) return jsonResponse({ access_token: "a" });
      if (call.url.endsWith(":search")) return jsonResponse({ results: [] });
      throw new Error(`Uventet URL: ${call.url}`);
    });
    await assert.rejects(
      () => googleAdPublisher.publish(input()),
      (err: AdPublishError) =>
        err.code === "invalid_input" && /Fant ingen kampanje/.test(err.userMessage),
    );
  });

  it("invalid_input når ad-group hører til en annen kampanje", async () => {
    stubDbConnection({ status: "connected", refreshToken: "rt", accountId: "123" });
    installFetchMock((call) => {
      if (call.url.includes("oauth2")) return jsonResponse({ access_token: "a" });
      if (call.url.endsWith(":search")) {
        return jsonResponse({ results: [{ campaign: { id: "888" } }] });
      }
      throw new Error(`Uventet URL: ${call.url}`);
    });
    await assert.rejects(
      () => googleAdPublisher.publish(input({ externalCampaignId: "999" })),
      (err: AdPublishError) =>
        err.code === "invalid_input" && /hører til kampanje 888/.test(err.userMessage),
    );
  });

  it("invalid_input når searchStream-kallet feiler", async () => {
    stubDbConnection({ status: "connected", refreshToken: "rt", accountId: "123" });
    installFetchMock((call) => {
      if (call.url.includes("oauth2")) return jsonResponse({ access_token: "a" });
      if (call.url.endsWith(":search")) return new Response("denied", { status: 403 });
      throw new Error(`Uventet URL: ${call.url}`);
    });
    await assert.rejects(
      () => googleAdPublisher.publish(input()),
      (err: AdPublishError) => err.code === "invalid_input",
    );
  });

  it("api_error når mutate-endepunkt svarer ikke-2xx", async () => {
    stubDbConnection({ status: "connected", refreshToken: "rt", accountId: "123" });
    installFetchMock((call) => {
      if (call.url.includes("oauth2")) return jsonResponse({ access_token: "a" });
      if (call.url.endsWith(":search")) {
        return jsonResponse({ results: [{ campaign: { id: "999" } }] });
      }
      if (call.url.endsWith("adGroupAds:mutate")) {
        return new Response(
          JSON.stringify({ error: { message: "Quota exceeded" } }),
          { status: 429, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Uventet URL: ${call.url}`);
    });
    await assert.rejects(
      () => googleAdPublisher.publish(input()),
      (err: AdPublishError) =>
        err.code === "api_error" && /Google Ads svarte 429/.test(err.userMessage),
    );
  });
});

// Task #2132 — Mappingen fra Google ad_group_ad.status + policy_summary
// (approval_status, review_status) til vår normaliserte enum er verifisert
// her med eksplisitte kombinasjoner. Vi dekker alle terminale + i-bruk-
// kombinasjoner inkludert tomt resultat (annonsen finnes ikke / er REMOVED
// og filtreres bort av default i Google Ads search).
describe("googleAdPublisher.fetchAdStatus — status-mapping", () => {
  function stubSearchResult(row: unknown | null): void {
    installFetchMock((call) => {
      if (call.url.includes("oauth2")) return jsonResponse({ access_token: "a" });
      if (call.url.endsWith(":search")) {
        return jsonResponse({ results: row === null ? [] : [{ adGroupAd: row }] });
      }
      throw new Error(`Uventet URL: ${call.url}`);
    });
  }

  beforeEach(() => {
    stubDbConnection({ status: "connected", refreshToken: "rt", accountId: "123" });
  });

  const cases: Array<{ name: string; row: unknown; expected: "active" | "paused" | "pending_review" | "rejected" | "removed" }> = [
    {
      name: "ENABLED + APPROVED → active",
      row: { status: "ENABLED", policySummary: { approvalStatus: "APPROVED", reviewStatus: "REVIEWED" } },
      expected: "active",
    },
    {
      name: "ENABLED + APPROVED_LIMITED → active",
      row: { status: "ENABLED", policySummary: { approvalStatus: "APPROVED_LIMITED" } },
      expected: "active",
    },
    {
      name: "ENABLED + DISAPPROVED → rejected",
      row: { status: "ENABLED", policySummary: { approvalStatus: "DISAPPROVED" } },
      expected: "rejected",
    },
    {
      name: "ENABLED + UNDER_REVIEW → pending_review",
      row: { status: "ENABLED", policySummary: { reviewStatus: "UNDER_REVIEW" } },
      expected: "pending_review",
    },
    {
      name: "ENABLED + REVIEW_IN_PROGRESS → pending_review",
      row: { status: "ENABLED", policySummary: { reviewStatus: "REVIEW_IN_PROGRESS" } },
      expected: "pending_review",
    },
    {
      name: "ENABLED + AREA_OF_INTEREST_ONLY → pending_review",
      row: { status: "ENABLED", policySummary: { approvalStatus: "AREA_OF_INTEREST_ONLY" } },
      expected: "pending_review",
    },
    {
      name: "PAUSED → paused",
      row: { status: "PAUSED", policySummary: { approvalStatus: "APPROVED" } },
      expected: "paused",
    },
    {
      name: "REMOVED → removed",
      row: { status: "REMOVED", policySummary: { approvalStatus: "APPROVED" } },
      expected: "removed",
    },
    {
      name: "ENABLED uten policySummary → active (approval defaultes til tom)",
      row: { status: "ENABLED" },
      expected: "active",
    },
    {
      name: "ukjent ENABLED-kombinasjon → paused (sikker default)",
      row: { status: "ENABLED", policySummary: { approvalStatus: "UNDER_APPEAL" } },
      expected: "paused",
    },
  ];

  for (const c of cases) {
    it(c.name, async () => {
      stubSearchResult(c.row);
      const out = await googleAdPublisher.fetchAdStatus("555~888");
      assert.equal(out.status, c.expected);
    });
  }

  it("tomt søke-resultat → status='removed'", async () => {
    stubSearchResult(null);
    const out = await googleAdPublisher.fetchAdStatus("555~888");
    assert.equal(out.status, "removed");
    assert.equal(out.rawStatus, "REMOVED");
  });

  it("policy_topic_entries blir slått sammen til reviewMessage", async () => {
    stubSearchResult({
      status: "ENABLED",
      policySummary: {
        approvalStatus: "DISAPPROVED",
        policyTopicEntries: [
          { topic: "HEALTH_CLAIMS", type: "PROHIBITED" },
          { topic: "TRADEMARK" },
        ],
      },
    });
    const out = await googleAdPublisher.fetchAdStatus("555~888");
    assert.equal(out.status, "rejected");
    assert.equal(out.reviewMessage, "HEALTH_CLAIMS (PROHIBITED); TRADEMARK");
  });

  it("kaster api_error ved 4xx fra search-endepunkt", async () => {
    installFetchMock((call) => {
      if (call.url.includes("oauth2")) return jsonResponse({ access_token: "a" });
      if (call.url.endsWith(":search")) {
        return new Response(
          JSON.stringify({ error: { message: "Permission denied" } }),
          { status: 403, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Uventet URL: ${call.url}`);
    });
    await assert.rejects(
      () => googleAdPublisher.fetchAdStatus("555~888"),
      (err: AdPublishError) =>
        err.code === "api_error" && /Google Ads svarte 403/.test(err.userMessage),
    );
  });

  it("invalid_input når externalAdId ikke har numerisk del", async () => {
    installFetchMock((call) => {
      if (call.url.includes("oauth2")) return jsonResponse({ access_token: "a" });
      throw new Error(`Uventet URL: ${call.url}`);
    });
    await assert.rejects(
      () => googleAdPublisher.fetchAdStatus("abc~xyz"),
      (err: AdPublishError) => err.code === "invalid_input",
    );
  });
});
