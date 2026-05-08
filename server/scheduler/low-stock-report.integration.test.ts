// Task #1025 — Test-dekning for lavt-lager-rapport pr. front.
//
// Disse integrasjonstestene verifiserer kontrakten i `processLowStockReport`
// (server/scheduler/low-stock-report.ts) som ble innført i Task #735.
// Kjernen er at hver partner-front KUN skal få sine egne SKU-er og
// mottakere — en feil her i verste fall lekker en partners SKU-status
// til en annen partner.
//
// Vi seedeer to fronter (A=partner, B=default) + ekstra warehouses uten
// front (front_id IS NULL) og verifiserer:
//
//   1) SKU-isolasjon pr. front: front A's e-post inneholder bare
//      front A's SKU-er; default-fronten arver i tillegg null-warehouses.
//   2) Mottaker-isolasjon: en partner-portal-bruker scoped til front A
//      blir IKKE varslet for front B (selv med "varsler"-modul-grant).
//   3) ADMIN_EMAIL-fallback: når en front mangler kontakt-info og det
//      ikke finnes andre mottakere, faller varselet tilbake til
//      ADMIN_EMAIL-adressen — det skal aldri forsvinne stille.
//   4) Idempotens: to kjøringer på samme Oslo-dato sender kun én e-post
//      pr. front (cooldown via automation_runs-rad).
//
// Stubbing: vi monkey-patcher `email.sendGenericEmail` på modul-instansen
// (samme instans som `low-stock-report.ts` får via `await import("../email")`)
// så vi kan fange hva som faktisk ble forsøkt sendt — uten Resend-kall.
// Tidspunkt-gaten (Oslo-time === 6) løses via en test-only override
// `__setLowStockReportOsloClockOverride` som er eksportert spesifikt for
// denne suiten.

import {
  test as nodeTest,
  before as nodeBefore,
  after as nodeAfter,
  afterEach as nodeAfterEach,
} from "node:test";
import { strict as assert } from "node:assert";
import { sql, eq, and } from "drizzle-orm";

import { db, pool } from "../db";
import {
  fronts,
  companyProfiles,
  frontUsers,
  users,
  portalUsers,
  portalUserModules,
  adCampaigns,
  warehouses,
  stockPerWarehouse,
  productInventory,
  automationRuns,
} from "@shared/schema";

import {
  processLowStockReport,
  __resetLowStockReportLastRun,
  __setLowStockReportOsloClockOverride,
  __setLowStockReportSendEmailOverride,
} from "./low-stock-report";

// ---------------------------------------------------------------------------
// DB-availability guard — speil av mønstret i
// `automation-runners.integration.test.ts` / `novelty-quality-alerts...`.
// Suiten skipper rent når DATABASE_URL ikke er satt slik at run-tests.sh
// fortsatt kan kjøre ren-unit-stien uten Postgres.
// ---------------------------------------------------------------------------
const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over low-stock-report-integrasjonstest (krever Postgres).";

type TestBody = (t: unknown) => unknown | Promise<unknown>;
type HookBody = () => unknown | Promise<unknown>;

function test(name: string, fn: TestBody): void {
  if (SKIP_REASON) {
    nodeTest(name, { skip: SKIP_REASON }, fn as never);
    return;
  }
  nodeTest(name, fn as never);
}
function before(fn: HookBody): void { if (!SKIP_REASON) nodeBefore(fn); }
function after(fn: HookBody): void { if (!SKIP_REASON) nodeAfter(fn); }
function afterEach(fn: HookBody): void { if (!SKIP_REASON) nodeAfterEach(fn); }

// ---------------------------------------------------------------------------
// Test-run-marker — alle ressurser opprettet av denne kjøringen får
// markeren bakt inn i navn / slug / e-post slik at cleanup kan fjerne
// dem uten å berøre andre tester sine rader.
// ---------------------------------------------------------------------------
const RUN_ID = `t1025_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

interface CapturedEmail {
  to: string;
  subject: string;
  html?: string;
  type?: string;
  frontId?: string | null;
  metadata?: Record<string, unknown>;
}
let captured: CapturedEmail[] = [];
let emailShouldFail = false;

function installEmailStub(): void {
  __setLowStockReportSendEmailOverride(async (params) => {
    captured.push({
      to: params.to,
      subject: params.subject,
      html: params.html,
      type: params.type,
      frontId: params.frontId,
      metadata: params.metadata,
    });
    if (emailShouldFail) return { ok: false, error: "stub_failure" };
    return { ok: true };
  });
}

function restoreEmailStub(): void {
  __setLowStockReportSendEmailOverride(null);
}

// ---------------------------------------------------------------------------
// Cleanup — fjerner alt som er seedet med RUN_ID-marker. Rekkefølge tar
// hensyn til FK: stockPerWarehouse → warehouses (cascade), portal-grants
// → portal-users, front-users → fronts, etc.
// ---------------------------------------------------------------------------
async function cleanupAll(): Promise<void> {
  await db.execute(sql`DELETE FROM automation_runs WHERE details::text LIKE ${`%${RUN_ID}%`}`);
  await db.execute(sql`DELETE FROM stock_per_warehouse WHERE warehouse_id IN (SELECT id FROM warehouses WHERE code LIKE ${`%${RUN_ID}%`})`);
  await db.execute(sql`DELETE FROM warehouses WHERE code LIKE ${`%${RUN_ID}%`}`);
  await db.execute(sql`DELETE FROM product_inventory WHERE sku LIKE ${`%${RUN_ID}%`}`);
  await db.execute(sql`DELETE FROM portal_user_modules WHERE user_id IN (SELECT id FROM portal_users WHERE email LIKE ${`%${RUN_ID}%`})`);
  await db.execute(sql`DELETE FROM portal_users WHERE email LIKE ${`%${RUN_ID}%`}`);
  await db.execute(sql`DELETE FROM ad_campaigns WHERE name LIKE ${`%${RUN_ID}%`}`);
  await db.execute(sql`DELETE FROM front_users WHERE user_id IN (SELECT id FROM users WHERE email LIKE ${`%${RUN_ID}%`})`);
  await db.execute(sql`DELETE FROM users WHERE email LIKE ${`%${RUN_ID}%`}`);
  await db.execute(sql`DELETE FROM fronts WHERE slug LIKE ${`%${RUN_ID}%`}`);
  await db.execute(sql`DELETE FROM company_profiles WHERE name LIKE ${`%${RUN_ID}%`}`);
}

before(async () => {
  await cleanupAll();
  await installEmailStub();
});

after(async () => {
  await cleanupAll();
  await restoreEmailStub();
  __setLowStockReportOsloClockOverride(null);
  await pool.end().catch(() => {});
});

afterEach(async () => {
  captured = [];
  emailShouldFail = false;
  __resetLowStockReportLastRun();
  __setLowStockReportOsloClockOverride(null);
  // Rydd alt mellom tester slik at neste test starter fra ren tilstand.
  await cleanupAll();
});

// ---------------------------------------------------------------------------
// Felles helpers for å seede en front med tilhørende relasjoner.
// ---------------------------------------------------------------------------
interface SeededFront {
  id: string;
  name: string;
  slug: string;
  isDefault: boolean;
  contactEmail: string | null;
}

async function seedFront(opts: {
  suffix: string;
  name: string;
  isDefault: boolean;
  withContactEmail: boolean;
  alertSettings?: Record<string, unknown>;
}): Promise<SeededFront> {
  let companyProfileId: string | null = null;
  let contactEmail: string | null = null;
  if (opts.withContactEmail) {
    contactEmail = `contact-${opts.suffix}-${RUN_ID}@test.local`;
    const [cp] = await db.insert(companyProfiles).values({
      name: `Company ${opts.suffix} ${RUN_ID}`,
      email: contactEmail,
    }).returning();
    companyProfileId = cp.id;
  }

  const slug = `front-${opts.suffix}-${RUN_ID}`;
  const insertValues: Record<string, unknown> = {
    slug,
    name: opts.name,
    companyProfileId,
    isDefault: opts.isDefault,
    isActive: true,
  };
  if (opts.alertSettings !== undefined) {
    insertValues.alertSettings = opts.alertSettings;
  }
  const [front] = await db.insert(fronts).values(insertValues as never).returning();

  return { id: front.id, name: front.name, slug, isDefault: opts.isDefault, contactEmail };
}

async function seedWarehouseWithStock(opts: {
  suffix: string;
  frontId: string | null;
  sku: string;
  qty: number;
  threshold: number | null; // null = ingen product_inventory-rad → fallback (≤ 5)
  productName?: string;
}): Promise<void> {
  const [wh] = await db.insert(warehouses).values({
    code: `wh-${opts.suffix}-${RUN_ID}`,
    name: `Warehouse ${opts.suffix} ${RUN_ID}`,
    frontId: opts.frontId,
    isActive: true,
  }).returning();
  await db.insert(stockPerWarehouse).values({
    warehouseId: wh.id,
    sku: opts.sku,
    quantity: opts.qty,
  });
  if (opts.threshold !== null) {
    await db.insert(productInventory).values({
      sku: opts.sku,
      productName: opts.productName ?? `Product ${opts.sku}`,
      stockQuantity: opts.qty,
      lowStockThreshold: opts.threshold,
    });
  }
}

async function seedFrontUser(opts: {
  suffix: string;
  frontId: string;
  email: string;
}): Promise<void> {
  const [u] = await db.insert(users).values({
    username: `user-${opts.suffix}-${RUN_ID}`,
    email: opts.email,
    password: "test-hash",
    active: true,
  }).returning();
  await db.insert(frontUsers).values({
    userId: u.id,
    frontId: opts.frontId,
    role: "owner",
  });
}

async function seedPortalUserWithVarslerGrant(opts: {
  suffix: string;
  email: string;
  campaignFrontId: string | null; // null = unscoped grant (campaignId NULL)
}): Promise<void> {
  const [pu] = await db.insert(portalUsers).values({
    email: opts.email,
    passwordHash: "test-hash",
    name: `Portal ${opts.suffix} ${RUN_ID}`,
    active: true,
  }).returning();

  let campaignId: string | null = null;
  if (opts.campaignFrontId !== null) {
    const [c] = await db.insert(adCampaigns).values({
      name: `Campaign ${opts.suffix} ${RUN_ID}`,
      frontId: opts.campaignFrontId,
    }).returning();
    campaignId = c.id;
  }
  await db.insert(portalUserModules).values({
    userId: pu.id,
    module: "varsler",
    campaignId,
  });
}

function osloClockForToday(): { osloDate: string; osloHour: number } {
  // Bruker dagens reelle Oslo-dato slik at dato-strengen i automation_runs
  // ser realistisk ut. Vi tvinger time = 6 så jobben passerer
  // `osloHour !== 6`-gaten.
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Oslo",
    year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return {
    osloDate: `${get("year")}-${get("month")}-${get("day")}`,
    osloHour: 6,
  };
}

// ===========================================================================
// 1. SKU-isolasjon pr. front
// ===========================================================================
test("SKU-isolasjon: hver front får KUN sine egne SKU-er, null-warehouses arves til default", async () => {
  __setLowStockReportOsloClockOverride(osloClockForToday());

  // Front A = partner-front (ikke default). Front B = default.
  const frontA = await seedFront({ suffix: "a-iso", name: "Front A", isDefault: false, withContactEmail: true });
  const frontB = await seedFront({ suffix: "b-iso", name: "Front B (Default)", isDefault: true, withContactEmail: true });

  const skuA = `SKU-A-${RUN_ID}`;
  const skuB = `SKU-B-${RUN_ID}`;
  const skuNull = `SKU-N-${RUN_ID}`;
  // Per-SKU terskel-test: qty=7 og lowStockThreshold=10 → MÅ være med
  // i front A's rapport. Hvis koden regresserte til den konservative
  // fallback-terskelen (≤ 5) ville denne raden ramlet ut, så denne
  // SKU-en er regresjonsvakt for `product_inventory.low_stock_threshold`-
  // oppslaget.
  const skuAThreshold = `SKU-A-THR-${RUN_ID}`;
  // Negativ kontroll: qty=7 uten product_inventory-rad → faller tilbake
  // til konservativ terskel (≤ 5). Skal IKKE være med i rapporten.
  const skuAFallbackOver = `SKU-A-FB-${RUN_ID}`;

  // Front A: 2 enheter, terskel 10  → under terskel.
  await seedWarehouseWithStock({ suffix: "a", frontId: frontA.id, sku: skuA, qty: 2, threshold: 10, productName: "Produkt A" });
  await seedWarehouseWithStock({ suffix: "athr", frontId: frontA.id, sku: skuAThreshold, qty: 7, threshold: 10, productName: "Produkt A Terskel" });
  await seedWarehouseWithStock({ suffix: "afb", frontId: frontA.id, sku: skuAFallbackOver, qty: 7, threshold: null });
  // Front B: 1 enhet, terskel 10    → under terskel.
  await seedWarehouseWithStock({ suffix: "b", frontId: frontB.id, sku: skuB, qty: 1, threshold: 10, productName: "Produkt B" });
  // Null-warehouse: 0 enheter, ingen product_inventory → fallback-terskel 5.
  //   → arves til default-fronten (Front B).
  await seedWarehouseWithStock({ suffix: "n", frontId: null, sku: skuNull, qty: 0, threshold: null });

  await processLowStockReport();

  // Det skal være sendt én e-post pr. front (begge har varsel).
  const sentByFront = new Map<string | null | undefined, CapturedEmail[]>();
  for (const e of captured) {
    const list = sentByFront.get(e.frontId) ?? [];
    list.push(e);
    sentByFront.set(e.frontId, list);
  }

  const emailsA = sentByFront.get(frontA.id) ?? [];
  const emailsB = sentByFront.get(frontB.id) ?? [];
  assert.ok(emailsA.length >= 1, "Front A skal ha fått minst én e-post");
  assert.ok(emailsB.length >= 1, "Front B (default) skal ha fått minst én e-post");

  // Front A's e-post-HTML skal inneholde KUN front A's SKU-er.
  const htmlA = emailsA[0].html ?? "";
  assert.ok(htmlA.includes(skuA), "Front A's e-post må nevne front A's SKU");
  assert.ok(
    htmlA.includes(skuAThreshold),
    "Front A's e-post må inneholde SKU-en med per-SKU terskel 10 (qty=7) — regresjonsvakt for product_inventory.low_stock_threshold",
  );
  assert.ok(
    !htmlA.includes(skuAFallbackOver),
    "SKU uten product_inventory-rad og qty=7 skal IKKE være med (fallback-terskel = 5)",
  );
  assert.ok(!htmlA.includes(skuB), "Front A's e-post skal IKKE lekke front B's SKU");
  assert.ok(!htmlA.includes(skuNull), "Front A skal IKKE arve null-warehouses");

  // Front B's (default) e-post skal inneholde sin egen SKU + null-warehouse-SKU.
  const htmlB = emailsB[0].html ?? "";
  assert.ok(htmlB.includes(skuB), "Front B's e-post må nevne front B's SKU");
  assert.ok(htmlB.includes(skuNull), "Default-fronten arver null-warehouses");
  assert.ok(!htmlB.includes(skuA), "Front B's e-post skal IKKE lekke front A's SKU");
});

// ===========================================================================
// 2. Mottaker-isolasjon: portal-bruker scoped til front A skal ikke
//    motta front B's varsel — selv om vedkommende har "varsler"-modul-
//    grant. Default-fronten må heller ikke "arve" partner-portal-grants
//    som er scoped til en annen front.
// ===========================================================================
test("Mottaker-isolasjon: partner-portal-bruker for Front A varsles ikke for Front B", async () => {
  __setLowStockReportOsloClockOverride(osloClockForToday());

  const frontA = await seedFront({ suffix: "a-recv", name: "Front A Recv", isDefault: false, withContactEmail: false });
  const frontB = await seedFront({ suffix: "b-recv", name: "Front B Recv (Default)", isDefault: true, withContactEmail: false });

  // Begge fronter har lavt-lager SKU så begge skal generere en rapport.
  const skuA = `SKU-RA-${RUN_ID}`;
  const skuB = `SKU-RB-${RUN_ID}`;
  await seedWarehouseWithStock({ suffix: "ra", frontId: frontA.id, sku: skuA, qty: 0, threshold: 5 });
  await seedWarehouseWithStock({ suffix: "rb", frontId: frontB.id, sku: skuB, qty: 0, threshold: 5 });

  // Portal-bruker P-A: "varsler"-grant via kampanje på Front A.
  const emailPA = `portal-a-${RUN_ID}@test.local`;
  await seedPortalUserWithVarslerGrant({ suffix: "pa", email: emailPA, campaignFrontId: frontA.id });

  // Portal-bruker P-B: "varsler"-grant via kampanje på Front B (default).
  const emailPB = `portal-b-${RUN_ID}@test.local`;
  await seedPortalUserWithVarslerGrant({ suffix: "pb", email: emailPB, campaignFrontId: frontB.id });

  // ADMIN_EMAIL settes også slik at fall-back ikke maskerer fraværet av
  // mottakere — vi vil eksplisitt verifisere hvilke adresser som ble truffet.
  const prevAdmin = process.env.ADMIN_EMAIL;
  process.env.ADMIN_EMAIL = `admin-${RUN_ID}@test.local`;
  try {
    await processLowStockReport();
  } finally {
    if (prevAdmin === undefined) delete process.env.ADMIN_EMAIL;
    else process.env.ADMIN_EMAIL = prevAdmin;
  }

  const recipientsForFront = (frontId: string) =>
    captured.filter((e) => e.frontId === frontId).map((e) => e.to.toLowerCase());

  const recvA = recipientsForFront(frontA.id);
  const recvB = recipientsForFront(frontB.id);

  assert.ok(recvA.includes(emailPA.toLowerCase()), "Portal A skal motta Front A's varsel");
  assert.ok(!recvA.includes(emailPB.toLowerCase()), "Portal B skal IKKE motta Front A's varsel");

  assert.ok(recvB.includes(emailPB.toLowerCase()), "Portal B skal motta Front B's varsel");
  assert.ok(!recvB.includes(emailPA.toLowerCase()),
    "Partner-portal-bruker for Front A skal IKKE varsles for Front B (selv på default-fronten)");
});

// ===========================================================================
// 3. ADMIN_EMAIL-fallback når en front mangler kontakt-info/mottakere.
// ===========================================================================
test("ADMIN_EMAIL-fallback: front uten kontakt og uten mottakere får varsel sendt til ADMIN_EMAIL", async () => {
  __setLowStockReportOsloClockOverride(osloClockForToday());

  // Lone-front: ingen companyProfile, ingen front_users, ingen portal-grants.
  const lone = await seedFront({ suffix: "lone", name: "Lone Front", isDefault: false, withContactEmail: false });

  // Lavt-lager SKU så rapporten faktisk skal sendes.
  const sku = `SKU-LONE-${RUN_ID}`;
  await seedWarehouseWithStock({ suffix: "lone", frontId: lone.id, sku, qty: 0, threshold: 5 });

  const adminAddress = `admin-fallback-${RUN_ID}@test.local`;
  const prevAdmin = process.env.ADMIN_EMAIL;
  process.env.ADMIN_EMAIL = adminAddress;
  try {
    const result = await processLowStockReport();
    assert.ok(result.noRecipients >= 1, "noRecipients-telleren skal øke for fronter uten mottakere");
  } finally {
    if (prevAdmin === undefined) delete process.env.ADMIN_EMAIL;
    else process.env.ADMIN_EMAIL = prevAdmin;
  }

  const sent = captured.filter((e) => e.frontId === lone.id);
  assert.equal(sent.length, 1, "Forventet ett varsel sendt til admin-fallback");
  assert.equal(sent[0].to, adminAddress, "Mottakeren skal være ADMIN_EMAIL");
  assert.equal(
    (sent[0].metadata as Record<string, unknown> | undefined)?.recipientSource,
    "admin_fallback",
    "metadata.recipientSource skal være 'admin_fallback'",
  );

  // automation_runs-rad skal markere usedAdminFallback=true.
  const runs = await db.select()
    .from(automationRuns)
    .where(and(eq(automationRuns.kind, "low_stock_report"), eq(automationRuns.frontId, lone.id)));
  assert.equal(runs.length, 1, "Forventet én automation_runs-rad for lone-fronten");
  const details = runs[0].details as Record<string, unknown>;
  assert.equal(details.usedAdminFallback, true, "details.usedAdminFallback skal være true");
});

// ===========================================================================
// 4. Idempotens: to kjøringer på samme Oslo-dato sender kun én e-post
//    pr. front. Cooldown realiseres via automation_runs-rad innenfor
//    23-timers vinduet i `processLowStockReport`.
// ===========================================================================
test("Idempotens: to kjøringer samme Oslo-dato sender kun én e-post pr. front", async () => {
  const clock = osloClockForToday();
  __setLowStockReportOsloClockOverride(clock);

  // To fronter med varsel — én partner og én default.
  const frontA = await seedFront({ suffix: "a-idem", name: "Front A Idem", isDefault: false, withContactEmail: true });
  const frontB = await seedFront({ suffix: "b-idem", name: "Front B Idem (Default)", isDefault: true, withContactEmail: true });

  await seedWarehouseWithStock({ suffix: "ai", frontId: frontA.id, sku: `SKU-AI-${RUN_ID}`, qty: 1, threshold: 5 });
  await seedWarehouseWithStock({ suffix: "bi", frontId: frontB.id, sku: `SKU-BI-${RUN_ID}`, qty: 1, threshold: 5 });

  await processLowStockReport();
  const firstRunCount = captured.length;
  assert.ok(firstRunCount >= 2, "Første kjøring skal sende minst én e-post pr. front");

  // Nullstill in-process-flagget slik at vi tester DB-baserte cooldown,
  // ikke bare in-process-shortcircuit. Andre kjøring må fortsatt være
  // no-op fordi automation_runs-raden eksisterer.
  __resetLowStockReportLastRun();
  // Behold samme klokke-overstyring (samme Oslo-dato).
  __setLowStockReportOsloClockOverride(clock);

  const result = await processLowStockReport();
  assert.equal(captured.length, firstRunCount, "Andre kjøring skal ikke sende flere e-poster");
  assert.ok(result.skipped >= 2, "Andre kjøring skal markere begge fronter som skipped");

  // Verifiser at vi nøyaktig har én completed-rad pr. front i automation_runs.
  for (const f of [frontA, frontB]) {
    const rows = await db.select()
      .from(automationRuns)
      .where(and(
        eq(automationRuns.kind, "low_stock_report"),
        eq(automationRuns.frontId, f.id),
      ));
    const completed = rows.filter((r) => r.status === "completed");
    assert.equal(completed.length, 1, `Forventet nøyaktig én completed run for ${f.name}, fikk ${completed.length}`);
  }
});

// ===========================================================================
// 5. Task #1721 — `excludedSkus` på fronten skal filtrere SKU-er ut av
//    aggregatet i `loadLowStockForFront`. Regresjonsvakt: hvis noen senere
//    refaktorerer SQL-spørringen og fjerner `excludedClause`, skal denne
//    testen tryne. Vi seedeer to lavt-lager-SKU-er på samme front,
//    ekskluderer den ene via `alertSettings.lowStock.excludedSkus`, og
//    verifiserer at e-post-HTML-en NEVNER den ikke-ekskluderte men IKKE
//    den ekskluderte SKU-en.
// ===========================================================================
test("excludedSkus filtrerer ut spesifikke SKU-er fra lavt-lager-rapporten (Task #1475/#1721)", async () => {
  __setLowStockReportOsloClockOverride(osloClockForToday());

  const skuExcluded = `SKU-EXCL-${RUN_ID}`;
  const skuKept = `SKU-KEPT-${RUN_ID}`;

  const front = await seedFront({
    suffix: "excl",
    name: "Front Excl",
    isDefault: false,
    withContactEmail: true,
    alertSettings: {
      lowStock: {
        frequency: "daily",
        osloHour: 6,
        weeklyDay: 1,
        minThresholdOverride: null,
        excludedSkus: [skuExcluded],
      },
    },
  });

  // Begge SKU-er er under terskel (qty=0, threshold=5).
  await seedWarehouseWithStock({
    suffix: "excl-out",
    frontId: front.id,
    sku: skuExcluded,
    qty: 0,
    threshold: 5,
    productName: "Utfasings-SKU",
  });
  await seedWarehouseWithStock({
    suffix: "excl-keep",
    frontId: front.id,
    sku: skuKept,
    qty: 0,
    threshold: 5,
    productName: "Aktiv SKU",
  });

  await processLowStockReport();

  const sent = captured.filter((e) => e.frontId === front.id);
  assert.ok(sent.length >= 1, "Forventet minst én e-post sendt for fronten");

  const html = sent[0].html ?? "";
  assert.ok(
    html.includes(skuKept),
    "Den ikke-ekskluderte SKU-en MÅ være med i rapporten (negativ kontroll)",
  );
  // Task #1720: ekskludert SKU skal IKKE vises i SKU-TABELLEN, men
  // skal nå nevnes i "Ekskludert"-fotnoten i e-post-HTML-en. Bruk
  // tabellrad-markøren som regresjonsvakt for `excludedClause` i
  // `loadLowStockForFront` (den tidligere assertet `!includes(...)`-
  // sjekken ville nå fanget feil pga. fotnoten).
  assert.ok(
    !html.includes(`<td style="padding:6px 8px;color:#fafaf9;font-family:monospace;font-size:12px">${skuExcluded}</td>`),
    "Ekskludert SKU skal IKKE vises som rad i SKU-tabellen — regresjonsvakt for excludedClause i loadLowStockForFront",
  );
  // Task #1720: fotnoten skal vises når `excludedSkus` er ikke-tom,
  // og selve SKU-en skal nevnes der.
  assert.ok(/Ekskludert/.test(html), "E-posten skal inneholde 'Ekskludert'-fotnoten");
  assert.ok(html.includes(skuExcluded), "Den ekskluderte SKU-en skal nevnes i fotnoten");
});

// ===========================================================================
// 6. Task #1720 — Ingen ekskluderte SKU-er ⇒ ingen fotnote (regresjonsvakt
//    mot at fotnoten lekker inn på fronter som ikke har konfigurert noen
//    eksklusjoner).
// ===========================================================================
test("Uten konfigurerte excludedSkus rendres ingen 'Ekskludert'-fotnote", async () => {
  __setLowStockReportOsloClockOverride(osloClockForToday());

  const front = await seedFront({
    suffix: "noexcl",
    name: "Front No Excl",
    isDefault: true,
    withContactEmail: true,
  });
  await seedWarehouseWithStock({
    suffix: "noexcl",
    frontId: front.id,
    sku: `SKU-NX-${RUN_ID}`,
    qty: 1,
    threshold: 5,
  });

  await processLowStockReport();

  const sent = captured.filter((e) => e.frontId === front.id);
  assert.equal(sent.length, 1, "Forventet én e-post for fronten");
  const html = sent[0].html ?? "";
  assert.ok(!/Ekskludert/.test(html), "Fotnoten skal IKKE vises når excludedSkus er tom");
});
