// Task #832 — Integrasjonstester for nattlig prognose-jobb og e-post-export.
//
// `income-forecast.test.ts` dekker den rene matematikken (regression,
// bootstrap, parseAiResponse, snapshotToCsv osv.) uten DB. Her dekker vi
// koblingene som tidligere bare var verifisert via boot-test:
//
//   1. processIncomeForecastTick mot test-DB: stub-front opprettes,
//      tick-en kjører, og vi verifiserer at det faktisk lagres én rad
//      per (frontId, horisont) i income_forecast_snapshots.
//
//   2. AI-fallback: når __testHooks.callAI kaster, skal saveSnapshot få
//      aiProvider=null og aiSummary.fallback=true. Dette er den eneste
//      stien som markerer at AI-tolkningen feilet uten å krasje hele
//      tick-en.
//
//   3. POST /api/admin/forecast/income/email: verifiserer at subject og
//      HTML inneholder P50-tallet fra siste snapshot. sendGenericEmail er
//      stubbet via __testHooks så vi unngår ekte Resend-kall.
//
// Suiten skipper rent hvis DATABASE_URL ikke er satt.

import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { eq, inArray } from "drizzle-orm";

import { db } from "../db";
import { fronts, incomeForecastSnapshots } from "@shared/schema";
import {
  processIncomeForecastTick,
  ensureIncomeForecastTables,
  HORIZONS,
  MODEL_REGRESSION,
  MODEL_HOLT_WINTERS,
  saveSnapshot,
  buildForecast,
  generateAiSummary,
  type ModelVersion,
  __testHooks as serviceHooks,
} from "./income-forecast";
import {
  registerIncomeForecastRoutes,
  __testHooks as routeHooks,
} from "../routes/income-forecast";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const STAMP = `t832_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
let counter = 0;
const nextSlug = () => `t832-front-${STAMP}-${counter++}`;

// Holder original-referanser slik at vi kan restaurere etter hver test
// (viktig for å hindre at en feilende test forurenser andre suiter).
const originalCallAI = serviceHooks.callAI;
const originalSelectModel = serviceHooks.selectModel;
const originalSendEmail = routeHooks.sendGenericEmail;

// Task #1624 — bygg en deterministisk model-velger som låser modell-versjonen
// uavhengig av hvilket datasett buildForecast får inn fra DB. MAPE-tallene er
// satt slik at den valgte modellen "vinner" (lavere MAPE = bedre).
function lockedSelector(version: ModelVersion): typeof serviceHooks.selectModel {
  return () => ({
    regressionMape: version === MODEL_REGRESSION ? 5 : 50,
    holtWintersMape: version === MODEL_HOLT_WINTERS ? 5 : 50,
    selected: version,
    window: 30,
  });
}

describe("Task #832 — income-forecast scheduler & e-post integrasjon", { skip: SKIP }, () => {
  const createdFrontIds: string[] = [];
  const createdSnapshotIds: string[] = [];

  before(async () => {
    if (!process.env.NODE_ENV) process.env.NODE_ENV = "test";
    await ensureIncomeForecastTables();
  });

  afterEach(async () => {
    // Rydd opp snapshot-rader vi har spor på.
    if (createdSnapshotIds.length > 0) {
      try {
        await db.delete(incomeForecastSnapshots).where(inArray(incomeForecastSnapshots.id, createdSnapshotIds));
      } catch { /* best-effort */ }
      createdSnapshotIds.length = 0;
    }
    // Rydd alle snapshots tilhørende test-frontene (også de tick-en lagde).
    if (createdFrontIds.length > 0) {
      try {
        await db.delete(incomeForecastSnapshots).where(inArray(incomeForecastSnapshots.frontId, createdFrontIds));
      } catch { /* best-effort */ }
      try {
        await db.delete(fronts).where(inArray(fronts.id, createdFrontIds));
      } catch { /* best-effort */ }
      createdFrontIds.length = 0;
    }
    // Restaurer test-hooks.
    serviceHooks.callAI = originalCallAI;
    serviceHooks.selectModel = originalSelectModel;
    routeHooks.sendGenericEmail = originalSendEmail;
  });

  after(async () => {
    serviceHooks.callAI = originalCallAI;
    serviceHooks.selectModel = originalSelectModel;
    routeHooks.sendGenericEmail = originalSendEmail;
  });

  // -------------------------------------------------------------------------
  // 1. processIncomeForecastTick lagrer én rad per (frontId, horisont).
  // -------------------------------------------------------------------------
  it("processIncomeForecastTick lagrer ett snapshot per (front, horisont) for aktive fronter", async () => {
    // Lag to aktive test-fronter + en inaktiv som IKKE skal gi snapshot.
    const slugA = nextSlug();
    const slugB = nextSlug();
    const slugInactive = nextSlug();

    // Snapshot dagens "før-tilstand" så vi kan rydde opp ALLE rader tick-en
    // genererer i en delt test-DB (ikke bare for våre egne stub-fronter).
    // Uten dette ville pre-eksisterende aktive fronter i test-DB-en samle
    // opp én ekstra batch snapshots per testkjøring.
    const beforeRows = await db.select({ id: incomeForecastSnapshots.id }).from(incomeForecastSnapshots);
    const beforeIds = new Set(beforeRows.map((r) => r.id));

    const [frontA] = await db.insert(fronts).values({ slug: slugA, name: slugA, isActive: true }).returning();
    const [frontB] = await db.insert(fronts).values({ slug: slugB, name: slugB, isActive: true }).returning();
    const [frontInactive] = await db.insert(fronts).values({ slug: slugInactive, name: slugInactive, isActive: false }).returning();
    createdFrontIds.push(frontA.id, frontB.id, frontInactive.id);

    // Stub callAI så testen ikke gjør reelle Anthropic-kall, men returnerer
    // en deterministisk, gyldig JSON-respons — slik at fallback IKKE trigges.
    serviceHooks.callAI = async () => ({
      text: JSON.stringify({
        headline: "Stabil utvikling",
        risks: [{ level: "info", title: "OK", detail: "Ingenting å rapportere", source: null }],
      }),
      provider: "anthropic",
    });

    // Task #1624 — lås modell-velgeren til regression-v1 for denne tick-en.
    // Dette gjør at vi kan asserte EKSAKT modell-versjon nedenfor i stedet
    // for å akseptere "enten regression-v1 eller holt-winters-v1", som ville
    // skjult en bug i selve velgeren.
    serviceHooks.selectModel = lockedSelector(MODEL_REGRESSION);

    const result = await processIncomeForecastTick();

    // Spor alle snapshot-rader tick-en lagde (også for pre-eksisterende
    // aktive fronter i delt test-DB) så afterEach kan rydde dem opp.
    const afterRows = await db.select({ id: incomeForecastSnapshots.id }).from(incomeForecastSnapshots);
    for (const r of afterRows) {
      if (!beforeIds.has(r.id)) createdSnapshotIds.push(r.id);
    }

    // Tick-en skal ha sett minst våre to aktive fronter (kan være flere
    // hvis test-DB-en har andre aktive fronter — vi sjekker bare nedre grense).
    assert.ok(result.fronts >= 2, `forventet >=2 fronter, fikk ${result.fronts}`);
    assert.ok(result.snapshots >= 2 * HORIZONS.length, `forventet >=${2 * HORIZONS.length} snapshots, fikk ${result.snapshots}`);

    // Verifiser at hver av VÅRE aktive fronter har én rad per horisont.
    for (const fid of [frontA.id, frontB.id]) {
      const rows = await db
        .select()
        .from(incomeForecastSnapshots)
        .where(eq(incomeForecastSnapshots.frontId, fid));
      const horizons = rows.map((r) => r.horizon).sort();
      assert.deepEqual(horizons, [...HORIZONS].sort((a, b) => a - b),
        `front ${fid} skal ha én rad per horisont; fikk ${JSON.stringify(horizons)}`);
      // Snapshots skal ha modell-versjon og forecast-arrays slicet til riktig lengde.
      for (const r of rows) {
        // Task #1624 — modell-velgeren er låst til regression-v1 via
        // serviceHooks.selectModel, så ALLE rader skal ha eksakt denne
        // versjonen. Tidligere godtok testen "enten/eller", noe som ville
        // skjult en regresjon i selve velgeren.
        assert.equal(r.modelVersion, MODEL_REGRESSION,
          `forventet ${MODEL_REGRESSION} (låst via selectModel-hook), fikk ${r.modelVersion}`);
        assert.equal((r.forecastDates as string[]).length, r.horizon);
        assert.equal((r.forecastP50 as number[]).length, r.horizon);
      }
    }

    // Inaktiv front skal IKKE ha noe snapshot.
    const inactiveRows = await db
      .select()
      .from(incomeForecastSnapshots)
      .where(eq(incomeForecastSnapshots.frontId, frontInactive.id));
    assert.equal(inactiveRows.length, 0, "inaktiv front skal ikke få snapshot");
  });

  // -------------------------------------------------------------------------
  // 1b. Task #1624 — buildForecast plukker eksakt holt-winters-v1 når
  //     selectModel-hooken returnerer den, og lagret snapshot reflekterer
  //     valget i både `modelVersion` og `modelComparison.selected`.
  // -------------------------------------------------------------------------
  it("buildForecast bruker holt-winters-v1 når selectModel-hooken låser den", async () => {
    serviceHooks.selectModel = lockedSelector(MODEL_HOLT_WINTERS);

    const data = await buildForecast(null, 30);
    assert.equal(data.modelVersion, MODEL_HOLT_WINTERS,
      `buildForecast skal returnere ${MODEL_HOLT_WINTERS} når hooken låser den`);
    assert.equal(data.modelComparison.selected, MODEL_HOLT_WINTERS,
      "modelComparison.selected skal speile låst valg");
    // A/B-sammenligningen skal fortsatt inneholde begge modeller (UI-en viser
    // begge linjer), selv om bare den valgte driver hovedprognosen.
    const versions = data.modelComparison.models.map((m) => m.version).sort();
    assert.deepEqual(versions, [MODEL_HOLT_WINTERS, MODEL_REGRESSION].sort());

    const ai = { summary: { headline: "x", risks: [], fallback: true }, provider: null };
    const horizonData = {
      ...data,
      horizon: 30 as const,
      forecastDates: data.forecastDates.slice(0, 30),
      forecastP10: data.forecastP10.slice(0, 30),
      forecastP50: data.forecastP50.slice(0, 30),
      forecastP90: data.forecastP90.slice(0, 30),
      forecastSubscription: data.forecastSubscription.slice(0, 30),
    };
    const saved = await saveSnapshot(horizonData, ai);
    createdSnapshotIds.push(saved.id);

    const [row] = await db
      .select()
      .from(incomeForecastSnapshots)
      .where(eq(incomeForecastSnapshots.id, saved.id));
    assert.ok(row, "lagret rad skal være lesbar");
    assert.equal(row!.modelVersion, MODEL_HOLT_WINTERS,
      `persistert modelVersion skal være ${MODEL_HOLT_WINTERS}`);
  });

  // -------------------------------------------------------------------------
  // 2. AI-fallback markeres riktig i lagret rad når callAI kaster.
  // -------------------------------------------------------------------------
  it("aiProvider=null og aiSummary.fallback=true når callAI kaster", async () => {
    // Stub callAI til å kaste — generateAiSummary skal da returnere
    // aiFallback() med fallback=true og provider=null.
    serviceHooks.callAI = async () => {
      throw new Error("simulated AI outage for #832");
    };

    // Bygg en deterministisk snapshot for system-snapshot (frontId=null) og
    // lagre den manuelt slik at vi vet eksakt hvilken rad vi inspiserer.
    // Dette går gjennom samme generateAiSummary + saveSnapshot som tick-en.
    const data = await buildForecast(null, 30);
    const ai = await generateAiSummary(data);

    assert.equal(ai.provider, null, "provider skal være null ved fallback");
    assert.equal(ai.summary.fallback, true, "summary.fallback skal være true");
    assert.ok(ai.summary.headline.length > 0, "fallback-headline skal være satt");

    const horizonData = {
      ...data,
      horizon: 30 as const,
      forecastDates: data.forecastDates.slice(0, 30),
      forecastP10: data.forecastP10.slice(0, 30),
      forecastP50: data.forecastP50.slice(0, 30),
      forecastP90: data.forecastP90.slice(0, 30),
      forecastSubscription: data.forecastSubscription.slice(0, 30),
    };
    const saved = await saveSnapshot(horizonData, ai);
    createdSnapshotIds.push(saved.id);

    // Re-les fra DB for å bekrefte at JSON-feltet ble persistert som forventet.
    const [row] = await db
      .select()
      .from(incomeForecastSnapshots)
      .where(eq(incomeForecastSnapshots.id, saved.id));
    assert.ok(row, "lagret rad skal kunne hentes igjen");
    assert.equal(row!.aiProvider, null, "aiProvider-kolonnen skal være null");
    const persistedAi = row!.aiSummary as { fallback?: boolean } | null;
    assert.ok(persistedAi, "aiSummary skal være persistert");
    assert.equal(persistedAi!.fallback, true, "aiSummary.fallback skal være true i DB");
  });

  // -------------------------------------------------------------------------
  // 3. POST /email — subject og HTML inneholder P50-tallene fra snapshot.
  // -------------------------------------------------------------------------
  it("POST /api/admin/forecast/income/email sender subject + HTML med P50-tall", async () => {
    // Lag en snapshot med deterministiske P50-tall så vi kan asserte eksakt
    // matching i HTML-en.
    await ensureIncomeForecastTables();
    const fakeSnapshotData = {
      frontId: null,
      horizon: 30 as const,
      modelVersion: "regression-v1",
      historyDates: [],
      historyOneTime: [],
      historySubscription: [],
      historyAdDriven: [],
      forecastDates: ["2026-01-01"],
      forecastP10: [100],
      forecastP50: [12345],
      forecastP90: [200],
      forecastSubscription: [50],
      totals: {
        30: { p10: 9000, p50: 12345, p90: 15000, oneTime: 10000, subscription: 1500, adDriven: 845 },
        60: { p10: 18000, p50: 24690, p90: 30000, oneTime: 20000, subscription: 3000, adDriven: 1690 },
        90: { p10: 27000, p50: 37035, p90: 45000, oneTime: 30000, subscription: 4500, adDriven: 2535 },
      },
      confidencePercent: 87,
    };
    const ai = {
      summary: {
        headline: "Test-headline",
        risks: [{ level: "warn" as const, title: "Risiko", detail: "Detalj", source: null }],
        fallback: false,
      },
      provider: "anthropic" as string | null,
    };
    const saved = await saveSnapshot(fakeSnapshotData, ai);
    createdSnapshotIds.push(saved.id);

    // Stub sendGenericEmail og fang argumentene.
    let captured: Parameters<typeof routeHooks.sendGenericEmail>[0] | null = null;
    routeHooks.sendGenericEmail = async (params) => {
      captured = params;
      return { ok: true };
    };

    const app = makeAdminApp();
    const res = await request(app, "POST", "/api/admin/forecast/income/email", {
      to: "test@example.com",
      horizon: 30,
    });

    assert.equal(res.status, 200, `forventet 200, fikk ${res.status} body=${JSON.stringify(res.body)}`);
    const body = res.body as { ok: boolean; snapshotId: string };
    assert.equal(body.ok, true);
    assert.equal(body.snapshotId, saved.id);

    assert.ok(captured, "sendGenericEmail skal ha blitt kalt");
    const sent = captured as NonNullable<typeof captured>;
    // Subject inneholder horisont-tallet.
    assert.ok(sent.subject.includes("30"), `subject skal inneholde '30': ${sent.subject}`);
    assert.ok(sent.subject.toLowerCase().includes("inntekts-prognose"), `subject skal nevne inntekts-prognose: ${sent.subject}`);
    // HTML inneholder P50-tallet for 30/60/90 dager.
    assert.ok(typeof sent.html === "string" && sent.html.length > 0, "HTML skal være ikke-tom");
    const html = sent.html as string;
    assert.ok(html.includes("12345"), `HTML skal inneholde 30d P50 (12345): ${html}`);
    assert.ok(html.includes("24690"), `HTML skal inneholde 60d P50 (24690): ${html}`);
    assert.ok(html.includes("37035"), `HTML skal inneholde 90d P50 (37035): ${html}`);
    assert.ok(html.includes("87"), `HTML skal inneholde konfidens-prosent (87): ${html}`);
    assert.ok(html.includes("Test-headline"), "HTML skal inneholde AI-headline");
    // type-feltet skal være satt til income_forecast_export så
    // communication-loggen kan filtreres.
    assert.equal(sent.type, "income_forecast_export");
    assert.equal(sent.to, "test@example.com");
  });

  it("POST /email returnerer 502 når sendGenericEmail feiler", async () => {
    // Lag en minimal snapshot.
    const data = await buildForecast(null, 30);
    const ai = { summary: { headline: "x", risks: [], fallback: true }, provider: null };
    const horizonData = {
      ...data,
      horizon: 30 as const,
      forecastDates: data.forecastDates.slice(0, 30),
      forecastP10: data.forecastP10.slice(0, 30),
      forecastP50: data.forecastP50.slice(0, 30),
      forecastP90: data.forecastP90.slice(0, 30),
      forecastSubscription: data.forecastSubscription.slice(0, 30),
    };
    const saved = await saveSnapshot(horizonData, ai);
    createdSnapshotIds.push(saved.id);

    routeHooks.sendGenericEmail = async () => ({ ok: false, error: "Resend nede" });

    const app = makeAdminApp();
    const res = await request(app, "POST", "/api/admin/forecast/income/email", {
      to: "test@example.com",
      horizon: 30,
    });
    assert.equal(res.status, 502);
    const body = res.body as { error: string };
    assert.ok(body.error?.includes("Resend nede") || body.error?.length > 0);
  });
});

// ---------------------------------------------------------------------------
// App-fabrikk: minimal Express med superadmin-session — superadmin-bypass
// i feature-toggle-evaluatoren slipper oss gjennom uten å lage en
// feature_toggles-rad. requireAdmin slipper oss gjennom på session.isAdmin.
// ---------------------------------------------------------------------------
function makeAdminApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { session?: Record<string, unknown> }).session = {
      isAdmin: true,
      userId: "test-admin-832",
      role: "superadmin",
      frontId: null,
    };
    next();
  });
  registerIncomeForecastRoutes(app);
  return app;
}

interface JsonResponse {
  status: number;
  body: unknown;
}

async function request(
  app: express.Express,
  method: string,
  path: string,
  body?: unknown,
): Promise<JsonResponse> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = body !== undefined ? JSON.stringify(body) : undefined;
      const headers: Record<string, string> = {};
      if (data) {
        headers["Content-Type"] = "application/json";
        headers["Content-Length"] = String(Buffer.byteLength(data));
      }
      const req = http.request(
        { host: "127.0.0.1", port, path, method, headers },
        (res: import("http").IncomingMessage) => {
          const chunks: Buffer[] = [];
          res.on("data", (c: Buffer) => chunks.push(c));
          res.on("end", () => {
            server.close();
            const text = Buffer.concat(chunks).toString("utf8");
            let parsed: unknown = text;
            try { parsed = JSON.parse(text); } catch { /* keep raw text */ }
            resolve({ status: res.statusCode ?? 0, body: parsed });
          });
          res.on("error", (err) => { server.close(); reject(err); });
        },
      );
      req.on("error", (err) => { server.close(); reject(err); });
      if (data) req.write(data);
      req.end();
    });
  });
}

