// Task #1365 — Reconciler interne `payments`-rader for Vipps Senere mot
// Vipps ePayment v1.
//
// Vanlig Vipps har en nightly reconcile-jobb (`vipps-reconcile.ts`) som
// fanger opp drifted state mellom oss og Vipps når webhooks er droppet
// stille. Vipps Senere bruker samme ePayment v1-API som vanlig Vipps,
// men har ikke hatt en tilsvarende reconcile-stige — hvis en webhook
// mistes har Senere-raden blitt hengende på "pending"/"requires_action"
// på ubestemt tid.
//
// Denne tjenesten plukker opp alle Senere-rader i ikke-terminal status
// (`pending`, `requires_action`) med en `providerPaymentIntentId`,
// slår opp ePayment-statusen mot Vipps og speiler endringer til
// `payments.status`. Avvik logges i `payment_events` med en
// deterministisk `providerEventId` slik at gjentatte kjøringer er
// idempotente (UNIQUE-constraint `payment_events_provider_event_uq`).

import { db } from "../../db";
import { eq, and, sql } from "drizzle-orm";
import { payments } from "@shared/schema/payments";
import { paymentEvents } from "@shared/schema/fronts";
import { resolveProvider } from "./registry";
import { VippsSenereAdapter } from "./vipps-senere-adapter";
import type { PaymentStatus } from "./payment-provider";
import { logger } from "../../logger";

const TAG = "VippsSenereReconcile";

export interface SenereReconcileResult {
  checked: number;
  corrected: number;
  notFound: number;
  errors: number;
  skipped: number;
  details: Array<{
    paymentId: string;
    reference: string;
    vippsState: string;
    fromStatus: PaymentStatus;
    toStatus: PaymentStatus | null;
    action: "updated" | "kept" | "error" | "skipped";
    error?: string;
  }>;
}

/**
 * Statusene vi ser på som "ikke-terminal" og dermed verdt å reconcile.
 * `succeeded`, `failed`, `cancelled`, `refunded`, `partially_refunded`
 * er terminale fra Senere-flytens perspektiv (refund-flyt har egen
 * reconcile via webhook + capture-API).
 */
const NON_TERMINAL_STATUSES: PaymentStatus[] = ["pending", "requires_action"];

interface Candidate {
  paymentId: string;
  frontId: string | null;
  reference: string;
  status: PaymentStatus;
}

async function findNonTerminalSenerePayments(): Promise<Candidate[]> {
  const rows = await db.execute<{
    id: string;
    front_id: string | null;
    provider_payment_intent_id: string;
    status: string;
  }>(sql`
    SELECT
      p.id,
      p.front_id,
      p.provider_payment_intent_id,
      p.status
    FROM ${payments} p
    WHERE p.provider = 'vipps_senere'
      AND p.provider_payment_intent_id IS NOT NULL
      AND p.status IN ('pending', 'requires_action')
    ORDER BY p.created_at ASC
  `);
  return rows.rows.map((r) => ({
    paymentId: r.id,
    frontId: r.front_id,
    reference: r.provider_payment_intent_id,
    status: r.status as PaymentStatus,
  }));
}

/**
 * Logger en korrigering i `payment_events`. Bruker deterministisk
 * `providerEventId` slik at gjentatte kjøringer ikke lager dupe-rader.
 */
async function logReconciliation(
  frontId: string | null,
  reference: string,
  fromStatus: PaymentStatus,
  toStatus: PaymentStatus,
  vippsState: string,
): Promise<void> {
  try {
    await db.insert(paymentEvents).values({
      frontId,
      paymentMethodCode: "vipps_senere",
      eventType: "vipps_senere.reconcile.updated",
      providerEventId: `vipps-senere-reconcile:${reference}:${vippsState}:${toStatus}`,
      reference,
      rawPayload: {
        source: "vipps-senere-reconcile",
        reference,
        vippsState,
        fromStatus,
        toStatus,
        reconciledAt: new Date().toISOString(),
      } as Record<string, unknown>,
    });
  } catch (err: unknown) {
    const msg = String(err);
    if (msg.includes("payment_events_provider_event_uq") || msg.includes("duplicate key")) {
      return;
    }
    throw err;
  }
}

/**
 * Hovedinngangen. Kalles fra `script/reconcile-vipps-senere.ts` (CLI)
 * og fra `runDailyTasks` i scheduleren. Trygt å re-kjøre — alle skritt
 * er idempotente.
 *
 * @param opts.dryRun - Hvis `true`: rapporterer hva som *ville* blitt
 *                     korrigert, uten å skrive til DB. Default `false`.
 */
export async function reconcileVippsSenerePayments(
  opts: { dryRun?: boolean } = {},
): Promise<SenereReconcileResult> {
  const dryRun = opts.dryRun ?? false;
  const result: SenereReconcileResult = {
    checked: 0,
    corrected: 0,
    notFound: 0,
    errors: 0,
    skipped: 0,
    details: [],
  };

  const candidates = await findNonTerminalSenerePayments();
  logger.info(
    TAG,
    `starter reconciliation av ${candidates.length} ikke-terminale Senere-rader (dryRun=${dryRun})`,
  );

  for (const candidate of candidates) {
    result.checked += 1;
    try {
      const provider = await resolveProvider(candidate.frontId, "vipps_senere");
      if (!(provider instanceof VippsSenereAdapter)) {
        result.errors += 1;
        result.details.push({
          paymentId: candidate.paymentId,
          reference: candidate.reference,
          vippsState: "",
          fromStatus: candidate.status,
          toStatus: null,
          action: "error",
          error: "resolved provider is not a VippsSenereAdapter",
        });
        continue;
      }

      const { state, status: nextStatus } = await provider.getEpaymentStatus(candidate.reference);

      if (state === "NOT_FOUND") {
        result.notFound += 1;
      }

      // Ingen endring → no-op. NON_TERMINAL_STATUSES inkluderer
      // `pending` og `requires_action` — Vipps' CREATED→pending +
      // AUTHORIZED→requires_action er begge gyldige "venter"-states
      // og skal ikke trigge skriv.
      if (nextStatus === candidate.status) {
        result.details.push({
          paymentId: candidate.paymentId,
          reference: candidate.reference,
          vippsState: state,
          fromStatus: candidate.status,
          toStatus: nextStatus,
          action: "kept",
        });
        continue;
      }

      if (dryRun) {
        result.corrected += 1;
        result.details.push({
          paymentId: candidate.paymentId,
          reference: candidate.reference,
          vippsState: state,
          fromStatus: candidate.status,
          toStatus: nextStatus,
          action: "updated",
        });
        continue;
      }

      // Status-guarden (`status IN (pending, requires_action)`) gjør
      // update-en til en no-op hvis raden er endret av webhook eller
      // capture-API i mellomtiden — vi overstyrer aldri en nyere
      // tilstand utilsiktet.
      const now = new Date();
      await db.update(payments).set({
        status: nextStatus,
        updatedAt: now,
      }).where(and(
        eq(payments.id, candidate.paymentId),
        sql`${payments.status} IN ('pending', 'requires_action')`,
      ));

      await logReconciliation(
        candidate.frontId,
        candidate.reference,
        candidate.status,
        nextStatus,
        state,
      );

      logger.warn(TAG, `avvik korrigert for ${candidate.reference}`, {
        paymentId: candidate.paymentId,
        fromStatus: candidate.status,
        toStatus: nextStatus,
        vippsState: state,
      });

      result.corrected += 1;
      result.details.push({
        paymentId: candidate.paymentId,
        reference: candidate.reference,
        vippsState: state,
        fromStatus: candidate.status,
        toStatus: nextStatus,
        action: "updated",
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      const code = (err as { code?: string })?.code;
      // Stub-adapter (manglende Vipps-creds) → telt som skipped, ikke
      // som feil. Admin har sannsynligvis ikke åpnet Senere-produktet
      // fullt ennå; reconcile gir mening først når creds er lagt inn.
      if (code === "vipps_senere_not_implemented") {
        result.skipped += 1;
        result.details.push({
          paymentId: candidate.paymentId,
          reference: candidate.reference,
          vippsState: "",
          fromStatus: candidate.status,
          toStatus: null,
          action: "skipped",
          error: msg,
        });
        continue;
      }
      logger.error(TAG, `reconcile feilet for payment ${candidate.paymentId}`, {
        reference: candidate.reference,
        error: msg,
      });
      result.errors += 1;
      result.details.push({
        paymentId: candidate.paymentId,
        reference: candidate.reference,
        vippsState: "",
        fromStatus: candidate.status,
        toStatus: null,
        action: "error",
        error: msg,
      });
    }
  }

  logger.info(
    TAG,
    `ferdig — sjekket=${result.checked} korrigert=${result.corrected} ikke_funnet=${result.notFound} hoppet_over=${result.skipped} feil=${result.errors}`,
  );
  return result;
}
