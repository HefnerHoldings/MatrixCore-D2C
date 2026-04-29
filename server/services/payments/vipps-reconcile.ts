// Task #267 — Reconciler interne `subscriptions.status` mot Vipps Recurring v3.
//
// Bug-en som ble fikset i Task #259 droppet stille alle
// `RECURRING.AGREEMENT.EXPIRED.V1`-events fra Vipps, så `subscriptions` står
// fortsatt som `active` for kunder hvis Vipps-avtale faktisk er utløpt for
// lengst. Denne tjenesten går gjennom alle aktive Vipps-koblede subscriptions,
// slår opp avtalen mot Vipps Recurring v3, og setter `status='cancelled'` der
// avtalen er EXPIRED/STOPPED hos Vipps.
//
// Hver korrigering logges i `payment_events` med en deterministisk
// `providerEventId` slik at gjentatte kjøringer er idempotente.

import { db } from "../../db";
import { eq, and, sql } from "drizzle-orm";
import { payments } from "@shared/schema/payments";
import { paymentEvents } from "@shared/schema/fronts";
import { subscriptions } from "@shared/schema/orders";
import { resolveProvider } from "./registry";
import { VippsAdapter } from "./vipps-adapter";
import { logger } from "../../logger";

const TAG = "VippsReconcile";

export interface ReconcileResult {
  checked: number;
  corrected: number;
  notFound: number;
  errors: number;
  details: Array<{
    subscriptionId: string;
    agreementId: string;
    vippsStatus: string;
    action: "cancelled" | "kept_active" | "error" | "skipped";
    error?: string;
  }>;
}

/**
 * Vipps agreement-states som vi tolker som terminal — speiles til intern
 * `subscriptions.status='cancelled'`. NOT_FOUND betyr 404 fra Vipps og
 * behandles likt: avtalen finnes ikke lenger.
 */
const TERMINAL_VIPPS_STATES = new Set(["EXPIRED", "STOPPED", "NOT_FOUND"]);

/**
 * Finner alle subscription-rader som er `active` internt OG har en
 * Vipps-payment med en `providerSubscriptionId` (agreementId). Returnerer
 * den nyeste payment-raden per subscription slik at vi får riktig frontId
 * for å resolve adapteren.
 */
async function findActiveVippsSubscriptions(): Promise<Array<{
  subscriptionId: string;
  agreementId: string;
  frontId: string | null;
}>> {
  // DISTINCT ON (subscriptionId) for å få nyeste payment-rad pr. subscription.
  // Bruker raw SQL fordi Drizzle ikke har førsteklasses DISTINCT ON-støtte.
  const rows = await db.execute<{
    subscription_id: string;
    provider_subscription_id: string;
    front_id: string | null;
  }>(sql`
    SELECT DISTINCT ON (p.subscription_id)
      p.subscription_id,
      p.provider_subscription_id,
      p.front_id
    FROM ${payments} p
    INNER JOIN ${subscriptions} s ON s.id = p.subscription_id
    WHERE p.provider = 'vipps'
      AND p.provider_subscription_id IS NOT NULL
      AND s.status = 'active'
    ORDER BY p.subscription_id, p.created_at DESC
  `);

  return rows.rows.map((r) => ({
    subscriptionId: r.subscription_id,
    agreementId: r.provider_subscription_id,
    frontId: r.front_id,
  }));
}

/**
 * Logger en korrigering i `payment_events`. Bruker deterministisk
 * `providerEventId` slik at gjentatte kjøringer ikke lager dupe-rader
 * (UNIQUE-constraint på `payment_events_provider_event_uq`).
 */
async function logReconciliation(
  frontId: string | null,
  agreementId: string,
  vippsStatus: string,
): Promise<void> {
  try {
    await db.insert(paymentEvents).values({
      frontId,
      paymentMethodCode: "vipps",
      eventType: "vipps.reconcile.cancelled",
      providerEventId: `vipps-reconcile:${agreementId}:${vippsStatus}`,
      reference: agreementId,
      rawPayload: {
        source: "vipps-reconcile",
        agreementId,
        vippsStatus,
        reconciledAt: new Date().toISOString(),
      } as Record<string, unknown>,
    });
  } catch (err: unknown) {
    const msg = String(err);
    // Idempotent: hvis denne reconciliation-eventen er logget før, er det
    // forventet og ingen feil.
    if (msg.includes("payment_events_provider_event_uq") || msg.includes("duplicate key")) {
      return;
    }
    throw err;
  }
}

/**
 * Hovedinngangen. Kalles fra `script/reconcile-vipps-agreements.ts` (CLI)
 * eller fra en admin-endpoint. Trygt å re-kjøre — alle skritt er idempotente.
 *
 * @param opts.dryRun - Hvis `true`: rapporterer hva som *ville* blitt korrigert,
 *                     uten å skrive til DB. Default `false`.
 */
export async function reconcileVippsAgreements(
  opts: { dryRun?: boolean } = {},
): Promise<ReconcileResult> {
  const dryRun = opts.dryRun ?? false;
  const result: ReconcileResult = {
    checked: 0,
    corrected: 0,
    notFound: 0,
    errors: 0,
    details: [],
  };

  const candidates = await findActiveVippsSubscriptions();
  logger.info(TAG, `starter reconciliation av ${candidates.length} aktive Vipps-abonnementer (dryRun=${dryRun})`);

  for (const candidate of candidates) {
    result.checked += 1;
    try {
      const provider = await resolveProvider(candidate.frontId, "vipps");
      if (!(provider instanceof VippsAdapter)) {
        result.errors += 1;
        result.details.push({
          subscriptionId: candidate.subscriptionId,
          agreementId: candidate.agreementId,
          vippsStatus: "",
          action: "error",
          error: "resolved provider is not a VippsAdapter",
        });
        continue;
      }

      const { status } = await provider.getAgreement(candidate.agreementId);

      if (status === "NOT_FOUND") {
        result.notFound += 1;
      }

      if (!TERMINAL_VIPPS_STATES.has(status)) {
        result.details.push({
          subscriptionId: candidate.subscriptionId,
          agreementId: candidate.agreementId,
          vippsStatus: status,
          action: "kept_active",
        });
        continue;
      }

      if (dryRun) {
        result.corrected += 1;
        result.details.push({
          subscriptionId: candidate.subscriptionId,
          agreementId: candidate.agreementId,
          vippsStatus: status,
          action: "cancelled",
        });
        continue;
      }

      // Speil terminal-state til intern subscription. cancelledDate settes
      // til now() — vi vet ikke nøyaktig når Vipps utløp, men nå er den
      // definitivt ikke aktiv lenger. Vi gjenbruker `cancelledDate`-feltet
      // også for EXPIRED, samme semantikk som webhook-handleren bruker.
      // Status-guarden (`status='active'`) gjør update-en til en no-op hvis
      // raden er endret av webhook/admin/parallell kjøring i mellomtiden,
      // slik at vi aldri overstyrer en nyere tilstand utilsiktet.
      const now = new Date();
      await db.update(subscriptions).set({
        status: "cancelled",
        cancelledDate: now,
        updatedAt: now,
      }).where(and(
        eq(subscriptions.id, candidate.subscriptionId),
        eq(subscriptions.status, "active"),
      ));

      await logReconciliation(candidate.frontId, candidate.agreementId, status);

      result.corrected += 1;
      result.details.push({
        subscriptionId: candidate.subscriptionId,
        agreementId: candidate.agreementId,
        vippsStatus: status,
        action: "cancelled",
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error(TAG, `reconcile feilet for sub ${candidate.subscriptionId}`, {
        agreementId: candidate.agreementId,
        error: msg,
      });
      result.errors += 1;
      result.details.push({
        subscriptionId: candidate.subscriptionId,
        agreementId: candidate.agreementId,
        vippsStatus: "",
        action: "error",
        error: msg,
      });
    }
  }

  logger.info(
    TAG,
    `ferdig — sjekket=${result.checked} korrigert=${result.corrected} ikke_funnet=${result.notFound} feil=${result.errors}`,
  );
  return result;
}
