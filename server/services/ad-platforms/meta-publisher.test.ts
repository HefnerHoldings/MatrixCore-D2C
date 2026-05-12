// Task #2126 — Enhetstester for Meta-publisher.
// Vi mocker `globalThis.fetch` og `db.select`-kjeden så vi aldri snakker
// mot ekte Meta Marketing API eller Postgres. Dekker happy path + alle
// `AdPublishError`-koder publisheren kan kaste:
//   - missing_connection (ingen rad / status != connected / token mangler)
//   - missing_config (account_id mangler / META_ADS_PAGE_ID mangler)
//   - invalid_input (mangler ad-set, ad-set hører til annen kampanje, mangler bilde)
//   - api_error (Meta-svar ikke 2xx ved adcreatives- eller ads-POST)

import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

import { db } from "../../db";
import { metaAdPublisher } from "./meta-publisher";
import { AdPublishError, type PublishInput } from "./types";
import type { AdCreative, AdCampaign, AdCreativeVariant } from "@shared/schema";

interface MockCall { url: string; init?: RequestInit }

const originalFetch = globalThis.fetch;
const originalSelect = db.select;
const originalPageId = process.env.META_ADS_PAGE_ID;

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

function textResponse(text: string, status = 500): Response {
  return new Response(text, { status });
}

interface ConnectionRow {
  status: string;
  accessToken: string | null;
  accountId: string | null;
  refreshToken?: string | null;
}

function stubDbConnection(row: ConnectionRow | null): void {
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
    externalAdsetId: "adset-1",
    ...overrides,
  };
}

beforeEach(() => {
  process.env.META_ADS_PAGE_ID = "page-123";
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  (db as unknown as { select: typeof originalSelect }).select = originalSelect;
  if (originalPageId === undefined) delete process.env.META_ADS_PAGE_ID;
  else process.env.META_ADS_PAGE_ID = originalPageId;
});

describe("metaAdPublisher.publish — happy path", () => {
  it("oppretter adcreative + ad og returnerer ekstern-id", async () => {
    stubDbConnection({ status: "connected", accessToken: "tok", accountId: "999" });
    const calls = installFetchMock((call) => {
      if (call.url.includes("/adset-1?fields=campaign_id")) {
        return jsonResponse({ campaign_id: "ext-camp-1" });
      }
      if (call.url.endsWith("/adcreatives")) {
        return jsonResponse({ id: "ad-creative-555" });
      }
      if (call.url.endsWith("/ads")) {
        return jsonResponse({ id: "ad-777" });
      }
      throw new Error(`Uventet URL i mock: ${call.url}`);
    });

    const result = await metaAdPublisher.publish(input());
    assert.equal(result.externalAdId, "ad-777");
    assert.equal(result.externalCampaignId, "ext-camp-1");
    assert.equal(result.status, "PAUSED");
    assert.match(result.externalUrl ?? "", /selected_ad_ids=ad-777/);
    assert.equal(calls.length, 3);
  });
});

describe("metaAdPublisher.publish — feilbaner", () => {
  it("missing_connection når ingen rad finnes", async () => {
    stubDbConnection(null);
    await assert.rejects(
      () => metaAdPublisher.publish(input()),
      (err: AdPublishError) => err.code === "missing_connection",
    );
  });

  it("missing_connection når status ikke er connected", async () => {
    stubDbConnection({ status: "disconnected", accessToken: "tok", accountId: "999" });
    await assert.rejects(
      () => metaAdPublisher.publish(input()),
      (err: AdPublishError) => err.code === "missing_connection",
    );
  });

  it("missing_connection når token mangler", async () => {
    stubDbConnection({ status: "connected", accessToken: null, accountId: "999" });
    await assert.rejects(
      () => metaAdPublisher.publish(input()),
      (err: AdPublishError) => err.code === "missing_connection",
    );
  });

  it("missing_config når accountId mangler", async () => {
    stubDbConnection({ status: "connected", accessToken: "tok", accountId: null });
    await assert.rejects(
      () => metaAdPublisher.publish(input()),
      (err: AdPublishError) => err.code === "missing_config",
    );
  });

  it("invalid_input når ad-set mangler", async () => {
    stubDbConnection({ status: "connected", accessToken: "tok", accountId: "999" });
    installFetchMock(() => jsonResponse({}));
    await assert.rejects(
      () => metaAdPublisher.publish(input({ externalAdsetId: null })),
      (err: AdPublishError) => err.code === "invalid_input",
    );
  });

  it("invalid_input når ad-set hører til en annen kampanje", async () => {
    stubDbConnection({ status: "connected", accessToken: "tok", accountId: "999" });
    installFetchMock((call) => {
      if (call.url.includes("?fields=campaign_id")) {
        return jsonResponse({ campaign_id: "annet-camp" });
      }
      throw new Error(`Uventet URL: ${call.url}`);
    });
    await assert.rejects(
      () => metaAdPublisher.publish(input()),
      (err: AdPublishError) =>
        err.code === "invalid_input" && /hører til kampanje/.test(err.userMessage),
    );
  });

  it("invalid_input når ad-set-oppslag mot Meta feiler", async () => {
    stubDbConnection({ status: "connected", accessToken: "tok", accountId: "999" });
    installFetchMock(() => textResponse("not found", 404));
    await assert.rejects(
      () => metaAdPublisher.publish(input()),
      (err: AdPublishError) => err.code === "invalid_input",
    );
  });

  it("missing_config når META_ADS_PAGE_ID mangler", async () => {
    delete process.env.META_ADS_PAGE_ID;
    stubDbConnection({ status: "connected", accessToken: "tok", accountId: "999" });
    installFetchMock((call) => {
      if (call.url.includes("?fields=campaign_id")) {
        return jsonResponse({ campaign_id: "ext-camp-1" });
      }
      throw new Error(`Uventet URL: ${call.url}`);
    });
    await assert.rejects(
      () => metaAdPublisher.publish(input()),
      (err: AdPublishError) =>
        err.code === "missing_config" && /META_ADS_PAGE_ID/.test(err.userMessage),
    );
  });

  it("invalid_input når kreativen mangler bilde", async () => {
    stubDbConnection({ status: "connected", accessToken: "tok", accountId: "999" });
    installFetchMock((call) => {
      if (call.url.includes("?fields=campaign_id")) {
        return jsonResponse({ campaign_id: "ext-camp-1" });
      }
      throw new Error(`Uventet URL: ${call.url}`);
    });
    const noImageCreative = { ...baseCreative, imageUrl: null } as AdCreative;
    const noImageVariant = { ...baseVariant, imageUrl: null } as AdCreativeVariant;
    await assert.rejects(
      () =>
        metaAdPublisher.publish(
          input({ creative: noImageCreative, variant: noImageVariant }),
        ),
      (err: AdPublishError) =>
        err.code === "invalid_input" && /mangler et bilde/.test(err.userMessage),
    );
  });

  it("api_error når Meta avviser adcreatives-POST", async () => {
    stubDbConnection({ status: "connected", accessToken: "tok", accountId: "999" });
    installFetchMock((call) => {
      if (call.url.includes("?fields=campaign_id")) {
        return jsonResponse({ campaign_id: "ext-camp-1" });
      }
      if (call.url.endsWith("/adcreatives")) {
        return new Response(
          JSON.stringify({ error: { error_user_msg: "Ugyldig bilde-URL" } }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Uventet URL: ${call.url}`);
    });
    await assert.rejects(
      () => metaAdPublisher.publish(input()),
      (err: AdPublishError) =>
        err.code === "api_error" && /Meta API svarte 400/.test(err.userMessage),
    );
  });

  it("api_error når Meta avviser ads-POST etter at adcreative er opprettet", async () => {
    stubDbConnection({ status: "connected", accessToken: "tok", accountId: "999" });
    installFetchMock((call) => {
      if (call.url.includes("?fields=campaign_id")) {
        return jsonResponse({ campaign_id: "ext-camp-1" });
      }
      if (call.url.endsWith("/adcreatives")) {
        return jsonResponse({ id: "creative-x" });
      }
      if (call.url.endsWith("/ads")) {
        return textResponse("rate limit", 429);
      }
      throw new Error(`Uventet URL: ${call.url}`);
    });
    await assert.rejects(
      () => metaAdPublisher.publish(input()),
      (err: AdPublishError) =>
        err.code === "api_error" && /Meta API svarte 429/.test(err.userMessage),
    );
  });
});

// Task #2132 — Mappingen fra Meta `effective_status` til vår normaliserte
// `AdPlatformReviewStatus` er sentral for at scheduleren skal kunne stole
// på status-poll. Vi lister alle kjente verdier eksplisitt så et nytt
// case som droppes i `switch` fanges opp av testene.
describe("metaAdPublisher.fetchAdStatus — status-mapping", () => {
  function stubFetchStatus(body: unknown, status = 200): void {
    installFetchMock(() => jsonResponse(body, { status }));
  }

  beforeEach(() => {
    stubDbConnection({ status: "connected", accessToken: "tok", accountId: "999" });
  });

  const cases: Array<{ effective: string; expected: "active" | "paused" | "pending_review" | "rejected" | "removed" }> = [
    { effective: "ACTIVE", expected: "active" },
    { effective: "PAUSED", expected: "paused" },
    { effective: "ADSET_PAUSED", expected: "paused" },
    { effective: "CAMPAIGN_PAUSED", expected: "paused" },
    { effective: "DISAPPROVED", expected: "rejected" },
    { effective: "PENDING_REVIEW", expected: "pending_review" },
    { effective: "IN_PROCESS", expected: "pending_review" },
    { effective: "WITH_ISSUES", expected: "pending_review" },
    { effective: "PREAPPROVED", expected: "pending_review" },
    { effective: "PENDING_BILLING_INFO", expected: "pending_review" },
    { effective: "DELETED", expected: "removed" },
    { effective: "ARCHIVED", expected: "removed" },
    // Ukjent status faller til "paused" (sikker default — annonsen
    // leverer ikke før vi vet sikkert at den er aktiv).
    { effective: "SOMETHING_NEW", expected: "paused" },
  ];

  for (const c of cases) {
    it(`mapper effective_status="${c.effective}" → "${c.expected}"`, async () => {
      stubFetchStatus({ effective_status: c.effective });
      const out = await metaAdPublisher.fetchAdStatus("ad-1");
      assert.equal(out.status, c.expected);
      assert.equal(out.rawStatus, c.effective);
    });
  }

  it("faller tilbake til configured_status hvis effective_status mangler", async () => {
    stubFetchStatus({ configured_status: "PAUSED" });
    const out = await metaAdPublisher.fetchAdStatus("ad-1");
    assert.equal(out.status, "paused");
    assert.equal(out.rawStatus, "PAUSED");
  });

  it("samler issues_info-meldinger som reviewMessage ved DISAPPROVED", async () => {
    stubFetchStatus({
      effective_status: "DISAPPROVED",
      issues_info: [
        { error_summary: "Bilde brudd" },
        { error_message: "Tekst for lang" },
      ],
    });
    const out = await metaAdPublisher.fetchAdStatus("ad-1");
    assert.equal(out.status, "rejected");
    assert.equal(out.reviewMessage, "Bilde brudd; Tekst for lang");
  });

  it("faller tilbake til recommendations når issues_info er tom", async () => {
    stubFetchStatus({
      effective_status: "ACTIVE",
      issues_info: [],
      recommendations: [{ message: "Vurder flere bilder" }],
    });
    const out = await metaAdPublisher.fetchAdStatus("ad-1");
    assert.equal(out.status, "active");
    assert.equal(out.reviewMessage, "Vurder flere bilder");
  });

  it("returnerer status='removed' ved 404", async () => {
    installFetchMock(() => textResponse("not found", 404));
    const out = await metaAdPublisher.fetchAdStatus("ad-1");
    assert.equal(out.status, "removed");
    assert.equal(out.rawStatus, "DELETED");
  });

  it("returnerer status='removed' ved Meta-feilkode 100 (ad ikke funnet)", async () => {
    installFetchMock(() =>
      new Response(
        JSON.stringify({ error: { code: 100, message: "Object does not exist" } }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      ),
    );
    const out = await metaAdPublisher.fetchAdStatus("ad-1");
    assert.equal(out.status, "removed");
    assert.equal(out.reviewMessage, "Object does not exist");
  });

  it("returnerer status='removed' ved Meta-feilkode 803", async () => {
    installFetchMock(() =>
      new Response(
        JSON.stringify({ error: { code: 803, message: "ID not usable" } }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      ),
    );
    const out = await metaAdPublisher.fetchAdStatus("ad-1");
    assert.equal(out.status, "removed");
  });

  it("kaster api_error for andre feil-svar", async () => {
    installFetchMock(() =>
      new Response(
        JSON.stringify({ error: { code: 17, message: "User request limit reached" } }),
        { status: 429, headers: { "Content-Type": "application/json" } },
      ),
    );
    await assert.rejects(
      () => metaAdPublisher.fetchAdStatus("ad-1"),
      (err: AdPublishError) =>
        err.code === "api_error" && /Meta API svarte 429/.test(err.userMessage),
    );
  });
});
