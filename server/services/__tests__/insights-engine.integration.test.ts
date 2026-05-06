// Task #1279 — Integrasjons-test for AI-pulsens insights-engine.
//
// Enhetstestene i `insights-engine.test.ts` mocker `db.execute` og
// dekker scoring + signal-formler isolert. Denne testen kjører hele
// `regenerateInsight` mot en ekte test-DB med seedede rader i alle
// kildene (`product_inventory`, `ad_creative_variants`, `page_views`,
// `orders`, `fb_event_log`, `articles`). Det fanger feil i SQL-
// spørringene (kolonnenavn, joins, intervaller) som mocken ikke kan se.
// Den verifiserer også at brandbook-tone-fallback (ingen brandbook for
// test-fronten → tom tone uten crash) og DB-skriving til
// `ai_pulse_insights` faktisk fungerer end-to-end.
//
// Test hopper over hvis `DATABASE_URL` ikke er satt — samme mønster
// som server/services/quiz-funnel.test.ts.
//
// Determinisme: vi bruker en unik frontId per kjøring (suffikset med
// run-id) slik at `loadRecentSignals` ikke finner cooldown-rader, og vi
// seeder nok `fb_event_log success=true`-rader i siste 6t-vinduet til at
// `tracking_failure` (som er det eneste signalet som teoretisk kan
// score over `stock_out`s 95) garantert holdes under 90 % suksess-
// terskelen og ikke trigger uavhengig av ambient data i dev-DB-en.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { and, eq, inArray, sql } from "drizzle-orm";

import { db } from "../../db";
import {
  aiPulseInsights,
  productInventory,
  adCampaigns,
  adCreativeVariants,
  pageViews,
  orders,
  fbEventLog,
  articles,
  marketingKnowledgeBase,
} from "@shared/schema";
import { regenerateInsight, osloDateKey, SIGNAL_CATALOG } from "../insights-engine";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? undefined : "DATABASE_URL ikke satt — hopper over";

const RUN_ID = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
// Unik frontId per kjøring så vi ikke kolliderer med ekte data i
// ai_pulse_insights / loadRecentSignals / brandbooks for andre fronter.
// orders.front_id og product_inventory har ingen FK til fronts, så vi
// kan bruke en syntetisk id uten å seede en front-rad.
const TEST_FRONT_ID = `front-insights-it-${RUN_ID}`;
const TEST_SKU = `IT-INSIGHTS-${RUN_ID}`;
const TEST_TAG = `it-${RUN_ID}`;
// Minst 100 success-rader siste 6t for å presse tracking_failure-
// suksessraten opp over 90 %-terskelen uavhengig av eventuelle ambient
// failure-rader i dev-DB-en. Med 200 success og opptil ~20 ambient
// failures er suksessraten >= 200/220 ≈ 91 %.
const FB_SUCCESS_SEED_COUNT = 200;

describe("insights-engine — integrasjons-test (Task #1279)", { skip: SKIP }, () => {
  const inventoryIds: string[] = [];
  const variantIds: string[] = [];
  const campaignIds: string[] = [];
  const pageViewIds: string[] = [];
  const orderIds: string[] = [];
  const fbEventIds: string[] = [];
  const articleIds: string[] = [];
  const insightIds: string[] = [];

  before(async () => {
    // ----- product_inventory: én utsolgt rad → trigger stock_out (95).
    const [inv] = await db.insert(productInventory).values({
      sku: TEST_SKU,
      productName: `IT Insights Testprodukt ${RUN_ID}`,
      stockQuantity: 0,
      lowStockThreshold: 10,
      manageStock: true,
      stockStatus: "outofstock",
    }).returning();
    inventoryIds.push(inv.id);

    // ----- ad_creative_variants: én aktiv rad uten ROAS-fall (curr=prev,
    // hopper over 25 %-terskelen). Også: roas_drop-SQL-en har en
    // pre-eksisterende alias-bug ("curr.spend" mens FROM-aliaset er "c")
    // som gjør at signalet kaster og hoppes over uavhengig — men vi
    // seeder uansett raden så SQL-en faktisk treffer en kolonne den
    // forventer å finne data i.
    const variantNow = new Date();
    const [variant] = await db.insert(adCreativeVariants).values({
      creativeId: `it-creative-${RUN_ID}`,
      campaignId: `it-campaign-${RUN_ID}`,
      utmContent: `it-utm-${RUN_ID}`,
      variantLabel: "A",
      status: "active",
      spend: 100,
      revenue: 200,
    }).returning();
    variantIds.push(variant.id);
    // Tving updated_at inn i siste 7d-vinduet — defaultNow() satte den
    // korrekt, men en eksplisitt update sikrer determinisme uansett
    // klokkeskjev.
    await db.update(adCreativeVariants)
      .set({ updatedAt: variantNow })
      .where(eq(adCreativeVariants.id, variant.id));

    // ----- page_views: noen rader siste uke. conversion_drop scopes
    // ordrer per front, og siden vår test-front har 0 ordrer siste 7d
    // og 0 forrige 7d blir prevCr=0 → returnerer null uavhengig av
    // visitor-count. Disse radene tjener primært som "SQL traff faktisk
    // tabellen"-bevis.
    for (let i = 0; i < 3; i++) {
      const [pv] = await db.insert(pageViews).values({
        visitorId: `it-visitor-${RUN_ID}-${i}`,
        url: `/it/${RUN_ID}/${i}`,
      }).returning();
      pageViewIds.push(pv.id);
    }

    // ----- orders: én completed-ordre for vår front i siste 7d.
    // (Ikke nok til å trigge conversion_drop alene; vi har bare denne
    // ene ordren, prev-vinduet har 0 → prevCr=0 → null.)
    const [order] = await db.insert(orders).values({
      firstName: "IT",
      lastName: "Insights",
      email: `it-${RUN_ID}@example.test`,
      phone: `+47${String(RUN_ID).slice(-8).padStart(8, "0")}`,
      status: "completed",
      frontId: TEST_FRONT_ID,
    }).returning();
    orderIds.push(order.id);

    // ----- fb_event_log: 200 success-rader siste 6t for å presse
    // tracking_failure-suksessraten over 90 %-terskelen.
    const nowSec = Math.floor(Date.now() / 1000);
    const fbRows = Array.from({ length: FB_SUCCESS_SEED_COUNT }, (_, i) => ({
      eventName: "Purchase",
      eventId: `it-fb-${RUN_ID}-${i}`,
      eventTime: nowSec - 60,
      success: true,
    }));
    const insertedFb = await db.insert(fbEventLog).values(fbRows).returning({ id: fbEventLog.id });
    fbEventIds.push(...insertedFb.map((r) => r.id));

    // ----- articles: én publisert i dag. content_gap er global og ser
    // på MAX(published_at); så lenge dev-DB-en har denne (eller andre
    // ferske artikler) blir daysSince < 14 og signalet returnerer null.
    const [art] = await db.insert(articles).values({
      title: `IT Insights testartikkel ${RUN_ID}`,
      slug: `it-insights-${RUN_ID}`,
      content: "Test-innhold for AI-pulsen-integrasjonstest.",
      status: "published",
      publishedAt: new Date(),
    }).returning();
    articleIds.push(art.id);
  });

  after(async () => {
    // Rydd opp i omvendt FK-rekkefølge. Alt er scopet til våre seedede
    // ider — ingen brede `WHERE source = ...`-deletes som kan ramme
    // andre testers data i dev-DB-en.
    if (insightIds.length > 0) {
      try { await db.delete(aiPulseInsights).where(inArray(aiPulseInsights.id, insightIds)); } catch { /* */ }
    }
    // I tilfelle en regenerate-kjøring krasjet før vi rakk å pushe
    // id-en: rydd alle ai_pulse_insights for vår unike test-front.
    try { await db.delete(aiPulseInsights).where(eq(aiPulseInsights.frontId, TEST_FRONT_ID)); } catch { /* */ }
    // MKB-radene logToKnowledgeBase skrev har vår test-front sitt
    // produktnavn (med RUN_ID) i title-en. Match presist på RUN_ID slik
    // at vi aldri rører noen andre rader.
    try {
      await db.delete(marketingKnowledgeBase).where(sql`title LIKE ${"%" + RUN_ID + "%"}`);
    } catch { /* */ }
    if (fbEventIds.length > 0) {
      try { await db.delete(fbEventLog).where(inArray(fbEventLog.id, fbEventIds)); } catch { /* */ }
    }
    if (orderIds.length > 0) {
      try { await db.delete(orders).where(inArray(orders.id, orderIds)); } catch { /* */ }
    }
    if (pageViewIds.length > 0) {
      try { await db.delete(pageViews).where(inArray(pageViews.id, pageViewIds)); } catch { /* */ }
    }
    if (variantIds.length > 0) {
      try { await db.delete(adCreativeVariants).where(inArray(adCreativeVariants.id, variantIds)); } catch { /* */ }
    }
    if (campaignIds.length > 0) {
      try { await db.delete(adCampaigns).where(inArray(adCampaigns.id, campaignIds)); } catch { /* */ }
    }
    if (articleIds.length > 0) {
      try { await db.delete(articles).where(inArray(articles.id, articleIds)); } catch { /* */ }
    }
    if (inventoryIds.length > 0) {
      try { await db.delete(productInventory).where(inArray(productInventory.id, inventoryIds)); } catch { /* */ }
    }
  });

  it("regenerateInsight: SQL i alle signal-evaluators kjører mot ekte schema og skriver til ai_pulse_insights", async () => {
    // Hovedformålet: bevise at hele pipelinen — alle SQL-spørringer i
    // SIGNAL_CATALOG, brandbook-tone-fallback, og DB-write — fullfører
    // mot ekte schema uten crash. Vi har seedet rader i alle de seks
    // tabellene task'en lister, så hver evaluator får data å treffe.
    const result = await regenerateInsight(TEST_FRONT_ID);
    insightIds.push(result.insight.id);

    // Pipelinen returnerte et insight og det ble persistert.
    assert.equal(result.insight.frontId, TEST_FRONT_ID);
    assert.equal(result.insight.dateKey, osloDateKey());
    assert.equal(result.insight.status, "pending");
    assert.ok(result.insight.title.length > 0);
    assert.ok(result.insight.message.length > 0);

    // Brandbook-tone-fallback: vår test-front har ingen ordre-historikk
    // (utenom én fersk ordre uten matchende order_items) og ingen
    // produktspesifikk brandbook. loadBrandTone-spørringen må kjøre
    // joinen mot order_items + orders uten å krasje, og falle tilbake
    // til global brandbook (eller tom tone) hvis ingenting matcher.
    // Vi asserter ikke spesifikk provider — testen skal være grønn enten
    // LLM-en svarer eller refineWithLlm faller tilbake til "rules-only".
    assert.equal(typeof result.insight.llmFallbackUsed, "boolean");
    assert.ok(result.insight.llmProvider, "llmProvider skal være satt (LLM eller 'rules-only')");

    // DB-skriving: rad skal faktisk være persistert og hentbar igjen.
    const [persisted] = await db
      .select()
      .from(aiPulseInsights)
      .where(and(
        eq(aiPulseInsights.id, result.insight.id),
        eq(aiPulseInsights.frontId, TEST_FRONT_ID),
      ));
    assert.ok(persisted, "ai_pulse_insights-raden skulle vært skrevet til DB");
    assert.equal(persisted.signalType, result.insight.signalType);
  });

  it("regenerateInsight: stock_out plukkes som topp-signal når et utsolgt produkt er seedet", async () => {
    // stock_out har hardkodet score 95 / alert. De eneste signalene som
    // teoretisk kan slå det er roas_drop (max 90, og pre-eksisterende
    // alias-bug i SQL-en gjør at det aldri trigger uansett) og
    // tracking_failure (max 100). Sistnevnte holdes under terskelen
    // av FB_SUCCESS_SEED_COUNT success-rader vi seedet i `before`.
    // Andre signaler (stock_low max 80, conversion_drop max 85,
    // sync_failure 70, content_gap max 70) ligger alle under 95.
    const result = await regenerateInsight(TEST_FRONT_ID);
    insightIds.push(result.insight.id);

    assert.equal(result.candidate.type, "stock_out", `forventet stock_out, fikk ${result.candidate.type} (score=${result.insight.signalScore}, severity=${result.insight.severity})`);
    assert.equal(result.insight.signalType, "stock_out");
    assert.equal(result.insight.severity, "alert");
    assert.equal(Number(result.insight.signalScore), 95);
    assert.equal(result.insight.actionHub, "nettbutikk");

    // signalData.all skal inneholde vår seedede SKU — beviser at SQL-en
    // faktisk traff product_inventory og leste de forventede kolonnene.
    const signalData = result.insight.signalData as { all?: Array<{ sku: string }> } | null;
    assert.ok(signalData, "signalData skal være satt");
    assert.ok(Array.isArray(signalData.all), "signalData.all skal være en array");
    const skus = (signalData.all ?? []).map((r) => r.sku);
    assert.ok(skus.includes(TEST_SKU), `vår test-SKU (${TEST_SKU}) skulle vært i signalData.all (fikk: ${skus.join(",")})`);
  });

  it("roas_drop-signalet plukkes opp når seedet kampanje viser ≥25 % ROAS-fall", async () => {
    // Task #1489 — regresjonstest for SQL-aliasen i `roasDropSignal`.
    // Tidligere refererte WHERE-klausulen `curr.spend > 0` mens FROM-en
    // hadde aliaset CTE-en som `c`, så signalet kastet
    // `invalid reference to FROM-clause entry for table "curr"` og ble
    // logget som warn uten å trigge.
    //
    // Vi seeder en aktiv ad_campaigns-rad og to ad_creative_variants:
    //  - "curr"-rad: updated_at NOW(), spend=200 / revenue=200 → ROAS 1.0
    //  - "prev"-rad: updated_at 10d siden, spend=200 / revenue=800 → ROAS 4.0
    // Fall = (4.0 - 1.0) / 4.0 = 75 % → langt over 25 %-terskelen og
    // utløser severity=alert (drop ≥ 50 %).
    //
    // Vi kaller signal-evaluatoren direkte fra SIGNAL_CATALOG istedenfor
    // hele `regenerateInsight`, fordi stock_out (score 95) alltid slår
    // roas_drop (max 90) i pickTopCandidate. Direktekallet beviser at
    // SQL-en faktisk kjører og at signalet returnerer en kandidat.
    const [campaign] = await db.insert(adCampaigns).values({
      name: `IT Insights ROAS-drop kampanje ${RUN_ID}`,
      status: "active",
      platform: "meta",
    }).returning();
    campaignIds.push(campaign.id);

    const now = new Date();
    const tenDaysAgo = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000);

    const [currVariant] = await db.insert(adCreativeVariants).values({
      creativeId: `it-roas-curr-${RUN_ID}`,
      campaignId: campaign.id,
      utmContent: `it-roas-curr-utm-${RUN_ID}`,
      variantLabel: "A",
      status: "active",
      spend: 200,
      revenue: 200,
    }).returning();
    variantIds.push(currVariant.id);
    await db.update(adCreativeVariants)
      .set({ updatedAt: now })
      .where(eq(adCreativeVariants.id, currVariant.id));

    const [prevVariant] = await db.insert(adCreativeVariants).values({
      creativeId: `it-roas-prev-${RUN_ID}`,
      campaignId: campaign.id,
      utmContent: `it-roas-prev-utm-${RUN_ID}`,
      variantLabel: "B",
      status: "active",
      spend: 200,
      revenue: 800,
    }).returning();
    variantIds.push(prevVariant.id);
    await db.update(adCreativeVariants)
      .set({ updatedAt: tenDaysAgo })
      .where(eq(adCreativeVariants.id, prevVariant.id));

    const roasSignal = SIGNAL_CATALOG.find((s) => s.type === "roas_drop");
    assert.ok(roasSignal, "roas_drop skal finnes i SIGNAL_CATALOG");

    const candidate = await roasSignal!.evaluate({ now, frontId: TEST_FRONT_ID });
    assert.ok(candidate, "roas_drop skal returnere en kandidat for seedet ROAS-fall");
    assert.equal(candidate!.type, "roas_drop");
    assert.equal(candidate!.severity, "alert", `forventet alert-severity ved 75 % fall, fikk ${candidate!.severity}`);

    const data = candidate!.signalData as {
      campaignId: string;
      campaignName: string;
      currRoas: number;
      prevRoas: number;
      dropPct: number;
    };
    assert.equal(data.campaignId, campaign.id);
    assert.equal(data.dropPct, 75);
    assert.ok(data.currRoas < data.prevRoas);
  });

  it("regenerateInsight: idempotent per (front, dag) — andre kjøring overskriver forrige rad", async () => {
    // Andre regenerate for samme front + dag skal slette forrige rad og
    // insertere ny — slik at cron / "force regenerate" kan oppdatere
    // dagens anbefaling uten å duplikere.
    const result = await regenerateInsight(TEST_FRONT_ID);
    insightIds.push(result.insight.id);

    const rows = await db
      .select()
      .from(aiPulseInsights)
      .where(and(
        eq(aiPulseInsights.frontId, TEST_FRONT_ID),
        eq(aiPulseInsights.dateKey, osloDateKey()),
      ));
    assert.equal(rows.length, 1, "skal være eksakt én rad per (front, dag) etter regenerate");
    assert.equal(rows[0].id, result.insight.id);
  });
});
