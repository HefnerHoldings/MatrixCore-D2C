// Task #642 — DB-backet integration test for `generateReportRows`.
//
// Den rene unit-suiten (`report-definitions-runner.test.ts`) verifiserer
// CSV-rendring og kolonne-resolveren med mock-rader. Her seeder vi én
// fixture per støttet `dataSource` mot ekte Postgres og kjører `__testApi
// .generateReportRows()` ende-til-ende, slik at vi fanger:
//
//   - skjema-drift (kolonne-referanser i registret må peke på faktiske DB-
//     kolonner, ellers feiler `db.select(...)` ved kjøring),
//   - drizzle-typefeil i `.where()`/`.orderBy()`-bygging,
//   - at `filters.columns` faktisk styrer SQL-projeksjonen (ikke bare
//     CSV-rendringen).
//
// Hopper hele suiten hvis `DATABASE_URL` ikke er satt — samme mønster som
// resten av integrasjonstestene i `server/`.
import { test as nodeTest, before as nodeBefore, after as nodeAfter } from "node:test";
import { strict as assert } from "node:assert";
import { eq } from "drizzle-orm";

import { db } from "../db";
import {
  orders,
  customers,
  articles,
  products,
  adCampaigns,
  aiPulseInsights,
  type ReportDefinition,
} from "@shared/schema";
import {
  __testApi,
  REPORT_DATA_SOURCES,
  rowsToCsv,
  type ReportDataSource,
} from "./report-definitions-runner";

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over (krever Postgres).";

type TestBody = (t: unknown) => unknown | Promise<unknown>;
type HookBody = () => unknown | Promise<unknown>;

function test(name: string, fn: TestBody): void {
  if (SKIP_REASON) {
    nodeTest(name, { skip: SKIP_REASON }, fn as never);
    return;
  }
  nodeTest(name, fn as never);
}

function before(fn: HookBody): void {
  if (SKIP_REASON) return;
  nodeBefore(fn);
}

function after(fn: HookBody): void {
  if (SKIP_REASON) return;
  nodeAfter(fn);
}

// Unik tag per testkjøring — brukes som suffix på alle UNIQUE-felter
// (slug, phone, share_token, woo_order_id) slik at parallelle kjøringer
// ikke kolliderer og slik at vi kan plukke ut akkurat våre rader.
const RUN_TAG = `t642-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const seeded: {
  orderId?: string;
  customerId?: string;
  articleId?: string;
  productId?: string;
  campaignId?: string;
  // Task #654 — egne fixtures for SEO og AI-pulse.
  seoArticleId?: string;
  // Task #672 — ekstra SEO-artikkel med lav score brukt av terskel-filter-testene.
  seoLowScoreArticleId?: string;
  aiPulseId?: string;
  // Task #673 — ekstra pulse-rader brukt av severity/status-filter-testene.
  aiPulseWarnId?: string;
  aiPulseInfoActedId?: string;
  // Task #1522 — tre ordre med forskjellig orderValue brukt av
  // multi-condition-filter-testene (intervall: low/in-range/high).
  orderLowId?: string;
  orderMidId?: string;
  orderHighId?: string;
} = {};

before(async () => {
  // customers — phone er UNIQUE, så vi suffixer med RUN_TAG.
  const [c] = await db
    .insert(customers)
    .values({
      phone: `+47${RUN_TAG.slice(-8)}`,
      email: `${RUN_TAG}@example.test`,
      firstName: "Kari",
      lastName: "Testesen",
      totalOrders: 3,
      totalRevenue: 1499,
      rfmSegment: "vip",
    })
    .returning({ id: customers.id });
  seeded.customerId = c?.id;

  // orders — wooOrderId må være unikt nok til å plukke ut igjen.
  const [o] = await db
    .insert(orders)
    .values({
      wooOrderId: `woo-${RUN_TAG}`,
      firstName: "Kari",
      lastName: "Testesen",
      email: `${RUN_TAG}@example.test`,
      phone: `+47${RUN_TAG.slice(-8)}`,
      orderValue: 1499,
      wooStatus: "processing",
      paymentStatus: "paid",
      utmSource: "google",
      utmCampaign: `cmp-${RUN_TAG}`,
      customerId: seeded.customerId,
    })
    .returning({ id: orders.id });
  seeded.orderId = o?.id;

  // articles — slug er UNIQUE.
  const [a] = await db
    .insert(articles)
    .values({
      title: `Testartikkel ${RUN_TAG}`,
      slug: `testartikkel-${RUN_TAG}`,
      content: "Lorem ipsum.",
      status: "published",
      publishedAt: new Date(),
      views: 42,
    })
    .returning({ id: articles.id });
  seeded.articleId = a?.id;

  // products — slug er UNIQUE.
  const [p] = await db
    .insert(products)
    .values({
      name: `Testprodukt ${RUN_TAG}`,
      slug: `testprodukt-${RUN_TAG}`,
      status: "active",
      weightGrams: 250,
      shippingServiceCode: "BRING",
    })
    .returning({ id: products.id });
  seeded.productId = p?.id;

  // adCampaigns — share_token er UNIQUE; vi setter den eksplisitt for
  // å unngå kollisjon med andre fixtures.
  const [k] = await db
    .insert(adCampaigns)
    .values({
      name: `Testkampanje ${RUN_TAG}`,
      objective: "conversions",
      status: "active",
      platform: "meta",
      budget: 5000,
      totalSpend: 1234,
      totalConversions: 7,
      totalRevenue: 9876,
      utmSource: "meta",
      shareToken: `share-${RUN_TAG}`,
    })
    .returning({ id: adCampaigns.id });
  seeded.campaignId = k?.id;

  // Task #654 — SEO-rapport filtrerer på `lastScoredAt`. Hovedartikkelen
  // over har ikke noen score-felter satt, så vi seeder en separat
  // artikkel som faller innenfor 30-dagers-vinduet og har score-data.
  const [seoA] = await db
    .insert(articles)
    .values({
      title: `SEO-Testartikkel ${RUN_TAG}`,
      slug: `seo-testartikkel-${RUN_TAG}`,
      content: "SEO body.",
      status: "published",
      publishedAt: new Date(),
      seoScore: 87,
      readabilityScore: 72,
      llmScore: 91,
      lastScoredAt: new Date(),
    })
    .returning({ id: articles.id });
  seeded.seoArticleId = seoA?.id;

  // Task #672 — én ekstra SEO-artikkel med _lav_ score-profil. Brukes
  // av terskel-filter-testene under for å verifisere at `seoScore`/
  // `llmScore`-min/max faktisk inkluderer/ekskluderer rader på riktig
  // side av grensen. Falt innenfor 30-dagers-vinduet.
  const [seoLow] = await db
    .insert(articles)
    .values({
      title: `SEO-Lavscore ${RUN_TAG}`,
      slug: `seo-lavscore-${RUN_TAG}`,
      content: "Trenger SEO-arbeid.",
      status: "published",
      publishedAt: new Date(),
      seoScore: 45,
      readabilityScore: 50,
      llmScore: 60,
      lastScoredAt: new Date(),
    })
    .returning({ id: articles.id });
  seeded.seoLowScoreArticleId = seoLow?.id;

  // Task #654 — AI-pulse fra `ai_pulse_insights`. createdAt defaultes
  // til now() så raden faller innenfor 30-dagers-vinduet uten ekstra
  // håndtering. dateKey er ikke unique-constrained — én tag per kjøring
  // er nok til å plukke ut igjen.
  const [pulse] = await db
    .insert(aiPulseInsights)
    .values({
      dateKey: new Date().toISOString().slice(0, 10),
      signalType: `t654_${RUN_TAG.slice(-8)}`,
      // Task #673 — bruk schema-kanoniske severity-verdier (info/warn/
      // alert) slik at fixturene kan brukes både til den eksisterende
      // happy-path-testen og til de nye severity/status-filter-testene.
      severity: "alert",
      title: `Pulse ${RUN_TAG}`,
      message: "Integration-test fixture.",
      status: "pending",
    })
    .returning({ id: aiPulseInsights.id });
  seeded.aiPulseId = pulse?.id;

  // Task #673 — to ekstra pulse-rader som dekker andre severity/status-
  // kombinasjoner. Disse brukes av filtertestene under for å verifisere
  // at WHERE-betingelsene faktisk inkluderer/ekskluderer rader. Vi tagger
  // alle med `t673_${RUN_TAG.slice(-8)}` så de kan plukkes ut og ryddes
  // opp uavhengig av den eksisterende fixturen over.
  const t673Tag = `t673_${RUN_TAG.slice(-8)}`;
  const [warnInsight] = await db
    .insert(aiPulseInsights)
    .values({
      dateKey: new Date().toISOString().slice(0, 10),
      signalType: t673Tag,
      severity: "warn",
      title: `Pulse warn ${RUN_TAG}`,
      message: "warn-fixture for severity-filter.",
      status: "shown",
    })
    .returning({ id: aiPulseInsights.id });
  seeded.aiPulseWarnId = warnInsight?.id;

  const [actedInsight] = await db
    .insert(aiPulseInsights)
    .values({
      dateKey: new Date().toISOString().slice(0, 10),
      signalType: t673Tag,
      severity: "info",
      title: `Pulse info ${RUN_TAG}`,
      message: "info/acted-fixture for status-filter.",
      status: "acted",
    })
    .returning({ id: aiPulseInsights.id });
  seeded.aiPulseInfoActedId = actedInsight?.id;

  // Task #1522 — tre ordre med klart adskilte orderValue-er. Brukes av
  // multi-condition-filter-testene under for å verifisere at admin kan
  // ANDe `orderValue >= X AND orderValue <= Y` på samme felt-key og at
  // kun raden i intervallet returneres.
  const t1522Tag = `t1522_${RUN_TAG.slice(-8)}`;
  const [oLow] = await db
    .insert(orders)
    .values({
      wooOrderId: `woo-${t1522Tag}-low`,
      firstName: "Lav",
      lastName: "Verdi",
      email: `${t1522Tag}-low@example.test`,
      phone: `+47${t1522Tag.slice(-7)}1`,
      orderValue: 50,
      wooStatus: "processing",
      paymentStatus: "paid",
      utmCampaign: t1522Tag,
    })
    .returning({ id: orders.id });
  seeded.orderLowId = oLow?.id;

  const [oMid] = await db
    .insert(orders)
    .values({
      wooOrderId: `woo-${t1522Tag}-mid`,
      firstName: "Mid",
      lastName: "Verdi",
      email: `${t1522Tag}-mid@example.test`,
      phone: `+47${t1522Tag.slice(-7)}2`,
      orderValue: 300,
      wooStatus: "processing",
      paymentStatus: "paid",
      utmCampaign: t1522Tag,
    })
    .returning({ id: orders.id });
  seeded.orderMidId = oMid?.id;

  const [oHigh] = await db
    .insert(orders)
    .values({
      wooOrderId: `woo-${t1522Tag}-high`,
      firstName: "Høy",
      lastName: "Verdi",
      email: `${t1522Tag}-high@example.test`,
      phone: `+47${t1522Tag.slice(-7)}3`,
      orderValue: 5000,
      wooStatus: "processing",
      paymentStatus: "paid",
      utmCampaign: t1522Tag,
    })
    .returning({ id: orders.id });
  seeded.orderHighId = oHigh?.id;
});

after(async () => {
  // Best-effort opprydding. Sletter i omvendt rekkefølge av FK-avhengighet.
  if (seeded.orderId)        await db.delete(orders).where(eq(orders.id, seeded.orderId)).catch(() => {});
  if (seeded.customerId)     await db.delete(customers).where(eq(customers.id, seeded.customerId)).catch(() => {});
  if (seeded.articleId)      await db.delete(articles).where(eq(articles.id, seeded.articleId)).catch(() => {});
  if (seeded.seoArticleId)   await db.delete(articles).where(eq(articles.id, seeded.seoArticleId)).catch(() => {});
  if (seeded.seoLowScoreArticleId) await db.delete(articles).where(eq(articles.id, seeded.seoLowScoreArticleId)).catch(() => {});
  if (seeded.productId)      await db.delete(products).where(eq(products.id, seeded.productId)).catch(() => {});
  if (seeded.campaignId)     await db.delete(adCampaigns).where(eq(adCampaigns.id, seeded.campaignId)).catch(() => {});
  if (seeded.aiPulseId)          await db.delete(aiPulseInsights).where(eq(aiPulseInsights.id, seeded.aiPulseId)).catch(() => {});
  if (seeded.aiPulseWarnId)      await db.delete(aiPulseInsights).where(eq(aiPulseInsights.id, seeded.aiPulseWarnId)).catch(() => {});
  if (seeded.aiPulseInfoActedId) await db.delete(aiPulseInsights).where(eq(aiPulseInsights.id, seeded.aiPulseInfoActedId)).catch(() => {});
  if (seeded.orderLowId)  await db.delete(orders).where(eq(orders.id, seeded.orderLowId)).catch(() => {});
  if (seeded.orderMidId)  await db.delete(orders).where(eq(orders.id, seeded.orderMidId)).catch(() => {});
  if (seeded.orderHighId) await db.delete(orders).where(eq(orders.id, seeded.orderHighId)).catch(() => {});
});

function makeDef(dataSource: ReportDataSource, columns?: string[]): ReportDefinition {
  return {
    id: `def-${RUN_TAG}-${dataSource}`,
    frontId: null,
    name: `Test ${dataSource}`,
    dataSource,
    visualization: "table",
    filters: columns ? { columns } : {},
    schedule: "daily",
    recipients: [],
    format: "csv",
    isActive: true,
    nextRunAt: null,
    lastSentAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

// Per-dataSource: hvilken kolonne+verdi vi forventer i de hentede radene.
// Task #654 — `seo` peker på den dedikerte SEO-fixturen (egen artikkel
// med score-felter satt), `ai_pulse` peker på pulse-insight-raden.
const expectations: Record<ReportDataSource, { idCol: string; idValue: () => string | undefined }> = {
  orders:    { idCol: "id", idValue: () => seeded.orderId },
  customers: { idCol: "id", idValue: () => seeded.customerId },
  articles:  { idCol: "id", idValue: () => seeded.articleId },
  products:  { idCol: "id", idValue: () => seeded.productId },
  campaigns: { idCol: "id", idValue: () => seeded.campaignId },
  seo:       { idCol: "id", idValue: () => seeded.seoArticleId },
  // ai_pulse default-kolonnene inkluderer ikke "id" (de fokuserer på
  // signal-innholdet); vi matcher i stedet på `signalType` som vi
  // taggjet unikt per kjøring i seed-en over.
  ai_pulse:  { idCol: "signalType", idValue: () => `t654_${RUN_TAG.slice(-8)}` },
};

// Én test per dataSource — verifiserer at vi får treff på den seedete
// raden, at default-kolonner er en del av outputen, og at CSV-rendring
// fungerer ende-til-ende.
for (const dataSource of REPORT_DATA_SOURCES) {
  test(`generateReportRows: DB-backet kjøring for dataSource="${dataSource}" inkluderer seedet rad`, async () => {
    const def = makeDef(dataSource);
    const report = await __testApi.generateReportRows(def);

    assert.ok(report.columns.length > 0, "skal ha minst én kolonne");
    assert.ok(report.rows.length >= 1, "skal hente minst én rad (vår fixture)");

    const expectedId = expectations[dataSource].idValue();
    assert.ok(expectedId, `seedet ${dataSource}-id skal være satt før test`);
    const found = report.rows.find((row) => row[expectations[dataSource].idCol] === expectedId);
    assert.ok(found, `seedet ${dataSource}-rad (${expectedId}) skal være med i resultatet`);

    const csv = rowsToCsv(report);
    const lines = csv.split("\n");
    assert.equal(lines[0], report.columns.join(","), "CSV-header speiler valgte kolonner");
    assert.ok(lines.length >= 2, "CSV har minst én datalinje");
  });
}

// Verifiser at admin-styrt kolonneutvalg faktisk endrer SQL-projeksjonen
// (ikke bare CSV-rendringen). Vi ber om en ikke-default kolonne og sjekker
// at den dukker opp i row-objektet med riktig verdi.
test("generateReportRows: filters.columns styrer SQL-projeksjonen ende-til-ende", async () => {
  const def = makeDef("orders", ["id", "wooOrderId", "utmCampaign", "paymentStatus"]);
  const report = await __testApi.generateReportRows(def);

  assert.deepEqual(
    report.columns.sort(),
    ["id", "paymentStatus", "utmCampaign", "wooOrderId"],
    "kun valgte kolonner returneres",
  );
  const found = report.rows.find((row) => row.id === seeded.orderId);
  assert.ok(found, "vår seedete ordre skal være med");
  assert.equal(found?.utmCampaign, `cmp-${RUN_TAG}`);
  assert.equal(found?.paymentStatus, "paid");
  // Default-kolonner skal IKKE være med når admin har styrt valget:
  assert.equal(Object.prototype.hasOwnProperty.call(found ?? {}, "firstName"), false);
});

// ---------------------------------------------------------------------
// Task #655 — Preview-stien (`generateReportPreview`) skal:
//   - bruke samme row-generator + kolonne-resolver som scheduleren
//   - respektere `limit` (5–10 rader for et raskt sample)
//   - returnere CSV/HTML/PDF i tråd med valgt format
//   - matche det scheduleren faktisk ville sendt for samme inputs
// ---------------------------------------------------------------------
test("generateReportPreview: CSV-preview matcher scheduler-output (samme rader, samme header)", async () => {
  const filters = { columns: ["id", "wooOrderId", "utmCampaign", "paymentStatus"] };
  const preview = await __testApi.generateReportPreview({
    dataSource: "orders",
    filters,
    format: "csv",
    limit: 10,
  });

  assert.equal(preview.format, "csv");
  assert.ok(typeof preview.csv === "string" && preview.csv.length > 0, "CSV-streng skal være satt");
  assert.deepEqual(
    preview.columns.sort(),
    ["id", "paymentStatus", "utmCampaign", "wooOrderId"],
    "preview bruker samme kolonne-resolver som scheduleren",
  );
  assert.ok(preview.sampleSize <= 10, "preview begrenses av limit");
  assert.ok(preview.sampleSize >= 1, "vår seedete rad skal være med");

  // Sammenlign mot full scheduler-rendering (som genererer samme bytes
  // for de samme radene). Vi henter ferske rader og bygger CSV likt.
  const def = makeDef("orders", filters.columns);
  // generateReportRows har default limit=1000; vi cap'er til 10 her for
  // å speile preview-sample-en før vi sammenligner CSV-headers.
  const schedulerReport = await __testApi.generateReportRows(def, { limit: 10 });
  const schedulerCsv = rowsToCsv({
    columns: schedulerReport.columns,
    rows: schedulerReport.rows.slice(0, preview.sampleSize),
    summary: schedulerReport.summary,
  });
  // Preview-CSV skal starte med samme header.
  assert.equal(
    preview.csv?.split("\n")[0],
    schedulerCsv.split("\n")[0],
    "CSV-header er identisk mellom preview og scheduler",
  );
});

test("generateReportPreview: HTML-preview returnerer escaped tabell", async () => {
  const preview = await __testApi.generateReportPreview({
    dataSource: "orders",
    format: "html",
    limit: 5,
  });
  assert.equal(preview.format, "html");
  assert.ok(typeof preview.html === "string" && preview.html.startsWith("<table"));
  assert.ok(preview.html?.includes("<thead"), "HTML-tabellen har <thead>");
  assert.ok(preview.html?.includes("<tbody"), "HTML-tabellen har <tbody>");
  assert.ok(preview.sampleSize <= 5);
});

test("generateReportPreview: PDF-preview returnerer base64-buffer som starter med %PDF", async () => {
  const preview = await __testApi.generateReportPreview({
    dataSource: "orders",
    format: "pdf",
    name: "Test-rapport",
    limit: 5,
  });
  assert.equal(preview.format, "pdf");
  assert.ok(typeof preview.pdfBase64 === "string" && preview.pdfBase64.length > 0);
  const head = Buffer.from(preview.pdfBase64 ?? "", "base64").subarray(0, 4).toString("ascii");
  assert.equal(head, "%PDF", "PDF-header skal være første 4 bytes");
});

// ---------------------------------------------------------------------
// Task #673 — `filters.severity` / `filters.status` styrer WHERE-klausulen
// for ai_pulse-rapporten. Vi seeder tre rader med ulike severity/status-
// kombinasjoner (alert/pending, warn/shown, info/acted) og verifiserer
// både inkludering (vår rad er med) og ekskludering (de andre filtreres
// bort) avhengig av filter-valgene.
// ---------------------------------------------------------------------

function makeAiPulseDef(filters: Record<string, unknown>): ReportDefinition {
  return {
    id: `def-${RUN_TAG}-ai_pulse-filters`,
    frontId: null,
    name: "AI-pulse filtertest",
    dataSource: "ai_pulse",
    visualization: "table",
    // Inkluder signalType i kolonnene så vi kan plukke ut våre seedete
    // rader uavhengig av default-kolonne-listen.
    filters: { columns: ["signalType", "severity", "status", "title"], ...filters },
    schedule: "weekly",
    recipients: [],
    format: "csv",
    isActive: true,
    nextRunAt: null,
    lastSentAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

// Hjelper: filtrer rapport-radene ned til kun de tre vi seedet, slik at
// vi ikke blir påvirket av historiske rader fra andre kjøringer.
function ourRows(rows: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
  const t654 = `t654_${RUN_TAG.slice(-8)}`;
  const t673 = `t673_${RUN_TAG.slice(-8)}`;
  return rows.filter((r) => r.signalType === t654 || r.signalType === t673);
}

test("generateReportRows: ai_pulse uten severity/status-filter returnerer alle tre seedete rader", async () => {
  // Sanity check — uten filter skal alle våre tre fixtures være med.
  const report = await __testApi.generateReportRows(makeAiPulseDef({}));
  const ours = ourRows(report.rows);
  assert.equal(ours.length, 3, "alle tre seedete pulse-rader skal være med uten filter");
  const severities = ours.map((r) => r.severity).sort();
  assert.deepEqual(severities, ["alert", "info", "warn"], "alle severity-verdier representert");
  const statuses = ours.map((r) => r.status).sort();
  assert.deepEqual(statuses, ["acted", "pending", "shown"], "alle status-verdier representert");
});

test("generateReportRows: filters.severity=['alert'] inkluderer alert-raden, ekskluderer warn/info", async () => {
  const report = await __testApi.generateReportRows(makeAiPulseDef({ severity: ["alert"] }));
  const ours = ourRows(report.rows);
  // Kun alert-raden (t654) skal være igjen.
  assert.equal(ours.length, 1, `forventet 1 rad, fikk ${ours.length}: ${JSON.stringify(ours)}`);
  assert.equal(ours[0].severity, "alert");
  assert.equal(ours[0].signalType, `t654_${RUN_TAG.slice(-8)}`);
  // Verifiser at de andre IKKE er med.
  for (const r of ours) {
    assert.notEqual(r.severity, "warn", "warn-raden skal være ekskludert");
    assert.notEqual(r.severity, "info", "info-raden skal være ekskludert");
  }
});

test("generateReportRows: filters.severity=['warn','alert'] inkluderer begge, ekskluderer info", async () => {
  const report = await __testApi.generateReportRows(makeAiPulseDef({ severity: ["warn", "alert"] }));
  const ours = ourRows(report.rows);
  assert.equal(ours.length, 2, `forventet 2 rader, fikk ${ours.length}`);
  const sevs = ours.map((r) => r.severity).sort();
  assert.deepEqual(sevs, ["alert", "warn"]);
  assert.ok(!ours.some((r) => r.severity === "info"), "info-raden skal være ekskludert");
});

test("generateReportRows: filters.status=['pending'] returnerer kun pending-raden", async () => {
  const report = await __testApi.generateReportRows(makeAiPulseDef({ status: ["pending"] }));
  const ours = ourRows(report.rows);
  assert.equal(ours.length, 1);
  assert.equal(ours[0].status, "pending");
});

test("generateReportRows: filters.status=['acted'] returnerer kun acted-raden (ekskluderer pending/shown)", async () => {
  const report = await __testApi.generateReportRows(makeAiPulseDef({ status: ["acted"] }));
  const ours = ourRows(report.rows);
  assert.equal(ours.length, 1);
  assert.equal(ours[0].status, "acted");
  assert.equal(ours[0].severity, "info");
});

test("generateReportRows: severity OG status kombineres som AND (ukentlig pending+alert/warn)", async () => {
  // Speiler den ukentlige rapporten task-beskrivelsen nevner: høye signaler
  // som ikke er actet på ennå. Bare alert/pending-fixturen skal matche.
  const report = await __testApi.generateReportRows(makeAiPulseDef({
    severity: ["alert", "warn"],
    status: ["pending"],
  }));
  const ours = ourRows(report.rows);
  assert.equal(ours.length, 1, `forventet 1 rad (alert+pending), fikk ${ours.length}`);
  assert.equal(ours[0].severity, "alert");
  assert.equal(ours[0].status, "pending");
});

test("generateReportRows: månedlig acted-rapport (status=['acted']) returnerer kun acted-raden", async () => {
  // Speiler den månedlige rapporten task-beskrivelsen nevner: oppsummering
  // av acted insights for å måle effekten.
  const report = await __testApi.generateReportRows(makeAiPulseDef({ status: ["acted"] }));
  const ours = ourRows(report.rows);
  assert.equal(ours.length, 1);
  assert.equal(ours[0].status, "acted");
  // De andre to (pending, shown) skal være filtrert bort.
  assert.ok(!ours.some((r) => r.status === "pending"));
  assert.ok(!ours.some((r) => r.status === "shown"));
});

test("generateReportRows: ugyldige severity-verdier ignoreres (whitelist-validering)", async () => {
  // Bare ugyldige verdier → skal oppføre seg som ingen filter (vi kan
  // ikke `IN ('TOTALLY_FAKE')` mot en text-kolonne uten å skjule alle
  // rader bak en ubrukelig WHERE-betingelse).
  const report = await __testApi.generateReportRows(makeAiPulseDef({
    severity: ["TOTALLY_FAKE", "another_bogus"],
  }));
  const ours = ourRows(report.rows);
  assert.equal(ours.length, 3, "ugyldige severity-verdier filtreres bort → ingen WHERE → alle rader");
});

test("generateReportRows: blandet input — gyldige verdier brukes, ugyldige ignoreres", async () => {
  const report = await __testApi.generateReportRows(makeAiPulseDef({
    severity: ["alert", "TOTALLY_FAKE"],
  }));
  const ours = ourRows(report.rows);
  // Bare den gyldige "alert" skal regne som filter-input.
  assert.equal(ours.length, 1);
  assert.equal(ours[0].severity, "alert");
});

// Task #672 — `filters.seoScore` / `llmScore` / `readabilityScore` styrer
// terskel-WHERE-klausulen for SEO-rapporten. Vi seedet to artikler — én
// med høy score-profil (87/72/91) og én med lav (45/50/60) — og verifiserer
// at min/max-grenser inkluderer/ekskluderer riktig artikkel.
function makeSeoDef(filters: Record<string, unknown>): ReportDefinition {
  return {
    ...makeDef("seo"),
    filters: { columns: ["id", "seoScore", "readabilityScore", "llmScore"], ...filters },
  };
}

function ourSeoRows(rows: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
  // Filtrer ned til kun våre to seedede artikler (RUN_TAG-uniqueness gir
  // oss en stabil måte å plukke ut akkurat våre rader på i en delt DB).
  return rows.filter(
    (r) => r.id === seeded.seoArticleId || r.id === seeded.seoLowScoreArticleId,
  );
}

test("generateReportRows: seo uten terskel-filter returnerer begge seedete artikler", async () => {
  const report = await __testApi.generateReportRows(makeSeoDef({}));
  const ours = ourSeoRows(report.rows);
  assert.equal(ours.length, 2, `forventet begge seedede SEO-artikler, fikk ${ours.length}`);
});

test("generateReportRows: filters.seoScore.min=70 inkluderer høy-score (87), ekskluderer lav-score (45)", async () => {
  // Speiler task-eksempelet "topp-artikler å lære av" — admin setter
  // en min-grense for å se kun artikler over en bestemt skår.
  const report = await __testApi.generateReportRows(makeSeoDef({
    seoScore: { min: 70 },
  }));
  const ours = ourSeoRows(report.rows);
  assert.equal(ours.length, 1, `forventet 1 rad (seoScore>=70), fikk ${ours.length}`);
  assert.equal(ours[0].id, seeded.seoArticleId, "kun høy-score-artikkelen skal være med");
  assert.equal(ours[0].seoScore, 87);
});

test("generateReportRows: filters.seoScore.max=70 inkluderer lav-score (45), ekskluderer høy-score (87)", async () => {
  // Speiler task-eksempelet "artikler som trenger oppmerksomhet" —
  // admin setter en max-grense for å se kun artikler under terskelen.
  const report = await __testApi.generateReportRows(makeSeoDef({
    seoScore: { max: 70 },
  }));
  const ours = ourSeoRows(report.rows);
  assert.equal(ours.length, 1, `forventet 1 rad (seoScore<=70), fikk ${ours.length}`);
  assert.equal(ours[0].id, seeded.seoLowScoreArticleId, "kun lav-score-artikkelen skal være med");
  assert.equal(ours[0].seoScore, 45);
});

test("generateReportRows: filters.seoScore.min=40 og max=90 inkluderer begge artiklene (begge i spennet)", async () => {
  const report = await __testApi.generateReportRows(makeSeoDef({
    seoScore: { min: 40, max: 90 },
  }));
  const ours = ourSeoRows(report.rows);
  assert.equal(ours.length, 2, "begge artiklene ligger i [40, 90]-spennet");
});

test("generateReportRows: filters.llmScore.min=90 ekskluderer lav-score-artikkelen", async () => {
  // llmScore: høy=91, lav=60 → kun høy-score-artikkelen passerer 90+.
  const report = await __testApi.generateReportRows(makeSeoDef({
    llmScore: { min: 90 },
  }));
  const ours = ourSeoRows(report.rows);
  assert.equal(ours.length, 1);
  assert.equal(ours[0].id, seeded.seoArticleId);
  assert.equal(ours[0].llmScore, 91);
});

test("generateReportRows: kombinert seoScore.min + llmScore.min legges som AND", async () => {
  // Begge betingelsene må være sanne — kun høy-score-artikkelen
  // (87, 91) tilfredsstiller seoScore>=70 OG llmScore>=80.
  const report = await __testApi.generateReportRows(makeSeoDef({
    seoScore: { min: 70 },
    llmScore: { min: 80 },
  }));
  const ours = ourSeoRows(report.rows);
  assert.equal(ours.length, 1, "kun høy-score-artikkelen passerer begge tersklene");
  assert.equal(ours[0].id, seeded.seoArticleId);
});

test("generateReportRows: ugyldige terskel-verdier ignoreres (parser-validering)", async () => {
  // Bare søppel som min/max → skal oppføre seg som ingen filter, ellers
  // ville en ubrukelig WHERE skjult alle radene.
  const report = await __testApi.generateReportRows(makeSeoDef({
    seoScore: { min: "ikke-et-tall", max: "" },
  }));
  const ours = ourSeoRows(report.rows);
  assert.equal(ours.length, 2, "ugyldige verdier → ingen WHERE → begge rader");
});

test("generateReportRows: numerisk-strenger fra UI-input parses og brukes som tall", async () => {
  // <input type="number"> i React produserer typisk strenger; sjekk at
  // runneren tolker dem som tall.
  const report = await __testApi.generateReportRows(makeSeoDef({
    seoScore: { min: "70" },
  }));
  const ours = ourSeoRows(report.rows);
  assert.equal(ours.length, 1);
  assert.equal(ours[0].id, seeded.seoArticleId);
});

// ---------------------------------------------------------------------
// Task #1522 — Multi-condition filtre via `filters.conditions[]`.
// Verifiserer ende-til-ende mot ekte Postgres at admin kan ANDe flere
// rader på samme felt-key (intervall) og at kun rader i intervallet
// returneres. Dekker også at legacy single-key-formen fortsatt fungerer.
// ---------------------------------------------------------------------

const T1522_TAG = `t1522_${RUN_TAG.slice(-8)}`;

function makeOrdersConditionsDef(filters: Record<string, unknown>): ReportDefinition {
  return {
    ...makeDef("orders"),
    // Tag våre rader via utmCampaign så vi kan plukke dem ut uten å
    // bli støyet av andre fixtures eller historiske ordre.
    filters: { columns: ["id", "wooOrderId", "orderValue", "utmCampaign"], ...filters },
  };
}

function ourT1522Orders(rows: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
  return rows.filter((r) => r.utmCampaign === T1522_TAG);
}

test("generateReportRows: filters.conditions med gte+lte på samme key returnerer kun raden i intervallet", async () => {
  // Tre seedede ordre: 50, 300, 5000. Intervall [100, 500] → kun 300.
  const report = await __testApi.generateReportRows(makeOrdersConditionsDef({
    conditions: [
      { key: "minOrderValue", op: "gte", value: 100 },
      { key: "minOrderValue", op: "lte", value: 500 },
    ],
  }));
  const ours = ourT1522Orders(report.rows);
  assert.equal(ours.length, 1, `forventet 1 rad i [100, 500], fikk ${ours.length}: ${JSON.stringify(ours.map((r) => r.orderValue))}`);
  assert.equal(ours[0].id, seeded.orderMidId);
  assert.equal(ours[0].orderValue, 300);
});

test("generateReportRows: filters.conditions ekskluderer rader utenfor intervallet (low og high)", async () => {
  // Smalere intervall som ekskluderer alle tre — verifiserer at low (50)
  // og high (5000) ikke smyger seg inn ved en feil.
  const report = await __testApi.generateReportRows(makeOrdersConditionsDef({
    conditions: [
      { key: "minOrderValue", op: "gte", value: 1000 },
      { key: "minOrderValue", op: "lte", value: 2000 },
    ],
  }));
  const ours = ourT1522Orders(report.rows);
  assert.equal(ours.length, 0, `forventet 0 rader i [1000, 2000], fikk ${ours.length}`);
});

test("generateReportRows: filters.conditions med ukjent op faller tilbake til default (gte) → bare rader >= verdien", async () => {
  // Ukjent op for number-felt → resolveConditions normaliserer til
  // default (gte). Med value=400 forventer vi kun 5000-raden (300<400,
  // 50<400, 5000>=400).
  const report = await __testApi.generateReportRows(makeOrdersConditionsDef({
    conditions: [{ key: "minOrderValue", op: "fooBar", value: 400 }],
  }));
  const ours = ourT1522Orders(report.rows);
  assert.equal(ours.length, 1);
  assert.equal(ours[0].id, seeded.orderHighId);
});

test("generateReportRows: filters.conditions med ugyldig type-kombo droppes (string-felt med tall-verdi → ingen WHERE for den raden)", async () => {
  // wooStatus er et string-felt — en tall-verdi skal droppes. Den eneste
  // gyldige conditions-raden er gte 100 → kun 300- og 5000-radene matcher.
  const report = await __testApi.generateReportRows(makeOrdersConditionsDef({
    conditions: [
      { key: "wooStatus", op: "eq", value: 42 }, // ugyldig — droppes
      { key: "minOrderValue", op: "gte", value: 100 },
    ],
  }));
  const ours = ourT1522Orders(report.rows);
  assert.equal(ours.length, 2, `forventet 2 rader (>=100), fikk ${ours.length}`);
  const values = ours.map((r) => r.orderValue).sort((a, b) => Number(a) - Number(b));
  assert.deepEqual(values, [300, 5000]);
});

test("generateReportRows: legacy single-key-filtre fungerer fortsatt når `conditions[]` mangler", async () => {
  // Lagrede rapporter fra før task #1332 har bare `filters[key] = value`.
  // Runneren må fortsatt anvende dem via `resolveFilterFields`-stien.
  // minOrderValue=400 → kun 5000-raden av våre tre.
  const report = await __testApi.generateReportRows(makeOrdersConditionsDef({
    minOrderValue: 400,
  }));
  const ours = ourT1522Orders(report.rows);
  assert.equal(ours.length, 1, `legacy-filter skal fortsatt skille radene; fikk ${ours.length}`);
  assert.equal(ours[0].id, seeded.orderHighId);
  assert.equal(ours[0].orderValue, 5000);
});
