// Task #1868 — Diskriminert union for `subscriptions.metadata`.
//
// Hver PSP har sine egne påkrevde felter for å kunne fornye et abonnement
// uten at scheduler-en må gjette. Vi diskriminerer på `psp` slik at TypeScript
// og Zod tvinger frem riktige felter pr. leverandør:
//
//   - `vipps`  → `agreementId` (recurring agreement, må stå før første
//                 fornying — ellers feiler vi loud i stedet for å produsere
//                 en stille no-op).
//   - `stripe` → `customerId` + `subscriptionId` (Stripe-side recurring).
//   - `klarna` → `recurringToken` (Klarna gjenkjøps-token).
//   - `none`   → ingen PSP, fakturering håndteres utenfor (manuell/Vipps-
//                 engangs/3PL-only). Tillatt for legacy + interne piloter.
//
// `parse(...)` bruker vi før insert/update; `safeParse(...)` brukes der vi
// vil tolerere ukjent eldre data (gir en tydelig feilmelding i stedet for
// å kaste).
import { z } from "zod";

export const vippsSubscriptionMetadataSchema = z.object({
  psp: z.literal("vipps"),
  agreementId: z.string().min(1, "Vipps-abonnement krever agreementId"),
  // Frivillig — fyrer reconcile-jobben hvis vi vet siste charge.
  lastChargeId: z.string().min(1).optional(),
});

export const stripeSubscriptionMetadataSchema = z.object({
  psp: z.literal("stripe"),
  customerId: z.string().min(1),
  subscriptionId: z.string().min(1),
});

export const klarnaSubscriptionMetadataSchema = z.object({
  psp: z.literal("klarna"),
  recurringToken: z.string().min(1),
});

export const noneSubscriptionMetadataSchema = z.object({
  psp: z.literal("none"),
});

export const subscriptionMetadataSchema = z.discriminatedUnion("psp", [
  vippsSubscriptionMetadataSchema,
  stripeSubscriptionMetadataSchema,
  klarnaSubscriptionMetadataSchema,
  noneSubscriptionMetadataSchema,
]);

export type SubscriptionMetadata = z.infer<typeof subscriptionMetadataSchema>;
export type VippsSubscriptionMetadata = z.infer<typeof vippsSubscriptionMetadataSchema>;

// Backward-compat: tomt JSON-objekt (default fra DB) tolkes som `none`.
// Returnerer null hvis raw-data finnes men ikke matcher noen variant —
// caller bestemmer da om det er en hard feil eller en advarsel.
export function parseSubscriptionMetadata(
  raw: unknown,
): SubscriptionMetadata | null {
  if (raw === null || raw === undefined) return { psp: "none" };
  if (typeof raw === "object" && Object.keys(raw as object).length === 0) {
    return { psp: "none" };
  }
  const result = subscriptionMetadataSchema.safeParse(raw);
  return result.success ? result.data : null;
}

// Strikt validering — kaster hvis ikke gyldig. Brukes ved skriving fra
// admin-API-er og PSP-callbacks der vi krever korrekt form.
export function assertSubscriptionMetadata(raw: unknown): SubscriptionMetadata {
  return subscriptionMetadataSchema.parse(raw);
}
