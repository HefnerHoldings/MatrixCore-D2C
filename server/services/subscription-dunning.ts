// Task #1867 — Dunning state machine for subscription payments.
//
// Trigger: en `chargeRenewal()`-kall mot PSP returnerer `ok=false` med
// `chargeMethod="psp_charge"` (kort avvist, kort utløpt, ikke nok midler,
// agreement utløpt, etc.). For `manual_invoice`-flyten håndteres
// betalings-svikt av invoice/inkasso-pipelinen — denne state-machinen
// rører IKKE manual-invoice-abonnementer.
//
// Stages (configurable, men sane defaults):
//   attempt_1   — retry etter 1 dag, varsel "subscription_payment_failed_1"
//   attempt_2   — retry etter 3 dager, varsel "subscription_payment_failed_2"
//   attempt_3   — retry etter 7 dager, varsel "subscription_payment_failed_3"
//   hard_cancel — alle forsøk brukt opp, abo settes til 'cancelled' og
//                 kunden får varsel "subscription_cancelled"
//
// Idempotens:
//   - Én rad i `subscription_dunning_state` pr. abo (PK).
//   - Varsler er gated i `subscription_dunning_notifications` på
//     (subscriptionId, stage, attempt) UNIQUE.
//   - Watcher-jobbene (kort utløper, pause utløper) bruker samme tabell
//     med stage="card_expiring_30d" / "pause_ending_7d".

import { sql, eq, and, lte, isNotNull, ne, count, gte } from "drizzle-orm";
import { db } from "../db";
import { orders, subscriptions, type Order } from "@shared/schema";
import {
  SUBSCRIPTION_DUNNING_DDL,
  subscriptionDunningState,
  subscriptionDunningNotifications,
  type SubscriptionDunningState,
} from "@shared/schema/subscription-dunning";
import { logger } from "../logger";
import { getBillingAdapter, type BillingChargeMethod } from "./billing-adapter";
import { notifySubscriptionAction, formatNoDate } from "./subscription-notifications";
import * as subStorage from "../storage/subscriptions";

const TAG = "Dunning";

export type DunningStage =
  | "attempt_1"
  | "attempt_2"
  | "attempt_3"
  | "hard_cancel"
  | "card_expiring_30d"
  | "pause_ending_7d";

interface DunningStageConfig {
  stage: "attempt_1" | "attempt_2" | "attempt_3" | "hard_cancel";
  delayMs: number;
  notificationType:
    | "subscription_payment_failed_1"
    | "subscription_payment_failed_2"
    | "subscription_payment_failed_3"
    | "subscription_cancelled";
}

const DAY_MS = 24 * 60 * 60 * 1000;

// Task #3139 — Retry-cadence endret fra 1/3/7d til 1/3/5d (bransjestandard).
const DEFAULT_PIPELINE: DunningStageConfig[] = [
  { stage: "attempt_1", delayMs: 1 * DAY_MS, notificationType: "subscription_payment_failed_1" },
  { stage: "attempt_2", delayMs: 3 * DAY_MS, notificationType: "subscription_payment_failed_2" },
  { stage: "attempt_3", delayMs: 5 * DAY_MS, notificationType: "subscription_payment_failed_3" },
  { stage: "hard_cancel", delayMs: 0, notificationType: "subscription_cancelled" },
];

// Task #3139 — Hard decline-koder fra Stripe som betyr at retry er
// meningsløst (kortet er stjålet/blokkert/ugyldig for always-on basis).
// Soft declines (insufficient_funds, expired_card, o.l.) kjører vanlig
// retry-cascade.
export const HARD_DECLINE_CODES = new Set([
  "do_not_honor",
  "stolen_card",
  "lost_card",
  "pickup_card",
  "restricted_card",
  "security_violation",
  "transaction_not_allowed",
  "card_velocity_exceeded",
  "card_not_supported",
  "fraudulent",
  "stop_payment_order",
  "revocation_of_all_authorizations",
  "revocation_of_authorization",
  "new_account_information_available",
]);

export type DeclineType = "hard" | "soft" | null;

export function classifyDecline(declineCode: string | null | undefined): DeclineType {
  if (!declineCode) return null;
  return HARD_DECLINE_CODES.has(declineCode) ? "hard" : "soft";
}

let ddlEnsured: Promise<void> | null = null;
async function ensureTables(): Promise<void> {
  if (!ddlEnsured) {
    ddlEnsured = (async () => {
      try {
        await db.execute(SUBSCRIPTION_DUNNING_DDL);
      } catch (err) {
        ddlEnsured = null;
        throw err;
      }
    })();
  }
  return ddlEnsured;
}

function nextStageAfter(stage: DunningStageConfig["stage"]): DunningStageConfig | null {
  const idx = DEFAULT_PIPELINE.findIndex((s) => s.stage === stage);
  if (idx < 0 || idx >= DEFAULT_PIPELINE.length - 1) return null;
  return DEFAULT_PIPELINE[idx + 1];
}

async function recordNotificationOnce(
  subscriptionId: string,
  stage: string,
  attempt: number,
): Promise<boolean> {
  try {
    const inserted = await db
      .insert(subscriptionDunningNotifications)
      .values({ subscriptionId, stage, attempt })
      .onConflictDoNothing()
      .returning({ subscriptionId: subscriptionDunningNotifications.subscriptionId });
    return inserted.length > 0;
  } catch (err) {
    logger.warn(TAG, "Notification idempotency insert failed", { subscriptionId, stage, attempt, error: String(err) });
    return false;
  }
}

/**
 * Trigger en ny dunning-flyt (eller no-op hvis allerede aktiv).
 * Kalles av subscription-renewals.ts når chargeRenewal returnerer ok=false
 * med chargeMethod="psp_charge".
 *
 * Task #3139: Hard decline → hopper direkte til hard_cancel uten retry.
 */
export async function triggerDunning(args: {
  subscriptionId: string;
  failureReason: string;
  chargeMethod: BillingChargeMethod;
  declineCode?: string;
  now?: Date;
}): Promise<{ stage: DunningStageConfig["stage"]; created: boolean }> {
  if (args.chargeMethod !== "psp_charge") {
    return { stage: "attempt_1", created: false };
  }
  await ensureTables();
  const now = args.now ?? new Date();
  const declineType = classifyDecline(args.declineCode);
  const isHard = declineType === "hard";

  if (isHard) {
    // Hard decline: hopp direkte til hard_cancel uten retry.
    const inserted = await db
      .insert(subscriptionDunningState)
      .values({
        subscriptionId: args.subscriptionId,
        currentStage: "hard_cancel",
        attempts: 0,
        nextAttemptAt: null,
        lastAttemptAt: now,
        lastFailureReason: args.failureReason.slice(0, 500),
        chargeMethod: args.chargeMethod,
        declineCode: args.declineCode ?? null,
        declineType: "hard",
      })
      .onConflictDoNothing()
      .returning();

    if (inserted.length === 0) {
      await db
        .update(subscriptionDunningState)
        .set({
          lastFailureReason: args.failureReason.slice(0, 500),
          lastAttemptAt: now,
          declineCode: args.declineCode ?? null,
          declineType: "hard",
          updatedAt: now,
        })
        .where(eq(subscriptionDunningState.subscriptionId, args.subscriptionId));
      return { stage: "hard_cancel", created: false };
    }

    try {
      await subStorage.updateSubscription(args.subscriptionId, { status: "cancelled", cancelledDate: now });
    } catch (err) {
      logger.warn(TAG, "Hard decline: status update failed", { subscriptionId: args.subscriptionId, error: String(err) });
    }
    await sendStageNotification(
      args.subscriptionId,
      { stage: "hard_cancel", delayMs: 0, notificationType: "subscription_cancelled" },
      0,
      args.failureReason,
      now,
    );
    logger.info(TAG, `Hard decline (${args.declineCode}) — hard_cancel direkte for ${args.subscriptionId}`);
    return { stage: "hard_cancel", created: true };
  }

  const first = DEFAULT_PIPELINE[0];
  const nextAttemptAt = new Date(now.getTime() + first.delayMs);

  // Insert-or-skip: hvis det allerede finnes en aktiv flyt for dette abo,
  // oppdaterer vi bare lastFailureReason — vi advancer ikke stage her,
  // det er tick-jobben sin oppgave.
  const inserted = await db
    .insert(subscriptionDunningState)
    .values({
      subscriptionId: args.subscriptionId,
      currentStage: first.stage,
      attempts: 0,
      nextAttemptAt,
      lastAttemptAt: now,
      lastFailureReason: args.failureReason.slice(0, 500),
      chargeMethod: args.chargeMethod,
      declineCode: args.declineCode ?? null,
      declineType: declineType,
    })
    .onConflictDoNothing()
    .returning();

  if (inserted.length === 0) {
    await db
      .update(subscriptionDunningState)
      .set({
        lastFailureReason: args.failureReason.slice(0, 500),
        lastAttemptAt: now,
        declineCode: args.declineCode ?? null,
        declineType: declineType,
        updatedAt: now,
      })
      .where(eq(subscriptionDunningState.subscriptionId, args.subscriptionId));
    return { stage: first.stage, created: false };
  }

  // Sett abo til past_due ved første feil.
  try {
    await subStorage.updateSubscription(args.subscriptionId, { status: "past_due" });
  } catch (err) {
    logger.warn(TAG, "Failed to mark subscription past_due", { subscriptionId: args.subscriptionId, error: String(err) });
  }

  // Send første-varsel idempotent.
  await sendStageNotification(args.subscriptionId, first, /*attempt*/ 0, args.failureReason, now);

  logger.info(TAG, `Triggered dunning for ${args.subscriptionId} (reason: ${args.failureReason}, declineType: ${declineType ?? "unknown"})`);

  // Task #3145 — Dunning Intelligence Agent (fire-and-forget; ikke-blokkerende).
  setImmediate(async () => {
    try {
      const { runDunningAgent } = await import("./agents/dunning-agent");
      // Hent customer_id og helse-profil for å berike agent-input
      const subRow = (await db.execute(sql`
        SELECT customer_id, recurring_amount, tenant_id
        FROM subscriptions WHERE id = ${args.subscriptionId} LIMIT 1
      `)).rows[0] as { customer_id?: string; recurring_amount?: number; tenant_id?: string } | undefined;

      const profileRow = subRow?.customer_id ? (await db.execute(sql`
        SELECT payment_health_score, ltv_ore, open_dunning_stage
        FROM customer_revenue_profiles WHERE customer_id = ${subRow.customer_id} LIMIT 1
      `)).rows[0] as { payment_health_score?: number; ltv_ore?: number; open_dunning_stage?: string } | undefined : undefined;

      await runDunningAgent({
        subscriptionId: args.subscriptionId,
        customerId: subRow?.customer_id ?? null,
        declineCode: args.declineCode ?? null,
        declineType: declineType,
        failureReason: args.failureReason,
        dunningStage: first.stage,
        paymentHealthScore: profileRow?.payment_health_score ?? null,
        planValueOre: typeof subRow?.recurring_amount === "number" ? subRow.recurring_amount : null,
        ltvOre: profileRow?.ltv_ore ?? null,
        tenantId: subRow?.tenant_id ?? "matrixcore",
        triggeredBy: args.subscriptionId,
      });
    } catch (err) {
      logger.warn(TAG, "DunningAgent fire-and-forget feilet", { error: String(err) });
    }
  });

  return { stage: first.stage, created: true };
}

/**
 * Marker en dunning-flyt som ferdig (recovery). Kalles når chargeRenewal
 * lykkes mens et abo har en aktiv state-rad.
 */
export async function markDunningRecovered(subscriptionId: string, now: Date = new Date()): Promise<boolean> {
  await ensureTables();
  const [existing] = await db
    .select()
    .from(subscriptionDunningState)
    .where(eq(subscriptionDunningState.subscriptionId, subscriptionId))
    .limit(1);
  if (!existing) return false;
  if (existing.currentStage === "hard_cancel") return false;

  await db
    .delete(subscriptionDunningState)
    .where(eq(subscriptionDunningState.subscriptionId, subscriptionId));

  // Fortell kunden at det gikk i orden — idempotent på (sub, "recovered", N).
  const recoveredAttempt = existing.attempts;
  const sub = await subStorage.getSubscription(subscriptionId);
  if (sub) {
    if (await recordNotificationOnce(subscriptionId, "recovered", recoveredAttempt)) {
      try {
        await notifySubscriptionAction(subscriptionId, "subscription_payment_recovered", {
          newDate: formatNoDate(sub.nextBillingAt),
        });
      } catch (err) {
        logger.warn(TAG, "Recovered notification failed", { subscriptionId, error: String(err) });
      }
    }
    if (sub.status === "past_due") {
      try {
        await subStorage.updateSubscription(subscriptionId, { status: "active" });
      } catch {
        /* ignore */
      }
    }
  }
  logger.info(TAG, `Recovered dunning for ${subscriptionId}`);
  return true;
}

async function sendStageNotification(
  subscriptionId: string,
  stage: DunningStageConfig,
  attempt: number,
  failureReason: string,
  now: Date,
): Promise<void> {
  if (!(await recordNotificationOnce(subscriptionId, stage.stage, attempt))) return;
  try {
    const sub = await subStorage.getSubscription(subscriptionId);
    const nextDate = stage.stage === "hard_cancel" || !sub
      ? "—"
      : formatNoDate(new Date(now.getTime() + (nextStageAfter(stage.stage)?.delayMs ?? 0)));
    await notifySubscriptionAction(subscriptionId, stage.notificationType, {
      newDate: nextDate,
      failureReason: failureReason.slice(0, 200),
      endingLine:
        stage.stage === "hard_cancel"
          ? "Abonnementet er avsluttet etter flere mislykkede betalingsforsøk."
          : "",
    });
  } catch (err) {
    logger.warn(TAG, "Stage notification failed", { subscriptionId, stage: stage.stage, error: String(err) });
  }
}

/**
 * Tikk-jobb: finner alle dunning-rader hvor nextAttemptAt er forfalt og
 * prøver å belaste på nytt. Lykkes → recover. Feiler → advance til neste
 * stage, eller hard_cancel hvis vi var på siste stage.
 *
 * Kjøres hvert 5. min via `runQuickTasks` i scheduler/index.ts.
 */
export async function runDunningTick(now: Date = new Date()): Promise<{
  processed: number;
  recovered: number;
  advanced: number;
  hardCancelled: number;
  errors: number;
}> {
  await ensureTables();
  const stats = { processed: 0, recovered: 0, advanced: 0, hardCancelled: 0, errors: 0 };

  const due = await db
    .select()
    .from(subscriptionDunningState)
    .where(
      and(
        ne(subscriptionDunningState.currentStage, "hard_cancel"),
        isNotNull(subscriptionDunningState.nextAttemptAt),
        lte(subscriptionDunningState.nextAttemptAt, now),
      ),
    )
    .limit(50);

  if (due.length === 0) return stats;

  for (const row of due) {
    stats.processed += 1;
    try {
      const sub = await subStorage.getSubscription(row.subscriptionId);
      if (!sub) {
        // Foreldreløs rad — rydd opp.
        await db
          .delete(subscriptionDunningState)
          .where(eq(subscriptionDunningState.subscriptionId, row.subscriptionId));
        continue;
      }

      // Finn nyeste fornyings-ordre for å gi adapteren noe å belaste mot.
      const [latestOrder] = await db
        .select()
        .from(orders)
        .where(and(eq(orders.subscriptionId, row.subscriptionId), eq(orders.sourceKind, "renewal")))
        .orderBy(sql`${orders.createdAt} DESC`)
        .limit(1);

      let result;
      if (latestOrder) {
        try {
          result = await getBillingAdapter().chargeRenewal(latestOrder as Order);
        } catch (err) {
          result = { ok: false, chargeMethod: "psp_charge" as const, error: String(err) };
        }
      } else {
        result = { ok: false, chargeMethod: "psp_charge" as const, error: "no_renewal_order" };
      }

      if (result.ok) {
        await markDunningRecovered(row.subscriptionId, now);
        stats.recovered += 1;
        continue;
      }

      const newAttempts = (row.attempts || 0) + 1;
      const retryDeclineCode = result.declineCode ?? null;
      const retryDeclineType = classifyDecline(retryDeclineCode);

      // Task #3139 — Hard decline under retry: gå direkte til hard_cancel.
      if (retryDeclineType === "hard") {
        await db
          .update(subscriptionDunningState)
          .set({
            currentStage: "hard_cancel",
            attempts: newAttempts,
            lastAttemptAt: now,
            lastFailureReason: (result.error || "unknown").slice(0, 500),
            declineCode: retryDeclineCode,
            declineType: "hard",
            nextAttemptAt: null,
            updatedAt: now,
          })
          .where(eq(subscriptionDunningState.subscriptionId, row.subscriptionId));
        try {
          await subStorage.updateSubscription(row.subscriptionId, { status: "cancelled", cancelledDate: now });
        } catch (err) {
          logger.warn(TAG, "Hard decline retry: status update failed", { subscriptionId: row.subscriptionId, error: String(err) });
        }
        await sendStageNotification(
          row.subscriptionId,
          { stage: "hard_cancel", delayMs: 0, notificationType: "subscription_cancelled" },
          newAttempts,
          result.error || "unknown",
          now,
        );
        logger.info(TAG, `Hard decline (${retryDeclineCode}) during retry — hard_cancel direkte for ${row.subscriptionId}`);
        stats.hardCancelled += 1;
        continue;
      }

      const next = nextStageAfter(row.currentStage as DunningStageConfig["stage"]);

      if (!next || next.stage === "hard_cancel") {
        // Allerede på attempt_3 — flytt til hard_cancel.
        await db
          .update(subscriptionDunningState)
          .set({
            currentStage: "hard_cancel",
            attempts: newAttempts,
            lastAttemptAt: now,
            lastFailureReason: (result.error || "unknown").slice(0, 500),
            declineCode: retryDeclineCode,
            declineType: retryDeclineType,
            nextAttemptAt: null,
            updatedAt: now,
          })
          .where(eq(subscriptionDunningState.subscriptionId, row.subscriptionId));
        try {
          await subStorage.updateSubscription(row.subscriptionId, { status: "cancelled", cancelledDate: now });
        } catch (err) {
          logger.warn(TAG, "Hard-cancel status update failed", { subscriptionId: row.subscriptionId, error: String(err) });
        }
        await sendStageNotification(
          row.subscriptionId,
          { stage: "hard_cancel", delayMs: 0, notificationType: "subscription_cancelled" },
          newAttempts,
          result.error || "unknown",
          now,
        );
        stats.hardCancelled += 1;
        continue;
      }

      // Advance til neste stage.
      const nextAttemptAt = new Date(now.getTime() + next.delayMs);
      await db
        .update(subscriptionDunningState)
        .set({
          currentStage: next.stage,
          attempts: newAttempts,
          lastAttemptAt: now,
          lastFailureReason: (result.error || "unknown").slice(0, 500),
          declineCode: retryDeclineCode,
          declineType: retryDeclineType,
          nextAttemptAt,
          updatedAt: now,
        })
        .where(eq(subscriptionDunningState.subscriptionId, row.subscriptionId));
      await sendStageNotification(row.subscriptionId, next, newAttempts, result.error || "unknown", now);
      stats.advanced += 1;
    } catch (err) {
      stats.errors += 1;
      logger.error(TAG, `Tick failed for ${row.subscriptionId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (stats.processed > 0) {
    logger.info(
      TAG,
      `Tick: processed=${stats.processed} recovered=${stats.recovered} advanced=${stats.advanced} hardCancelled=${stats.hardCancelled} errors=${stats.errors}`,
    );
  }
  return stats;
}

/**
 * Card-expiring watcher (daglig). Sender ett varsel per (sub, "card_expiring_30d", 0)
 * for aktive interne abo hvor lagret kort utløper innen 30 dager.
 *
 * Kort-info er ikke i `subscriptions`-tabellen; vi leser fra `payments.metadata`
 * (siste vellykkede Stripe-rad) der card-exp typisk lagres som
 * `card_exp_month` / `card_exp_year`. Mangler dette, no-op'er watcheren stille.
 */
export async function runCardExpiryWatch(now: Date = new Date()): Promise<{ scanned: number; notified: number }> {
  await ensureTables();
  const stats = { scanned: 0, notified: 0 };
  let payments: typeof import("@shared/schema/payments").payments;
  try {
    ({ payments } = await import("@shared/schema/payments"));
  } catch {
    return stats;
  }

  // Hent aktive interne abo.
  const activeSubs = await db
    .select({ id: subscriptions.id })
    .from(subscriptions)
    .where(and(eq(subscriptions.engine, "internal"), eq(subscriptions.status, "active")))
    .limit(500);

  if (activeSubs.length === 0) return stats;

  const horizon = new Date(now.getTime() + 30 * DAY_MS);
  const horizonMonth = horizon.getMonth() + 1;
  const horizonYear = horizon.getFullYear();
  const nowMonth = now.getMonth() + 1;
  const nowYear = now.getFullYear();

  for (const s of activeSubs) {
    stats.scanned += 1;
    try {
      const [latest] = await db
        .select({ metadata: payments.metadata })
        .from(payments)
        .where(and(eq(payments.subscriptionId, s.id), eq(payments.status, "succeeded")))
        .orderBy(sql`${payments.createdAt} DESC`)
        .limit(1);
      if (!latest?.metadata) continue;
      const meta = latest.metadata as Record<string, unknown>;
      const m = Number(meta.card_exp_month ?? meta.cardExpMonth);
      const y = Number(meta.card_exp_year ?? meta.cardExpYear);
      if (!Number.isFinite(m) || !Number.isFinite(y) || m < 1 || m > 12) continue;
      // Kort utløper innen 30 dager?
      const beforeHorizon = y < horizonYear || (y === horizonYear && m <= horizonMonth);
      const afterNow = y > nowYear || (y === nowYear && m >= nowMonth);
      if (!(beforeHorizon && afterNow)) continue;

      // Idempotens-nøkkel inkluderer (måned, år) slik at vi varsler på nytt
      // hvis kortet byttes og den nye også utløper snart.
      const idemAttempt = y * 100 + m;
      if (!(await recordNotificationOnce(s.id, "card_expiring_30d", idemAttempt))) continue;
      try {
        await notifySubscriptionAction(s.id, "subscription_card_expiring_30d", {
          expiryMonth: String(m).padStart(2, "0"),
          expiryYear: String(y),
        });
        stats.notified += 1;
      } catch (err) {
        logger.warn(TAG, "Card-expiry notification failed", { subscriptionId: s.id, error: String(err) });
      }
    } catch (err) {
      logger.warn(TAG, "Card-expiry scan failed for sub", { subscriptionId: s.id, error: String(err) });
    }
  }

  if (stats.notified > 0) logger.info(TAG, `CardExpiryWatch: scanned=${stats.scanned} notified=${stats.notified}`);
  return stats;
}

/**
 * Pause-ending watcher (daglig). Sender ett varsel per (sub, "pause_ending_7d", 0)
 * for paused-abo hvor `pausedUntil` er innen 6–8 dager fram (vinduet sikrer
 * at vi treffer alle selv om jobben kjører litt før/etter midnatt).
 */
export async function runPauseEndingWatch(now: Date = new Date()): Promise<{ scanned: number; notified: number }> {
  await ensureTables();
  const stats = { scanned: 0, notified: 0 };
  const lo = new Date(now.getTime() + 6 * DAY_MS);
  const hi = new Date(now.getTime() + 8 * DAY_MS);

  const upcoming = await db
    .select({ id: subscriptions.id, pausedUntil: subscriptions.pausedUntil })
    .from(subscriptions)
    .where(
      and(
        eq(subscriptions.engine, "internal"),
        eq(subscriptions.status, "paused"),
        isNotNull(subscriptions.pausedUntil),
        gte(subscriptions.pausedUntil, lo),
        lte(subscriptions.pausedUntil, hi),
      ),
    )
    .limit(500);

  for (const s of upcoming) {
    stats.scanned += 1;
    if (!(await recordNotificationOnce(s.id, "pause_ending_7d", 0))) continue;
    try {
      await notifySubscriptionAction(s.id, "subscription_pause_ending_7d", {
        newDate: formatNoDate(s.pausedUntil),
      });
      stats.notified += 1;
    } catch (err) {
      logger.warn(TAG, "Pause-ending notification failed", { subscriptionId: s.id, error: String(err) });
    }
  }

  if (stats.notified > 0) logger.info(TAG, `PauseEndingWatch: scanned=${stats.scanned} notified=${stats.notified}`);
  return stats;
}

export interface DunningPipelineSnapshot {
  stages: {
    attempt_1: number;
    attempt_2: number;
    attempt_3: number;
    hard_cancel_7d: number;
    recovered_7d: number;
  };
  totals: {
    activeDunning: number;
    recoveryRate7d: number; // 0..100
  };
  rows: Array<{
    subscriptionId: string;
    currentStage: string;
    attempts: number;
    nextAttemptAt: string | null;
    lastFailureReason: string | null;
    enteredAt: string;
  }>;
}

/**
 * Snapshot for "Dunning-pipeline"-widget i AbonnementsMotoren.
 */
export async function getDunningPipelineSnapshot(now: Date = new Date()): Promise<DunningPipelineSnapshot> {
  await ensureTables();
  const sevenDaysAgo = new Date(now.getTime() - 7 * DAY_MS);

  // Stage-fordeling.
  const stageRows = await db
    .select({ stage: subscriptionDunningState.currentStage, n: count() })
    .from(subscriptionDunningState)
    .groupBy(subscriptionDunningState.currentStage);

  const stageMap: Record<string, number> = {};
  for (const r of stageRows) stageMap[r.stage] = Number(r.n) || 0;

  // Hard-cancels siste 7 dager.
  const [{ n: hardCancel7d } = { n: 0 }] = await db
    .select({ n: count() })
    .from(subscriptionDunningState)
    .where(
      and(
        eq(subscriptionDunningState.currentStage, "hard_cancel"),
        gte(subscriptionDunningState.updatedAt, sevenDaysAgo),
      ),
    );

  // Recovered siste 7 dager: tellet via notifications-tabellen (stage="recovered").
  const [{ n: recovered7d } = { n: 0 }] = await db
    .select({ n: count() })
    .from(subscriptionDunningNotifications)
    .where(
      and(
        eq(subscriptionDunningNotifications.stage, "recovered"),
        gte(subscriptionDunningNotifications.sentAt, sevenDaysAgo),
      ),
    );

  const totalAttempts = Number(recovered7d) + Number(hardCancel7d);
  const recoveryRate7d = totalAttempts > 0
    ? Math.round((Number(recovered7d) / totalAttempts) * 100)
    : 0;

  const activeDunning =
    (stageMap["attempt_1"] || 0) + (stageMap["attempt_2"] || 0) + (stageMap["attempt_3"] || 0);

  // Liste (maks 20 rader, sortert etter nextAttemptAt).
  const rawRows: SubscriptionDunningState[] = await db
    .select()
    .from(subscriptionDunningState)
    .where(ne(subscriptionDunningState.currentStage, "hard_cancel"))
    .orderBy(sql`${subscriptionDunningState.nextAttemptAt} ASC NULLS LAST`)
    .limit(20);

  return {
    stages: {
      attempt_1: stageMap["attempt_1"] || 0,
      attempt_2: stageMap["attempt_2"] || 0,
      attempt_3: stageMap["attempt_3"] || 0,
      hard_cancel_7d: Number(hardCancel7d) || 0,
      recovered_7d: Number(recovered7d) || 0,
    },
    totals: {
      activeDunning,
      recoveryRate7d,
    },
    rows: rawRows.map((r) => ({
      subscriptionId: r.subscriptionId,
      currentStage: r.currentStage,
      attempts: r.attempts ?? 0,
      nextAttemptAt: r.nextAttemptAt ? r.nextAttemptAt.toISOString() : null,
      lastFailureReason: r.lastFailureReason,
      enteredAt: r.enteredAt.toISOString(),
    })),
  };
}

// Export for tests.
export const __test__ = {
  DEFAULT_PIPELINE,
  ensureTables,
};
