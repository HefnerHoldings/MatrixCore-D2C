// Task #2873 — App marketplace payout-mekanisme (Modul N).
//
// Bygger på samme Stripe Connect-fundament som Modul M (vendor). Per
// `(tenant, app, period)` aggregeres alle aktive installasjoner-/abo-
// linjer for app-en, plattform-andelen trekkes fra (`revenueShareBps`)
// og utvikler får netto via Stripe transfer til sin Connect-konto.
//
// Inntekts-kilde:
//   - Abonnement: `monthlyPriceOre` * antall aktive installasjoner i
//     perioden. App-utvikler får `(1 - revenueShareBps / 10000)` av
//     dette; plattformen beholder `revenueShareBps`-andelen.
//   - Engangs-kjøp: `oneTimePriceOre` * antall nye installasjoner i
//     perioden (status pending/active der `installedAt` faller innenfor
//     perioden).
//
// Idempotent på (tenant, app, periodStart): unique-index hindrer dobbel-
// aggregering; eksisterende rad gjenbrukes. Selve transfer-trigger bruker
// `idempotencyKey` mot Stripe (samme mønster som vendor-payouts).

import { and, eq } from "drizzle-orm";
import crypto from "node:crypto";
import { db } from "../../db";
import {
  marketplaceApps,
  marketplaceAppInstallations,
  marketplaceAppPayouts,
  type MarketplaceAppPayout,
} from "@shared/schema";
import { transferToVendor } from "../marketplace/stripe-connect";
import { recordPayoutAudit } from "../marketplace/audit";
import { logger } from "../../logger";

const TAG = "app-marketplace/payouts";

export interface AggregateAppPayoutsInput {
  tenantId: string;
  periodStart: Date;
  periodEnd: Date;
  triggeredBy?: string;
  /**
   * Task #2873 — hvis satt, aggregeres KUN apper hvis
   * `payout_schedule` matcher. Brukes av scheduler for å unngå at
   * monthly-utviklere får daglige payout-rader.
   */
  schedule?: "daily" | "weekly" | "monthly";
}

export interface AggregateAppPayoutsResult {
  payouts: MarketplaceAppPayout[];
  skippedReason?: string;
}

function pricingFor(app: { pricingType: string; monthlyPriceOre: number; oneTimePriceOre: number; revenueShareBps: number }) {
  return { ...app };
}

export async function aggregateAppPayouts(input: AggregateAppPayoutsInput): Promise<AggregateAppPayoutsResult> {
  const { tenantId, periodStart, periodEnd, triggeredBy } = input;
  if (periodEnd <= periodStart) return { payouts: [], skippedReason: "Ugyldig tidsrom" };

  const installations = await db.select({
    id: marketplaceAppInstallations.id,
    appId: marketplaceAppInstallations.appId,
    status: marketplaceAppInstallations.status,
    installedAt: marketplaceAppInstallations.installedAt,
    uninstalledAt: marketplaceAppInstallations.uninstalledAt,
  }).from(marketplaceAppInstallations)
    .where(eq(marketplaceAppInstallations.tenantId, tenantId));

  if (installations.length === 0) return { payouts: [], skippedReason: "Ingen installasjoner" };

  const byApp = new Map<string, typeof installations>();
  for (const i of installations) {
    const arr = byApp.get(i.appId) ?? [];
    arr.push(i);
    byApp.set(i.appId, arr);
  }

  const created: MarketplaceAppPayout[] = [];
  for (const [appId, installs] of byApp) {
    const aRows = await db.select().from(marketplaceApps).where(eq(marketplaceApps.id, appId)).limit(1);
    const app = aRows[0];
    if (!app) continue;
    // Schedule-gate: hopp over apper hvis payout_schedule ikke matcher.
    if (input.schedule && app.payoutSchedule !== input.schedule) continue;
    const pricing = pricingFor(app);

    // Aktive abos i perioden: installedAt < periodEnd og (uninstalledAt
    // er null eller > periodStart). Nye engangs-kjøp: installedAt innenfor
    // perioden.
    const activeMonthly = installs.filter((i) =>
      i.installedAt < periodEnd &&
      (i.uninstalledAt === null || i.uninstalledAt > periodStart) &&
      i.status !== "uninstalled",
    );
    const newOneTime = installs.filter((i) =>
      i.installedAt >= periodStart && i.installedAt < periodEnd,
    );

    let grossOre = 0;
    if (pricing.pricingType === "monthly" || pricing.pricingType === "subscription") {
      grossOre += pricing.monthlyPriceOre * activeMonthly.length;
    }
    if (pricing.pricingType === "one_time" || pricing.pricingType === "freemium") {
      grossOre += pricing.oneTimePriceOre * newOneTime.length;
    }
    if (grossOre <= 0) continue;

    const platformFeeOre = Math.round((grossOre * pricing.revenueShareBps) / 10000);
    const vendorPayoutOre = grossOre - platformFeeOre;

    const existing = await db.select().from(marketplaceAppPayouts).where(and(
      eq(marketplaceAppPayouts.tenantId, tenantId),
      eq(marketplaceAppPayouts.appId, appId),
      eq(marketplaceAppPayouts.periodStart, periodStart),
    )).limit(1);

    let row: MarketplaceAppPayout;
    if (existing[0]) {
      const [updated] = await db.update(marketplaceAppPayouts).set({
        grossOre, platformFeeOre, vendorPayoutOre,
        installationCount: activeMonthly.length + newOneTime.length,
        updatedAt: new Date(),
      }).where(eq(marketplaceAppPayouts.id, existing[0].id)).returning();
      row = updated;
    } else {
      const [inserted] = await db.insert(marketplaceAppPayouts).values({
        tenantId, appId, periodStart, periodEnd,
        grossOre, platformFeeOre, vendorPayoutOre,
        currency: app.payoutCurrency,
        status: "pending",
        installationCount: activeMonthly.length + newOneTime.length,
        triggeredBy: triggeredBy ?? null,
      }).returning();
      row = inserted;
    }

    await recordPayoutAudit({
      tenantId, subjectKind: "app_developer", subjectId: appId, payoutId: row.id,
      action: "aggregated", actorId: triggeredBy ?? null,
      amountOre: vendorPayoutOre, currency: app.payoutCurrency,
      details: { installationCount: row.installationCount, grossOre, platformFeeOre },
    });

    created.push(row);
  }

  logger.info(TAG, `aggregated tenant=${tenantId} apps=${created.length} by=${triggeredBy ?? "system"}`);
  return { payouts: created };
}

export async function triggerAppPayout(
  payoutId: string,
  tenantId: string,
  triggeredBy?: string,
): Promise<MarketplaceAppPayout | null> {
  const rows = await db.select().from(marketplaceAppPayouts).where(and(
    eq(marketplaceAppPayouts.id, payoutId),
    eq(marketplaceAppPayouts.tenantId, tenantId),
  )).limit(1);
  const payout = rows[0];
  if (!payout) return null;
  if (payout.status === "paid") return payout;

  const aRows = await db.select().from(marketplaceApps).where(eq(marketplaceApps.id, payout.appId)).limit(1);
  const app = aRows[0];
  if (!app) return null;

  // KYC-gate (Modul N): app-utvikler må ha Stripe-konto med
  // payouts_enabled + ikke være suspendert.
  if (app.status === "suspended") {
    const [blocked] = await db.update(marketplaceAppPayouts).set({
      status: "failed", failureReason: "App er suspendert", updatedAt: new Date(),
    }).where(eq(marketplaceAppPayouts.id, payoutId)).returning();
    await recordPayoutAudit({
      tenantId, subjectKind: "app_developer", subjectId: app.id, payoutId: payout.id,
      action: "blocked_kyc", actorId: triggeredBy ?? null,
      amountOre: payout.vendorPayoutOre, currency: payout.currency,
      reason: "App er suspendert",
    });
    return blocked;
  }
  if (!app.developerStripeAccountId || !app.developerPayoutsEnabled) {
    const reason = !app.developerStripeAccountId
      ? "Utvikler mangler Stripe Connect-konto"
      : "Utvikler-konto har ikke payouts_enabled";
    const [blocked] = await db.update(marketplaceAppPayouts).set({
      status: "failed", failureReason: reason, updatedAt: new Date(),
    }).where(eq(marketplaceAppPayouts.id, payoutId)).returning();
    await recordPayoutAudit({
      tenantId, subjectKind: "app_developer", subjectId: app.id, payoutId: payout.id,
      action: app.developerStripeAccountId ? "blocked_kyc" : "blocked_missing_account",
      actorId: triggeredBy ?? null,
      amountOre: payout.vendorPayoutOre, currency: payout.currency, reason,
    });
    return blocked;
  }

  if (payout.vendorPayoutOre <= 0) {
    const [zeroed] = await db.update(marketplaceAppPayouts).set({
      status: "paid", paidAt: new Date(),
      triggeredAt: new Date(), triggeredBy: triggeredBy ?? null,
      updatedAt: new Date(),
    }).where(eq(marketplaceAppPayouts.id, payoutId)).returning();
    return zeroed;
  }

  // Task #2873 — concurrency-safe state-transition. Vi gjør en
  // compare-and-set fra `pending` → `processing` og setter samtidig
  // idempotency-key. Bare ÉN samtidig caller vinner og får utført
  // Stripe-transferen; andre callere ser ingen returrad og bailer.
  // Hvis vi taper CAS men payout-raden allerede har en idempotency-key
  // (annen worker er midt i transfer), returnerer vi gjeldende rad
  // uten å trigge en ny transfer.
  const idem = payout.idempotencyKey ?? `app_payout_${payout.id}_${crypto.randomBytes(4).toString("hex")}`;
  const claimed = await db.update(marketplaceAppPayouts).set({
    status: "processing",
    idempotencyKey: idem,
    triggeredAt: new Date(),
    triggeredBy: triggeredBy ?? null,
    updatedAt: new Date(),
  }).where(and(
    eq(marketplaceAppPayouts.id, payoutId),
    eq(marketplaceAppPayouts.status, "pending"),
  )).returning();
  if (claimed.length === 0) {
    const [current] = await db.select().from(marketplaceAppPayouts)
      .where(eq(marketplaceAppPayouts.id, payoutId)).limit(1);
    logger.info(TAG, `triggerAppPayout: payout=${payoutId} allerede claimet (status=${current?.status})`);
    return current ?? null;
  }

  const result = await transferToVendor({
    destinationAccountId: app.developerStripeAccountId,
    amount: payout.vendorPayoutOre,
    currency: payout.currency,
    idempotencyKey: idem,
    metadata: { app_id: app.id, payout_id: payout.id, tenant_id: tenantId, kind: "app_marketplace" },
  });

  const [updated] = await db.update(marketplaceAppPayouts).set({
    status: result.status === "paid" ? "paid" : result.status === "failed" ? "failed" : "pending",
    stripeTransferId: result.stripeTransferId || null,
    stripePayoutId: result.stripePayoutId,
    failureReason: result.failureReason ?? null,
    paidAt: result.status === "paid" ? new Date() : null,
    updatedAt: new Date(),
  }).where(eq(marketplaceAppPayouts.id, payoutId)).returning();

  await recordPayoutAudit({
    tenantId, subjectKind: "app_developer", subjectId: app.id, payoutId: payout.id,
    action: result.status === "paid" ? "transferred" : result.status === "failed" ? "failed" : "triggered",
    actorId: triggeredBy ?? null, amountOre: payout.vendorPayoutOre, currency: payout.currency,
    reason: result.failureReason ?? null,
    details: { stripeTransferId: result.stripeTransferId, mock: result.mock, idempotencyKey: idem },
  });

  logger.info(TAG, `triggered app-payout=${payoutId} app=${app.id} status=${updated.status} mock=${result.mock}`);
  return updated;
}

export async function listAppPayouts(
  tenantId: string,
  appId?: string,
): Promise<MarketplaceAppPayout[]> {
  const conds = appId
    ? and(eq(marketplaceAppPayouts.tenantId, tenantId), eq(marketplaceAppPayouts.appId, appId))
    : eq(marketplaceAppPayouts.tenantId, tenantId);
  return db.select().from(marketplaceAppPayouts).where(conds);
}

/** Triggered fra installasjons-events i N-modulen. Påler en periode-payout
 *  for inneværende måned er aggregert (idempotent). Brukt fra install-hook. */
export async function onAppInstallationChanged(input: {
  tenantId: string;
  appId: string;
}): Promise<void> {
  const now = new Date();
  const periodStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const periodEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  try {
    await aggregateAppPayouts({ tenantId: input.tenantId, periodStart, periodEnd, triggeredBy: "install-hook" });
  } catch (err) {
    logger.warn(TAG, `install-hook aggregate failed: ${(err as Error).message}`);
  }
}
