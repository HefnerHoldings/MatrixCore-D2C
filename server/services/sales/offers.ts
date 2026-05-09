// Salgs-tilbud (sales_offers) — domain helpers. Beregner totaler, validerer
// linjer, og bygger ordre-konvertering. Holder seg uavhengig av Express-
// laget slik at vi kan kalle det fra både admin-routes og evt. CLI/cron.

import { z } from "zod";

export const offerLineSchema = z.object({
  sku: z.string().nullable().optional(),
  productSlug: z.string().nullable().optional(),
  productName: z.string().min(1),
  qty: z.number().int().positive(),
  // I øre, eks. mva.
  unitPriceExVat: z.number().int().nonnegative(),
  vatRate: z.number().int().min(0).max(50).default(25),
  // Beregnes om ikke oppgitt.
  sumIncVat: z.number().int().optional(),
});

export type OfferLine = z.infer<typeof offerLineSchema>;

export interface OfferTotals {
  subtotalExVat: number;
  vatTotal: number;
  totalIncVat: number;
  vatBreakdown: Array<{ rate: number; base: number; vat: number }>;
}

export function computeOfferTotals(lines: OfferLine[]): OfferTotals {
  const byRate = new Map<number, { base: number; vat: number }>();
  for (const l of lines) {
    const base = l.unitPriceExVat * l.qty;
    const rate = l.vatRate ?? 25;
    const vat = Math.round((base * rate) / 100);
    const cur = byRate.get(rate) ?? { base: 0, vat: 0 };
    cur.base += base;
    cur.vat += vat;
    byRate.set(rate, cur);
  }
  let subtotalExVat = 0;
  let vatTotal = 0;
  const breakdown: Array<{ rate: number; base: number; vat: number }> = [];
  for (const [rate, agg] of byRate.entries()) {
    subtotalExVat += agg.base;
    vatTotal += agg.vat;
    breakdown.push({ rate, base: agg.base, vat: agg.vat });
  }
  breakdown.sort((a, b) => b.rate - a.rate);
  return { subtotalExVat, vatTotal, totalIncVat: subtotalExVat + vatTotal, vatBreakdown: breakdown };
}

export const createOfferInputSchema = z.object({
  customerId: z.string().nullable().optional(),
  customerName: z.string().min(1),
  customerEmail: z.string().email().nullable().optional(),
  customerPhone: z.string().nullable().optional(),
  customerCompanyName: z.string().nullable().optional(),
  customerOrgNumber: z.string().nullable().optional(),
  customerAddress: z.string().nullable().optional(),
  customerZipCode: z.string().nullable().optional(),
  customerCity: z.string().nullable().optional(),
  customerCountryCode: z.string().length(2).default("NO"),
  frontId: z.string().nullable().optional(),
  kind: z.enum(["quote", "draft_order"]).default("quote"),
  lines: z.array(offerLineSchema).min(1),
  vatTreatment: z.enum(["standard", "oss", "ioss", "reverse_charge", "exempt"]).default("standard"),
  ossScheme: z.enum(["oss", "ioss"]).nullable().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  paymentMethod: z.enum(["invoice", "stripe", "vipps", "klarna"]).default("invoice"),
  paymentTerms: z.enum(["net14", "net30", "prepaid"]).default("net14"),
  paymentLinkUrl: z.string().url().nullable().optional(),
  notes: z.string().nullable().optional(),
  internalNotes: z.string().nullable().optional(),
});

export type CreateOfferInput = z.infer<typeof createOfferInputSchema>;

/**
 * Task #1940 — Strikt valideringsskjema for PATCH /api/admin/sales/offers/:id.
 *
 * Vi godtar KUN feltene som det er trygt å la admin endre. ID, token,
 * convertedOrderId, convertedInvoiceId og status får IKKE endres via
 * PATCH — disse styres av lifecycle-endepunktene (/send, /cancel,
 * /convert, public/accept) og av cron-en som setter `expired`. Hvis vi
 * lot status/conversion-feltene komme rett gjennom kunne en admin
 * "rulle tilbake" et akseptert tilbud og ende opp med dobbel-fakturering
 * eller dangling order/invoice.
 *
 * `lines` aksepteres her, men route-handleren MÅ rebake totalene via
 * `computeOfferTotals` slik at subtotalExVat/vatTotal/totalIncVat alltid
 * stemmer med linjene. Body-totaler ignoreres bevisst.
 */
export const updateOfferInputSchema = z.object({
  customerId: z.string().nullable().optional(),
  customerName: z.string().min(1).optional(),
  customerEmail: z.string().email().nullable().optional(),
  customerPhone: z.string().nullable().optional(),
  customerCompanyName: z.string().nullable().optional(),
  customerOrgNumber: z.string().nullable().optional(),
  customerAddress: z.string().nullable().optional(),
  customerZipCode: z.string().nullable().optional(),
  customerCity: z.string().nullable().optional(),
  customerCountryCode: z.string().length(2).optional(),
  frontId: z.string().nullable().optional(),
  kind: z.enum(["quote", "draft_order"]).optional(),
  lines: z.array(offerLineSchema).min(1).optional(),
  vatTreatment: z.enum(["standard", "oss", "ioss", "reverse_charge", "exempt"]).optional(),
  ossScheme: z.enum(["oss", "ioss"]).nullable().optional(),
  expiresAt: z.union([z.string().datetime(), z.date()]).nullable().optional(),
  paymentMethod: z.enum(["invoice", "stripe", "vipps", "klarna"]).optional(),
  paymentTerms: z.enum(["net14", "net30", "prepaid"]).optional(),
  paymentLinkUrl: z.string().url().nullable().optional(),
  notes: z.string().nullable().optional(),
  internalNotes: z.string().nullable().optional(),
}).strict();

export type UpdateOfferInput = z.infer<typeof updateOfferInputSchema>;

/**
 * Validerer norsk org.nr: 9 siffer, MOD-11 sjekksum med vekt-sekvens
 * 3-2-7-6-5-4-3-2. Returnerer normalisert (siffer-only) form ved suksess.
 */
export function validateNorwegianOrgNumber(input: string): { ok: true; normalized: string } | { ok: false; reason: string } {
  const digits = input.replace(/\D/g, "");
  if (digits.length !== 9) return { ok: false, reason: "Org.nr må være 9 siffer" };
  const weights = [3, 2, 7, 6, 5, 4, 3, 2];
  let sum = 0;
  for (let i = 0; i < 8; i++) sum += weights[i] * Number(digits[i]);
  const rem = sum % 11;
  const check = rem === 0 ? 0 : 11 - rem;
  if (check === 10) return { ok: false, reason: "Ugyldig kontrollsiffer" };
  if (check !== Number(digits[8])) return { ok: false, reason: "Org.nr har feil kontrollsiffer" };
  return { ok: true, normalized: digits };
}

/**
 * Default frist for et tilbud (14 dager). Brukes når caller ikke spesifiserer.
 */
export function defaultOfferExpiry(): Date {
  const d = new Date();
  d.setDate(d.getDate() + 14);
  return d;
}

/**
 * Bygg public URL for et tilbud. Kunden bruker denne for å se og akseptere.
 * Bruker miljøets BASE_URL hvis satt, ellers relativ /tilbud/:token.
 */
export function buildOfferPublicUrl(token: string, baseUrl?: string): string {
  const base = baseUrl ?? process.env.PUBLIC_BASE_URL ?? "";
  const path = `/tilbud/${token}`;
  if (!base) return path;
  return `${base.replace(/\/+$/, "")}${path}`;
}
