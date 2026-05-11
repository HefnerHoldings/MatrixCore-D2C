// Task #1972 — Toll- og import-MVA-kalkyle ved PO-mottak fra ikke-EØS.
//
// Når en PO mottas fra et ikke-EØS-land, beregner vi toll og innførsels-MVA
// per SKU basert på `productHsCodes`-katalogen og lager et balansert bilag
// i `accounting_entries` etter NS 4102. Idempotent pr. mottak via
// UNIQUE(receipt_id) på `customs_entries`.
//
// Bilagsstruktur (norsk MVA-praksis ved import):
//   Dr 4290 (Toll/innførselskostnader) / Cr 2410 (Toll- og innførsels-gjeld)
//   Dr 2710 (Inngående mva ved innførsel) / Cr 2711 (Utgående mva ved innførsel)
// Beløpet er null-sum pr. side (debet = kredit) så bilaget balanserer.
// Inngående/utgående innførsels-MVA er nullsum-prinsippet — den faktiske
// likviditetspåvirkningen kommer ved tollbehandling og er utenfor scope.

import { db } from "../db";
import { sql, eq, inArray } from "drizzle-orm";
import {
  purchaseOrders,
  purchaseOrderLines,
  poReceipts,
  productHsCodes,
  customsEntries,
  suppliers,
  type PurchaseOrder,
  type PoReceipt,
  type ProductHsCode,
} from "@shared/schema/inventory-ext";
import { accountingEntries } from "@shared/schema";
import { getPeriodForDate, assertPeriodOpen } from "./accounting/periods";
import { assignNextVoucherNumber } from "./accounting/voucher-seq";
import { logger } from "../logger";

const TAG = "CustomsCalc";

// EØS = EU + IS, LI, NO. Innførsel fra disse trigger ikke toll-bilag.
const EEA_COUNTRIES = new Set([
  "AT","BE","BG","HR","CY","CZ","DK","EE","FI","FR","DE","GR","HU","IE","IT",
  "LV","LT","LU","MT","NL","PL","PT","RO","SK","SI","ES","SE",
  "IS","LI","NO",
]);

export function isEeaCountry(code: string | null | undefined): boolean {
  if (!code) return true; // Ukjent land = anta innenlands (no-op)
  return EEA_COUNTRIES.has(code.toUpperCase());
}

export interface CustomsCalcLine {
  sku: string;
  hsCode: string | null;
  qty: number;
  lineValueOre: number;
  dutyRatePct: number;
  vatRatePct: number;
  dutyOre: number;
  vatOre: number;
}

export interface CustomsCalcResult {
  totalCustomsValueOre: number;
  totalDutyOre: number;
  totalVatOre: number;
  hsBreakdown: CustomsCalcLine[];
  hasMissingHsCode: boolean;
}

/**
 * Beregner toll + import-MVA for et mottak. Tariff-grunnlaget allokeres
 * proporsjonalt fra `customsValueOre` på PO-en til hver linje basert på
 * (qty × unitPriceOre) — slik at SKUer uten unit-pris (gratis-prøver) ikke
 * får tollverdi tilegnet.
 */
export function calcCustomsForReceipt(
  customsValueOre: number,
  poLines: Array<{ id: string; sku: string; quantity: number; unitPriceOre: number }>,
  receiptLines: Array<{ lineId: string; sku: string; quantity: number }>,
  hsByMap: Map<string, ProductHsCode>,
): CustomsCalcResult {
  const poLineById = new Map(poLines.map((l) => [l.id, l]));
  const totalLineValueOre = poLines.reduce((s, l) => s + l.quantity * l.unitPriceOre, 0);

  let totalDuty = 0;
  let totalVat = 0;
  let hasMissing = false;
  const breakdown: CustomsCalcLine[] = [];

  for (const r of receiptLines) {
    const poLine = poLineById.get(r.lineId);
    if (!poLine) continue;
    // Andel av tollverdien denne linjen bærer (proporsjonal allokering).
    const lineFullValue = poLine.quantity * poLine.unitPriceOre;
    const share = totalLineValueOre > 0 ? lineFullValue / totalLineValueOre : 0;
    // Allokert tollverdi for HELE linjen, deretter prorateres til mottatt qty.
    const allocatedFull = Math.round(customsValueOre * share);
    const lineCustomsValue = poLine.quantity > 0
      ? Math.round(allocatedFull * (r.quantity / poLine.quantity))
      : 0;

    const hs = hsByMap.get(r.sku);
    if (!hs) hasMissing = true;
    const dutyRate = hs?.dutyRatePct ?? 0;
    const vatRate = hs?.vatRatePct ?? 25;
    const dutyOre = Math.round(lineCustomsValue * dutyRate / 100);
    // Norsk import-MVA: grunnlag = tollverdi + toll.
    const vatOre = Math.round((lineCustomsValue + dutyOre) * vatRate / 100);

    breakdown.push({
      sku: r.sku,
      hsCode: hs?.hsCode ?? null,
      qty: r.quantity,
      lineValueOre: lineCustomsValue,
      dutyRatePct: dutyRate,
      vatRatePct: vatRate,
      dutyOre,
      vatOre,
    });
    totalDuty += dutyOre;
    totalVat += vatOre;
  }

  return {
    totalCustomsValueOre: breakdown.reduce((s, b) => s + b.lineValueOre, 0),
    totalDutyOre: totalDuty,
    totalVatOre: totalVat,
    hsBreakdown: breakdown,
    hasMissingHsCode: hasMissing,
  };
}

export interface PostCustomsResult {
  posted: boolean;
  reason?: string;
  voucherNumber?: string;
  customsEntryId?: string;
  dutyOre?: number;
  vatOre?: number;
}

/**
 * Hovedinntak fra PO-receipt-route. Sjekker om PO-en kvalifiserer for
 * toll-bilag (ikke-EØS + customs_value_ore satt), beregner og bokfører.
 * Idempotent pr. receiptId via UNIQUE-indeksen.
 */
export async function postCustomsEntryForReceipt(args: {
  po: PurchaseOrder;
  receipt: PoReceipt;
  receiptLines: Array<{ lineId: string; sku: string; quantity: number }>;
  occurredAt?: Date;
}): Promise<PostCustomsResult> {
  const { po, receipt, receiptLines } = args;
  const occurredAt = args.occurredAt ?? new Date();

  if (!po.customsValueOre || po.customsValueOre <= 0) {
    return { posted: false, reason: "no_customs_value" };
  }

  // Avgjør EØS-status: incoterm DDP eller supplier-land i EØS = ingen toll-bilag.
  let supplierCountry: string | null = null;
  if (po.supplierId) {
    const [s] = await db.select({ country: suppliers.country })
      .from(suppliers).where(eq(suppliers.id, po.supplierId)).limit(1);
    supplierCountry = s?.country ?? null;
  }
  if (isEeaCountry(supplierCountry)) {
    return { posted: false, reason: `eea_supplier:${supplierCountry ?? "unknown"}` };
  }

  // Idempotens-sjekk.
  const [existing] = await db.select({ id: customsEntries.id, voucherNumber: customsEntries.voucherNumber })
    .from(customsEntries).where(eq(customsEntries.receiptId, receipt.id)).limit(1);
  if (existing) {
    return {
      posted: false,
      reason: "already_posted",
      voucherNumber: existing.voucherNumber ?? undefined,
      customsEntryId: existing.id,
    };
  }

  // Hent PO-linjer + HS-koder.
  const poLines = await db.select().from(purchaseOrderLines)
    .where(eq(purchaseOrderLines.purchaseOrderId, po.id));
  const skus = receiptLines.map((l) => l.sku);
  const hsRows = skus.length
    ? await db.select().from(productHsCodes).where(inArray(productHsCodes.sku, skus))
    : [];
  const hsByMap = new Map(hsRows.map((h) => [h.sku, h]));

  const calc = calcCustomsForReceipt(po.customsValueOre, poLines, receiptLines, hsByMap);

  if (calc.totalDutyOre === 0 && calc.totalVatOre === 0) {
    // Ingen toll/MVA å bokføre — registrér likevel customs_entries-rad
    // for audit-spor (viser at vi vurderte og fant null).
    const [created] = await db.insert(customsEntries).values({
      purchaseOrderId: po.id,
      receiptId: receipt.id,
      customsValueOre: po.customsValueOre,
      customsCurrency: po.customsCurrency ?? "NOK",
      dutyOre: 0,
      vatOre: 0,
      hsBreakdown: calc.hsBreakdown,
    }).returning();
    return { posted: false, reason: "zero_duty_and_vat", customsEntryId: created.id };
  }

  // Bokfør i åpen periode.
  const period = await getPeriodForDate(occurredAt);
  await assertPeriodOpen(period.id);
  const voucher = await assignNextVoucherNumber(occurredAt.getUTCFullYear());
  const entryDate = occurredAt.toISOString().slice(0, 10);
  const desc = `Innførsel ${po.poNumber}`;

  const inserts: Array<typeof accountingEntries.$inferInsert> = [];
  if (calc.totalDutyOre > 0) {
    inserts.push({
      periodId: period.id, entryDate, voucherNumber: voucher,
      account: "4290",
      debit: calc.totalDutyOre, credit: 0,
      description: `${desc} — toll`,
      dimensionFront: null,
    });
    inserts.push({
      periodId: period.id, entryDate, voucherNumber: voucher,
      account: "2410",
      debit: 0, credit: calc.totalDutyOre,
      description: `${desc} — toll-gjeld`,
      dimensionFront: null,
    });
  }
  if (calc.totalVatOre > 0) {
    inserts.push({
      periodId: period.id, entryDate, voucherNumber: voucher,
      account: "2710",
      debit: calc.totalVatOre, credit: 0,
      description: `${desc} — inngående mva innførsel`,
      dimensionFront: null,
    });
    inserts.push({
      periodId: period.id, entryDate, voucherNumber: voucher,
      account: "2711",
      debit: 0, credit: calc.totalVatOre,
      description: `${desc} — utgående mva innførsel`,
      dimensionFront: null,
    });
  }

  // Verifiser balanse før insert.
  const sumDebit = inserts.reduce((s, r) => s + (r.debit ?? 0), 0);
  const sumCredit = inserts.reduce((s, r) => s + (r.credit ?? 0), 0);
  if (sumDebit !== sumCredit) {
    throw new Error(`Customs voucher ${voucher} unbalanced: debet=${sumDebit} credit=${sumCredit}`);
  }

  await db.insert(accountingEntries).values(inserts);
  const [created] = await db.insert(customsEntries).values({
    purchaseOrderId: po.id,
    receiptId: receipt.id,
    customsValueOre: po.customsValueOre,
    customsCurrency: po.customsCurrency ?? "NOK",
    dutyOre: calc.totalDutyOre,
    vatOre: calc.totalVatOre,
    hsBreakdown: calc.hsBreakdown,
    voucherNumber: voucher,
    accountingPeriodId: period.id,
  }).returning();

  logger.info(TAG, `customs voucher ${voucher} posted`, {
    poNumber: po.poNumber, receiptId: receipt.id,
    dutyOre: calc.totalDutyOre, vatOre: calc.totalVatOre,
    missingHsCode: calc.hasMissingHsCode,
  });

  return {
    posted: true,
    voucherNumber: voucher,
    customsEntryId: created.id,
    dutyOre: calc.totalDutyOre,
    vatOre: calc.totalVatOre,
  };
}
