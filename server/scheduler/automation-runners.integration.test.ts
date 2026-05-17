// Task #643 — integrasjonstester for automatiserings-runtimen.
//
// Hver av de fire scheduler-runnerne har egen happy-path-test som
// seedeer en aktiv konfig + matchende trigger-data, kjører jobben, og
// verifiserer at automation_runs får én ny rad med status='completed'
// PLUSS at sideeffekten faktisk skjedde:
//   - sms-flows-runner          → sms_outbox-rad satt til 'sent' og
//                                  abandoned_carts.smsSent = true.
//   - content-pipelines-runner  → content_plan_items markert som
//                                  prosessert (status endret av stub).
//   - report-definitions-runner → report-stub mottok én send-kall per
//                                  mottaker, og report_definitions
//                                  fikk lastSentAt + nextRunAt oppdatert.
//   - automation-flows-runner   → executed-array i details inneholder
//                                  ok-actions, lastRunAt oppdatert.
//
// Et ekstra failure-test for sms-flows verifiserer at når SMS-stubben
// returnerer feil, blir automation_runs.status='failed' med
// errorMessage, OG at admin_notifications får én ny rad med
// type='automation_failed' (verifiserer at createAdminNotification
// faktisk ble kalt).
//
// Stubbing skjer via `server/services/automation/test-stubs.ts` som er
// et eksplisitt test-injection-seam. Produksjons-koden konsulterer
// registret før den utfører ekte kall til Twilio/Resend/LLM. Uten
// stubber er registret no-op (default null), så prod-stien er trygg.

import { test as nodeTest, before as nodeBefore, after as nodeAfter, afterEach as nodeAfterEach } from "node:test";
import { strict as assert } from "node:assert";
import { sql, eq, gte, and } from "drizzle-orm";

import { db, pool } from "../db";
import {
  smsFlows,
  smsFlowSteps,
  smsOutbox,
  abandonedCarts,
  contentPlans,
  contentPlanItems,
  reportDefinitions,
  automationFlows,
  automationRuns,
  adminNotifications,
  orders,
  articles,
} from "@shared/schema";

import { processSmsFlowsJob } from "./sms-flows-runner";
import { processContentPipelinesJob } from "./content-pipelines-runner";
import { processReportDefinitionsJob } from "./report-definitions-runner";
import { processAutomationFlowsJob } from "./automation-flows-runner";

import {
  setRuntimeStub,
  resetRuntimeStubs,
} from "../services/automation/test-stubs";

// ---------------------------------------------------------------------------
// DB-availability guard
// ---------------------------------------------------------------------------
// Kjør bare når DATABASE_URL er satt — vi gjør ekte INSERT/UPDATE mot
// Postgres. Mangler DB markeres testene som skipped med en tydelig melding.

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over automation-runner-integrasjonstester (krever Postgres).";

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
// Test-run-marker — alle ressurser opprettet i denne testkjøringen får
// markeren bakt inn i navn / e-post / metadata, slik at cleanup kan
// finne og fjerne dem uten å berøre andre tester sine rader.
// ---------------------------------------------------------------------------
const RUN_ID = `t643_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
let counter = 0;
const nextMarker = () => `${RUN_ID}_${(++counter).toString(36)}`;

// Sporing av stub-aktivitet per test, slik at vi kan asserte at den
// faktiske side-effekten ble forsøkt utført (uten Twilio/Resend/LLM).
interface StubCall { kind: string; payload: Record<string, unknown>; ok: boolean }
let stubCalls: StubCall[] = [];

afterEach(async () => {
  resetRuntimeStubs();
  stubCalls = [];
});

before(async () => {
  // Rydd defensivt før kjøring — bruk WIDE-sweep så leftovers fra
  // tidligere krasjede runs (alle `t643_`-prefiks) ryddes ut. Uten
  // dette ville `abandoned_carts` fra tidligere kjøringer fortsatt
  // ligge i DB med smsSent=false, og runneren ville plukke dem opp og
  // sende SMS for hver av dem (31 stub-kall i stedet for 1).
  await cleanupAll({ wide: true });
});

after(async () => {
  await cleanupAll({ wide: true });
  await pool.end().catch(() => {});
});

async function cleanupAll(opts: { wide?: boolean } = {}): Promise<void> {
  // Slett alle rader vi seedet. Default = bare denne kjøringens rader
  // (RUN_ID-filter). wide=true rydder ALLE rader med `t643_`-prefiks
  // (alle tidligere krasjede kjøringer av denne testfilen) — brukes
  // i suite-start/stop slik at neste kjøring starter fra et rent state.
  // Rekkefølge tar hensyn til FK-referansene mellom tabellene.
  const pat = opts.wide ? `%t643_%` : `%${RUN_ID}%`;
  await db.execute(sql`DELETE FROM automation_runs WHERE details::text LIKE ${pat}`);
  await db.execute(sql`DELETE FROM admin_notifications WHERE message LIKE ${pat} OR title LIKE ${pat}`);
  await db.execute(sql`DELETE FROM sms_outbox WHERE metadata::text LIKE ${pat} OR to_number LIKE ${pat}`);
  await db.execute(sql`DELETE FROM abandoned_carts WHERE recovery_token LIKE ${pat} OR visitor_id LIKE ${pat} OR email LIKE ${pat}`);
  await db.execute(sql`DELETE FROM sms_flow_steps WHERE flow_id IN (SELECT id FROM sms_flows WHERE name LIKE ${pat})`);
  await db.execute(sql`DELETE FROM sms_flows WHERE name LIKE ${pat}`);
  await db.execute(sql`DELETE FROM content_plan_items WHERE search_phrase LIKE ${pat}`);
  await db.execute(sql`DELETE FROM content_plans WHERE notes LIKE ${pat}`);
  await db.execute(sql`DELETE FROM articles WHERE slug LIKE ${pat} OR title LIKE ${pat}`);
  await db.execute(sql`DELETE FROM content_pipelines WHERE name LIKE ${pat}`);
  await db.execute(sql`DELETE FROM report_definitions WHERE name LIKE ${pat}`);
  await db.execute(sql`DELETE FROM automation_flows WHERE name LIKE ${pat}`);
  await db.execute(sql`DELETE FROM orders WHERE email LIKE ${pat}`);
}

// ---------------------------------------------------------------------------
// Stub-helpers — registrerer call-loggen og returnerer ok/feil.
// ---------------------------------------------------------------------------
function installSmsStub(opts: { fail?: boolean; errorMessage?: string } = {}): void {
  setRuntimeStub("sms", async (p) => {
    const ok = !opts.fail;
    stubCalls.push({ kind: "sms", payload: { to: p.to, body: p.body, type: p.type }, ok });
    return ok ? { ok: true } : { ok: false, error: opts.errorMessage ?? "stub_failure" };
  });
}
function installEmailStub(opts: { fail?: boolean } = {}): void {
  setRuntimeStub("email", async (p) => {
    const ok = !opts.fail;
    stubCalls.push({ kind: "email", payload: { to: p.to, subject: p.subject }, ok });
    return ok ? { ok: true } : { ok: false, error: "stub_email_failure" };
  });
}
function installReportSendStub(): void {
  setRuntimeStub("reportSend", async (p) => {
    stubCalls.push({ kind: "reportSend", payload: { to: p.to, subject: p.subject, format: p.format }, ok: true });
    return { ok: true };
  });
}
function installContentGenStub(opts: { ownedItemIds: Set<string> }): void {
  // Stubben markerer plan-itemet som prosessert (status='published') så
  // testen kan verifisere at runneren faktisk traff side-effekten.
  // For å unngå å mutere prod-data muteres KUN items som testen
  // selv har seedet (sjekkes mot ownedItemIds-settet).
  setRuntimeStub("contentGen", async (planItemId) => {
    stubCalls.push({ kind: "contentGen", payload: { planItemId }, ok: true });
    if (opts.ownedItemIds.has(planItemId)) {
      await db
        .update(contentPlanItems)
        .set({ status: "published", generationStage: "ferdig", lastError: null })
        .where(eq(contentPlanItems.id, planItemId));
    }
    return { success: true, articleId: `stub_article_${planItemId.slice(0, 8)}` };
  });
}

async function findRuns(kind: string, referenceId: string) {
  return db
    .select()
    .from(automationRuns)
    .where(and(eq(automationRuns.kind, kind), eq(automationRuns.referenceId, referenceId)))
    .orderBy(automationRuns.startedAt);
}

async function findFailureNotifications(since: Date) {
  return db
    .select()
    .from(adminNotifications)
    .where(and(eq(adminNotifications.type, "automation_failed"), gte(adminNotifications.createdAt, since)));
}

// ---------------------------------------------------------------------------
// 1. sms-flows-runner — happy path: cart_abandoned trigger
// ---------------------------------------------------------------------------
test("sms-flows-runner: cart_abandoned-flow sender SMS via stub og loggfører completed-run", async () => {
  installSmsStub();
  const marker = nextMarker();

  // Seed: aktiv flow + ett steg med template-melding.
  const [flow] = await db.insert(smsFlows).values({
    name: `Test cart-flow ${marker}`,
    trigger: "cart_abandoned",
    isActive: true,
  }).returning();
  await db.insert(smsFlowSteps).values({
    flowId: flow.id,
    stepOrder: 0,
    delayMinutes: 0,
    message: "Hei {{firstName}} — du glemte handlevogna. (RUN_ID=" + RUN_ID + ")",
  });

  // Trigger-data: én forlatt handlekurv som matcher flowen.
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await db.insert(abandonedCarts).values({
    visitorId: `vis_${marker}`,
    firstName: "Anna",
    phone: `+474700${(10000 + counter).toString().slice(0, 5)}`,
    recoveryToken: `tok_${marker}`,
    expiresAt,
  });

  // Run.
  await processSmsFlowsJob();

  // Verifiser run-history.
  const runs = await findRuns("sms_flow", flow.id);
  assert.equal(runs.length, 1, "Forventet nøyaktig én automation_runs-rad");
  assert.equal(runs[0].status, "completed", "Run skal være completed");
  const details = runs[0].details as Record<string, number>;
  assert.equal(details.sent, 1, "Detaljene skal vise én sendt SMS");
  assert.equal(details.failed, 0, "Ingen failed forventet");

  // Verifiser side-effekt: stubben ble kalt med templated body.
  assert.equal(stubCalls.length, 1, "SMS-stubben skal være kalt én gang");
  assert.match(String(stubCalls[0].payload.body), /Hei Anna/, "Template skal være interpolert");

  // sms_outbox-rad opprettet og oppdatert til 'sent'.
  const outboxRows = await db
    .select()
    .from(smsOutbox)
    .where(sql`metadata::text LIKE ${`%${RUN_ID}%`}`);
  assert.equal(outboxRows.length, 1, "Forventet én sms_outbox-rad");
  assert.equal(outboxRows[0].status, "sent", "Outbox-raden skal være markert som sent");

  // abandoned_carts.smsSent skal være satt til true.
  const carts = await db
    .select()
    .from(abandonedCarts)
    .where(sql`recovery_token LIKE ${`tok_${marker}`}`);
  assert.equal(carts.length, 1);
  assert.equal(carts[0].smsSent, true, "Forlatt handlekurv skal være markert smsSent=true");
});

// ---------------------------------------------------------------------------
// 2. content-pipelines-runner — happy path
// ---------------------------------------------------------------------------
test("content-pipelines-runner: kjører pipeline og markerer plan-item som prosessert", async () => {
  const marker = nextMarker();

  // Seed: content plan + plan-item som er due. publishDate settes
  // langt bakover i tid for å garantere at runnerens
  // `ORDER BY publish_date ASC LIMIT 1`-spørring plukker akkurat vår
  // seedede oppføring fremfor evt. eksisterende dev-data.
  const [plan] = await db.insert(contentPlans).values({
    month: 1,
    year: 2000,
    notes: `Test content plan ${marker}`,
  }).returning();
  const [planItem] = await db.insert(contentPlanItems).values({
    planId: plan.id,
    searchPhrase: `keyword ${marker}`,
    publishDate: new Date("1999-01-01T00:00:00Z"),
    status: "approved",
  }).returning();

  installContentGenStub({ ownedItemIds: new Set([planItem.id]) });

  // Seed pipeline. Vi insert-er via raw SQL fordi name inneholder
  // RUN_ID-markøren som vi trenger for cleanup.
  const pipelineResult = await db.execute<{ id: string }>(sql`
    INSERT INTO content_pipelines (front_id, name, trigger, model, status)
    VALUES (NULL, ${`pipeline ${marker}`}, ${"daily"}, ${"Sonnet"}, ${"active"})
    RETURNING id
  `);
  const pipelineId = (pipelineResult as unknown as { rows: Array<{ id: string }> }).rows[0].id;

  await processContentPipelinesJob();

  const runs = await findRuns("content_pipeline", pipelineId);
  assert.equal(runs.length, 1, "Forventet én run-rad");
  assert.equal(runs[0].status, "completed", "Run skal være completed");
  const details = runs[0].details as Record<string, unknown>;
  assert.equal(details.planItemId, planItem.id, "Run-detaljene skal referere riktig plan-item");

  // Stub-call ble loggført.
  assert.equal(stubCalls.length, 1);
  assert.equal(stubCalls[0].kind, "contentGen");
  assert.equal(stubCalls[0].payload.planItemId, planItem.id);

  // Side-effekt: plan-itemets status er endret av stubben (verifiserer
  // at runneren faktisk kalte processContentPlanItemById, ikke bare
  // skipped).
  const [refreshed] = await db
    .select()
    .from(contentPlanItems)
    .where(eq(contentPlanItems.id, planItem.id));
  assert.equal(refreshed.status, "published", "Plan-itemet skal være markert prosessert");
});

// ---------------------------------------------------------------------------
// 2b. content-pipelines-runner — Task #2195: AI-først publiserer direkte
//     over kvalitets-terskelen og hopper over review-køen.
// ---------------------------------------------------------------------------
//
// Stuben oppretter en ekte artikkel-rad (status='draft',
// reviewStatus='pending_review') med de scoringer testen ber om, slik
// at runnerens maybeAutoPublishArticle-branch får ekte data å lese.
function installContentGenStubWithArticle(
  ownedItemIds: Set<string>,
  marker: string,
  scores: { seoScore: number; llmScore: number },
): void {
  setRuntimeStub("contentGen", async (planItemId) => {
    stubCalls.push({ kind: "contentGen", payload: { planItemId, scores }, ok: true });
    if (!ownedItemIds.has(planItemId)) return { success: true };
    const inserted = await db.execute<{ id: string }>(sql`
      INSERT INTO articles (title, slug, content, status, review_status, seo_score, llm_score)
      VALUES (
        ${`Test artikkel ${marker}`},
        ${`test-art-${marker}`},
        ${`<p>Test ${marker}</p>`},
        ${"draft"},
        ${"pending_review"},
        ${scores.seoScore},
        ${scores.llmScore}
      )
      RETURNING id
    `);
    const articleId = (inserted as unknown as { rows: Array<{ id: string }> }).rows[0].id;
    await db
      .update(contentPlanItems)
      .set({ status: "generated", articleId, generationStage: "ferdig", lastError: null })
      .where(eq(contentPlanItems.id, planItemId));
    return { success: true, articleId };
  });
}

async function seedPipelineAndPlanItem(
  marker: string,
  publishMode: "ai_first" | "human_first",
): Promise<{ pipelineId: string; planItemId: string }> {
  const [plan] = await db.insert(contentPlans).values({
    month: 1, year: 2000, notes: `Test content plan ${marker}`,
  }).returning();
  const [planItem] = await db.insert(contentPlanItems).values({
    planId: plan.id,
    searchPhrase: `keyword ${marker}`,
    publishDate: new Date("1999-01-01T00:00:00Z"),
    status: "approved",
  }).returning();
  const pipelineResult = await db.execute<{ id: string }>(sql`
    INSERT INTO content_pipelines (front_id, name, trigger, model, status, publish_mode, auto_publish)
    VALUES (NULL, ${`pipeline ${marker}`}, ${"daily"}, ${"Sonnet"}, ${"active"}, ${publishMode}, ${true})
    RETURNING id
  `);
  const pipelineId = (pipelineResult as unknown as { rows: Array<{ id: string }> }).rows[0].id;
  return { pipelineId, planItemId: planItem.id };
}

test("content-pipelines-runner: ai_first publiserer artikkelen direkte når score er over terskel", async () => {
  const marker = nextMarker();
  const { pipelineId, planItemId } = await seedPipelineAndPlanItem(marker, "ai_first");
  installContentGenStubWithArticle(new Set([planItemId]), marker, { seoScore: 90, llmScore: 85 });

  await processContentPipelinesJob();

  const runs = await findRuns("content_pipeline", pipelineId);
  assert.equal(runs.length, 1, "Forventet én run-rad");
  assert.equal(runs[0].status, "completed");
  const details = runs[0].details as Record<string, unknown>;
  const aiFirst = details.aiFirst as Record<string, unknown> | undefined;
  assert.ok(aiFirst, "Run-detaljene skal inkludere aiFirst-beslutning");
  assert.equal(aiFirst!.mode, "ai_first");
  assert.equal(aiFirst!.published, true, "Artikkelen skal være auto-publisert");
  assert.equal(aiFirst!.reason, "auto_published");

  const articleId = details.articleId as string;
  const [art] = await db
    .select({ status: articles.status, reviewStatus: articles.reviewStatus, publishedAt: articles.publishedAt })
    .from(articles)
    .where(eq(articles.id, articleId));
  assert.equal(art.status, "published", "Article.status skal være published");
  assert.equal(art.reviewStatus, "approved", "Article.reviewStatus skal være approved");
  assert.ok(art.publishedAt, "publishedAt skal være satt");

  const [refreshedItem] = await db
    .select()
    .from(contentPlanItems)
    .where(eq(contentPlanItems.id, planItemId));
  assert.equal(refreshedItem.status, "published", "Plan-itemet skal være markert published");
});

test("content-pipelines-runner: human_first publiserer ALDRI uten review, selv med auto_publish=true", async () => {
  const marker = nextMarker();
  const { pipelineId, planItemId } = await seedPipelineAndPlanItem(marker, "human_first");
  // Høye scoringer — skulle vært nok hvis modus var ai_first.
  installContentGenStubWithArticle(new Set([planItemId]), marker, { seoScore: 95, llmScore: 95 });

  await processContentPipelinesJob();

  const runs = await findRuns("content_pipeline", pipelineId);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].status, "completed");
  const details = runs[0].details as Record<string, unknown>;
  const aiFirst = details.aiFirst as Record<string, unknown> | undefined;
  assert.ok(aiFirst, "aiFirst-beslutning skal logges også for human_first");
  assert.equal(aiFirst!.mode, "human_first");
  assert.equal(aiFirst!.attempted, false, "Human-først skal ikke forsøke å publisere");
  assert.equal(aiFirst!.published, false);
  assert.equal(aiFirst!.reason, "human_first_requires_review");

  const articleId = details.articleId as string;
  const [art] = await db
    .select({ status: articles.status, reviewStatus: articles.reviewStatus })
    .from(articles)
    .where(eq(articles.id, articleId));
  assert.equal(art.status, "draft", "Artikkelen skal forbli draft i human-først-modus");
  assert.equal(art.reviewStatus, "pending_review", "Artikkelen skal ligge i review-køen");

  const [refreshedItem] = await db
    .select()
    .from(contentPlanItems)
    .where(eq(contentPlanItems.id, planItemId));
  assert.equal(refreshedItem.status, "generated", "Plan-itemet skal stå på 'generated' inntil review er gjort");
});

test("content-pipelines-runner: ai_first hopper over publisering når scoren er under terskel", async () => {
  const marker = nextMarker();
  const { pipelineId, planItemId } = await seedPipelineAndPlanItem(marker, "ai_first");
  // Under default-terskler (seo>=70, llm>=60).
  installContentGenStubWithArticle(new Set([planItemId]), marker, { seoScore: 40, llmScore: 30 });

  await processContentPipelinesJob();

  const runs = await findRuns("content_pipeline", pipelineId);
  assert.equal(runs.length, 1);
  const details = runs[0].details as Record<string, unknown>;
  const aiFirst = details.aiFirst as Record<string, unknown> | undefined;
  assert.ok(aiFirst);
  assert.equal(aiFirst!.mode, "ai_first");
  assert.equal(aiFirst!.attempted, true);
  assert.equal(aiFirst!.published, false);
  assert.equal(aiFirst!.reason, "below_quality_threshold");

  const articleId = details.articleId as string;
  const [art] = await db
    .select({ status: articles.status, reviewStatus: articles.reviewStatus })
    .from(articles)
    .where(eq(articles.id, articleId));
  assert.equal(art.status, "draft", "Under terskel → forblir draft for menneskelig review");
  assert.equal(art.reviewStatus, "pending_review");
});

// ---------------------------------------------------------------------------
// 3. report-definitions-runner — happy path
// ---------------------------------------------------------------------------
test("report-definitions-runner: kjører rapport og leverer via report-send-stub", async () => {
  installReportSendStub();
  const marker = nextMarker();

  // Seed: aktiv ukentlig rapport som er due (nextRunAt = NULL).
  // dataSource='articles' brukes her for å holde testen uavhengig av
  // ordre-seeding. Egen happy-path for orders ligger i testen under.
  const [def] = await db.insert(reportDefinitions).values({
    name: `Test report ${marker}`,
    dataSource: "articles",
    visualization: "line",
    schedule: "weekly",
    recipients: [`a-${marker}@test.local`, `b-${marker}@test.local`],
    format: "csv",
    isActive: true,
  }).returning();

  const before = new Date();
  await processReportDefinitionsJob();

  const runs = await findRuns("report_definition", def.id);
  assert.equal(runs.length, 1, "Forventet én run-rad");
  assert.equal(runs[0].status, "completed", "Run skal være completed");
  const details = runs[0].details as Record<string, number>;
  assert.equal(details.delivered, 2, "Begge mottakerne skal være levert");

  // Side-effekt: stubben ble kalt én gang per mottaker.
  assert.equal(stubCalls.length, 2, "Report-stubben skal være kalt to ganger");
  for (const c of stubCalls) {
    assert.equal(c.kind, "reportSend");
    assert.equal(c.payload.format, "csv");
  }

  // report_definitions.lastSentAt + nextRunAt skal være oppdatert.
  const [refreshed] = await db.select().from(reportDefinitions).where(eq(reportDefinitions.id, def.id));
  assert.ok(refreshed.lastSentAt && refreshed.lastSentAt >= before, "lastSentAt skal være satt etter levering");
  assert.ok(refreshed.nextRunAt, "nextRunAt skal være planlagt for ukentlig schedule");
  assert.ok(refreshed.nextRunAt! > new Date(), "nextRunAt skal ligge i fremtiden");
});

// ---------------------------------------------------------------------------
// 3b. report-definitions-runner — happy path med dataSource='orders'
// ---------------------------------------------------------------------------
// Task #652 — verifiser at orders-rapporten faktisk fungerer end-to-end.
// Tidligere refererte ORDERS_DATA_SOURCE en kolonne (`totalAmount`) som
// ikke finnes på orders-tabellen, slik at hver kjøring krasjet med
// "Cannot convert undefined or null to object" og endte som
// `failed`-run uten leveranse. Etter Task #652 mapper runneren
// legacy-aliasen `totalAmount` til `orders.orderValue` slik at
// historiske rapport-definisjoner fortsetter å virke. Denne testen
// seeder én ordre i 30-dagers-vinduet, oppretter en aktiv rapport
// med BÅDE alias og default-kolonner, kjører jobben, og verifiserer
// at run-en blir `completed`, at aliasen er med i kolonnelista, og
// at CSV-en inneholder ordren.
test("report-definitions-runner: kjører ordre-rapport (dataSource='orders') og leverer via stub", async () => {
  installReportSendStub();
  const marker = nextMarker();

  // Seed: én fersk ordre slik at 30-dagers-vinduet plukker den opp.
  // Alle NOT NULL-kolonner må ha verdi (firstName, lastName, email,
  // phone). Email-en bærer RUN_ID-markøren slik at cleanup finner den.
  await db.insert(orders).values({
    firstName: "Ola",
    lastName: "Nordmann",
    email: `orders-${marker}@test.local`,
    phone: `+474700${(40000 + counter).toString().slice(0, 5)}`,
    orderValue: 49900,
    wooStatus: "completed",
  });

  // Aktiv rapport med både default-kolonner og en eldgammel "totalAmount"
  // i `filters.columns` — sistnevnte simulerer prod-data fra før Task #652
  // og skal stille filtreres bort uten å krasje runneren.
  const [def] = await db.insert(reportDefinitions).values({
    name: `Test orders report ${marker}`,
    dataSource: "orders",
    visualization: "line",
    schedule: "weekly",
    recipients: [`o-${marker}@test.local`],
    format: "csv",
    filters: { columns: ["id", "firstName", "totalAmount", "wooStatus"] },
    isActive: true,
  }).returning();

  await processReportDefinitionsJob();

  const runs = await findRuns("report_definition", def.id);
  assert.equal(runs.length, 1, "Forventet én run-rad for orders-rapporten");
  assert.equal(
    runs[0].status,
    "completed",
    `Orders-run skal være completed (faktisk: ${runs[0].status}, err: ${runs[0].errorMessage ?? "—"})`,
  );
  const details = runs[0].details as Record<string, unknown>;
  assert.equal(details.delivered, 1, "Mottakeren skal være levert");
  const cols = details.columns as string[];
  assert.ok(
    Array.isArray(cols) && cols.includes("totalAmount"),
    "Legacy-aliasen totalAmount skal være med i kolonnelista (mappet til orderValue)",
  );

  // Verifiser at aliasen faktisk surfacer orderValue. Vi henter ut
  // sample-en via __testApi.generateReportRows mot samme definisjon
  // (samme kode-sti som scheduleren bruker) og sjekker at totalAmount-
  // verdien matcher det vi seedet.
  const { __testApi } = await import("./report-definitions-runner");
  const sample = await __testApi.generateReportRows(
    { dataSource: "orders", filters: def.filters, frontId: def.frontId },
    { limit: 50 },
  );
  const seededRow = sample.rows.find((r) => r.firstName === "Ola" && r.totalAmount === 49900);
  assert.ok(seededRow, "Seedet ordre skal finnes i sample-en med totalAmount=49900");

  // Stub-call ble loggført med format=csv.
  assert.equal(stubCalls.length, 1, "Report-stubben skal være kalt én gang");
  assert.equal(stubCalls[0].kind, "reportSend");
  assert.equal(stubCalls[0].payload.format, "csv");
});

// ---------------------------------------------------------------------------
// 4. automation-flows-runner — happy path
// ---------------------------------------------------------------------------
test("automation-flows-runner: utfører action-noder mot trigger-data og loggfører completed-run", async () => {
  installSmsStub();
  installEmailStub();
  const marker = nextMarker();

  // Seed: én abandoned cart som matcher cart_abandoned-trigger.
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await db.insert(abandonedCarts).values({
    visitorId: `vis_af_${marker}`,
    firstName: "Bob",
    email: `bob-${marker}@test.local`,
    phone: `+474700${(20000 + counter).toString().slice(0, 5)}`,
    recoveryToken: `aftok_${marker}`,
    expiresAt,
  });

  // Bygg flow-graf: trigger → send_email → send_sms.
  const nodes = [
    { id: "n1", type: "trigger", kind: "cart_abandoned" },
    { id: "n2", type: "action", kind: "send_email", config: { to: "{{email}}", subject: `Hei {{firstName}} ${marker}`, body: "<p>Kom tilbake</p>" } },
    { id: "n3", type: "action", kind: "send_sms", config: { to: "{{phone}}", body: `Hei {{firstName}} ${marker}` } },
  ];
  const edges = [{ from: "n1", to: "n2" }, { from: "n2", to: "n3" }];

  const [flow] = await db.insert(automationFlows).values({
    name: `Test af-flow ${marker}`,
    trigger: "cart_abandoned",
    nodes,
    edges,
    isActive: true,
  }).returning();

  await processAutomationFlowsJob();

  const runs = await findRuns("automation_flow", flow.id);
  assert.equal(runs.length, 1, "Forventet én run-rad");
  assert.equal(runs[0].status, "completed", "Run skal være completed");
  const details = runs[0].details as { matched: number; executedCount: number; failures: number; processedEntityIds: string[] };
  assert.ok(details.matched >= 1, "Skulle matche minst én abandoned cart");
  assert.equal(details.failures, 0, "Ingen action skal ha feilet");
  assert.ok(details.executedCount >= 2, "Forventet å ha utført begge action-noder");

  // Side-effekt: e-post + SMS-stub ble truffet.
  const emailCalls = stubCalls.filter((c) => c.kind === "email");
  const smsCalls = stubCalls.filter((c) => c.kind === "sms");
  assert.equal(emailCalls.length, 1, "Email-stub skal være kalt én gang");
  assert.equal(smsCalls.length, 1, "SMS-stub skal være kalt én gang");
  assert.match(String(emailCalls[0].payload.subject), new RegExp(`Hei Bob ${marker}`));

  // Flow.lastRunAt skal være oppdatert.
  const [refreshed] = await db.select().from(automationFlows).where(eq(automationFlows.id, flow.id));
  assert.ok(refreshed.lastRunAt, "lastRunAt skal være satt");
});

// ---------------------------------------------------------------------------
// 4b. Task #680 — automation-flows-runner streak-varsling.
// Verifiserer at admin får én og kun én `automation_failed`-
// notifikasjon når en flow bygger opp N påfølgende failures, og at
// per-tick-varsling er suppressed (idempotens på produkt-nivå).
// ---------------------------------------------------------------------------
test("automation-flows-runner: streak-varsling sendes én gang per N påfølgende failures, ikke per tick", async () => {
  installEmailStub({ fail: true });
  const marker = nextMarker();
  const since = new Date(Date.now() - 1000);

  // Flow med terskel = 2 (default 3, men vi setter 2 for raskere test).
  const nodes = [
    { id: "n1", type: "trigger", kind: "cart_abandoned" },
    { id: "n2", type: "action", kind: "send_email", config: { to: "{{email}}", subject: `Streak ${marker}`, body: "<p>x</p>" } },
  ];
  const edges = [{ from: "n1", to: "n2" }];
  const [flow] = await db.insert(automationFlows).values({
    name: `Streak flow ${marker}`,
    trigger: "cart_abandoned",
    nodes,
    edges,
    isActive: true,
    settings: { failureStreakThreshold: 2 },
  }).returning();

  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  // Seed + kjør per tick — ulike carts slik at idempotens-guarden i
  // runner-en (som ekskluderer allerede-prosesserte entityId-er) ikke
  // hopper over runnet. Hver kjøring skal gi en ny failed-run.
  async function tick(suffix: string): Promise<void> {
    await db.insert(abandonedCarts).values({
      visitorId: `vis_streak_${marker}_${suffix}`,
      firstName: "Dora",
      email: `dora-${marker}-${suffix}@test.local`,
      phone: `+474700${(50000 + counter).toString().slice(0, 5)}`,
      recoveryToken: `streaktok_${marker}_${suffix}`,
      expiresAt,
    });
    await processAutomationFlowsJob();
  }

  // Tick 1 — failure #1, streak=1, under threshold → ingen notifikasjon.
  await tick("a");
  let notifs = (await findFailureNotifications(since)).filter((n) => n.title.includes(marker) || (n.message ?? "").includes(marker));
  assert.equal(notifs.length, 0, "Etter 1 failure skal ingen notifikasjon være sendt");

  // Tick 2 — failure #2, streak=2 = threshold → én notifikasjon.
  await tick("b");
  notifs = (await findFailureNotifications(since)).filter((n) => n.title.includes(`Streak flow ${marker}`));
  assert.equal(notifs.length, 1, "Etter terskel-streak skal én notifikasjon være sendt");
  assert.equal(notifs[0].type, "automation_failed");
  assert.match(notifs[0].title, /har feilet 2 ganger på rad/);
  assert.match(notifs[0].link ?? "", new RegExp(`flowId=${flow.id}`));

  // Tick 3 — failure #3, streak=3 → fortsatt KUN én notifikasjon
  // (idempotens via streakAlerted-flagget på run-rad).
  await tick("c");
  notifs = (await findFailureNotifications(since)).filter((n) => n.title.includes(`Streak flow ${marker}`));
  assert.equal(notifs.length, 1, "Streak-varsling skal være idempotent — ingen ny notifikasjon på tick #3");

  // Verifiser at de finishede run-radene IKKE har per-run-varslet
  // (suppressNotification=true) — dvs. at vi ikke har dobbel-varsling.
  // Vi sjekker via at antallet "Streak flow ${marker}" treff er 1.
  // Hvis per-run-pathen hadde fyrt, ville vi sett N notifikasjoner med
  // tittelen "Automatisering feilet: Streak flow ${marker}" istedenfor.
  const allNotifsForMarker = (await findFailureNotifications(since)).filter((n) =>
    (n.title ?? "").includes(marker) || (n.message ?? "").includes(marker)
  );
  assert.equal(allNotifsForMarker.length, 1, `Forventet totalt 1 notifikasjon for markeren, fant ${allNotifsForMarker.length}`);

  // Sanity: 3 failed-runs er logget.
  const runs = await findRuns("automation_flow", flow.id);
  assert.equal(runs.length, 3);
  for (const r of runs) assert.equal(r.status, "failed");
});

// ---------------------------------------------------------------------------
// 4c. Task #680 — Streak-varselet er idempotent også for VELDIG lange
// streaker (lengre enn read-vinduet). Tilstanden lagres på flow.settings
// (ikke i run-historikken), så guarden består uavhengig av hvor mange
// historiske runs vi rekker å lese.
// ---------------------------------------------------------------------------
test("automation-flows-runner: streak-varsling forblir idempotent for lange streak-er (over read-vindu)", async () => {
  installEmailStub({ fail: true });
  const marker = nextMarker();
  const since = new Date(Date.now() - 1000);

  const nodes = [
    { id: "n1", type: "trigger", kind: "cart_abandoned" },
    { id: "n2", type: "action", kind: "send_email", config: { to: "{{email}}", subject: `Long ${marker}`, body: "<p>x</p>" } },
  ];
  const edges = [{ from: "n1", to: "n2" }];
  const [flow] = await db.insert(automationFlows).values({
    name: `Long-streak flow ${marker}`,
    trigger: "cart_abandoned",
    nodes,
    edges,
    isActive: true,
    settings: { failureStreakThreshold: 2 },
  }).returning();

  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  // 25 påfølgende failure-tikker — godt over read-vinduet
  // (limit = max(threshold*2, 10) = 10) som maybeNotifyFailureStreak
  // bruker. Hvis idempotens-guarden hadde vært bundet av vinduet,
  // ville det nå komme dupliserte varsler. Med flow.settings-flagget
  // skal det fortsatt være eksakt 1.
  for (let i = 0; i < 25; i++) {
    await db.insert(abandonedCarts).values({
      visitorId: `vis_long_${marker}_${i}`,
      firstName: "Eve",
      email: `eve-${marker}-${i}@test.local`,
      phone: `+474700${(60000 + counter + i).toString().slice(0, 5)}`,
      recoveryToken: `longtok_${marker}_${i}`,
      expiresAt,
    });
    await processAutomationFlowsJob();
  }

  const notifs = (await findFailureNotifications(since)).filter((n) => n.title.includes(`Long-streak flow ${marker}`));
  assert.equal(notifs.length, 1, `Forventet eksakt én streak-notifikasjon over en 25-failures-streak; fant ${notifs.length}`);

  // Sanity: flow.settings.activeFailureStreakAlerted skal være true.
  const [refreshed] = await db.select().from(automationFlows).where(eq(automationFlows.id, flow.id));
  const settings = (refreshed.settings ?? {}) as Record<string, unknown>;
  assert.equal(settings.activeFailureStreakAlerted, true, "Streak-flag skal være satt på flow.settings");
});

// ---------------------------------------------------------------------------
// 5. Failure-sti — sms-flows-runner med feilende stub.
// Verifiserer at run-raden får status='failed' + errorMessage,
// og at createAdminNotification('automation_failed') faktisk ble kalt
// (verifisert ved at admin_notifications får én ny rad med riktig type
// og en title som inneholder vår RUN_ID-markør).
// ---------------------------------------------------------------------------
test("failure-sti: sms-flows-runner skriver failed + errorMessage og kaller createAdminNotification('automation_failed')", async () => {
  installSmsStub({ fail: true, errorMessage: `twilio_down_${RUN_ID}` });
  const marker = nextMarker();

  const [flow] = await db.insert(smsFlows).values({
    name: `Failure flow ${marker}`,
    trigger: "cart_abandoned",
    isActive: true,
  }).returning();
  await db.insert(smsFlowSteps).values({
    flowId: flow.id,
    stepOrder: 0,
    delayMinutes: 0,
    message: "Hei {{firstName}} (RUN_ID=" + RUN_ID + ")",
  });
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await db.insert(abandonedCarts).values({
    visitorId: `vis_fail_${marker}`,
    firstName: "Cara",
    phone: `+474700${(30000 + counter).toString().slice(0, 5)}`,
    recoveryToken: `failtok_${marker}`,
    expiresAt,
  });

  const since = new Date(Date.now() - 1000);
  await processSmsFlowsJob();

  const runs = await findRuns("sms_flow", flow.id);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].status, "failed", "Run skal være failed når alle SMS-forsøk feilet");
  assert.ok(runs[0].errorMessage && runs[0].errorMessage.length > 0, "errorMessage skal være satt");

  // admin_notifications skal ha én ny rad — verifiserer at
  // createAdminNotification faktisk ble kalt fra finishRun.
  const notifs = await findFailureNotifications(since);
  const matching = notifs.filter((n) => n.title.includes(marker));
  assert.equal(matching.length, 1, "Det skal finnes én admin_notification med vår marker");
  assert.equal(matching[0].type, "automation_failed");
  assert.equal(matching[0].link, "/admin/marked/sms");
});
