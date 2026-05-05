// Task #1135 — Tester for dashboard-pulse hjelpere og layout-persistering.
//
// Følger HAS_DB-gating-mønsteret fra ai-copilot.test.ts: hopper over
// DB-avhengige tester når DATABASE_URL ikke er satt. Pure-funksjonene
// (computeZScore / classifyNl / parseBrief / fallbackBrief) testes alltid.

import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";

import { __testHelpers } from "./dashboard-pulse";

const { computeZScore, classifyNl, parseBrief, fallbackBrief, buildPriorities } = __testHelpers;

describe("dashboard-pulse — computeZScore", () => {
  it("returnerer z=0 og sampleSize=0 for tom baseline", () => {
    const r = computeZScore(100, []);
    assert.equal(r.z, 0);
    assert.equal(r.expected, 0);
    assert.equal(r.stdev, 0);
    assert.equal(r.sampleSize, 0);
  });

  it("regner positiv z > 2 når actual er klart over snittet", () => {
    const baseline = [98, 100, 102, 99, 101, 100, 100];
    const r = computeZScore(200, baseline);
    assert.ok(r.z > 2, `forventet z>2, fikk ${r.z}`);
    assert.equal(r.sampleSize, baseline.length);
    assert.ok(Math.abs(r.expected - 100) < 1, `expected nær 100, fikk ${r.expected}`);
  });

  it("holder |z| < 2 når actual er innen 1σ", () => {
    const baseline = [90, 100, 110, 95, 105, 100, 100];
    const r = computeZScore(102, baseline);
    assert.ok(Math.abs(r.z) < 2, `forventet |z|<2, fikk ${r.z}`);
  });

  it("regner negativ z når actual er klart under snittet", () => {
    const baseline = [98, 100, 102, 99, 101, 100, 100];
    const r = computeZScore(0, baseline);
    assert.ok(r.z < -2, `forventet z<-2, fikk ${r.z}`);
  });

  it("returnerer z=0 når stdev er 0 (alle prøver like)", () => {
    const r = computeZScore(50, [100, 100, 100]);
    assert.equal(r.z, 0);
    assert.equal(r.stdev, 0);
    assert.equal(r.expected, 100);
  });
});

describe("dashboard-pulse — classifyNl", () => {
  it("matcher 'vis ordre' → ordre-side", () => {
    const r = classifyNl("vis ordre i dag");
    assert.ok(r);
    assert.equal(r!.intent, "open_orders");
    assert.equal(r!.href, "/admin/nettbutikk/ordre");
  });

  it("matcher 'lager' → lager-side", () => {
    const r = classifyNl("hva er på lager");
    assert.ok(r);
    assert.equal(r!.intent, "open_inventory");
  });

  it("matcher 'rapport' → rapport-side", () => {
    const r = classifyNl("kjør AI-analyse");
    assert.ok(r);
    assert.equal(r!.intent, "open_report");
  });

  it("returnerer null for ukjent query", () => {
    assert.equal(classifyNl("foobar quux"), null);
  });

  it("er case-insensitive", () => {
    const r = classifyNl("VIS ORDRE");
    assert.ok(r);
    assert.equal(r!.intent, "open_orders");
  });
});

describe("dashboard-pulse — parseBrief", () => {
  it("returnerer null for tom string", () => {
    assert.equal(parseBrief("", "2026-05-05"), null);
  });

  it("returnerer null når svaret ikke har JSON-blokk", () => {
    assert.equal(parseBrief("ingen json her", "2026-05-05"), null);
  });

  it("parser gyldig JSON og avgrenser bullets til 5", () => {
    const text = `noe text { "headline": "I dag", "bullets": ["a", "b", "c", "d", "e", "f"] } trailing`;
    const r = parseBrief(text, "2026-05-05");
    assert.ok(r);
    assert.equal(r!.headline, "I dag");
    assert.equal(r!.bullets.length, 5);
  });

  it("filtrerer bort bullets som ikke er strenger", () => {
    const text = `{ "headline": "X", "bullets": ["ok", null, 1, "også ok"] }`;
    const r = parseBrief(text, "2026-05-05");
    assert.ok(r);
    assert.deepEqual(r!.bullets, ["ok", "også ok"]);
  });

  it("faller tilbake til standard-headline når headline mangler", () => {
    const text = `{ "bullets": ["a"] }`;
    const r = parseBrief(text, "2026-05-05");
    assert.ok(r);
    assert.equal(r!.headline, "Morgen-brief for 2026-05-05");
  });
});

describe("dashboard-pulse — fallbackBrief", () => {
  it("inkluderer alltid yesterday-bullet og max 5 bullets", () => {
    const r = fallbackBrief({
      date: "2026-05-05",
      yesterdayRevenue: 12345,
      yesterdayOrders: 8,
      weekRevenue: 80000,
      expectedToday: 15000,
      pendingOrders: 3,
      oosCount: 2,
      signalsCount: 4,
    });
    assert.ok(r.headline.includes("2026-05-05"));
    assert.ok(r.bullets.length >= 1);
    assert.ok(r.bullets.length <= 5);
    assert.ok(r.bullets[0].includes("12") && r.bullets[0].includes("8"));
  });

  it("utelater 0-tallene (pending/oos/signals) men beholder yesterday + week", () => {
    const r = fallbackBrief({
      date: "2026-05-05",
      yesterdayRevenue: 0,
      yesterdayOrders: 0,
      weekRevenue: 0,
      expectedToday: null,
      pendingOrders: 0,
      oosCount: 0,
      signalsCount: 0,
    });
    // Alltid minst yesterday + week-bullet.
    assert.ok(r.bullets.length >= 2);
  });
});

describe("dashboard-pulse — buildPriorities", () => {
  const baseFacts = {
    date: "2026-05-05",
    yesterdayRevenue: 0, yesterdayOrders: 0, weekRevenue: 0,
    expectedToday: null as number | null,
    pendingOrders: 0, oosCount: 0, signalsCount: 0,
  };
  it("alltid returnerer nøyaktig 3 prioriteringer", () => {
    assert.equal(buildPriorities(baseFacts).length, 3);
    assert.equal(buildPriorities({ ...baseFacts, pendingOrders: 5 }).length, 3);
    assert.equal(buildPriorities({ ...baseFacts, pendingOrders: 5, oosCount: 2, signalsCount: 4, expectedToday: 1000 }).length, 3);
  });
  it("prioriterer pending-ordre øverst når de finnes", () => {
    const p = buildPriorities({ ...baseFacts, pendingOrders: 7, oosCount: 3 });
    assert.match(p[0].label, /Behandle 7 ventende ordre/);
    assert.equal(p[0].href, "/admin/nettbutikk/ordre");
  });
  it("hver prioritering har label + href + reason", () => {
    const p = buildPriorities(baseFacts);
    for (const it of p) {
      assert.ok(it.label.length > 0);
      assert.ok(it.href.startsWith("/admin"));
      assert.ok(it.reason.length > 0);
    }
  });
});

// =====================================================================
// DB-integrasjon: layout-persistering for nettbutikk-dashbordet.
// =====================================================================
const HAS_DB = !!process.env.DATABASE_URL;

describe("dashboard-pulse — layout persistering (DB)", { skip: !HAS_DB }, () => {
  const TEST_USER = "test-user-1135-pulse";

  after(async () => {
    if (!HAS_DB) return;
    const { db } = await import("../db");
    const { adminUserPrefs } = await import("@shared/schema");
    await db.delete(adminUserPrefs).where(eq(adminUserPrefs.userId, TEST_USER)).catch(() => undefined);
  });

  it("upsert lagrer order + hidden og leser tilbake nøyaktig", async () => {
    const { db } = await import("../db");
    const { adminUserPrefs } = await import("@shared/schema");

    const layout = {
      order: ["morning-brief", "kpis", "ai-insights"],
      hidden: ["donut-activity"],
    };

    await db.insert(adminUserPrefs).values({
      userId: TEST_USER,
      recentRoutes: [],
      favorites: [],
      nettbutikkLayout: layout,
    });

    const [row] = await db.select().from(adminUserPrefs).where(eq(adminUserPrefs.userId, TEST_USER)).limit(1);
    assert.ok(row, "fant ikke rad");
    assert.deepEqual(row!.nettbutikkLayout, layout);

    // Update path: oppdaterer hidden-listen.
    const next = { order: layout.order, hidden: ["donut-activity", "kanal-fordeling"] };
    await db.update(adminUserPrefs)
      .set({ nettbutikkLayout: next, updatedAt: new Date() })
      .where(eq(adminUserPrefs.userId, TEST_USER));

    const [row2] = await db.select().from(adminUserPrefs).where(eq(adminUserPrefs.userId, TEST_USER)).limit(1);
    assert.deepEqual(row2!.nettbutikkLayout, next);
  });
});
