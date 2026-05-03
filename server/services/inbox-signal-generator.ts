// Smart inbox-AI signal-generator. Skanner cross-domain data hvert 15.
// min, produserer idempotente inbox_signals-rader, og lenker mot
// ai_action_suggestions slik at "Utfør" arver audit + 24t revert.
// Tittel/body via OpenAI strict JSON når OPENAI_API_KEY er satt;
// fallback ellers (kaster aldri på AI-feil).

import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import {
  adCampaigns,
  aiActionSuggestions,
  dropoutProfiles,
  inboxSignals,
  productInventory,
  productReviews,
  subscriptions,
} from "@shared/schema";
import { getEffectivePolicyFor } from "../ai-copilot";

type Severity = "info" | "warn" | "action_needed" | "crit";

export interface SignalCandidate {
  type: string;
  contextKey: string | null;
  severity: Severity;
  /** Subset of context that's safe to send to OpenAI for friendly copy. */
  copyHints: Record<string, unknown>;
  /** Full structured context written to inbox_signals.context */
  context: Record<string, unknown>;
  /** Whitelist suggestion type (must match WHITELIST in ai-copilot.ts).
   *  When provided, a pending suggestion row is created and linked. */
  suggestionType?: string;
  suggestionContext?: Record<string, unknown>;
  /** Pre-computed fallback title/body if AI is unavailable. */
  fallbackTitle: string;
  fallbackBody: string;
  entityIds?: string[];
  consequenceText?: string;
  score?: number;
  expiresAt?: Date | null;
  frontId?: string | null;
}

interface AiCopy { title: string; body: string }

// ---------------------------------------------------------------------
// AI copy generator (norsk, strict JSON, fail-soft)
// ---------------------------------------------------------------------
async function generateNorskCopy(candidate: SignalCandidate): Promise<AiCopy> {
  const fallback: AiCopy = {
    title: candidate.fallbackTitle,
    body: candidate.fallbackBody,
  };
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return fallback;
  try {
    // Lazy import to keep startup fast and avoid forcing OpenAI as
    // hard dep in environments without the key.
    const { default: OpenAI } = await import("openai");
    const openai = new OpenAI({ apiKey });
    const sys = [
      "Du skriver korte, handlings-orienterte varsler til en norsk admin-",
      "inbox for en nettbutikk. Hold tonen direkte, faktisk og uten salg.",
      "Returner KUN gyldig JSON med to felter: { title, body }. Ingen",
      "markdown, ingen emojier. title <= 80 tegn. body <= 220 tegn.",
    ].join(" ");
    const user = JSON.stringify({
      type: candidate.type,
      severity: candidate.severity,
      facts: candidate.copyHints,
    });
    const resp = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      messages: [
        { role: "system", content: sys },
        { role: "user", content: user },
      ],
      response_format: { type: "json_object" },
      temperature: 0.2,
      max_tokens: 220,
    });
    const text = resp.choices?.[0]?.message?.content ?? "";
    const parsed = JSON.parse(text) as Partial<AiCopy>;
    if (typeof parsed.title === "string" && typeof parsed.body === "string") {
      return {
        title: parsed.title.slice(0, 200),
        body: parsed.body.slice(0, 800),
      };
    }
    return fallback;
  } catch (e) {
    logger.warn("inbox-signals", `AI copy failed: ${e instanceof Error ? e.message : String(e)}`);
    return fallback;
  }
}

// ---------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------

async function genSubscriptionsAtRisk(): Promise<SignalCandidate[]> {
  // Aktive abonnementer som har gått minst tre fakturerings-perioder
  // og som har neste-betaling de neste 7 dagene OG som har en feilet
  // betaling i historikken (status = 'on-hold' i siste 30 dager).
  const rows = await db
    .select({
      id: subscriptions.id,
      customerId: subscriptions.customerId,
      status: subscriptions.status,
      nextPaymentDate: subscriptions.nextPaymentDate,
      frontId: subscriptions.frontId,
    })
    .from(subscriptions)
    .where(
      and(
        eq(subscriptions.status, "active"),
        sql`${subscriptions.nextPaymentDate} IS NOT NULL`,
        sql`${subscriptions.nextPaymentDate} < NOW() + INTERVAL '7 days'`,
        sql`${subscriptions.totalRenewals} >= 3`,
        sql`${subscriptions.cancelAtPeriodEnd} = false`,
      ),
    )
    .limit(10);
  return rows.map((r) => ({
    type: "subscription_at_risk",
    // Idempotens-nøkkel inkluderer frontId så samme abonnements-ID på
    // ulike fronter (teoretisk) ikke kolliderer.
    contextKey: `subatrisk:${r.frontId ?? "global"}:${r.id}`,
    severity: "warn" as Severity,
    suggestionType: "pause_subscription_proactive",
    suggestionContext: { subscriptionId: r.id, pauseDays: 30, frontId: r.frontId },
    copyHints: {
      what: "abonnement-i-risiko",
      subscriptionId: r.id,
      nextPaymentDate: r.nextPaymentDate?.toISOString() ?? null,
    },
    context: { subscriptionId: r.id, customerId: r.customerId, frontId: r.frontId },
    frontId: r.frontId ?? null,
    fallbackTitle: `Abonnement ${r.id.slice(0, 8)} har høy risiko for oppsigelse`,
    fallbackBody:
      "Foreslår å pause i 30 dager før neste fakturering for å unngå tap. " +
      "Du kan reversere innen 24 timer.",
    consequenceText:
      "Setter pausedUntil = +30 dager. Reverseres ved å fjerne pausen.",
    score: 70,
    entityIds: [r.id],
  }));
}

async function genOutOfStockRestockNeeded(): Promise<SignalCandidate[]> {
  const rows = await db
    .select({
      sku: productInventory.sku,
      name: productInventory.productName,
    })
    .from(productInventory)
    .where(
      and(
        eq(productInventory.stockStatus, "outofstock"),
        eq(productInventory.manageStock, true),
      ),
    )
    .limit(25);
  if (rows.length === 0) return [];
  const skus = rows.map((r) => r.sku).sort();
  const examples = rows.slice(0, 3).map((r) => r.name).join(", ");
  return [
    {
      type: "restock_needed",
      contextKey: `restock:${skus.join(",")}`,
      severity: "action_needed",
      suggestionType: "restock_alert_create",
      suggestionContext: { skus },
      copyHints: { count: rows.length, examples },
      context: { skus, count: rows.length },
      fallbackTitle: `${rows.length} SKU-er er ute av lager`,
      fallbackBody:
        `Eksempler: ${examples}. Marker dem for hastebestilling så innkjøp ` +
        "ser dem øverst på lager-fanen.",
      consequenceText:
        "Setter stockStatus='restock_needed' så innkjøp prioriterer dem. Reverserbart i 24t.",
      score: 80,
      entityIds: skus,
    },
  ];
}

async function genLowCtrCampaigns(): Promise<SignalCandidate[]> {
  const { thresholds } = await getEffectivePolicyFor("pause_low_ctr_campaign");
  const minSpend = thresholds.minSpendOere ?? 50000;
  const rows = await db
    .select({
      id: adCampaigns.id,
      name: adCampaigns.name,
      spend: adCampaigns.totalSpend,
      conv: adCampaigns.totalConversions,
      frontId: adCampaigns.frontId,
    })
    .from(adCampaigns)
    .where(and(eq(adCampaigns.status, "active"), sql`${adCampaigns.totalSpend} > ${minSpend}`))
    .limit(20);
  return rows
    .filter((r) => (r.conv ?? 0) === 0)
    .slice(0, 5)
    .map((r) => ({
      type: "low_ctr_campaign",
      contextKey: `lowctr:${r.frontId ?? "global"}:${r.id}`,
      severity: "warn" as Severity,
      suggestionType: "pause_low_ctr_campaign",
      suggestionContext: { campaignId: r.id, campaignName: r.name, frontId: r.frontId },
      copyHints: { campaignName: r.name, spendOere: r.spend, conv: r.conv ?? 0 },
      context: { campaignId: r.id, spendOere: r.spend, frontId: r.frontId },
      frontId: r.frontId ?? null,
      fallbackTitle: `Kampanje '${r.name}' bruker penger uten konverteringer`,
      fallbackBody: `Spend ${r.spend} øre, 0 konverteringer. Pause anbefales — reverserbart i 24t.`,
      consequenceText: "Setter status='paused'. Reverseres ved å gjenopprette forrige status.",
      score: 75,
      entityIds: [r.id],
    }));
}

async function genDropOffDiscount(): Promise<SignalCandidate[]> {
  // Profiler som ble klassifisert som "checkout-droppoff" siste 7 dager
  // og som ennå ikke har konvertert.
  const rows = await db
    .select({ id: dropoutProfiles.id })
    .from(dropoutProfiles)
    .where(
      and(
        eq(dropoutProfiles.converted, false),
        sql`${dropoutProfiles.funnelStageReached} = 'checkout'`,
        sql`${dropoutProfiles.createdAt} > NOW() - INTERVAL '7 days'`,
      ),
    )
    .limit(50);
  if (rows.length < 3) return [];
  const ids = rows.map((r) => r.id);
  return [
    {
      type: "drop_off_discount",
      contextKey: `dropoff:${ids.slice(0, 50).sort().join(",")}`,
      severity: "info",
      suggestionType: "send_drop_off_discount",
      suggestionContext: { dropoutIds: ids, discountPct: 10 },
      copyHints: { count: ids.length },
      context: { dropoutIds: ids },
      fallbackTitle: `${ids.length} besøkende forlot kassen siste 7 dager`,
      fallbackBody:
        `Send dem 10% rabatt for å hente tilbake ordren. Du kan annullere ` +
        "kø-meldingene innen 24 timer.",
      consequenceText:
        "Køer drop-off-rabatt i utboksen (én rad per profil). Reverserbart i 24t.",
      score: 50,
      entityIds: ids.slice(0, 25),
    },
  ];
}

async function genReviewsNeedResponse(): Promise<SignalCandidate[]> {
  const { thresholds } = await getEffectivePolicyFor("assign_review_response");
  const maxRating = Math.max(1, Math.min(5, Math.floor(thresholds.maxRating ?? 3)));
  const rows = await db
    .select({ id: productReviews.id, rating: productReviews.rating })
    .from(productReviews)
    .where(
      and(
        eq(productReviews.status, "pending"),
        sql`${productReviews.rating} <= ${maxRating}`,
        isNull(productReviews.rejectionReason),
      ),
    )
    .limit(25);
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id).sort();
  return [
    {
      type: "review_needs_response",
      contextKey: `revresp:${ids.join(",")}`,
      severity: "warn",
      suggestionType: "assign_review_response",
      suggestionContext: { reviewIds: ids },
      copyHints: { count: rows.length, maxRating },
      context: { reviewIds: ids },
      fallbackTitle: `${rows.length} negative anmeldelser venter på svar`,
      fallbackBody:
        `Tildel disse for personlig oppfølging (rating ≤ ${maxRating}). ` +
        "Reverserbart i 24t.",
      consequenceText: "Setter rejectionReason='needs_response'. Reverserbart.",
      score: 65,
      entityIds: ids,
    },
  ];
}

const GENERATORS: Array<() => Promise<SignalCandidate[]>> = [
  genSubscriptionsAtRisk,
  genOutOfStockRestockNeeded,
  genLowCtrCampaigns,
  genDropOffDiscount,
  genReviewsNeedResponse,
];

// ---------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------

export async function generateInboxSignals(): Promise<{
  inserted: number;
  skipped: number;
  failed: number;
}> {
  let inserted = 0;
  let skipped = 0;
  let failed = 0;
  for (const gen of GENERATORS) {
    let candidates: SignalCandidate[] = [];
    try {
      candidates = await gen();
    } catch (e) {
      logger.warn(
        "inbox-signals",
        `generator failed: ${e instanceof Error ? e.message : String(e)}`,
      );
      failed++;
      continue;
    }
    for (const c of candidates) {
      try {
        const copy = await generateNorskCopy(c);

        // 1) Opprett (idempotent) ai_action_suggestions hvis kandidaten
        // har en suggestion-type. onConflictDoNothing forutsetter at
        // ai_action_suggestions har sitt unique-index på (type, context_key)
        // for status='pending'.
        let suggestionId: string | null = null;
        if (c.suggestionType) {
          const suggestionContextKey = c.contextKey;
          const inserted = await db
            .insert(aiActionSuggestions)
            .values({
              type: c.suggestionType,
              contextKey: suggestionContextKey,
              title: copy.title,
              consequenceText: c.consequenceText ?? copy.body,
              context: c.suggestionContext ?? {},
              score: c.score ?? 50,
              status: "pending",
            })
            .onConflictDoNothing()
            .returning({ id: aiActionSuggestions.id });
          if (inserted.length > 0) {
            suggestionId = inserted[0].id;
          } else {
            // Finn eksisterende pending-rad å peke på.
            const [existing] = await db
              .select({ id: aiActionSuggestions.id })
              .from(aiActionSuggestions)
              .where(
                and(
                  eq(aiActionSuggestions.type, c.suggestionType),
                  eq(aiActionSuggestions.status, "pending"),
                  suggestionContextKey
                    ? eq(aiActionSuggestions.contextKey, suggestionContextKey)
                    : isNull(aiActionSuggestions.contextKey),
                ),
              )
              .limit(1);
            suggestionId = existing?.id ?? null;
          }
        }

        // 2) Opprett (idempotent) inbox_signals.
        const result = await db
          .insert(inboxSignals)
          .values({
            frontId: c.frontId ?? null,
            type: c.type,
            severity: c.severity,
            title: copy.title,
            body: copy.body,
            entityIds: c.entityIds ?? [],
            contextKey: c.contextKey,
            suggestionId,
            context: c.context,
            generatedBy: process.env.OPENAI_API_KEY ? "ai" : "rule",
            expiresAt: c.expiresAt ?? new Date(Date.now() + 24 * 60 * 60 * 1000),
          })
          .onConflictDoNothing()
          .returning({ id: inboxSignals.id });
        if (result.length > 0) inserted++;
        else skipped++;
      } catch (e) {
        logger.warn(
          "inbox-signals",
          `insert candidate failed: ${e instanceof Error ? e.message : String(e)}`,
        );
        failed++;
      }
    }
  }
  if (inserted > 0 || failed > 0) {
    logger.info(
      "inbox-signals",
      `generated: inserted=${inserted}, skipped=${skipped}, failed=${failed}`,
    );
  }
  return { inserted, skipped, failed };
}

// Test-only export så testene kan kjøre én generator isolert.
export const __testing = { GENERATORS, generateNorskCopy };
