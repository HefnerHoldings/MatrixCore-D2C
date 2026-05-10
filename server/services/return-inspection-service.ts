// Task #2005 (RR-3) — Refund-kalkulator + side-effekter for retur.
//
// Ren, testbar `calculateRefundForInspection()` som tar
// (withdrawalRequest, inspection, policy, returnShippingPolicy) og
// returnerer beregnet refund-sum i øre. Brukes både fra inspector-
// skjermen (vis preview til lager) og fra POST-/PATCH-rutene som
// faktisk hard-gater refund.

import { db } from "../db";
import { sql, eq, and } from "drizzle-orm";
import { returnPolicies, withdrawalRequests, orders } from "@shared/schema";
import { getReturnPolicy, type ReturnPolicy as ReturnPolicySettings } from "./return-policy";
import { ensureReturnInspectionTables } from "./return-inspection-ensure";
import { logger } from "../logger";

const TAG = "ReturnInspectionService";

export type ConditionCode = "as_new" | "used" | "damaged" | "incomplete";

export interface CalcInput {
  baseAmountOre: number;          // refund-grunnlaget (full ordre eller sum av valgte linjer)
  conditionCode: ConditionCode;
  productCategory?: string | null;
  orderTotalOre?: number;         // for conditional_above_amount-vurdering
  // Hvis admin overstyrer policy-fee — tar precedens.
  manualRestockingFeeOre?: number | null;
}

export interface CalcResult {
  baseAmountOre: number;
  refundPct: number;
  restockingFeePct: number;
  restockingFeeOre: number;
  returnShippingDeductionOre: number;
  calculatedRefundOre: number;
  appliedPolicy: {
    conditionCode: ConditionCode;
    productCategory: string | null;
    restockingFeePct: number;
    refundPct: number;
    returnShippingPolicy: string;
    returnShippingFlatOre: number;
    freeReturnThresholdOre: number;
  };
}

// Henter mest spesifikk policy-rad: først (condition + kategori), så
// (condition + NULL = default for kategorien).
export async function findReturnPolicy(
  conditionCode: ConditionCode,
  productCategory: string | null,
): Promise<{ restockingFeePct: number; refundPct: number; productCategory: string | null }> {
  await ensureReturnInspectionTables();
  if (productCategory) {
    const [hit] = await db
      .select()
      .from(returnPolicies)
      .where(
        and(
          eq(returnPolicies.conditionCode, conditionCode),
          eq(returnPolicies.productCategory, productCategory),
          eq(returnPolicies.active, true),
        ),
      )
      .limit(1);
    if (hit) {
      return { restockingFeePct: hit.restockingFeePct, refundPct: hit.refundPct, productCategory: hit.productCategory };
    }
  }
  const [def] = await db
    .select()
    .from(returnPolicies)
    .where(
      and(
        eq(returnPolicies.conditionCode, conditionCode),
        sql`${returnPolicies.productCategory} IS NULL`,
        eq(returnPolicies.active, true),
      ),
    )
    .limit(1);
  if (def) {
    return { restockingFeePct: def.restockingFeePct, refundPct: def.refundPct, productCategory: null };
  }
  // Hard-coded fallback hvis seed ikke har kjørt.
  const fallbacks: Record<ConditionCode, { restockingFeePct: number; refundPct: number }> = {
    as_new:     { restockingFeePct: 0,   refundPct: 100 },
    used:       { restockingFeePct: 30,  refundPct: 100 },
    damaged:    { restockingFeePct: 0,   refundPct: 0   },
    incomplete: { restockingFeePct: 100, refundPct: 0   },
  };
  return { ...fallbacks[conditionCode], productCategory: null };
}

export async function calculateRefundForInspection(input: CalcInput): Promise<CalcResult> {
  const settings = await getReturnPolicy();
  const policy = await findReturnPolicy(input.conditionCode, input.productCategory ?? null);

  const base = Math.max(0, Math.round(input.baseAmountOre));
  const refundPct = clampPct(policy.refundPct);
  const restockingFeePct = clampPct(policy.restockingFeePct);

  // Refund etter prosent.
  const afterRefundPct = Math.round((base * refundPct) / 100);

  // Restocking fee: enten manuell overstyring eller policy-prosent av
  // refund-grunnlaget. Manuell verdi vinner.
  const restockingFeeOre = Math.max(
    0,
    input.manualRestockingFeeOre != null
      ? Math.round(input.manualRestockingFeeOre)
      : Math.round((base * restockingFeePct) / 100),
  );

  // Retur-frakt-trekk.
  const returnShippingDeductionOre = computeReturnShippingDeduction(
    settings,
    input.orderTotalOre ?? base,
  );

  const calculatedRefundOre = Math.max(
    0,
    afterRefundPct - restockingFeeOre - returnShippingDeductionOre,
  );

  return {
    baseAmountOre: base,
    refundPct,
    restockingFeePct,
    restockingFeeOre,
    returnShippingDeductionOre,
    calculatedRefundOre,
    appliedPolicy: {
      conditionCode: input.conditionCode,
      productCategory: policy.productCategory,
      restockingFeePct,
      refundPct,
      returnShippingPolicy: settings.returnShippingPolicy,
      returnShippingFlatOre: settings.returnShippingFlatOre,
      freeReturnThresholdOre: settings.freeReturnThresholdOre,
    },
  };
}

function clampPct(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

export function computeReturnShippingDeduction(
  settings: ReturnPolicySettings,
  orderTotalOre: number,
): number {
  switch (settings.returnShippingPolicy) {
    case "we_pay":
      return 0;
    case "customer_pays":
      return Math.max(0, settings.returnShippingFlatOre);
    case "conditional_above_amount":
      return orderTotalOre >= settings.freeReturnThresholdOre
        ? 0
        : Math.max(0, settings.returnShippingFlatOre);
    default:
      return 0;
  }
}

// Hent base-amount fra withdrawal_request: bruk `proposedRefundAmount`
// hvis satt (delvis retur), ellers ordrens orderValue.
export async function resolveBaseAmountForRequest(
  withdrawalRequestId: string,
): Promise<{ baseAmountOre: number; orderTotalOre: number; orderId: string } | null> {
  const [req] = await db
    .select()
    .from(withdrawalRequests)
    .where(eq(withdrawalRequests.id, withdrawalRequestId))
    .limit(1);
  if (!req) return null;
  const [order] = await db
    .select()
    .from(orders)
    .where(eq(orders.id, req.orderId))
    .limit(1);
  const orderTotalOre = Number(order?.orderValue ?? 0);
  const proposed = Number(req.proposedRefundAmount ?? 0);
  const baseAmountOre = proposed > 0 ? proposed : orderTotalOre;
  return { baseAmountOre, orderTotalOre, orderId: req.orderId };
}

// Hjelper for hard-gate i POST /api/admin/refunds. Returnerer
// inspeksjonen som matcher ordren, med status='ready_for_refund'
// (eller 'received_inspecting' hvis admin tvinger gjennom).
export async function findReadyInspectionForOrder(orderId: string): Promise<{
  id: string;
  withdrawalRequestId: string;
  conditionCode: string;
  calculatedRefundOre: number;
  status: string;
} | null> {
  await ensureReturnInspectionTables();
  const result = (await db.execute<{
    id: string;
    withdrawal_request_id: string;
    condition_code: string;
    calculated_refund_ore: number;
    status: string;
  }>(sql`
    -- RR-3 hard-gate: kun finaliserte inspeksjoner (ready_for_refund)
    -- kvalifiserer for refund. 'received_inspecting' (kladd) og
    -- 'disputed' (skadet) blokkeres bevisst — admin må ferdigstille
    -- eller løse tvisten før refund kan kreditteres.
    SELECT id, withdrawal_request_id, condition_code, calculated_refund_ore, status
    FROM return_inspection
    WHERE order_id = ${orderId}
      AND status = 'ready_for_refund'
      AND calculated_refund_ore IS NOT NULL
    ORDER BY inspected_at DESC NULLS LAST, created_at DESC
    LIMIT 1
  `)) as unknown as { rows: Array<{
    id: string;
    withdrawal_request_id: string;
    condition_code: string;
    calculated_refund_ore: number;
    status: string;
  }> };
  const row = result.rows?.[0];
  if (!row) return null;
  return {
    id: row.id,
    withdrawalRequestId: row.withdrawal_request_id,
    conditionCode: row.condition_code,
    calculatedRefundOre: Number(row.calculated_refund_ore ?? 0),
    status: row.status,
  };
}

// Logger uten å kaste — brukes i side-effekt-flyten der vi ikke vil
// velte hovedtransaksjonen pga. en sub-feil.
export function logReturnInspectionWarning(msg: string, ctx: Record<string, unknown>): void {
  logger.warn(TAG, msg, ctx);
}
