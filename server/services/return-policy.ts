// Task #2003 (RR-1) — Konfig-foundation for selvbetjent retur. Lagres i
// system_settings under nøkkelen RETURN_POLICY. Default er kjørbar uten
// admin-konfig; admin-UI for redigering kommer i RR-2.

import { z } from "zod";
import { storage } from "../storage";
import { SYSTEM_SETTING_KEYS } from "@shared/schema";
import { logger } from "../logger";
import { DEFAULT_RETURN_METHOD_RULES, RETURN_METHODS } from "./return-method";

const TAG = "ReturnPolicy";

export const returnPolicySchema = z.object({
  // Norsk angrerettlov: 14 dager fra mottak. Konfigurerbar for fronter
  // som vil tilby utvidet angrefrist som markedsføring.
  withdrawalWindowDays: z.number().int().min(7).max(365).default(14),
  // Reklamasjonsfrist (norsk forbrukerlov: 2 år / 5 år for varige varer).
  // Vi defaulter til 2 år; lengre vinduer kan settes per front.
  warrantyWindowDays: z.number().int().min(30).max(365 * 6).default(730),
  // Bilde obligatorisk for reklamasjon? Default true — uten bilde blir
  // RR-2-saksbehandlingen vesentlig vanskeligere og vi vil pushe kunden
  // til å laste opp før innsending.
  requirePhotoForReklamasjon: z.boolean().default(true),
  // Fraud-flagg: ≥ N returer fra samme identifikator (kunde/email/telefon)
  // de siste 90 dagene markerer saken for manuell review.
  fraudFlagThreshold90d: z.number().int().min(2).max(20).default(3),
  // Maks bilde-størrelse (MB) for opplasting.
  maxPhotoSizeMb: z.number().int().min(1).max(50).default(10),
  // Task #2004 (RR-2) — auto-decision-motor terskler.
  autoApproveMaxAmountOre: z.number().int().min(0).max(1_000_000_000).default(500_000),
  softFlagLargeOrderOre: z.number().int().min(0).max(1_000_000_000).default(300_000),
  historicalReturnsSoftFlag: z.number().int().min(2).max(50).default(3),
  snoozeIntervalHours: z.number().int().min(1).max(168).default(6),
  snoozeMaxRetries: z.number().int().min(1).max(20).default(4),
  // Task #2005 (RR-3) — retur-frakt-policy. customer_pays trekker
  // returShippingFlatOre fra refund. conditional_above_amount betyr
  // "vi betaler hvis ordrebeløp ≥ freeReturnThresholdOre".
  returnShippingPolicy: z
    .enum(["customer_pays", "we_pay", "conditional_above_amount"])
    .default("we_pay"),
  returnShippingFlatOre: z.number().int().min(0).max(100000).default(7900),
  freeReturnThresholdOre: z.number().int().min(0).default(50000),
  // Idempotens-cache TTL for refund-endepunktet (timer).
  refundIdempotencyTtlHours: z.number().int().min(1).max(168).default(24),
  // Task #2006 (RR-4) — auto-utløp av returer:
  // - approvedExpiryDays: kunden har N dager fra approve på å sende
  //   pakken (status='approved' eller 'in_transit' uten 'received')
  //   før vi auto-flipper til 'expired' og varsler kunden.
  // - inTransitStaleDays: pakken er sendt men har ikke nådd lager
  //   etter N dager → opprett admin-alert for manuell sjekk.
  approvedExpiryDays: z.number().int().min(7).max(180).default(21),
  inTransitStaleDays: z.number().int().min(7).max(180).default(30),
  // Task #2006 (RR-4) — regel-basert valg av retur-metode. Reglene
  // evalueres i rekkefølge; første match vinner. Tom liste = bruk
  // DEFAULT_RETURN_METHOD_RULES. `availableMethods` styrer hvilke
  // metoder som faktisk er teknisk tilgjengelige akkurat nå (kan
  // skrus av per front hvis transportør ikke støtter en metode).
  methodRules: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        label: z.string().min(1).max(200),
        method: z.enum(["printable_label", "dropoff_qr", "pickup_at_home", "mail_to_address"]),
        maxWeightGrams: z.number().int().min(0).nullable().optional(),
        maxOrderValueOre: z.number().int().min(0).nullable().optional(),
        minOrderValueOre: z.number().int().min(0).nullable().optional(),
        requireCustomerTag: z.string().min(1).max(64).nullable().optional(),
      }),
    )
    .default([]),
  availableMethods: z
    .array(z.enum(["printable_label", "dropoff_qr", "pickup_at_home", "mail_to_address"]))
    .default(["printable_label", "dropoff_qr", "pickup_at_home", "mail_to_address"]),
  updatedAt: z.string().optional(),
  updatedBy: z.string().nullable().optional(),
});
export type ReturnPolicy = z.infer<typeof returnPolicySchema>;

export const returnPolicyInputSchema = returnPolicySchema
  .omit({ updatedAt: true, updatedBy: true })
  .partial();
export type ReturnPolicyInput = z.infer<typeof returnPolicyInputSchema>;

export const DEFAULT_RETURN_POLICY: ReturnPolicy = {
  withdrawalWindowDays: 14,
  warrantyWindowDays: 730,
  requirePhotoForReklamasjon: true,
  fraudFlagThreshold90d: 3,
  maxPhotoSizeMb: 10,
  autoApproveMaxAmountOre: 500_000,
  softFlagLargeOrderOre: 300_000,
  historicalReturnsSoftFlag: 3,
  snoozeIntervalHours: 6,
  snoozeMaxRetries: 4,
  returnShippingPolicy: "we_pay",
  returnShippingFlatOre: 7900,
  freeReturnThresholdOre: 50000,
  refundIdempotencyTtlHours: 24,
  approvedExpiryDays: 21,
  inTransitStaleDays: 30,
  methodRules: DEFAULT_RETURN_METHOD_RULES,
  availableMethods: [...RETURN_METHODS],
};

export async function getReturnPolicy(): Promise<ReturnPolicy> {
  try {
    const raw = await storage.getSystemSetting<unknown>(SYSTEM_SETTING_KEYS.RETURN_POLICY);
    if (!raw) return { ...DEFAULT_RETURN_POLICY };
    const parsed = returnPolicySchema.safeParse(raw);
    if (!parsed.success) {
      logger.warn(TAG, "Lagret return_policy validerte ikke — bruker default", {
        issues: parsed.error.flatten(),
      });
      return { ...DEFAULT_RETURN_POLICY };
    }
    return parsed.data;
  } catch (err) {
    logger.error(TAG, "Kunne ikke hente return_policy — bruker default", { error: String(err) });
    return { ...DEFAULT_RETURN_POLICY };
  }
}

export async function updateReturnPolicy(
  patch: ReturnPolicyInput,
  updatedBy: string | null = null,
): Promise<ReturnPolicy> {
  const current = await getReturnPolicy();
  const next: ReturnPolicy = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
  const validated = returnPolicySchema.parse(next);
  await storage.setSystemSetting(SYSTEM_SETTING_KEYS.RETURN_POLICY, validated);
  return validated;
}
