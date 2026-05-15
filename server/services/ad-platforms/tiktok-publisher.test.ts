// Task #2378 — Enhetstester for TikTok-publisher.
// Mocker `globalThis.fetch` og `db.select`-kjeden så vi aldri snakker mot
// ekte TikTok Marketing API eller Postgres. Dekker happy path + alle
// `AdPublishError`-koder publisheren kan kaste, og status-mappingen.

import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

import { db } from "../../db";
import { tiktokAdPublisher } from "./tiktok-publisher";
import { AdPublishError, type PublishInput } from "./types";
import type { AdCreative, AdCampaign, AdCreativeVariant } from "@shared/schema";

interface MockCall { url: string; init?: RequestInit }

const originalFetch = globalThis.fetch;
const originalSelect = db.select;
const originalEnvToken = process.env.TIKTOK_ACCESS_TOKEN;
const originalEnvAdvertiser = process.env.TIKTOK_ADVERTISER_ID;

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

function tiktokOk(data: unknown): Response {
  return new Response(JSON.stringify({ code: 0, message: "OK", data }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function tiktokErr(code: number, message: string, http = 200): Response {
  return new Response(JSON.stringify({ code, message, data: {} }), {
    status: http,
    headers: { "Content-Type": "application/json" },
  });
}

interface ConnRow { status: string; accessToken: string | null; accountId: string | null }

function stubDbConnection(row: ConnRow | null): void {
  const limit = (_n: number) => Promise.resolve(row ? [row] : []);
  const where = (_w: unknown) => ({ limit });
  const from = (_t: unknown) => ({ where });
  (db as unknown as { select: (cols?: unknown) => { from: typeof from } }).select = () => ({ from });
}

const baseCreative: AdCreative = {
  id: "creative-1",
  campaignId: "campaign-1",
  name: "Sommerkampanje",
  copyFramework: "benefit_focused",
  primaryText: "Kjøp i dag",
  headline: "Kjøp betakaroten",
  description: "Naturlig brunfarge",
  callToAction: "SHOP_NOW",
  imageUrl: "https://cdn.example.com/img.jpg",
  imagePath: null,
  landingPageUrl: "https://betakaroten.plus",
  status: "draft",
  aiGenerated: false,
  generationPrompt: null,
  generationContext: null,
  studioProjectId: null,
  externalPlatform: null,
  externalAdId: null,
  externalCampaignId: null,
  publishedAt: null,
  publishedBy: null,
  publishStatus: null,
  publishError: null,
  createdAt: new Date(),
  updatedAt: new Date(),
} as unknown as AdCreative;

const baseCampaign = { id: "campaign-1", name: "Test" } as unknown as AdCampaign;
const baseVariant: AdCreativeVariant = {
  id: "variant-1",
  creativeId: "creative-1",
  campaignId: "campaign-1",
  variantLabel: "A",
  trackingUrl: "https://betakaroten.plus/?utm_content=A",
  primaryText: "Variant primary",
  headline: "Variant headline",
  description: "Variant desc",
  imageUrl: "https://cdn.example.com/v.jpg",
  status: "active",
} as unknown as AdCreativeVariant;

function input(overrides: Partial<PublishInput> = {}): PublishInput {
  return {
    creative: baseCreative,
    campaign: baseCampaign,
    variant: baseVariant,
    externalCampaignId: "ext-camp-1",
    externalAdsetId: "adgroup-1",
    ...overrides,
  };
}

beforeEach(() => {
  delete process.env.TIKTOK_ACCESS_TOKEN;
  delete process.env.TIKTOK_ADVERTISER_ID;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  (db as unknown as { select: typeof originalSelect }).select = originalSelect;
  if (originalEnvToken === undefined) delete process.env.TIKTOK_ACCESS_TOKEN;
  else process.env.TIKTOK_ACCESS_TOKEN = originalEnvToken;
  if (originalEnvAdvertiser === undefined) delete process.env.TIKTOK_ADVERTISER_ID;
  else process.env.TIKTOK_ADVERTISER_ID = originalEnvAdvertiser;
});

describe("tiktokAdPublisher.publish — happy path", () => {
  it("verifiserer ad-group, laster opp bilde, oppretter ad, pauser den", async () => {
    stubDbConnection({ status: "connected", accessToken: "tok", accountId: "adv-999" });
    const calls = installFetchMock((call) => {
      if (call.url.includes("/adgroup/get/")) {
        return tiktokOk({ list: [{ adgroup_id: "adgroup-1", campaign_id: "ext-camp-1" }] });
      }
      if (call.url.includes("/file/image/ad/upload/")) {
        return tiktokOk({ image_id: "img-555" });
      }
      if (call.url.includes("/ad/create/")) {
        return tiktokOk({ ad_ids: ["ad-777"] });
      }
      if (call.url.includes("/ad/status/update/")) {
        return tiktokOk({});
      }
      throw new Error(`Uventet URL i mock: ${call.url}`);
    });

    const result = await tiktokAdPublisher.publish(input());
    assert.equal(result.externalAdId, "ad-777");
    assert.equal(result.externalCampaignId, "ext-camp-1");
    assert.equal(result.status, "PAUSED");
    assert.match(result.externalUrl ?? "", /search=ad-777/);
    // adgroup/get + image upload + ad/create + status/update = 4
    assert.equal(calls.length, 4);
  });
});

describe("tiktokAdPublisher — stub-mode (dev/test uten token)", () => {
  const originalNodeEnv = process.env.NODE_ENV;
  afterEach(() => {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
  });

  it("publish returnerer deterministisk stub-svar uten å treffe fetch", async () => {
    stubDbConnection(null);
    process.env.NODE_ENV = "development";
    let fetchCalls = 0;
    installFetchMock(() => { fetchCalls++; return tiktokOk({}); });
    const result = await tiktokAdPublisher.publish(input());
    assert.equal(fetchCalls, 0);
    assert.equal(result.status, "PAUSED");
    assert.match(result.externalAdId, /^stub-tt-/);
    assert.equal(result.externalCampaignId, "ext-camp-1");
  });

  it("pauseAd / resumeAd / fetchAdStatus svarer i stub-mode uten fetch", async () => {
    stubDbConnection(null);
    process.env.NODE_ENV = "development";
    let fetchCalls = 0;
    installFetchMock(() => { fetchCalls++; return tiktokOk({}); });
    const paused = await tiktokAdPublisher.pauseAd({ externalAdId: "stub-1" });
    const resumed = await tiktokAdPublisher.resumeAd({ externalAdId: "stub-1" });
    const status = await tiktokAdPublisher.fetchAdStatus("stub-1");
    assert.equal(fetchCalls, 0);
    assert.equal(paused.status, "PAUSED");
    assert.equal(resumed.status, "ACTIVE");
    assert.equal(status.status, "paused");
    assert.equal(status.rawStatus, "STUB");
  });

  it("prod fail-closed: kaster missing_connection når NODE_ENV=production", async () => {
    stubDbConnection(null);
    process.env.NODE_ENV = "production";
    await assert.rejects(
      () => tiktokAdPublisher.publish(input()),
      (err: AdPublishError) => err.code === "missing_connection",
    );
  });
});

describe("tiktokAdPublisher.publish — feilbaner", () => {
  it("missing_connection i prod når ingen rad og ingen env-token", async () => {
    stubDbConnection(null);
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      await assert.rejects(
        () => tiktokAdPublisher.publish(input()),
        (err: AdPublishError) => err.code === "missing_connection",
      );
    } finally {
      if (prev === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prev;
    }
  });

  it("missing_connection i prod når status ikke er connected og ingen env-token", async () => {
    stubDbConnection({ status: "disconnected", accessToken: "tok", accountId: "adv-999" });
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      await assert.rejects(
        () => tiktokAdPublisher.publish(input()),
        (err: AdPublishError) => err.code === "missing_connection",
      );
    } finally {
      if (prev === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prev;
    }
  });

  it("missing_config når advertiser-ID mangler", async () => {
    stubDbConnection({ status: "connected", accessToken: "tok", accountId: null });
    await assert.rejects(
      () => tiktokAdPublisher.publish(input()),
      (err: AdPublishError) => err.code === "missing_config",
    );
  });

  it("invalid_input når ad-group mangler", async () => {
    stubDbConnection({ status: "connected", accessToken: "tok", accountId: "adv-999" });
    installFetchMock(() => tiktokOk({}));
    await assert.rejects(
      () => tiktokAdPublisher.publish(input({ externalAdsetId: null })),
      (err: AdPublishError) => err.code === "invalid_input",
    );
  });

  it("invalid_input når ad-group hører til annen kampanje", async () => {
    stubDbConnection({ status: "connected", accessToken: "tok", accountId: "adv-999" });
    installFetchMock((call) => {
      if (call.url.includes("/adgroup/get/")) {
        return tiktokOk({ list: [{ adgroup_id: "adgroup-1", campaign_id: "annen-camp" }] });
      }
      throw new Error(`Uventet URL: ${call.url}`);
    });
    await assert.rejects(
      () => tiktokAdPublisher.publish(input()),
      (err: AdPublishError) =>
        err.code === "invalid_input" && /hører til kampanje/.test(err.userMessage),
    );
  });

  it("invalid_input når kreativen mangler både video og bilde", async () => {
    stubDbConnection({ status: "connected", accessToken: "tok", accountId: "adv-999" });
    installFetchMock((call) => {
      if (call.url.includes("/adgroup/get/")) {
        return tiktokOk({ list: [{ adgroup_id: "adgroup-1", campaign_id: "ext-camp-1" }] });
      }
      throw new Error(`Uventet URL: ${call.url}`);
    });
    const noImg = { ...baseCreative, imageUrl: null } as AdCreative;
    const noImgVar = { ...baseVariant, imageUrl: null } as AdCreativeVariant;
    await assert.rejects(
      () => tiktokAdPublisher.publish(input({ creative: noImg, variant: noImgVar })),
      (err: AdPublishError) =>
        err.code === "invalid_input" && /video eller et bilde/.test(err.userMessage),
    );
  });

  it("api_error når TikTok avviser ad/create med ikke-null code", async () => {
    stubDbConnection({ status: "connected", accessToken: "tok", accountId: "adv-999" });
    installFetchMock((call) => {
      if (call.url.includes("/adgroup/get/")) {
        return tiktokOk({ list: [{ adgroup_id: "adgroup-1", campaign_id: "ext-camp-1" }] });
      }
      if (call.url.includes("/file/image/ad/upload/")) {
        return tiktokOk({ image_id: "img-555" });
      }
      if (call.url.includes("/ad/create/")) {
        return tiktokErr(40100, "Invalid creative");
      }
      throw new Error(`Uventet URL: ${call.url}`);
    });
    await assert.rejects(
      () => tiktokAdPublisher.publish(input()),
      (err: AdPublishError) =>
        err.code === "api_error" && /TikTok API svarte 40100/.test(err.userMessage),
    );
  });

  it("api_error når image-upload returnerer manglende image_id", async () => {
    stubDbConnection({ status: "connected", accessToken: "tok", accountId: "adv-999" });
    installFetchMock((call) => {
      if (call.url.includes("/adgroup/get/")) {
        return tiktokOk({ list: [{ adgroup_id: "adgroup-1", campaign_id: "ext-camp-1" }] });
      }
      if (call.url.includes("/file/image/ad/upload/")) {
        return tiktokOk({});
      }
      throw new Error(`Uventet URL: ${call.url}`);
    });
    await assert.rejects(
      () => tiktokAdPublisher.publish(input()),
      (err: AdPublishError) =>
        err.code === "api_error" && /image_id/.test(err.userMessage),
    );
  });
});

describe("tiktokAdPublisher.fetchAdStatus — status-mapping", () => {
  beforeEach(() => {
    stubDbConnection({ status: "connected", accessToken: "tok", accountId: "adv-999" });
  });

  const cases: Array<{ op: string; secondary: string; expected: "active" | "paused" | "pending_review" | "rejected" | "removed" }> = [
    { op: "ENABLE", secondary: "AD_STATUS_DELIVERY_OK", expected: "active" },
    { op: "ENABLE", secondary: "DELIVERY_OK", expected: "active" },
    { op: "DISABLE", secondary: "AD_STATUS_DISABLE", expected: "paused" },
    { op: "ENABLE", secondary: "AD_STATUS_AUDIT", expected: "pending_review" },
    { op: "ENABLE", secondary: "AD_STATUS_REAUDIT", expected: "pending_review" },
    { op: "ENABLE", secondary: "AD_STATUS_AUDIT_DENY", expected: "rejected" },
    { op: "DELETE", secondary: "AD_STATUS_DELETE", expected: "removed" },
  ];

  for (const c of cases) {
    it(`mapper operation_status="${c.op}" + secondary_status="${c.secondary}" → "${c.expected}"`, async () => {
      installFetchMock(() =>
        tiktokOk({
          list: [{ ad_id: "ad-1", operation_status: c.op, secondary_status: c.secondary }],
        }),
      );
      const out = await tiktokAdPublisher.fetchAdStatus("ad-1");
      assert.equal(out.status, c.expected);
    });
  }

  it("samler reject_info-meldinger som reviewMessage", async () => {
    installFetchMock(() =>
      tiktokOk({
        list: [{
          ad_id: "ad-1",
          operation_status: "ENABLE",
          secondary_status: "AD_STATUS_AUDIT_DENY",
          reject_info: [{ reject_reason: "Tekst for lang" }, { reject_reason: "Bilde uskarpt" }],
        }],
      }),
    );
    const out = await tiktokAdPublisher.fetchAdStatus("ad-1");
    assert.equal(out.status, "rejected");
    assert.equal(out.reviewMessage, "Tekst for lang; Bilde uskarpt");
  });

  it("returnerer removed når annonsen ikke finnes (tom liste)", async () => {
    installFetchMock(() => tiktokOk({ list: [] }));
    const out = await tiktokAdPublisher.fetchAdStatus("ad-1");
    assert.equal(out.status, "removed");
  });

  it("returnerer removed på TikTok-feilkode 40002", async () => {
    installFetchMock(() => tiktokErr(40002, "Ad not found"));
    const out = await tiktokAdPublisher.fetchAdStatus("ad-1");
    assert.equal(out.status, "removed");
  });

  it("kaster api_error for andre feil-koder", async () => {
    installFetchMock(() => tiktokErr(50001, "Rate limit"));
    await assert.rejects(
      () => tiktokAdPublisher.fetchAdStatus("ad-1"),
      (err: AdPublishError) => err.code === "api_error",
    );
  });
});

describe("tiktokAdPublisher.pauseAd / resumeAd", () => {
  beforeEach(() => {
    stubDbConnection({ status: "connected", accessToken: "tok", accountId: "adv-999" });
  });

  it("pauseAd kaller /ad/status/update/ med DISABLE", async () => {
    const calls = installFetchMock(() => tiktokOk({}));
    const out = await tiktokAdPublisher.pauseAd({ externalAdId: "ad-1" });
    assert.equal(out.status, "PAUSED");
    assert.match(calls[0].url, /\/ad\/status\/update\//);
    assert.match(String(calls[0].init?.body ?? ""), /DISABLE/);
  });

  it("resumeAd kaller /ad/status/update/ med ENABLE", async () => {
    const calls = installFetchMock(() => tiktokOk({}));
    const out = await tiktokAdPublisher.resumeAd({ externalAdId: "ad-1" });
    assert.equal(out.status, "ACTIVE");
    assert.match(String(calls[0].init?.body ?? ""), /ENABLE/);
  });
});
