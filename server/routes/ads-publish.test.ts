// Task #2126 — Integrasjonstest for POST /api/admin/ads/creatives/:id/publish.
// Verifiserer status-koder og audit-logging for hver feilbane fra Task
// #2113-publisher-pipelinen:
//   - 412 missing_connection / missing_config (plattform-koblingen mangler)
//   - 400 invalid_input / platform_unsupported / Zod-valideringsfeil
//   - 502 api_error (mappet fra plattform-svar)
//   - 409 dupliserings-vinduet (60 s)
//   - 201 happy path
//
// Vi bruker samme mønster som andre admin-route-tester: minimal Express-
// app med en mock-middleware som setter session = isAdmin, og stubber
// `storage`/`db.insert` direkte (ingen DB i denne testen). Publishers
// override-es per test ved å erstatte `metaAdPublisher.publish` /
// `googleAdPublisher.publish` så vi aldri snakker mot ekte API-er.

import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";

import { storage } from "../storage";
import { db } from "../db";
import { registerAdsRoutes } from "./ads";
import { AdPublishError } from "../services/ad-platforms";
import { metaAdPublisher } from "../services/ad-platforms/meta-publisher";
import { googleAdPublisher } from "../services/ad-platforms/google-publisher";

interface AuditCall { values: Record<string, unknown> }
const auditCalls: AuditCall[] = [];

const STORAGE_KEYS = [
  "getAdCreative",
  "getAdCampaign",
  "getAdVariant",
  "getAdVariantsByCreative",
  "updateAdCreative",
] as const;
type StorageKey = (typeof STORAGE_KEYS)[number];
const savedStorage: Record<string, unknown> = {};
const savedDbInsert = db.insert;
const savedMetaPublish = metaAdPublisher.publish;
const savedGooglePublish = googleAdPublisher.publish;

interface AdCreativeRow {
  id: string;
  campaignId: string;
  name: string;
  imageUrl: string | null;
  externalAdId: string | null;
  externalPlatform: string | null;
  externalCampaignId: string | null;
  publishedAt: Date | null;
  publishStatus: string | null;
  publishError: string | null;
}

let creativeRow: AdCreativeRow;
let updateCalls: Array<{ id: string; data: Record<string, unknown> }> = [];

function setStorage<K extends StorageKey>(name: K, fn: unknown): void {
  (storage as unknown as Record<string, unknown>)[name] = fn;
}

function snapshotStorage(): void {
  for (const k of STORAGE_KEYS) {
    savedStorage[k] = (storage as unknown as Record<string, unknown>)[k];
  }
}

function restoreStorage(): void {
  for (const k of STORAGE_KEYS) {
    (storage as unknown as Record<string, unknown>)[k] = savedStorage[k];
  }
}

function stubDbInsert(): void {
  // Audit-modulen kaller `db.insert(auditLogs).values({...})`. Vi fanger
  // alle .values()-kall slik at testen kan asserte action-strengen.
  // Andre tabeller dukker ikke opp i denne route-en, så det er trygt å
  // logge alle inserts i én bøtte.
  const insertFn: unknown = (_table: unknown) => ({
    values: (v: Record<string, unknown>) => {
      auditCalls.push({ values: v });
      return Promise.resolve();
    },
  });
  (db as unknown as { insert: unknown }).insert = insertFn;
}

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { session?: Record<string, unknown> }).session = {
      isAdmin: true,
      userId: "test-admin-2126",
      role: "admin",
      frontId: null,
    };
    next();
  });
  registerAdsRoutes(app);
  return app;
}

interface Resp { status: number; body: any }
async function call(
  app: express.Express,
  method: "POST",
  path: string,
  body?: unknown,
): Promise<Resp> {
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = body !== undefined ? JSON.stringify(body) : "";
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (data) headers["Content-Length"] = String(Buffer.byteLength(data));
      const req = http.request(
        { host: "127.0.0.1", port, path, method, headers },
        (res) => {
          let buf = "";
          res.on("data", (c: Buffer) => (buf += c.toString("utf8")));
          res.on("end", () => {
            server.close();
            try { resolve({ status: res.statusCode ?? 0, body: buf ? JSON.parse(buf) : null }); }
            catch { resolve({ status: res.statusCode ?? 0, body: buf as any }); }
          });
        },
      );
      if (data) req.write(data);
      req.end();
    });
  });
}

beforeEach(() => {
  snapshotStorage();
  stubDbInsert();
  auditCalls.length = 0;
  updateCalls = [];

  creativeRow = {
    id: "00000000-0000-4000-8000-000000000001",
    campaignId: "00000000-0000-4000-8000-000000000002",
    name: "Test-kreativ",
    imageUrl: "https://cdn.example.com/img.jpg",
    externalAdId: null,
    externalPlatform: null,
    externalCampaignId: null,
    publishedAt: null,
    publishStatus: null,
    publishError: null,
  };

  setStorage("getAdCreative", async (_id: string) => creativeRow);
  setStorage("getAdCampaign", async (_id: string) => ({
    id: creativeRow.campaignId,
    name: "Camp",
  }));
  setStorage("getAdVariant", async (_id: string) => null);
  setStorage("getAdVariantsByCreative", async (_id: string) => []);
  setStorage("updateAdCreative", async (id: string, data: Record<string, unknown>) => {
    updateCalls.push({ id, data });
    return { ...creativeRow, ...data };
  });
});

afterEach(() => {
  restoreStorage();
  (db as unknown as { insert: typeof savedDbInsert }).insert = savedDbInsert;
  metaAdPublisher.publish = savedMetaPublish;
  googleAdPublisher.publish = savedGooglePublish;
});

const VALID_ID = "00000000-0000-4000-8000-000000000001";

function actions(): string[] {
  return auditCalls
    .map((c) => c.values.action)
    .filter((a): a is string => typeof a === "string");
}

describe("POST /api/admin/ads/creatives/:id/publish — feilkoder (Task #2126)", () => {
  it("happy path → 201 og audit-logger ad_creative.published", async () => {
    metaAdPublisher.publish = async () => ({
      externalAdId: "ad-1",
      externalCampaignId: "ext-camp",
      status: "PAUSED",
      externalUrl: "https://business.facebook.com/x",
    });

    const app = makeApp();
    const res = await call(app, "POST", `/api/admin/ads/creatives/${VALID_ID}/publish`, {
      platform: "meta",
      externalCampaignId: "ext-camp",
      externalAdsetId: "adset-1",
    });

    assert.equal(res.status, 201);
    assert.equal(res.body.externalAdId, "ad-1");
    assert.ok(actions().includes("ad_creative.published"));
    // updateAdCreative ble kalt med publishStatus=published
    const published = updateCalls.find((c) => c.data.publishStatus === "published");
    assert.ok(published, "forventet update med publishStatus=published");
  });

  it("missing_connection → 412 og audit ad_creative.publish_failed", async () => {
    metaAdPublisher.publish = async () => {
      throw new AdPublishError("missing_connection", "Meta er ikke koblet", "meta");
    };
    const app = makeApp();
    const res = await call(app, "POST", `/api/admin/ads/creatives/${VALID_ID}/publish`, {
      platform: "meta",
      externalCampaignId: "ext-camp",
      externalAdsetId: "adset-1",
    });
    assert.equal(res.status, 412);
    assert.equal(res.body.code, "missing_connection");
    assert.ok(actions().includes("ad_creative.publish_failed"));
    const failedAudit = auditCalls.find(
      (c) => c.values.action === "ad_creative.publish_failed",
    );
    assert.ok(failedAudit);
    const details = failedAudit!.values.details as Record<string, unknown>;
    assert.equal(details.errorCode, "missing_connection");
  });

  it("missing_config → 412", async () => {
    metaAdPublisher.publish = async () => {
      throw new AdPublishError("missing_config", "Side-ID mangler", "meta");
    };
    const app = makeApp();
    const res = await call(app, "POST", `/api/admin/ads/creatives/${VALID_ID}/publish`, {
      platform: "meta",
      externalCampaignId: "ext-camp",
      externalAdsetId: "adset-1",
    });
    assert.equal(res.status, 412);
    assert.equal(res.body.code, "missing_config");
  });

  it("invalid_input → 400", async () => {
    metaAdPublisher.publish = async () => {
      throw new AdPublishError("invalid_input", "Ad-set hører til feil kampanje", "meta");
    };
    const app = makeApp();
    const res = await call(app, "POST", `/api/admin/ads/creatives/${VALID_ID}/publish`, {
      platform: "meta",
      externalCampaignId: "ext-camp",
      externalAdsetId: "adset-1",
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.code, "invalid_input");
  });

  it("api_error → 502", async () => {
    googleAdPublisher.publish = async () => {
      throw new AdPublishError("api_error", "Google Ads svarte 500", "google");
    };
    const app = makeApp();
    const res = await call(app, "POST", `/api/admin/ads/creatives/${VALID_ID}/publish`, {
      platform: "google",
      externalCampaignId: "ext-camp",
      externalAdsetId: "555",
    });
    assert.equal(res.status, 502);
    assert.equal(res.body.code, "api_error");
    assert.ok(actions().includes("ad_creative.publish_failed"));
  });

  it("dobbel publisering innen 60s → 409 og audit publish_blocked_duplicate", async () => {
    creativeRow.externalAdId = "existing-ad";
    creativeRow.externalPlatform = "meta";
    creativeRow.externalCampaignId = "ext-camp";
    creativeRow.publishedAt = new Date(Date.now() - 1000); // 1s siden

    // Sett tellerstub FØR requesten slik at vi faktisk kan verifisere at
    // duplisering-vakten kortslutter pipelinen før publisheren kalles.
    let publishCalls = 0;
    metaAdPublisher.publish = async () => {
      publishCalls += 1;
      throw new Error("publish skulle ikke ha vært kalt");
    };

    const app = makeApp();
    const res = await call(app, "POST", `/api/admin/ads/creatives/${VALID_ID}/publish`, {
      platform: "meta",
      externalCampaignId: "ext-camp",
      externalAdsetId: "adset-1",
    });

    assert.equal(res.status, 409);
    assert.equal(res.body.externalAdId, "existing-ad");
    assert.ok(actions().includes("ad_creative.publish_blocked_duplicate"));
    assert.equal(publishCalls, 0, "publisher skal ikke ha blitt kalt innenfor dupliserings-vinduet");
  });

  it("re-publisering etter 60s-vinduet slipper gjennom (ikke 409)", async () => {
    creativeRow.externalAdId = "old-ad";
    creativeRow.externalPlatform = "meta";
    creativeRow.externalCampaignId = "ext-camp";
    creativeRow.publishedAt = new Date(Date.now() - 120_000); // 2 min siden

    metaAdPublisher.publish = async () => ({
      externalAdId: "new-ad",
      externalCampaignId: "ext-camp",
      status: "PAUSED",
      externalUrl: null,
    });

    const app = makeApp();
    const res = await call(app, "POST", `/api/admin/ads/creatives/${VALID_ID}/publish`, {
      platform: "meta",
      externalCampaignId: "ext-camp",
      externalAdsetId: "adset-1",
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.externalAdId, "new-ad");
  });

  it("Zod-validering avviser ukjent plattform → 400 (uten å treffe publisher)", async () => {
    const app = makeApp();
    const res = await call(app, "POST", `/api/admin/ads/creatives/${VALID_ID}/publish`, {
      platform: "snapchat",
      externalCampaignId: "ext-camp",
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.error, "Ugyldig data");
  });

  it("Zod-validering avviser tom externalCampaignId → 400", async () => {
    const app = makeApp();
    const res = await call(app, "POST", `/api/admin/ads/creatives/${VALID_ID}/publish`, {
      platform: "meta",
      externalCampaignId: "",
    });
    assert.equal(res.status, 400);
  });

  it("ukjent kreativ-ID → 404", async () => {
    setStorage("getAdCreative", async (_id: string) => null);
    const app = makeApp();
    const res = await call(app, "POST", `/api/admin/ads/creatives/${VALID_ID}/publish`, {
      platform: "meta",
      externalCampaignId: "ext-camp",
      externalAdsetId: "adset-1",
    });
    assert.equal(res.status, 404);
  });

  it("facebook/instagram normaliseres til meta-platformKey i audit-detaljer", async () => {
    metaAdPublisher.publish = async () => ({
      externalAdId: "ad-fb",
      externalCampaignId: "ext-camp",
      status: "PAUSED",
      externalUrl: null,
    });
    const app = makeApp();
    const res = await call(app, "POST", `/api/admin/ads/creatives/${VALID_ID}/publish`, {
      platform: "facebook",
      externalCampaignId: "ext-camp",
      externalAdsetId: "adset-1",
    });
    assert.equal(res.status, 201);
    const publishedAudit = auditCalls.find(
      (c) => c.values.action === "ad_creative.published",
    );
    assert.ok(publishedAudit);
    const details = publishedAudit!.values.details as Record<string, unknown>;
    assert.equal(details.platform, "meta");
  });
});
