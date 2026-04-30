// Task #447 — Payouts/avstemming-service.
//
// Daglig sync av PSP-utbetalinger:
//   - Stripe: bruker `Payouts.list` + `BalanceTransactions.list` med
//     `payout=po_…`. Lagrer én `provider_payouts`-rad per Stripe-payout
//     og én `payout_lines`-rad per balance-transaction.
//   - Klarna / Vipps: stub-implementasjoner (settlement-/oppgjørsrapporter
//     må kjøres mot deres respektive endpoints; webhooks mater
//     `provider_payouts` direkte når payouts.* events ankommer). Vi har
//     definert API-skall og persisterings-helpers slik at ingen kall i
//     UI/routes går i null hvis vi ikke har implementert pull enda.
//
// Idempotens: alle inserts bruker `(provider, externalId)` UNIQUE, så
// gjentatte sync-kjøringer blir oppdatering, ikke duplikater.

import Stripe from "stripe";
import { and, desc, eq, gte, lte, sql, inArray } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";
import {
  providerPayouts,
  payoutLines,
  payments,
  paymentProviders,
  type ProviderPayout,
  type PayoutLine,
} from "@shared/schema/payments";
import { orders } from "@shared/schema/orders";
import { resolveProvider } from "./registry";
import { StripeAdapter } from "./stripe-adapter";
import { KlarnaAdapter } from "./klarna-adapter";
import { VippsAdapter } from "./vipps-adapter";
import { PaymentProviderError } from "./payment-provider";

const TAG = "PayoutsService";

// ---------------------------------------------------------------------------
// Public types — det API'et og UI'et returnerer.
// ---------------------------------------------------------------------------

export interface PayoutSummaryRow extends ProviderPayout {
  // Sum av brutto/refunds/fee/net + tx-count fra payout_lines for drill-down.
  // Bruker vi mest til å verifisere at vendor-summer stemmer mot linjer.
  computed: {
    grossFromLines: number;
    feeFromLines: number;
    netFromLines: number;
    refundFromLines: number;
    txCount: number;
  };
}

export interface PayoutLineDetail extends PayoutLine {
  orderNumber: string | null;
  orderTotal: number | null;
}

export interface SyncResult {
  provider: "stripe" | "vipps" | "klarna";
  payoutsFetched: number;
  payoutsCreated: number;
  payoutsUpdated: number;
  linesUpserted: number;
  errors: string[];
}

/** UI-vennlig form av SyncResult brukt i Avstemming.tsx — { provider, fetched, written, errors }. */
export function toSyncResultUi(r: SyncResult): {
  provider: SyncResult["provider"];
  fetched: number;
  written: number;
  linesUpserted: number;
  errors: string[];
} {
  return {
    provider: r.provider,
    fetched: r.payoutsFetched,
    written: r.payoutsCreated + r.payoutsUpdated,
    linesUpserted: r.linesUpserted,
    errors: r.errors,
  };
}

// ---------------------------------------------------------------------------
// Stripe pull
// ---------------------------------------------------------------------------

/**
 * Henter Stripe-utbetalinger fra siste `lookbackDays` dager. Re-kjører
 * idempotent — eksisterende rader blir oppdatert.
 *
 * Stripe-API:
 *   - `payouts.list({ created: gte })` → liste over `po_…`
 *   - `balanceTransactions.list({ payout: po_xxx })` → linjer med fee/amount/type
 */
export async function syncStripePayouts(opts: {
  frontId?: string | null;
  lookbackDays?: number;
}): Promise<SyncResult> {
  const frontId = opts.frontId ?? null;
  const lookbackDays = Math.max(1, Math.min(90, opts.lookbackDays ?? 30));
  const result: SyncResult = {
    provider: "stripe",
    payoutsFetched: 0,
    payoutsCreated: 0,
    payoutsUpdated: 0,
    linesUpserted: 0,
    errors: [],
  };

  let adapter;
  try {
    adapter = await resolveProvider(frontId, "stripe");
  } catch (err: unknown) {
    if (err instanceof PaymentProviderError && err.code === "provider_not_configured") {
      logger.info(TAG, `Stripe ikke konfigurert for front ${frontId ?? "default"} — hopper over`);
      return result;
    }
    throw err;
  }
  if (!(adapter instanceof StripeAdapter)) {
    result.errors.push("resolved adapter is not StripeAdapter");
    return result;
  }
  const client = adapter.getRawClient();
  const accountId = adapter.providerAccountId;

  const sinceUnix = Math.floor((Date.now() - lookbackDays * 24 * 60 * 60 * 1000) / 1000);

  // 1) Hent alle payouts (paginer)
  const payoutBatches: Stripe.Payout[] = [];
  try {
    let startingAfter: string | undefined;
    while (true) {
      const page = await client.payouts.list({
        limit: 100,
        created: { gte: sinceUnix },
        ...(startingAfter ? { starting_after: startingAfter } : {}),
      });
      payoutBatches.push(...page.data);
      if (!page.has_more || page.data.length === 0) break;
      startingAfter = page.data[page.data.length - 1].id;
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    result.errors.push(`payouts.list feilet: ${msg}`);
    return result;
  }
  result.payoutsFetched = payoutBatches.length;

  // 2) For hver payout: upsert hovedrad, hent BTs, upsert linjer
  for (const po of payoutBatches) {
    try {
      const periodStart = po.created ? new Date(po.created * 1000).toISOString().slice(0, 10) : null;
      const periodEnd = periodStart;
      const arrival = po.arrival_date ? new Date(po.arrival_date * 1000).toISOString().slice(0, 10) : null;
      const status = mapStripePayoutStatus(po.status);
      const currency = (po.currency ?? "nok").toUpperCase();

      // Hent linjer (balance_transactions filtrert på payout)
      const lines: Stripe.BalanceTransaction[] = [];
      try {
        let after: string | undefined;
        while (true) {
          const page = await client.balanceTransactions.list({
            payout: po.id,
            limit: 100,
            ...(after ? { starting_after: after } : {}),
          });
          lines.push(...page.data);
          if (!page.has_more || page.data.length === 0) break;
          after = page.data[page.data.length - 1].id;
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        result.errors.push(`BTs for ${po.id} feilet: ${msg}`);
        continue;
      }

      // Aggregér gross / fee / refund / net per Stripe semantikk:
      //   gross = sum av positive amounts (charges + refunds vises som motregning)
      //   fee   = sum av fee fra alle BTs
      //   net   = po.amount (inkl. fees fratrukket)
      let grossSum = 0;
      let refundSum = 0;
      let feeSum = 0;
      for (const bt of lines) {
        feeSum += bt.fee ?? 0;
        if (bt.type === "refund" || bt.type === "payment_refund" || bt.amount < 0) {
          refundSum += Math.abs(bt.amount);
        } else if (bt.type !== "payout" && bt.type !== "payout_cancel" && bt.type !== "payout_failure") {
          grossSum += bt.amount;
        }
      }

      // Upsert payout
      const inserted = await db
        .insert(providerPayouts)
        .values({
          frontId,
          provider: "stripe",
          providerAccountId: accountId,
          externalId: po.id,
          periodStart,
          periodEnd,
          expectedArrivalDate: arrival,
          status,
          grossAmount: grossSum,
          feeAmount: feeSum,
          netAmount: po.amount ?? 0,
          refundAmount: refundSum,
          currency,
          txCount: lines.filter((l) => l.type !== "payout").length,
          rawPayload: po as unknown as Record<string, unknown>,
        })
        .onConflictDoUpdate({
          target: [providerPayouts.provider, providerPayouts.externalId],
          set: {
            status,
            grossAmount: grossSum,
            feeAmount: feeSum,
            netAmount: po.amount ?? 0,
            refundAmount: refundSum,
            currency,
            txCount: lines.filter((l) => l.type !== "payout").length,
            expectedArrivalDate: arrival,
            rawPayload: po as unknown as Record<string, unknown>,
            updatedAt: new Date(),
          },
        })
        .returning({ id: providerPayouts.id });
      const payoutRowId = inserted[0]?.id;
      if (!payoutRowId) continue;

      // Var det en oppdatering eller create? (best-effort logging)
      result.payoutsUpdated += 1;

      // Upsert linjer
      for (const bt of lines) {
        if (bt.type === "payout") continue; // selve payout-linjen er bare metadata
        const kind = mapBalanceTxKind(bt.type);
        const sourceId = typeof bt.source === "string" ? bt.source : bt.source?.id ?? null;
        // Forsøk å koble til vår payments-rad via charge-id
        let paymentRowId: string | null = null;
        let orderRowId: string | null = null;
        if (sourceId) {
          const pmt = await db.select({ id: payments.id, orderId: payments.orderId })
            .from(payments)
            .where(and(eq(payments.provider, "stripe"), eq(payments.providerChargeId, sourceId)))
            .limit(1);
          if (pmt[0]) {
            paymentRowId = pmt[0].id;
            orderRowId = pmt[0].orderId;
          }
        }
        const occurredAt = bt.created ? new Date(bt.created * 1000) : null;
        await db
          .insert(payoutLines)
          .values({
            payoutId: payoutRowId,
            externalId: bt.id,
            kind,
            orderId: orderRowId,
            paymentId: paymentRowId,
            description: bt.description ?? null,
            grossAmount: bt.amount,
            feeAmount: bt.fee ?? 0,
            netAmount: bt.net ?? bt.amount - (bt.fee ?? 0),
            currency: (bt.currency ?? "nok").toUpperCase(),
            occurredAt,
            rawPayload: bt as unknown as Record<string, unknown>,
          })
          .onConflictDoUpdate({
            target: [payoutLines.payoutId, payoutLines.externalId],
            set: {
              kind,
              orderId: orderRowId,
              paymentId: paymentRowId,
              description: bt.description ?? null,
              grossAmount: bt.amount,
              feeAmount: bt.fee ?? 0,
              netAmount: bt.net ?? bt.amount - (bt.fee ?? 0),
            },
          });
        result.linesUpserted += 1;
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      result.errors.push(`upsert ${po.id} feilet: ${msg}`);
    }
  }

  return result;
}

function mapStripePayoutStatus(s: Stripe.Payout.Status | string): string {
  switch (s) {
    case "paid": return "paid";
    case "in_transit": return "in_transit";
    case "pending": return "pending";
    case "failed": return "failed";
    case "canceled": return "cancelled";
    default: return "pending";
  }
}

function mapBalanceTxKind(t: Stripe.BalanceTransaction.Type | string): string {
  switch (t) {
    case "charge":
    case "payment":
    case "payment_failure_refund":
      return "charge";
    case "refund":
    case "payment_refund":
      return "refund";
    case "adjustment":
      return "adjustment";
    case "stripe_fee":
    case "application_fee":
      return "fee";
    case "dispute":
    case "dispute_reversal":
      return "dispute";
    default:
      return "other";
  }
}

// ---------------------------------------------------------------------------
// Klarna pull (Settlement API: /settlements/v1/payouts)
// ---------------------------------------------------------------------------

interface KlarnaPayoutResponse {
  payment_reference: string;
  payout_date: string;
  payout_amount: number;
  currency_code: string;
  fees_total?: number;
  sales_total?: number;
  refunds_total?: number;
}
interface KlarnaPayoutsListResponse {
  payouts?: KlarnaPayoutResponse[];
  pagination?: { offset: number; count: number; total: number };
}

export async function syncKlarnaSettlements(opts: {
  frontId?: string | null;
  lookbackDays?: number;
}): Promise<SyncResult> {
  const frontId = opts.frontId ?? null;
  const lookbackDays = Math.max(1, Math.min(90, opts.lookbackDays ?? 30));
  const result: SyncResult = {
    provider: "klarna",
    payoutsFetched: 0,
    payoutsCreated: 0,
    payoutsUpdated: 0,
    linesUpserted: 0,
    errors: [],
  };

  let adapter;
  try {
    adapter = await resolveProvider(frontId, "klarna");
  } catch (err: unknown) {
    if (err instanceof PaymentProviderError && err.code === "provider_not_configured") {
      logger.info(TAG, `Klarna ikke konfigurert for front ${frontId ?? "default"} — hopper over`);
      return result;
    }
    throw err;
  }
  if (!(adapter instanceof KlarnaAdapter)) {
    result.errors.push("resolved adapter is not KlarnaAdapter");
    return result;
  }

  const startDate = new Date(Date.now() - lookbackDays * 24 * 60 * 60 * 1000)
    .toISOString().slice(0, 10);
  const endDate = new Date().toISOString().slice(0, 10);

  let allPayouts: KlarnaPayoutResponse[] = [];
  try {
    let offset = 0;
    const size = 100;
    while (true) {
      const path = `/settlements/v1/payouts?start_date=${startDate}&end_date=${endDate}&size=${size}&offset=${offset}`;
      const json = (await adapter.getRaw(path)) as KlarnaPayoutsListResponse;
      const batch = json?.payouts ?? [];
      allPayouts.push(...batch);
      const total = json?.pagination?.total ?? batch.length;
      offset += size;
      if (offset >= total || batch.length === 0) break;
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    result.errors.push(`klarna settlements list feilet: ${msg}`);
    return result;
  }
  result.payoutsFetched = allPayouts.length;

  for (const p of allPayouts) {
    try {
      const status = "paid";
      const currency = (p.currency_code ?? "NOK").toUpperCase();
      await db
        .insert(providerPayouts)
        .values({
          frontId,
          provider: "klarna",
          externalId: p.payment_reference,
          status,
          grossAmount: Number(p.sales_total ?? p.payout_amount ?? 0),
          feeAmount: Number(p.fees_total ?? 0),
          netAmount: Number(p.payout_amount ?? 0),
          refundAmount: Number(p.refunds_total ?? 0),
          currency,
          periodStart: p.payout_date ?? null,
          periodEnd: p.payout_date ?? null,
          expectedArrivalDate: p.payout_date ?? null,
          rawPayload: p as unknown as Record<string, unknown>,
        })
        .onConflictDoUpdate({
          target: [providerPayouts.provider, providerPayouts.externalId],
          set: {
            status,
            grossAmount: Number(p.sales_total ?? p.payout_amount ?? 0),
            feeAmount: Number(p.fees_total ?? 0),
            netAmount: Number(p.payout_amount ?? 0),
            refundAmount: Number(p.refunds_total ?? 0),
            currency,
            expectedArrivalDate: p.payout_date ?? null,
            rawPayload: p as unknown as Record<string, unknown>,
            updatedAt: new Date(),
          },
        });
      result.payoutsUpdated += 1;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      result.errors.push(`klarna upsert ${p.payment_reference} feilet: ${msg}`);
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Vipps pull (Settlement Reports API: /report/v2/ledgers/{ledgerId}/funds/payouts)
// ---------------------------------------------------------------------------

interface VippsPayoutResponse {
  payoutId: string;
  ledgerDate?: string;
  payoutDate?: string;
  bankAccount?: { accountNumber: string };
  totalAmount?: { value: number; currency: string };
  totalFeeAmount?: { value: number; currency: string };
  payoutNumber?: number;
}
interface VippsPayoutsListResponse {
  items?: VippsPayoutResponse[];
  cursor?: string | null;
}

export async function syncVippsPayouts(opts: {
  frontId?: string | null;
  lookbackDays?: number;
}): Promise<SyncResult> {
  const frontId = opts.frontId ?? null;
  const lookbackDays = Math.max(1, Math.min(90, opts.lookbackDays ?? 30));
  const result: SyncResult = {
    provider: "vipps",
    payoutsFetched: 0,
    payoutsCreated: 0,
    payoutsUpdated: 0,
    linesUpserted: 0,
    errors: [],
  };

  let adapter;
  try {
    adapter = await resolveProvider(frontId, "vipps");
  } catch (err: unknown) {
    if (err instanceof PaymentProviderError && err.code === "provider_not_configured") {
      logger.info(TAG, `Vipps ikke konfigurert for front ${frontId ?? "default"} — hopper over`);
      return result;
    }
    throw err;
  }
  if (!(adapter instanceof VippsAdapter)) {
    result.errors.push("resolved adapter is not VippsAdapter");
    return result;
  }

  const fromDate = new Date(Date.now() - lookbackDays * 24 * 60 * 60 * 1000)
    .toISOString().slice(0, 10);

  let allPayouts: VippsPayoutResponse[] = [];
  try {
    // Vipps Report v2: /report/v2/payouts?fromDate=YYYY-MM-DD (cursor-paginert)
    let cursor: string | null = null;
    while (true) {
      const path = `/report/v2/payouts?fromDate=${fromDate}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
      const json = (await adapter.getRaw(path)) as VippsPayoutsListResponse;
      const batch = json?.items ?? [];
      allPayouts.push(...batch);
      cursor = json?.cursor ?? null;
      if (!cursor || batch.length === 0) break;
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    // Vipps Settlement Reports krever egen API-tilgang. Hvis kontoen mangler
    // tilgang faller vi tilbake på webhook-baserte payout-events (som
    // upserter via recordPayoutFromWebhook).
    result.errors.push(`vipps settlement reports feilet: ${msg} — fallback: webhook-events oppdaterer fortsatt provider_payouts`);
    return result;
  }
  result.payoutsFetched = allPayouts.length;

  for (const p of allPayouts) {
    try {
      const totalMinor = Math.round((p.totalAmount?.value ?? 0) * 100);
      const feeMinor = Math.round((p.totalFeeAmount?.value ?? 0) * 100);
      await db
        .insert(providerPayouts)
        .values({
          frontId,
          provider: "vipps",
          externalId: p.payoutId,
          status: "paid",
          grossAmount: totalMinor + feeMinor,
          feeAmount: feeMinor,
          netAmount: totalMinor,
          refundAmount: 0,
          currency: (p.totalAmount?.currency ?? "NOK").toUpperCase(),
          periodStart: p.ledgerDate ?? null,
          periodEnd: p.ledgerDate ?? null,
          expectedArrivalDate: p.payoutDate ?? p.ledgerDate ?? null,
          rawPayload: p as unknown as Record<string, unknown>,
        })
        .onConflictDoUpdate({
          target: [providerPayouts.provider, providerPayouts.externalId],
          set: {
            status: "paid",
            grossAmount: totalMinor + feeMinor,
            feeAmount: feeMinor,
            netAmount: totalMinor,
            currency: (p.totalAmount?.currency ?? "NOK").toUpperCase(),
            expectedArrivalDate: p.payoutDate ?? p.ledgerDate ?? null,
            rawPayload: p as unknown as Record<string, unknown>,
            updatedAt: new Date(),
          },
        });
      result.payoutsUpdated += 1;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      result.errors.push(`vipps upsert ${p.payoutId} feilet: ${msg}`);
    }
  }
  return result;
}

/**
 * Webhook-mate: kalt fra webhook-handlere når en payout-event ankommer.
 * Idempotent på `(provider, externalId)`.
 */
export async function recordPayoutFromWebhook(args: {
  provider: "stripe" | "vipps" | "klarna";
  frontId: string | null;
  externalId: string;
  status: string;
  grossAmount: number;
  feeAmount: number;
  netAmount: number;
  refundAmount?: number;
  currency: string;
  periodStart?: string | null;
  periodEnd?: string | null;
  expectedArrivalDate?: string | null;
  txCount?: number;
  rawPayload?: Record<string, unknown>;
}): Promise<string> {
  const inserted = await db
    .insert(providerPayouts)
    .values({
      frontId: args.frontId,
      provider: args.provider,
      externalId: args.externalId,
      status: args.status,
      grossAmount: args.grossAmount,
      feeAmount: args.feeAmount,
      netAmount: args.netAmount,
      refundAmount: args.refundAmount ?? 0,
      currency: args.currency,
      periodStart: args.periodStart ?? null,
      periodEnd: args.periodEnd ?? null,
      expectedArrivalDate: args.expectedArrivalDate ?? null,
      txCount: args.txCount ?? 0,
      rawPayload: args.rawPayload ?? {},
    })
    .onConflictDoUpdate({
      target: [providerPayouts.provider, providerPayouts.externalId],
      set: {
        status: args.status,
        grossAmount: args.grossAmount,
        feeAmount: args.feeAmount,
        netAmount: args.netAmount,
        refundAmount: args.refundAmount ?? 0,
        currency: args.currency,
        periodStart: args.periodStart ?? null,
        periodEnd: args.periodEnd ?? null,
        expectedArrivalDate: args.expectedArrivalDate ?? null,
        txCount: args.txCount ?? 0,
        rawPayload: args.rawPayload ?? {},
        updatedAt: new Date(),
      },
    })
    .returning({ id: providerPayouts.id });
  return inserted[0]?.id ?? "";
}

// ---------------------------------------------------------------------------
// Lese-API for admin-UI
// ---------------------------------------------------------------------------

export async function listPayouts(opts: {
  frontId?: string | null;
  provider?: "stripe" | "vipps" | "klarna" | null;
  fromDate?: string | null;
  toDate?: string | null;
  limit?: number;
}): Promise<PayoutSummaryRow[]> {
  const conds = [];
  if (opts.frontId) conds.push(eq(providerPayouts.frontId, opts.frontId));
  if (opts.provider) conds.push(eq(providerPayouts.provider, opts.provider));
  if (opts.fromDate) conds.push(gte(providerPayouts.expectedArrivalDate, opts.fromDate));
  if (opts.toDate) conds.push(lte(providerPayouts.expectedArrivalDate, opts.toDate));
  const limit = Math.max(1, Math.min(opts.limit ?? 100, 500));

  const rows = await db
    .select()
    .from(providerPayouts)
    .where(conds.length > 0 ? and(...conds) : undefined)
    .orderBy(desc(providerPayouts.expectedArrivalDate), desc(providerPayouts.createdAt))
    .limit(limit);

  if (rows.length === 0) return [];

  // Hent computed-summer fra payout_lines i én bulk
  const ids = rows.map((r) => r.id);
  const aggRows = (await db.execute(sql`
    SELECT
      payout_id,
      COALESCE(SUM(CASE WHEN kind = 'charge' THEN gross_amount ELSE 0 END), 0)::bigint AS gross_lines,
      COALESCE(SUM(CASE WHEN kind = 'refund' THEN ABS(gross_amount) ELSE 0 END), 0)::bigint AS refund_lines,
      COALESCE(SUM(fee_amount), 0)::bigint AS fee_lines,
      COALESCE(SUM(net_amount), 0)::bigint AS net_lines,
      COUNT(*)::int AS tx_lines
    FROM payout_lines
    WHERE payout_id = ANY(${sql`ARRAY[${sql.join(ids.map((i) => sql`${i}`), sql`, `)}]::text[]`})
    GROUP BY payout_id
  `)).rows as Array<{
    payout_id: string;
    gross_lines: string | number;
    refund_lines: string | number;
    fee_lines: string | number;
    net_lines: string | number;
    tx_lines: number;
  }>;
  const aggMap = new Map(aggRows.map((r) => [r.payout_id, r]));

  return rows.map((r) => {
    const a = aggMap.get(r.id);
    return {
      ...r,
      computed: {
        grossFromLines: Number(a?.gross_lines ?? 0),
        refundFromLines: Number(a?.refund_lines ?? 0),
        feeFromLines: Number(a?.fee_lines ?? 0),
        netFromLines: Number(a?.net_lines ?? 0),
        txCount: Number(a?.tx_lines ?? 0),
      },
    };
  });
}

export async function getPayoutWithLines(
  payoutId: string,
): Promise<{ payout: ProviderPayout; lines: PayoutLineDetail[] } | null> {
  const [payout] = await db.select().from(providerPayouts).where(eq(providerPayouts.id, payoutId));
  if (!payout) return null;

  const lines = await db
    .select({
      line: payoutLines,
      orderNumber: orders.orderNumber,
      orderTotal: orders.totalAmount,
    })
    .from(payoutLines)
    .leftJoin(orders, eq(payoutLines.orderId, orders.id))
    .where(eq(payoutLines.payoutId, payoutId))
    .orderBy(desc(payoutLines.occurredAt));

  return {
    payout,
    lines: lines.map((r) => ({
      ...r.line,
      orderNumber: r.orderNumber ?? null,
      orderTotal: r.orderTotal != null ? Number(r.orderTotal) : null,
    })),
  };
}

export async function setPayoutBankMatch(
  payoutId: string,
  bankTransactionId: string | null,
): Promise<void> {
  await db
    .update(providerPayouts)
    .set({
      bankMatched: bankTransactionId != null,
      bankTransactionId,
      updatedAt: new Date(),
    })
    .where(eq(providerPayouts.id, payoutId));
}

/**
 * Aggregert dashboard: brutto/fee/net per provider per dag.
 * Brukes til avstemmings-toppvisning i Regnskap.
 */
export interface DailyReconciliationRow {
  day: string;
  provider: string;
  payoutCount: number;
  txCount: number;
  gross: number;
  fee: number;
  net: number;
  refund: number;
  matched: number;
  unmatched: number;
}

/** UI-form: { date, provider, payoutCount, txCount, grossAmount, feeAmount, netAmount, refundAmount, matchedCount, unmatchedCount }. */
export function toDailyReconciliationUi(r: DailyReconciliationRow): {
  date: string;
  provider: string;
  payoutCount: number;
  txCount: number;
  grossAmount: number;
  feeAmount: number;
  netAmount: number;
  refundAmount: number;
  matchedCount: number;
  unmatchedCount: number;
} {
  return {
    date: r.day,
    provider: r.provider,
    payoutCount: r.payoutCount,
    txCount: r.txCount,
    grossAmount: r.gross,
    feeAmount: r.fee,
    netAmount: r.net,
    refundAmount: r.refund,
    matchedCount: r.matched,
    unmatchedCount: r.unmatched,
  };
}

/** UI-form for payout-line: { type, amount, ... } i stedet for { kind, grossAmount, ... }. */
export function toPayoutLineUi(l: PayoutLineDetail): {
  id: string;
  externalId: string | null;
  type: string;
  description: string | null;
  amount: number;
  feeAmount: number;
  netAmount: number;
  currency: string;
  occurredAt: string | null;
  paymentId: string | null;
  refundId: string | null;
  orderId: string | null;
  orderNumber: string | null;
  orderTotal: number | null;
} {
  return {
    id: l.id,
    externalId: l.externalId,
    type: l.kind,
    description: l.description,
    amount: l.grossAmount,
    feeAmount: l.feeAmount,
    netAmount: l.netAmount,
    currency: l.currency,
    occurredAt: l.occurredAt instanceof Date ? l.occurredAt.toISOString() : (l.occurredAt as unknown as string | null),
    paymentId: l.paymentId,
    refundId: l.refundId,
    orderId: l.orderId,
    orderNumber: l.orderNumber,
    orderTotal: l.orderTotal,
  };
}

export async function getDailyReconciliation(opts: {
  frontId?: string | null;
  fromDate: string;
  toDate: string;
}): Promise<DailyReconciliationRow[]> {
  const frontFilter = opts.frontId
    ? sql`AND front_id = ${opts.frontId}`
    : sql``;
  const rows = (await db.execute(sql`
    SELECT
      COALESCE(expected_arrival_date::text, period_start::text, created_at::date::text) AS day,
      provider,
      COUNT(*)::int AS payout_count,
      COALESCE(SUM(tx_count), 0)::int AS tx_count,
      COALESCE(SUM(gross_amount), 0)::bigint AS gross,
      COALESCE(SUM(fee_amount), 0)::bigint AS fee,
      COALESCE(SUM(net_amount), 0)::bigint AS net,
      COALESCE(SUM(refund_amount), 0)::bigint AS refund,
      COUNT(*) FILTER (WHERE bank_matched = TRUE)::int AS matched,
      COUNT(*) FILTER (WHERE bank_matched = FALSE)::int AS unmatched
    FROM provider_payouts
    WHERE COALESCE(expected_arrival_date, period_start, created_at::date)
      BETWEEN ${opts.fromDate}::date AND ${opts.toDate}::date
    ${frontFilter}
    GROUP BY day, provider
    ORDER BY day DESC, provider ASC
  `)).rows as Array<{
    day: string;
    provider: string;
    payout_count: number;
    tx_count: number;
    gross: string | number;
    fee: string | number;
    net: string | number;
    refund: string | number;
    matched: number;
    unmatched: number;
  }>;
  return rows.map((r) => ({
    day: r.day,
    provider: r.provider,
    payoutCount: Number(r.payout_count),
    txCount: Number(r.tx_count),
    gross: Number(r.gross),
    fee: Number(r.fee),
    net: Number(r.net),
    refund: Number(r.refund),
    matched: Number(r.matched),
    unmatched: Number(r.unmatched),
  }));
}

/**
 * Hovedjobb: kjører pull for alle aktive providers på alle fronter (samt
 * system-default null-front). Brukt fra scheduleren.
 */
export async function processPayoutSync(): Promise<SyncResult[]> {
  const results: SyncResult[] = [];
  // Finn alle (frontId, provider)-par som er aktive i payment_providers
  const providers = await db
    .select({ frontId: paymentProviders.frontId, provider: paymentProviders.provider })
    .from(paymentProviders)
    .where(eq(paymentProviders.isActive, true));

  // Hvis ingen rader: prøv likevel system-default Stripe (env-vars)
  const targets = providers.length > 0
    ? providers
    : [{ frontId: null as string | null, provider: "stripe" }];

  for (const t of targets) {
    try {
      if (t.provider === "stripe") {
        results.push(await syncStripePayouts({ frontId: t.frontId, lookbackDays: 14 }));
      } else if (t.provider === "klarna") {
        results.push(await syncKlarnaSettlements({ frontId: t.frontId, lookbackDays: 14 }));
      } else if (t.provider === "vipps") {
        results.push(await syncVippsPayouts({ frontId: t.frontId, lookbackDays: 14 }));
      }
    } catch (err: unknown) {
      logger.error(TAG, `payout sync ${t.provider}/${t.frontId ?? "default"} feilet`, {
        error: String(err),
      });
    }
  }
  return results;
}
