// Task #726 — Integrasjonstest for Front-tilhørighet på ad-kampanjer.
// Verifiserer at:
//   - POST /api/admin/ads/campaigns arver `frontId` fra `req.front` når
//     payloaden ikke spesifiserer det (partner-front auto-attribusjon).
//   - POST/PATCH avviser ukjent `frontId` med 400 (FK-validering).
//   - PATCH skriver en audit-logg-rad når `frontId` faktisk endrer seg
//     (ad_campaign.front_changed) og IKKE når den er uendret.
//
// Vi bygger en minimal Express-app med en mock-middleware som setter
// session/req.front basert på testheadere — slik kan vi snurre tester opp
// uten å trekke inn hele app-kjernen. Krever DATABASE_URL slik at vi får
// en ekte fronts/ad_campaigns/audit_logs-rundtur.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { eq, desc, and } from "drizzle-orm";

import { db } from "../db";
import { fronts, adCampaigns, auditLogs } from "@shared/schema";
import { registerAdsRoutes } from "./ads";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { session?: Record<string, unknown> }).session = {
      isAdmin: true,
      userId: "test-admin-726",
      role: "admin",
      frontId: null,
    };
    const fid = req.headers["x-test-front-id"] as string | undefined;
    if (fid) {
      (req as Request & { front?: unknown }).front = { front: { id: fid } } as unknown;
    } else {
      (req as Request & { front?: unknown }).front = null;
    }
    next();
  });
  registerAdsRoutes(app);
  return app;
}

async function call(
  app: express.Express,
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  path: string,
  frontId: string | null,
  body?: unknown,
): Promise<{ status: number; body: any }> {
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = body !== undefined ? JSON.stringify(body) : "";
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (data) headers["Content-Length"] = String(Buffer.byteLength(data));
      if (frontId) headers["x-test-front-id"] = frontId;
      const req = http.request(
        { host: "127.0.0.1", port, path, method, headers },
        (res: import("http").IncomingMessage) => {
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

describe("ads/campaigns: front-tilhørighet (Task #726)", { skip: SKIP }, () => {
  const app = makeApp();
  const seedSuffix = `t726-${Date.now()}`;
  let frontA: string;
  let frontB: string;
  const createdCampaignIds: string[] = [];

  before(async () => {
    const [a] = await db
      .insert(fronts)
      .values({ slug: `front-a-${seedSuffix}`, name: `Front A ${seedSuffix}`, isActive: true })
      .returning();
    const [b] = await db
      .insert(fronts)
      .values({ slug: `front-b-${seedSuffix}`, name: `Front B ${seedSuffix}`, isActive: true })
      .returning();
    frontA = a.id;
    frontB = b.id;
  });

  after(async () => {
    if (createdCampaignIds.length > 0) {
      for (const id of createdCampaignIds) {
        await db.delete(auditLogs).where(and(eq(auditLogs.entityType, "ad_campaign"), eq(auditLogs.entityId, id)));
        await db.delete(adCampaigns).where(eq(adCampaigns.id, id));
      }
    }
    if (frontA) await db.delete(fronts).where(eq(fronts.id, frontA));
    if (frontB) await db.delete(fronts).where(eq(fronts.id, frontB));
  });

  it("POST arver frontId fra req.front når payloaden ikke har det", async () => {
    const r = await call(app, "POST", "/api/admin/ads/campaigns", frontA, {
      name: `auto-arv ${seedSuffix}`,
      objective: "conversions",
      platform: "custom",
      status: "draft",
    });
    assert.equal(r.status, 201, `forventet 201, fikk ${r.status}: ${JSON.stringify(r.body)}`);
    assert.equal(r.body.frontId, frontA, "frontId skal arves fra req.front");
    createdCampaignIds.push(r.body.id);
  });

  it("POST avviser ukjent frontId med 400", async () => {
    const r = await call(app, "POST", "/api/admin/ads/campaigns", null, {
      name: `bad-front ${seedSuffix}`,
      objective: "conversions",
      platform: "custom",
      status: "draft",
      frontId: "00000000-dead-4dea-dead-000000000000",
    });
    assert.equal(r.status, 400, `forventet 400, fikk ${r.status}: ${JSON.stringify(r.body)}`);
  });

  it("POST godtar eksplisitt frontId og overstyrer req.front", async () => {
    const r = await call(app, "POST", "/api/admin/ads/campaigns", frontA, {
      name: `explicit-b ${seedSuffix}`,
      objective: "conversions",
      platform: "custom",
      status: "draft",
      frontId: frontB,
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.frontId, frontB, "eksplisitt frontId i body skal vinne over req.front");
    createdCampaignIds.push(r.body.id);
  });

  it("PATCH skriver audit-logg når front faktisk endres", async () => {
    // Seed kampanje på Front A
    const created = await call(app, "POST", "/api/admin/ads/campaigns", null, {
      name: `audit ${seedSuffix}`,
      objective: "conversions",
      platform: "custom",
      status: "draft",
      frontId: frontA,
    });
    assert.equal(created.status, 201);
    const id: string = created.body.id;
    createdCampaignIds.push(id);

    // Bytt til Front B via PATCH
    const r = await call(app, "PATCH", `/api/admin/ads/campaigns/${id}`, null, { frontId: frontB });
    assert.equal(r.status, 200, `forventet 200, fikk ${r.status}: ${JSON.stringify(r.body)}`);
    assert.equal(r.body.frontId, frontB);

    // Verifiser audit-rad
    const audits = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.entityType, "ad_campaign"), eq(auditLogs.entityId, id)))
      .orderBy(desc(auditLogs.createdAt));
    const frontChanges = audits.filter((a) => a.action === "ad_campaign.front_changed");
    assert.equal(frontChanges.length, 1, `forventet én front_changed-audit, fant ${frontChanges.length}`);
    const details = frontChanges[0].details as { fromFrontId: string | null; toFrontId: string | null } | null;
    assert.equal(details?.fromFrontId, frontA);
    assert.equal(details?.toFrontId, frontB);
  });

  it("PATCH skriver IKKE audit-logg når frontId er uendret", async () => {
    const created = await call(app, "POST", "/api/admin/ads/campaigns", null, {
      name: `no-audit ${seedSuffix}`,
      objective: "conversions",
      platform: "custom",
      status: "draft",
      frontId: frontA,
    });
    const id: string = created.body.id;
    createdCampaignIds.push(id);

    // PATCH med samme frontId — ingen audit-rad skal skrives
    const r = await call(app, "PATCH", `/api/admin/ads/campaigns/${id}`, null, { frontId: frontA });
    assert.equal(r.status, 200);

    const audits = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.entityType, "ad_campaign"), eq(auditLogs.entityId, id)));
    const frontChanges = audits.filter((a) => a.action === "ad_campaign.front_changed");
    assert.equal(frontChanges.length, 0, "ingen audit forventet når front er uendret");
  });

  it("PATCH avviser ukjent frontId med 400 og endrer ikke raden", async () => {
    const created = await call(app, "POST", "/api/admin/ads/campaigns", null, {
      name: `bad-patch ${seedSuffix}`,
      objective: "conversions",
      platform: "custom",
      status: "draft",
      frontId: frontA,
    });
    const id: string = created.body.id;
    createdCampaignIds.push(id);

    const r = await call(app, "PATCH", `/api/admin/ads/campaigns/${id}`, null, {
      frontId: "11111111-dead-4dea-dead-111111111111",
    });
    assert.equal(r.status, 400);

    const [after] = await db.select().from(adCampaigns).where(eq(adCampaigns.id, id));
    assert.equal(after.frontId, frontA, "frontId skal være uendret etter avvist PATCH");
  });

  it("POST normaliserer frontId='' til null og arver fra req.front", async () => {
    const r = await call(app, "POST", "/api/admin/ads/campaigns", frontA, {
      name: `empty-string ${seedSuffix}`,
      objective: "conversions",
      platform: "custom",
      status: "draft",
      frontId: "",
    });
    assert.equal(r.status, 201, `forventet 201, fikk ${r.status}: ${JSON.stringify(r.body)}`);
    // "" skal ikke gå til DB; faller tilbake på req.front (frontA)
    assert.equal(r.body.frontId, frontA);
    createdCampaignIds.push(r.body.id);
  });

  it("PATCH normaliserer frontId='' til null (løsner fronten)", async () => {
    const created = await call(app, "POST", "/api/admin/ads/campaigns", null, {
      name: `patch-empty ${seedSuffix}`,
      objective: "conversions",
      platform: "custom",
      status: "draft",
      frontId: frontA,
    });
    const id: string = created.body.id;
    createdCampaignIds.push(id);

    const r = await call(app, "PATCH", `/api/admin/ads/campaigns/${id}`, null, { frontId: "" });
    assert.equal(r.status, 200, `forventet 200, fikk ${r.status}: ${JSON.stringify(r.body)}`);
    assert.equal(r.body.frontId, null, "frontId='' skal normaliseres til null i DB");

    // Audit skal også speile bytte fra frontA → null (ikke fra → "")
    const audits = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.entityType, "ad_campaign"), eq(auditLogs.entityId, id)));
    const last = audits.find((a) => a.action === "ad_campaign.front_changed");
    const details = last?.details as { fromFrontId: string | null; toFrontId: string | null } | undefined;
    assert.equal(details?.toFrontId, null);
  });

  it("PATCH med frontId=null løsner fronten og audit-logger byttet", async () => {
    const created = await call(app, "POST", "/api/admin/ads/campaigns", null, {
      name: `unset ${seedSuffix}`,
      objective: "conversions",
      platform: "custom",
      status: "draft",
      frontId: frontA,
    });
    const id: string = created.body.id;
    createdCampaignIds.push(id);

    const r = await call(app, "PATCH", `/api/admin/ads/campaigns/${id}`, null, { frontId: null });
    assert.equal(r.status, 200);
    assert.equal(r.body.frontId, null);

    const audits = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.entityType, "ad_campaign"), eq(auditLogs.entityId, id)));
    const frontChanges = audits.filter((a) => a.action === "ad_campaign.front_changed");
    assert.equal(frontChanges.length, 1);
    const details = frontChanges[0].details as { fromFrontId: string | null; toFrontId: string | null } | null;
    assert.equal(details?.fromFrontId, frontA);
    assert.equal(details?.toFrontId, null);
  });
});
