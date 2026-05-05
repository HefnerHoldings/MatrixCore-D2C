// Task #1156 — Integrasjonstester for `/api/admin/content/upcoming`-endepunktet
// og risiko-handlingene (postpone + assign-source-research).
//
// Dekker:
//   1. GET returnerer kun scheduled artikler i vindu, med korrekte risiko-flagg
//      (missing_hero/sources/factcheck) og en separat ai_queue_eta-prikk når
//      AI ikke er ferdig (verken approved eller scored).
//   2. GET tar med autofill-planlagte plan-items (uten articleId) og hopper
//      over allerede 'published' plan-items.
//   3. POST .../postpone klamper timer (avviser >24t) og oppdaterer scheduledAt
//      med default 2t når intet timeantall er sendt.
//   4. POST .../assign-source-research setter reviewStatus='pending'.
//
// Krever DATABASE_URL. Vi seeder ekte rader via Drizzle og rydder opp i `after`.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { eq, inArray } from "drizzle-orm";

import { db } from "../db";
import { articles, contentPlanItems, contentPlans } from "@shared/schema";
import { registerContentUpcomingRoutes } from "./content-upcoming";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  // Bypass requireAdmin via fake session.
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { session?: Record<string, unknown> }).session = {
      isAdmin: true,
      userId: "test-admin",
      role: "superadmin",
      frontId: null,
    };
    next();
  });
  registerContentUpcomingRoutes(app);
  return app;
}

interface UpcomingItem {
  id: string;
  type: "scheduled" | "ai_queue_eta" | "autofill_planned";
  title: string;
  eta: string;
  articleId: string | null;
  planItemId: string | null;
  slug: string | null;
  risks: string[];
}

interface JsonBody {
  success?: boolean;
  scheduledAt?: string;
  error?: string;
  windowHours?: number;
  items?: UpcomingItem[];
  [k: string]: unknown;
}

interface JsonResponse {
  status: number;
  body: JsonBody;
}

function request(
  app: express.Express,
  method: string,
  path: string,
  body?: unknown,
): Promise<JsonResponse> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = body !== undefined ? JSON.stringify(body) : null;
      const req = http.request(
        {
          host: "127.0.0.1",
          port,
          path,
          method,
          headers: data
            ? {
                "Content-Type": "application/json",
                "Content-Length": String(Buffer.byteLength(data)),
              }
            : {},
        },
        (res) => {
          let buf = "";
          res.on("data", (c: Buffer) => (buf += c.toString("utf8")));
          res.on("end", () => {
            server.close();
            try {
              resolve({ status: res.statusCode ?? 0, body: buf ? JSON.parse(buf) : null });
            } catch {
              resolve({ status: res.statusCode ?? 0, body: buf });
            }
          });
        },
      );
      req.on("error", reject);
      if (data) req.write(data);
      req.end();
    });
  });
}

describe("/api/admin/content/upcoming (Task #1156)", { skip: SKIP }, () => {
  const app = makeApp();
  const suffix = `t1156-${Date.now()}`;
  const articleIds: string[] = [];
  const planItemIds: string[] = [];
  const planIds: string[] = [];

  // Tidspunkter — alle innenfor 24t-vinduet:
  //   inWindow1   = +2t (tidlig)
  //   inWindow2   = +6t
  //   inWindow3   = +10t
  //   outOfWindow = +30t
  const now = new Date();
  const inWindow1 = new Date(now.getTime() + 2 * 60 * 60 * 1000);
  const inWindow2 = new Date(now.getTime() + 6 * 60 * 60 * 1000);
  const inWindow3 = new Date(now.getTime() + 10 * 60 * 60 * 1000);
  const outOfWindow = new Date(now.getTime() + 30 * 60 * 60 * 1000);

  // Seed-IDs vi vil sjekke spesifikt
  let aRiskyId = "";
  let aCleanId = "";
  let aPostponeId = "";
  let aAssignSourceId = "";
  let aOutOfWindowId = "";
  let aDraftInWindowId = "";
  let aDeletedInWindowId = "";

  let planAutofillId = "";
  let planPublishedId = "";

  before(async () => {
    // Seed en content_plan + plan-items.
    const [plan] = await db
      .insert(contentPlans)
      .values({
        month: now.getMonth() + 1,
        year: now.getFullYear(),
        status: "approved",
      })
      .returning();
    planIds.push(plan.id);

    const [autofillItem] = await db
      .insert(contentPlanItems)
      .values({
        planId: plan.id,
        searchPhrase: `autofyll-${suffix}`,
        publishDate: inWindow2,
        status: "planned",
        // articleId = null → autofill_planned
      })
      .returning();
    planItemIds.push(autofillItem.id);
    planAutofillId = autofillItem.id;

    const [publishedItem] = await db
      .insert(contentPlanItems)
      .values({
        planId: plan.id,
        searchPhrase: `publisert-${suffix}`,
        publishDate: inWindow2,
        status: "published",
      })
      .returning();
    planItemIds.push(publishedItem.id);
    planPublishedId = publishedItem.id;

    // Seed artikler.
    const seedArticle = async (
      label: string,
      values: Partial<typeof articles.$inferInsert>,
    ) => {
      const [row] = await db
        .insert(articles)
        .values({
          title: `T1156 ${label} ${suffix}`,
          slug: `t1156-${label}-${suffix}`.toLowerCase(),
          content: "x",
          status: "scheduled",
          ...values,
        })
        .returning();
      articleIds.push(row.id);
      return row;
    };

    // Risikabel: scheduled, ingen hero, ingen kilder, ingen faktasjekk.
    const risky = await seedArticle("risky", {
      scheduledAt: inWindow1,
      featuredImageUrl: null,
      citations: null,
      aiQualityScore: null,
      reviewStatus: null,
    });
    aRiskyId = risky.id;

    // Ren: scheduled med hero + kilder + approved (ingen risiko, ingen ai_queue_eta).
    const clean = await seedArticle("clean", {
      scheduledAt: inWindow3,
      featuredImageUrl: "https://example.com/hero.jpg",
      citations: [{ url: "https://kilde.no" }],
      aiQualityScore: 88,
      reviewStatus: "approved",
    });
    aCleanId = clean.id;

    // Brukes til postpone-test.
    const postpone = await seedArticle("postpone", {
      scheduledAt: inWindow2,
      featuredImageUrl: "https://example.com/hero.jpg",
      citations: [{ url: "https://k.no" }],
      aiQualityScore: 80,
      reviewStatus: "approved",
    });
    aPostponeId = postpone.id;

    // Brukes til assign-source-research-test.
    const assign = await seedArticle("assign-source", {
      scheduledAt: inWindow2,
      featuredImageUrl: "https://example.com/hero.jpg",
      citations: null,
      aiQualityScore: 70,
      reviewStatus: null,
    });
    aAssignSourceId = assign.id;

    // Negative kontroller — skal IKKE komme med i GET.
    const out = await seedArticle("out-of-window", {
      scheduledAt: outOfWindow,
    });
    aOutOfWindowId = out.id;

    const draft = await seedArticle("draft", {
      status: "draft",
      scheduledAt: inWindow2,
    });
    aDraftInWindowId = draft.id;

    const deleted = await seedArticle("deleted", {
      scheduledAt: inWindow2,
      deletedAt: new Date(),
    });
    aDeletedInWindowId = deleted.id;
  });

  after(async () => {
    if (articleIds.length) {
      await db.delete(articles).where(inArray(articles.id, articleIds));
    }
    if (planItemIds.length) {
      await db.delete(contentPlanItems).where(inArray(contentPlanItems.id, planItemIds));
    }
    if (planIds.length) {
      await db.delete(contentPlans).where(inArray(contentPlans.id, planIds));
    }
  });

  it("returnerer scheduled artikler i vinduet med korrekte risiko-flagg", async () => {
    const res = await request(app, "GET", "/api/admin/content/upcoming?hours=24");
    assert.equal(res.status, 200);
    assert.equal(res.body.windowHours, 24);
    assert.ok(Array.isArray(res.body.items));

    const items = res.body.items ?? [];
    const byArticle = (id: string, type: UpcomingItem["type"]) =>
      items.find((it) => it.articleId === id && it.type === type);

    // Risiko-artikkelen: alle tre risk-flagg + en separat ai_queue_eta-prikk
    // siden den verken er approved eller scored.
    const risky = byArticle(aRiskyId, "scheduled");
    assert.ok(risky, "risky scheduled item mangler");
    assert.deepEqual(
      [...risky.risks].sort(),
      ["missing_factcheck", "missing_hero", "missing_sources"],
    );
    const aiq = byArticle(aRiskyId, "ai_queue_eta");
    assert.ok(aiq, "forventet ai_queue_eta for AI-ufullstendig artikkel");

    // Ren artikkel: ingen risk og ingen ai_queue_eta.
    const clean = byArticle(aCleanId, "scheduled");
    assert.ok(clean, "clean scheduled item mangler");
    assert.deepEqual(clean.risks, []);
    assert.equal(byArticle(aCleanId, "ai_queue_eta"), undefined);

    // Negative kontroller.
    assert.equal(
      byArticle(aOutOfWindowId, "scheduled"),
      undefined,
      "out-of-window-artikkel skal ikke være med",
    );
    assert.equal(
      byArticle(aDraftInWindowId, "scheduled"),
      undefined,
      "draft-artikkel skal ikke være med",
    );
    assert.equal(
      byArticle(aDeletedInWindowId, "scheduled"),
      undefined,
      "soft-deleted artikkel skal ikke være med",
    );
  });

  it("inkluderer autofill-planlagte plan-items og hopper over publiserte", async () => {
    const res = await request(app, "GET", "/api/admin/content/upcoming?hours=24");
    assert.equal(res.status, 200);
    const items = res.body.items ?? [];

    const autofill = items.find((it) => it.planItemId === planAutofillId);
    assert.ok(autofill, "autofill plan-item mangler");
    assert.equal(autofill.type, "autofill_planned");
    assert.equal(autofill.articleId, null);
    assert.deepEqual(autofill.risks, []);

    const published = items.find((it) => it.planItemId === planPublishedId);
    assert.equal(published, undefined, "publisert plan-item skal ikke være med");
  });

  it("postpone uten body bruker default 2t og oppdaterer scheduledAt", async () => {
    const beforeRow = (
      await db.select().from(articles).where(eq(articles.id, aPostponeId))
    )[0];
    const beforeMs = beforeRow.scheduledAt!.getTime();

    const res = await request(
      app,
      "POST",
      `/api/admin/content/upcoming/${aPostponeId}/postpone`,
      {},
    );
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);

    const afterRow = (
      await db.select().from(articles).where(eq(articles.id, aPostponeId))
    )[0];
    const diffH = (afterRow.scheduledAt!.getTime() - beforeMs) / (60 * 60 * 1000);
    assert.ok(
      Math.abs(diffH - 2) < 1e-6,
      `forventet +2t, fikk +${diffH}t`,
    );
    assert.equal(res.body.scheduledAt, afterRow.scheduledAt!.toISOString());
  });

  it("postpone klamper timer — avviser hours utenfor 0.25–24", async () => {
    const tooBig = await request(
      app,
      "POST",
      `/api/admin/content/upcoming/${aPostponeId}/postpone`,
      { hours: 999 },
    );
    assert.equal(tooBig.status, 400, "hours=999 skal avvises");

    const tooSmall = await request(
      app,
      "POST",
      `/api/admin/content/upcoming/${aPostponeId}/postpone`,
      { hours: 0 },
    );
    assert.equal(tooSmall.status, 400, "hours=0 skal avvises");
  });

  it("postpone returnerer 404 for ukjent artikkel og 409 for ikke-scheduled", async () => {
    const missing = await request(
      app,
      "POST",
      `/api/admin/content/upcoming/no-such-article-${suffix}/postpone`,
      {},
    );
    assert.equal(missing.status, 404);

    const draftRes = await request(
      app,
      "POST",
      `/api/admin/content/upcoming/${aDraftInWindowId}/postpone`,
      {},
    );
    assert.equal(draftRes.status, 409, "draft-artikkel kan ikke utsettes");
  });

  it("assign-source-research setter reviewStatus='pending'", async () => {
    const beforeRow = (
      await db.select().from(articles).where(eq(articles.id, aAssignSourceId))
    )[0];
    assert.notEqual(beforeRow.reviewStatus, "pending");

    const res = await request(
      app,
      "POST",
      `/api/admin/content/upcoming/${aAssignSourceId}/assign-source-research`,
    );
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);

    const afterRow = (
      await db.select().from(articles).where(eq(articles.id, aAssignSourceId))
    )[0];
    assert.equal(afterRow.reviewStatus, "pending");
  });

  it("assign-source-research returnerer 404 for ukjent artikkel", async () => {
    const res = await request(
      app,
      "POST",
      `/api/admin/content/upcoming/no-such-article-${suffix}/assign-source-research`,
    );
    assert.equal(res.status, 404);
  });
});
