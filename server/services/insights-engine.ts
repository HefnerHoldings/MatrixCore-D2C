// Task #612 — AI-pulsen / Insights-motor (Bolk 6).
//
// Tjenesten skanner et katalog av drift- og markeds-signaler, scorer
// kandidatene, og bygger én daglig anbefaling som vises i
// PulseToppen-blokk 1C. Hver anbefaling lagres i `ai_pulse_insights`
// (én rad per (front, dag)) slik at LLM ikke kjøres per request og slik
// at vi kan logge vist/avvist/handlet for læring.
//
// Kontrakt (forventet av routes/ai-pulse.ts og PulseToppen):
//   - getOrCreateTodaysInsight(frontId, opts) — den eneste public-pathen
//     UI bør kalle. Idempotent per (frontId, dagsnøkkel).
//   - regenerateInsight(frontId, opts) — bygger på nytt selv om vi har
//     en. Brukt av cron / "force" i admin.
//   - SIGNAL_CATALOG — eksportert for tests og adminsynlighet.
//
// Out of scope (jf. task-612):
//   - Multi-step Insights-saker (kun ett-trinns anbefaling i v1).
//   - Personalisering per admin-bruker.
//   - Autonom utførelse.
import { db } from "../db";
import { sql } from "drizzle-orm";
import { eq, and, desc } from "drizzle-orm";
import {
  aiPulseInsights,
  type AiPulseInsight,
  type AiPulseSeverity,
  type AiPulseSignalType,
  marketingKnowledgeBase,
  brandbooks,
  brandRules,
} from "@shared/schema";
import { callAI } from "../ai-provider";
import { logger } from "../logger";
import {
  DEFAULT_INSIGHT_THRESHOLDS,
  getInsightThresholds,
  type InsightThresholds,
} from "./insights-thresholds";

const TZ = "Europe/Oslo";
// Min-score for å regnes som en "ekte" anbefaling. Under denne
// terskelen returnerer motoren en "ingen-signal"-melding slik at UI
// kan vise en rolig "alt ser greit ut"-stripe i stedet for å hause
// opp et ikke-problem. Default-verdien (30) er beholdt som
// `DEFAULT_INSIGHT_THRESHOLDS.minActionableScore` — task #1280 lar
// fronter overstyre denne sammen med øvrige terskler.
const MIN_ACTIONABLE_SCORE = DEFAULT_INSIGHT_THRESHOLDS.minActionableScore;

// ---------- Types ---------------------------------------------------------

export interface SignalCandidate {
  type: AiPulseSignalType;
  score: number; // 0–100. 100 = mest kritisk.
  severity: AiPulseSeverity;
  title: string; // Kort, regelmotor-fallback-formulering.
  message: string; // Lengre, regelmotor-fallback-formulering.
  actionLabel: string | null;
  actionTab: string | null;
  actionHub: string | null;
  // null = ingen ekstra payload til CTA. Eksplisitt nullable for å
  // unngå type-kasting i evaluators.
  actionPayload?: Record<string, unknown> | null;
  // Rådata som sendes til LLM for naturlig formulering.
  signalData: Record<string, unknown>;
}

interface SignalContext {
  now: Date;
  // frontId scopes signalene der datakilden faktisk støtter det
  // (per i dag: orders.front_id). Globale tabeller — product_inventory,
  // ad_campaigns, ad_creative_variants, page_views, fb_event_log,
  // woo_sync_log, articles — har ingen front_id-kolonne i nåværende
  // skjema og blir derfor evaluert globalt. Hver evaluator dokumenterer
  // dette eksplisitt; å innføre per-front-scoping på disse krever en
  // datamodell-utvidelse som ligger utenfor task #612.
  frontId: string | null;
  // Task #1280 — Justerbare terskler per front. Defaults brukes når
  // ingen overstyring er satt. Optional for bakoverkompatibilitet med
  // tester som ikke bryr seg om terskel-justering.
  thresholds?: InsightThresholds;
}

function thresholdsOf(ctx: SignalContext): InsightThresholds {
  return ctx.thresholds ?? DEFAULT_INSIGHT_THRESHOLDS;
}

interface SignalDefinition {
  type: AiPulseSignalType;
  // Returnerer kandidat eller null hvis signalet ikke trigger.
  evaluate(ctx: SignalContext): Promise<SignalCandidate | null>;
}

// ---------- Date key (Oslo) ----------------------------------------------

/**
 * Returner YYYY-MM-DD i Europe/Oslo. Brukes som primær-dedup-nøkkel
 * for daglig insight (cron som kjører ved midnatt UTC skal ikke produsere
 * to anbefalinger samme norske dag).
 */
export function osloDateKey(date: Date = new Date()): string {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return fmt.format(date); // en-CA → 2026-05-01
}

// ---------- Signal: kritisk lavt lager (out of stock) --------------------

const stockOutSignal: SignalDefinition = {
  type: "stock_out",
  async evaluate(_ctx: SignalContext): Promise<SignalCandidate | null> {
    const rows = (await db.execute(sql`
      SELECT product_name, sku, low_stock_threshold
      FROM product_inventory
      WHERE manage_stock = true
        AND stock_quantity <= 0
      ORDER BY product_name
      LIMIT 5
    `)).rows as Array<{ product_name: string; sku: string; low_stock_threshold: number | null }>;
    if (rows.length === 0) return null;
    const first = rows[0];
    const more = rows.length > 1 ? ` (+${rows.length - 1} til)` : "";
    return {
      type: "stock_out",
      score: 95,
      severity: "alert",
      title: `Tomt for lager: ${first.product_name}${more}`,
      message: `${first.product_name} (SKU ${first.sku}) er utsolgt. Bestill på nytt i dag for å unngå tap av salg.`,
      actionLabel: "Åpne lager",
      actionTab: "lager",
      actionHub: "nettbutikk",
      actionPayload: { sku: first.sku, productName: first.product_name },
      signalData: {
        outOfStockCount: rows.length,
        first,
        all: rows,
      },
    };
  },
};

// ---------- Signal: lavt lager (under terskel) ---------------------------

const stockLowSignal: SignalDefinition = {
  type: "stock_low",
  async evaluate(_ctx: SignalContext): Promise<SignalCandidate | null> {
    const rows = (await db.execute(sql`
      SELECT product_name, sku, stock_quantity, low_stock_threshold
      FROM product_inventory
      WHERE manage_stock = true
        AND stock_quantity > 0
        AND stock_quantity <= low_stock_threshold
      ORDER BY (stock_quantity::float / NULLIF(low_stock_threshold, 0)) ASC
      LIMIT 5
    `)).rows as Array<{
      product_name: string;
      sku: string;
      stock_quantity: number;
      low_stock_threshold: number;
    }>;
    if (rows.length === 0) return null;
    const first = rows[0];
    const more = rows.length > 1 ? ` (+${rows.length - 1} andre under terskel)` : "";
    // Score: jo lavere ratio, jo høyere score. Maks 80 for "low" (out_of_stock = 95).
    const ratio = first.stock_quantity / Math.max(first.low_stock_threshold, 1);
    const score = Math.round(80 - Math.min(ratio, 1) * 30); // 50–80
    return {
      type: "stock_low",
      score,
      severity: "warn",
      title: `Lager på ${first.product_name} er kritisk lavt${more}`,
      message: `${first.product_name} (SKU ${first.sku}) har ${first.stock_quantity} igjen — terskel ${first.low_stock_threshold}. Bestill i dag for å unngå brudd.`,
      actionLabel: "Åpne lager",
      actionTab: "lager",
      actionHub: "nettbutikk",
      actionPayload: { sku: first.sku, productName: first.product_name },
      signalData: { count: rows.length, first, all: rows },
    };
  },
};

// ---------- Signal: ROAS-fall i kampanjer --------------------------------

const roasDropSignal: SignalDefinition = {
  type: "roas_drop",
  async evaluate(ctx: SignalContext): Promise<SignalCandidate | null> {
    const thresholds = thresholdsOf(ctx);
    // Sammenligner siste 7d ROAS mot forrige 7d på aktive kampanjer.
    // Bruker ad_creative_variants som datakilde — det er der spend/revenue
    // faktisk lever (jf. server/services/ads-service.ts).
    const rows = (await db.execute(sql`
      WITH curr AS (
        SELECT campaign_id,
          SUM(spend)::numeric AS spend,
          SUM(revenue)::numeric AS revenue
        FROM ad_creative_variants
        WHERE updated_at >= NOW() - INTERVAL '7 days'
          AND status = 'active'
        GROUP BY campaign_id
      ),
      prev AS (
        SELECT campaign_id,
          SUM(spend)::numeric AS spend,
          SUM(revenue)::numeric AS revenue
        FROM ad_creative_variants
        WHERE updated_at >= NOW() - INTERVAL '14 days'
          AND updated_at < NOW() - INTERVAL '7 days'
        GROUP BY campaign_id
      )
      SELECT c.campaign_id,
        ac.name AS campaign_name,
        ac.platform AS platform,
        curr.spend AS curr_spend, curr.revenue AS curr_revenue,
        prev.spend AS prev_spend, prev.revenue AS prev_revenue
      FROM curr c
      JOIN ad_campaigns ac ON ac.id = c.campaign_id
      LEFT JOIN prev ON prev.campaign_id = c.campaign_id
      WHERE curr.spend > 0
        AND prev.spend > 0
        AND ac.status = 'active'
    `)).rows as Array<{
      campaign_id: string;
      campaign_name: string;
      platform: string | null;
      curr_spend: string;
      curr_revenue: string;
      prev_spend: string;
      prev_revenue: string;
    }>;
    if (rows.length === 0) return null;
    let worst: {
      campaignId: string;
      campaignName: string;
      platform: string | null;
      currRoas: number;
      prevRoas: number;
      drop: number;
    } | null = null;
    for (const r of rows) {
      const cs = Number(r.curr_spend) || 0;
      const ps = Number(r.prev_spend) || 0;
      if (cs <= 0 || ps <= 0) continue;
      const cr = Number(r.curr_revenue) || 0;
      const pr = Number(r.prev_revenue) || 0;
      const currRoas = cr / cs;
      const prevRoas = pr / ps;
      if (prevRoas <= 0) continue;
      const drop = (prevRoas - currRoas) / prevRoas; // 0..1
      if (drop < thresholds.roasDropMinRatio) continue; // krever ≥X % fall for å trigge
      if (!worst || drop > worst.drop) {
        worst = {
          campaignId: r.campaign_id,
          campaignName: r.campaign_name,
          platform: r.platform,
          currRoas,
          prevRoas,
          drop,
        };
      }
    }
    if (!worst) return null;
    // Score 50–90 basert på fall-størrelse.
    const score = Math.min(90, Math.round(50 + worst.drop * 80));
    const severity: AiPulseSeverity = worst.drop >= 0.5 ? "alert" : "warn";
    const platformName = worst.platform ? worst.platform.charAt(0).toUpperCase() + worst.platform.slice(1) : "Kampanjen";
    return {
      type: "roas_drop",
      score,
      severity,
      title: `ROAS faller på ${platformName}-kampanje "${worst.campaignName}"`,
      message: `ROAS har falt fra ${worst.prevRoas.toFixed(2)} til ${worst.currRoas.toFixed(2)} (-${Math.round(worst.drop * 100)} %) siste uke. Pause kampanjen eller juster bud før mer budsjett brennes.`,
      actionLabel: "Åpne Kampanje-Hub",
      actionTab: "kamp",
      actionHub: "marked",
      actionPayload: { campaignId: worst.campaignId, campaignName: worst.campaignName },
      signalData: {
        campaignId: worst.campaignId,
        campaignName: worst.campaignName,
        platform: worst.platform,
        currRoas: Number(worst.currRoas.toFixed(3)),
        prevRoas: Number(worst.prevRoas.toFixed(3)),
        dropPct: Math.round(worst.drop * 100),
      },
    };
  },
};

// ---------- Signal: konverteringsrate-fall -------------------------------

const conversionDropSignal: SignalDefinition = {
  type: "conversion_drop",
  async evaluate(ctx: SignalContext): Promise<SignalCandidate | null> {
    // 7d vs forrige 7d. Krever rimelig trafikk for å unngå støy.
    // Orders-siden av rate-en scopes per front via orders.front_id.
    // Page_views har ingen front_id i nåværende skjema og er derfor
    // global — det betyr at konverterings-tallet må tolkes som
    // "front-spesifikke ordrer mot global trafikk" når en frontId er
    // satt. Dette er bedre enn helt globalt fordi dropp i ordrer for
    // den aktive fronten uansett er det viktigste signalet.
    const thresholds = thresholdsOf(ctx);
    const frontFilter = ctx.frontId ? sql`AND front_id = ${ctx.frontId}` : sql``;
    const [row] = (await db.execute(sql`
      WITH curr AS (
        SELECT
          (SELECT COUNT(DISTINCT visitor_id)::int FROM page_views WHERE created_at >= NOW() - INTERVAL '7 days') AS visitors,
          (SELECT COUNT(*)::int FROM orders WHERE created_at >= NOW() - INTERVAL '7 days' AND status = 'completed' ${frontFilter}) AS orders
      ),
      prev AS (
        SELECT
          (SELECT COUNT(DISTINCT visitor_id)::int FROM page_views WHERE created_at >= NOW() - INTERVAL '14 days' AND created_at < NOW() - INTERVAL '7 days') AS visitors,
          (SELECT COUNT(*)::int FROM orders WHERE created_at >= NOW() - INTERVAL '14 days' AND created_at < NOW() - INTERVAL '7 days' AND status = 'completed' ${frontFilter}) AS orders
      )
      SELECT curr.visitors AS curr_visitors, curr.orders AS curr_orders,
             prev.visitors AS prev_visitors, prev.orders AS prev_orders
      FROM curr, prev
    `)).rows as Array<{
      curr_visitors: number;
      curr_orders: number;
      prev_visitors: number;
      prev_orders: number;
    }>;
    if (!row) return null;
    const cv = Number(row.curr_visitors) || 0;
    const pv = Number(row.prev_visitors) || 0;
    const co = Number(row.curr_orders) || 0;
    const po = Number(row.prev_orders) || 0;
    // Krever minst N besøk per uke for at signalet skal være meningsfylt.
    if (cv < thresholds.conversionMinVisitorsPerWeek || pv < thresholds.conversionMinVisitorsPerWeek) return null;
    const currCr = co / cv;
    const prevCr = po / pv;
    if (prevCr <= 0) return null;
    const drop = (prevCr - currCr) / prevCr;
    if (drop < thresholds.conversionDropMinRatio) return null; // ≥X % fall
    const score = Math.min(85, Math.round(45 + drop * 80));
    const severity: AiPulseSeverity = drop >= 0.4 ? "alert" : "warn";
    return {
      type: "conversion_drop",
      score,
      severity,
      title: `Konverteringsraten faller med ${Math.round(drop * 100)} %`,
      message: `Siste uke: ${(currCr * 100).toFixed(2)} % konvertering (${co}/${cv}). Forrige uke: ${(prevCr * 100).toFixed(2)} % (${po}/${pv}). Sjekk landingssider, sporing og betalingsflyt.`,
      actionLabel: "Åpne Analyse",
      actionTab: "analyse",
      actionHub: "matrixcore",
      actionPayload: { currCr, prevCr },
      signalData: {
        currConversionRate: Number((currCr * 100).toFixed(3)),
        prevConversionRate: Number((prevCr * 100).toFixed(3)),
        dropPct: Math.round(drop * 100),
        currOrders: co,
        currVisitors: cv,
        prevOrders: po,
        prevVisitors: pv,
      },
    };
  },
};

// ---------- Signal: sporings-feil (FB CAPI) ------------------------------

const trackingFailureSignal: SignalDefinition = {
  type: "tracking_failure",
  async evaluate(ctx: SignalContext): Promise<SignalCandidate | null> {
    const thresholds = thresholdsOf(ctx);
    const [row] = (await db.execute(sql`
      SELECT COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE success = true)::int AS succeeded
      FROM fb_event_log
      WHERE created_at >= NOW() - INTERVAL '6 hours'
    `)).rows as Array<{ total: number; succeeded: number }>;
    if (!row) return null;
    const total = Number(row.total) || 0;
    const succeeded = Number(row.succeeded) || 0;
    if (total < thresholds.trackingFailureMinEvents) return null; // for lite data
    const successRate = succeeded / total;
    if (successRate >= thresholds.trackingFailureSuccessRate) return null; // alt under terskel trigger
    const score = Math.round(40 + (1 - successRate) * 60); // 40–100
    const severity: AiPulseSeverity = successRate < 0.7 ? "alert" : "warn";
    return {
      type: "tracking_failure",
      score,
      severity,
      title: `Sporing feiler: ${Math.round(successRate * 100)} % suksess siste 6t`,
      message: `Bare ${succeeded} av ${total} Facebook Conversions API-events kom gjennom siste 6 timer. Sjekk Pixel/CAPI-konfigurasjonen før kampanjedataene blir upålitelige.`,
      actionLabel: "Åpne Drift",
      actionTab: "drift",
      actionHub: "matrixcore",
      actionPayload: { successRate, total, succeeded },
      signalData: {
        successRatePct: Math.round(successRate * 1000) / 10,
        total,
        succeeded,
        windowHours: 6,
      },
    };
  },
};

// ---------- Signal: WooCommerce-synk feilet ------------------------------

const syncFailureSignal: SignalDefinition = {
  type: "sync_failure",
  async evaluate(_ctx: SignalContext): Promise<SignalCandidate | null> {
    const [row] = (await db.execute(sql`
      SELECT status, sync_type, errors, started_at, completed_at
      FROM woo_sync_log
      ORDER BY started_at DESC
      LIMIT 1
    `)).rows as Array<{
      status: string;
      sync_type: string;
      errors: string | null;
      started_at: string;
      completed_at: string | null;
    }>;
    if (!row) return null;
    const failed = String(row.status).toLowerCase();
    if (failed === "success" || failed === "completed" || failed === "ok") return null;
    return {
      type: "sync_failure",
      score: 70,
      severity: "warn",
      title: `WooCommerce-synk feilet (${row.sync_type})`,
      message: `Siste synk-kjøring (${row.sync_type}) endte med status "${row.status}". Verifiser tilkoblingen og kjør synk på nytt for å unngå avvik mellom WooCommerce og admin.`,
      actionLabel: "Åpne Drift",
      actionTab: "drift",
      actionHub: "matrixcore",
      actionPayload: { syncType: row.sync_type, status: row.status },
      signalData: {
        status: row.status,
        syncType: row.sync_type,
        startedAt: row.started_at,
        completedAt: row.completed_at,
        errorsHead: row.errors ? String(row.errors).slice(0, 200) : null,
      },
    };
  },
};

// ---------- Signal: content-gap (lenge siden publisert) -------------------

const contentGapSignal: SignalDefinition = {
  type: "content_gap",
  async evaluate(ctx: SignalContext): Promise<SignalCandidate | null> {
    const thresholds = thresholdsOf(ctx);
    const [row] = (await db.execute(sql`
      SELECT MAX(published_at) AS last_published
      FROM articles
      WHERE status = 'published'
    `)).rows as Array<{ last_published: string | null }>;
    const last = row?.last_published ? new Date(row.last_published) : null;
    if (!last) {
      return {
        type: "content_gap",
        score: 55,
        severity: "info",
        title: "Ingen publiserte artikler ennå",
        message: "SEO-motoren trenger publisert innhold for å bygge autoritet. Start med én pillar-artikkel denne uken.",
        actionLabel: "Åpne Artikler",
        actionTab: "artikler",
        actionHub: "innhold",
        actionPayload: null,
        signalData: { lastPublished: null },
      };
    }
    const daysSince = Math.floor((Date.now() - last.getTime()) / 86400000);
    if (daysSince < thresholds.contentGapDaysSinceLastPublish) return null;
    const score = Math.min(70, 30 + daysSince); // 30+ etter 0d, kapper 70
    return {
      type: "content_gap",
      score,
      severity: daysSince > 30 ? "warn" : "info",
      title: `${daysSince} dager siden siste publisering`,
      message: `Siste artikkel ble publisert ${daysSince} dager siden. Et jevnt publiseringsritme bygger SEO-autoritet — planlegg neste artikkel i Innholdsplan.`,
      actionLabel: "Åpne Innholdsplan",
      actionTab: "plan",
      actionHub: "innhold",
      actionPayload: { daysSince },
      signalData: { daysSince, lastPublished: last.toISOString() },
    };
  },
};

// ---------- Katalog -------------------------------------------------------

export const SIGNAL_CATALOG: ReadonlyArray<SignalDefinition> = [
  stockOutSignal,
  stockLowSignal,
  roasDropSignal,
  conversionDropSignal,
  trackingFailureSignal,
  syncFailureSignal,
  contentGapSignal,
];

// ---------- Scoring ------------------------------------------------------

/**
 * Pure helper: velger toppen blant kandidater. Eksportert for tests.
 *  - Filtrerer bort kandidater under MIN_ACTIONABLE_SCORE.
 *  - Demper signal-typer som nylig ble vist/avvist (cooldown) — slik
 *    at vi ikke maser om samme tema dag etter dag. Et signal som har
 *    blitt skipped/shown de siste `cooldownDays` dagene får 50 %
 *    score-straff. "acted" gir 100 % straff (anta at brukeren har
 *    gjort noe med det). Hvis det nye signalet har eskalert i
 *    severity (f.eks. warn → alert), oppheves straffen.
 *  - Sorterer på (effektiv) score desc, severity desc.
 *  - Returnerer null hvis ingen igjen.
 */
export function pickTopCandidate(
  candidates: ReadonlyArray<SignalCandidate>,
  recent: ReadonlyArray<{ signalType: string; severity: string; status: string }> = [],
  minActionableScore: number = MIN_ACTIONABLE_SCORE,
): SignalCandidate | null {
  const severityRank: Record<AiPulseSeverity, number> = { alert: 3, warn: 2, info: 1 };
  const recentByType = new Map<string, { severity: string; status: string }>();
  for (const r of recent) {
    // Behold den mest alvorlige nylige forekomsten per signal-type.
    const prev = recentByType.get(r.signalType);
    if (!prev || severityRank[r.severity as AiPulseSeverity] > severityRank[prev.severity as AiPulseSeverity]) {
      recentByType.set(r.signalType, { severity: r.severity, status: r.status });
    }
  }
  const adjusted = candidates
    .filter((c) => c.score >= minActionableScore)
    .map((c) => {
      const r = recentByType.get(c.type);
      if (!r) return { c, eff: c.score };
      const escalated = severityRank[c.severity] > severityRank[r.severity as AiPulseSeverity];
      if (escalated) return { c, eff: c.score };
      const factor = r.status === "acted" ? 0 : 0.5;
      return { c, eff: c.score * factor };
    })
    .filter((x) => x.eff >= minActionableScore);
  if (adjusted.length === 0) return null;
  const sorted = adjusted.sort((a, b) => {
    if (b.eff !== a.eff) return b.eff - a.eff;
    return severityRank[b.c.severity] - severityRank[a.c.severity];
  });
  return sorted[0].c;
}

/**
 * Henter signal-typer fra ai_pulse_insights de siste N dagene som har
 * blitt vist eller avvist — brukes til å dempe repetisjon.
 */
async function loadRecentSignals(
  frontId: string | null,
  cooldownDays: number,
): Promise<Array<{ signalType: string; severity: string; status: string }>> {
  const rows = (await db.execute(sql`
    SELECT signal_type, severity, status
    FROM ai_pulse_insights
    WHERE date_key >= TO_CHAR(NOW() - (${cooldownDays} || ' days')::interval, 'YYYY-MM-DD')
      AND status IN ('shown', 'skipped', 'acted')
      AND ${frontId ? sql`front_id = ${frontId}` : sql`front_id IS NULL`}
  `)).rows as Array<{ signal_type: string; severity: string; status: string }>;
  return rows.map((r) => ({ signalType: r.signal_type, severity: r.severity, status: r.status }));
}

// ---------- Brandbook tone ------------------------------------------------

interface BrandTone {
  voiceWords: string[];
  avoidWords: string[];
  toneDirective: string | null;
}

/**
 * Henter brandbook-tone som skal styre LLM-formuleringen.
 *
 * Front-skoping: Brandbooks i nåværende skjema er knyttet til
 * `product_id` (ikke direkte til front). Når en frontId er satt
 * forsøker vi å plukke brandbooken sist oppdatert blant de produktene
 * som har solgt for fronten siste 90 dager — det er den nærmeste
 * "front-spesifikke" tonen vi kan utlede uten en eksplisitt
 * brandbook↔front-tabell. Faller tilbake til siste oppdaterte
 * brandbook globalt hvis ingen treff. Returnerer tom tone hvis ingen
 * brandbook finnes overhodet.
 */
async function loadBrandTone(frontId: string | null): Promise<BrandTone> {
  const empty: BrandTone = { voiceWords: [], avoidWords: [], toneDirective: null };
  try {
    let book: typeof brandbooks.$inferSelect | undefined;
    if (frontId) {
      // Forsøk å finne en brandbook som er nylig brukt av en bestselger
      // for denne fronten. Best-effort — fallback under hvis ingenting
      // matcher.
      const rows = (await db.execute(sql`
        SELECT b.*
        FROM brandbooks b
        WHERE b.product_id IN (
          SELECT DISTINCT oi.product_id
          FROM order_items oi
          JOIN orders o ON o.id = oi.order_id
          WHERE o.front_id = ${frontId}
            AND o.created_at >= NOW() - INTERVAL '90 days'
        )
        ORDER BY b.updated_at DESC
        LIMIT 1
      `)).rows as Array<typeof brandbooks.$inferSelect>;
      if (rows.length > 0) book = rows[0];
    }
    if (!book) {
      const [globalBook] = await db
        .select()
        .from(brandbooks)
        .orderBy(desc(brandbooks.updatedAt))
        .limit(1);
      book = globalBook;
    }
    if (!book) return empty;
    const rules = await db
      .select()
      .from(brandRules)
      .where(eq(brandRules.brandbookId, book.id));
    const voice: string[] = [];
    const avoid: string[] = [];
    let directive: string | null = null;
    for (const r of rules) {
      const value = r.value as Record<string, unknown> | string[] | string | null;
      if (r.category === "voice" || r.category === "tone_of_voice" || r.category === "tone") {
        if (r.ruleType === "tone_words" && Array.isArray(value)) voice.push(...(value as string[]));
        else if (r.ruleType === "avoid_words" && Array.isArray(value)) avoid.push(...(value as string[]));
        else if (r.ruleType === "directive" && typeof value === "string") directive = value;
      }
    }
    return {
      voiceWords: voice.slice(0, 6),
      avoidWords: avoid.slice(0, 6),
      toneDirective: directive,
    };
  } catch (err) {
    logger.warn("insights-engine", "loadBrandTone failed", { error: String(err) });
    return empty;
  }
}

// ---------- LLM-formulering ----------------------------------------------

interface LlmRefined {
  title: string;
  message: string;
  provider: string;
  model: string;
  fallbackUsed: boolean;
}

/**
 * Bruker callAI til å formulere en kort, naturlig norsk anbefaling med
 * brandbook-tonen. Returnerer regelmotorens fallback hvis LLM feiler.
 */
async function refineWithLlm(
  candidate: SignalCandidate,
  tone: BrandTone,
  frontId: string | null,
): Promise<LlmRefined> {
  const fallback = (reason: string): LlmRefined => {
    logger.info("insights-engine", `LLM-formulering hoppet over: ${reason}`);
    return {
      title: candidate.title,
      message: candidate.message,
      provider: "rules-only",
      model: "rules-only",
      fallbackUsed: true,
    };
  };

  const toneBlock = [
    tone.voiceWords.length > 0 ? `Tone-ord (bruk gjerne): ${tone.voiceWords.join(", ")}.` : null,
    tone.avoidWords.length > 0 ? `Unngå disse ordene: ${tone.avoidWords.join(", ")}.` : null,
    tone.toneDirective ? `Stilretning: ${tone.toneDirective}` : null,
  ].filter(Boolean).join(" ");

  const system = `Du er en datadrevet driftspartner for en norsk nettbutikk. Du skriver én kort, konkret, handlingsrettet daglig anbefaling til kjøpmannen.

Krav:
- Skriv på norsk (bokmål), 2 setninger maks i "message".
- "title" er én setning, maks 80 tegn, uten emojis.
- Vis tall fra dataene direkte (ROAS, prosenter, antall) — ikke gjett.
- Ingen klisjéer, ingen unødvendige emojis, ingen overdrevet høflighet.
- Avslutt med ett konkret neste skritt knyttet til den foreslåtte handlingen.
${toneBlock}

Returner KUN gyldig JSON på formen: {"title": "...", "message": "..."}`;

  const userPayload = {
    signalType: candidate.type,
    severity: candidate.severity,
    fallbackTitle: candidate.title,
    fallbackMessage: candidate.message,
    actionLabel: candidate.actionLabel,
    data: candidate.signalData,
  };

  try {
    const result = await callAI({
      maxTokens: 350,
      temperature: 0.4,
      system,
      messages: [
        { role: "user", content: `Datasignal:\n${JSON.stringify(userPayload, null, 2)}\n\nFormuler dagens anbefaling som JSON.` },
      ],
      frontId,
    });
    const text = result.text.trim();
    // Prøv å hente ut JSON — modeller pakker det av og til i ```json…```
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return fallback("LLM returnerte ingen JSON-blokk");
    const parsed = JSON.parse(jsonMatch[0]) as { title?: string; message?: string };
    if (!parsed.title || !parsed.message) return fallback("LLM-JSON manglet felt");
    const title = String(parsed.title).slice(0, 140);
    const message = String(parsed.message).slice(0, 600);
    const model = result.provider === "anthropic" ? "claude-sonnet-4-20250514" : "gpt-4o";
    return {
      title,
      message,
      provider: result.provider,
      model,
      fallbackUsed: false,
    };
  } catch (err) {
    return fallback(String(err));
  }
}

// ---------- Knowledge-base logging ----------------------------------------

async function logToKnowledgeBase(
  insight: AiPulseInsight,
  event: "generated" | "shown" | "skipped" | "acted",
): Promise<void> {
  try {
    const title = `AI-pulsen ${event}: ${insight.title}`;
    const content = `[${event.toUpperCase()}] ${insight.message}\n\nSignal: ${insight.signalType} (score ${insight.signalScore})`;
    await db.insert(marketingKnowledgeBase).values({
      category: "ai_pulse",
      title: title.slice(0, 200),
      content,
      source: `insights-engine:${event}`,
      tags: [insight.signalType, event, insight.severity],
      confidence: 0.6,
      isActive: true,
    });
  } catch (err) {
    logger.warn("insights-engine", `MKB-logging feilet (${event}): ${String(err)}`);
  }
}

// ---------- Main API ------------------------------------------------------

interface BuildOptions {
  // Override "i dag" — brukes i tester / debug-tools.
  now?: Date;
}

interface BuildResult {
  insight: AiPulseInsight;
  candidate: SignalCandidate;
  fromCache: boolean;
}

/**
 * Bygger og lagrer en ny anbefaling — kjører signal-katalogen, scorer,
 * formulerer via LLM, og lagrer raden. **Kaller alltid LLM** — bruk
 * getOrCreateTodaysInsight for cachet tilgang.
 */
export async function regenerateInsight(
  frontId: string | null,
  opts: BuildOptions = {},
): Promise<BuildResult> {
  const now = opts.now ?? new Date();
  const dateKey = osloDateKey(now);
  // Last per-front terskler (med globale defaults) før vi evaluerer signalene.
  const thresholds = await getInsightThresholds(frontId).catch((err) => {
    logger.warn("insights-engine", `getInsightThresholds feilet, bruker defaults: ${String(err)}`);
    return DEFAULT_INSIGHT_THRESHOLDS;
  });
  const ctx: SignalContext = { now, frontId, thresholds };

  const candidates: SignalCandidate[] = [];
  for (const sig of SIGNAL_CATALOG) {
    try {
      const c = await sig.evaluate(ctx);
      if (c) candidates.push(c);
    } catch (err) {
      logger.warn("insights-engine", `Signal ${sig.type} feilet: ${String(err)}`);
    }
  }

  // Repetisjons-demping: hent siste 3 dagers vist/avvist/handlet for
  // denne fronten og la pickTopCandidate dempe samme signaltype.
  const recent = await loadRecentSignals(frontId, 3).catch((err) => {
    logger.warn("insights-engine", `loadRecentSignals feilet: ${String(err)}`);
    return [] as Array<{ signalType: string; severity: string; status: string }>;
  });
  const top = pickTopCandidate(candidates, recent, thresholds.minActionableScore);
  let candidate: SignalCandidate;
  if (!top) {
    candidate = {
      type: "no_signal",
      score: 0,
      severity: "info",
      title: "Alt ser rolig ut i dag",
      message: "Ingen kritiske signaler fra lager, kampanjer, drift eller innhold akkurat nå. Bruk tiden til å planlegge neste kampanje eller publisere ny artikkel.",
      actionLabel: null,
      actionTab: null,
      actionHub: null,
      signalData: { evaluatedSignals: SIGNAL_CATALOG.length, candidates: candidates.length },
    };
  } else {
    candidate = top;
  }

  const tone = await loadBrandTone(frontId);
  const refined = candidate.type === "no_signal"
    ? { title: candidate.title, message: candidate.message, provider: "rules-only", model: "rules-only", fallbackUsed: true }
    : await refineWithLlm(candidate, tone, frontId);

  // Skriv inn i DB. Hvis det allerede finnes en rad for (frontId, dateKey),
  // erstatt den så cron/regenerate kan overstyre.
  const existing = await db
    .select()
    .from(aiPulseInsights)
    .where(and(
      eq(aiPulseInsights.dateKey, dateKey),
      frontId ? eq(aiPulseInsights.frontId, frontId) : sql`${aiPulseInsights.frontId} IS NULL`,
    ))
    .limit(1);

  if (existing.length > 0) {
    await db.delete(aiPulseInsights).where(eq(aiPulseInsights.id, existing[0].id));
  }

  const [inserted] = await db.insert(aiPulseInsights).values({
    frontId: frontId,
    dateKey,
    signalType: candidate.type,
    signalScore: candidate.score,
    severity: candidate.severity,
    title: refined.title,
    message: refined.message,
    actionLabel: candidate.actionLabel,
    actionTab: candidate.actionTab,
    actionHub: candidate.actionHub,
    actionPayload: candidate.actionPayload ?? null,
    signalData: candidate.signalData,
    status: "pending",
    llmProvider: refined.provider,
    llmModel: refined.model,
    llmFallbackUsed: refined.fallbackUsed,
  }).returning();

  await logToKnowledgeBase(inserted, "generated");

  return { insight: inserted, candidate, fromCache: false };
}

/**
 * Returnerer dagens anbefaling for fronten — bygger den hvis den mangler.
 * Cachet for resten av dagen i `ai_pulse_insights`-tabellen.
 */
export async function getOrCreateTodaysInsight(
  frontId: string | null,
  opts: BuildOptions = {},
): Promise<BuildResult> {
  const now = opts.now ?? new Date();
  const dateKey = osloDateKey(now);
  const existing = await db
    .select()
    .from(aiPulseInsights)
    .where(and(
      eq(aiPulseInsights.dateKey, dateKey),
      frontId ? eq(aiPulseInsights.frontId, frontId) : sql`${aiPulseInsights.frontId} IS NULL`,
    ))
    .orderBy(desc(aiPulseInsights.createdAt))
    .limit(1);
  if (existing.length > 0) {
    const insight = existing[0];
    return {
      insight,
      candidate: {
        type: insight.signalType as AiPulseSignalType,
        score: insight.signalScore,
        severity: insight.severity as AiPulseSeverity,
        title: insight.title,
        message: insight.message,
        actionLabel: insight.actionLabel,
        actionTab: insight.actionTab,
        actionHub: insight.actionHub,
        actionPayload: (insight.actionPayload as Record<string, unknown> | null) ?? undefined,
        signalData: (insight.signalData as Record<string, unknown> | null) ?? {},
      },
      fromCache: true,
    };
  }
  return regenerateInsight(frontId, opts);
}

// Felles ownership-WHERE for skip/act/shown — alle mutasjoner må sjekke
// at innsikten tilhører gjeldende front (eller er system-bred når
// frontId er null). Hindrer at en admin i én front-kontekst trigger
// status-endring for en annen fronts insight ved å gjette/lekkes id.
function ownershipWhere(id: string, frontId: string | null) {
  return and(
    eq(aiPulseInsights.id, id),
    frontId
      ? eq(aiPulseInsights.frontId, frontId)
      : sql`${aiPulseInsights.frontId} IS NULL`,
  );
}

/**
 * Marker innsikten som vist — første visning logges også til MKB.
 * Returnerer raden hvis status faktisk gikk fra pending → shown
 * (logg til MKB skjer kun ved første overgang).
 */
export async function markInsightShown(
  id: string,
  frontId: string | null,
): Promise<AiPulseInsight | null> {
  // Sjekk eksisterende status først så vi vet om vi skal logge.
  const [existing] = await db
    .select()
    .from(aiPulseInsights)
    .where(ownershipWhere(id, frontId))
    .limit(1);
  if (!existing) return null;
  const wasPending = existing.status === "pending";
  const [updated] = await db
    .update(aiPulseInsights)
    .set({
      status: sql`CASE WHEN ${aiPulseInsights.status} = 'pending' THEN 'shown' ELSE ${aiPulseInsights.status} END`,
      shownAt: sql`COALESCE(${aiPulseInsights.shownAt}, NOW())`,
    })
    .where(ownershipWhere(id, frontId))
    .returning();
  if (updated && wasPending) await logToKnowledgeBase(updated, "shown");
  return updated ?? null;
}

/** Marker som hoppet over og logg i MKB. Krever ownership-match. */
export async function markInsightSkipped(
  id: string,
  frontId: string | null,
): Promise<AiPulseInsight | null> {
  const [updated] = await db
    .update(aiPulseInsights)
    .set({ status: "skipped", skippedAt: new Date() })
    .where(ownershipWhere(id, frontId))
    .returning();
  if (updated) await logToKnowledgeBase(updated, "skipped");
  return updated ?? null;
}

/**
 * Task #619 — Historikk: hent nyeste anbefalinger for fronten med
 * valgfri status-filter. Brukes av admin for å se hva motoren har
 * foreslått tidligere og hva man gjorde med det.
 *
 * `frontId === null` returnerer system-bredde (ingen front) anbefalinger;
 * samme ownership-skop som `getOrCreateTodaysInsight` for å hindre at
 * admin i én front-kontekst ser en annen fronts historikk.
 */
export async function listInsightHistory(
  frontId: string | null,
  opts: { limit?: number; status?: "acted" | "skipped" | "shown" | "pending" | null } = {},
): Promise<AiPulseInsight[]> {
  const limit = Math.max(1, Math.min(opts.limit ?? 30, 100));
  const conditions = [
    frontId
      ? eq(aiPulseInsights.frontId, frontId)
      : sql`${aiPulseInsights.frontId} IS NULL`,
  ];
  if (opts.status) {
    conditions.push(eq(aiPulseInsights.status, opts.status));
  }
  return db
    .select()
    .from(aiPulseInsights)
    .where(and(...conditions))
    .orderBy(desc(aiPulseInsights.dateKey), desc(aiPulseInsights.createdAt))
    .limit(limit);
}

/** Marker som handlet på og logg i MKB. Krever ownership-match. */
export async function markInsightActed(
  id: string,
  frontId: string | null,
): Promise<AiPulseInsight | null> {
  const [updated] = await db
    .update(aiPulseInsights)
    .set({ status: "acted", actedAt: new Date() })
    .where(ownershipWhere(id, frontId))
    .returning();
  if (updated) await logToKnowledgeBase(updated, "acted");
  return updated ?? null;
}
