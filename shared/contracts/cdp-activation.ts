// Task #3014 — Kontrakter for CDP-aktiveringslag.
//
// Definerer Zod-schemas for:
//   - ComputedTraits: returnert av /api/admin/cdp/traits/:customerId
//     og inkludert i Unified Profile API. Andre tjenester (storefront-
//     personalisering, e-post-motor, ads-konnektorer) skal kun lese
//     traits gjennom dette schema.
//   - CustomerEvent: normalisert event publisert på sanntids-bussen.
//   - DestinationActivationEvent: payload til server-side relay.
import { z } from "zod";

export const PREFERRED_CHANNELS = ["email", "sms", "push", "none"] as const;
export type PreferredChannel = (typeof PREFERRED_CHANNELS)[number];

export const computedTraitsSchema = z.object({
  customerId: z.string().min(1),
  tenantId: z.string().nullable(),
  profileId: z.string().nullable(),
  clvPredictedOre: z.number().int().nonnegative(),
  churnRisk: z.number().min(0).max(1),
  nextOrderAt: z.string().datetime().nullable(),
  preferredChannel: z.enum(PREFERRED_CHANNELS),
  rfmSegment: z.string().nullable(),
  segmentMemberships: z.array(z.string()),
  audienceMemberships: z.array(z.string()),
  extras: z.record(z.unknown()).default({}),
  updatedAt: z.string().datetime(),
});
export type ComputedTraits = z.infer<typeof computedTraitsSchema>;

// =====================================================================
// CustomerEvent — normalisert event på sanntids-bussen.
// =====================================================================
export const CUSTOMER_EVENT_NAMES = [
  "page_view",
  "product_view",
  "add_to_cart",
  "checkout_started",
  "checkout_step",
  "purchase",
  // Task #3034 — fraud-gate på konverterings-relay. `lead` brukes som
  // mellomledd når en faktura-ordre må holdes tilbake til den er betalt
  // (vi vil ikke gi ad-plattformene Purchase-signal før penger er på
  // konto). `purchase_excluded` er et NEGATIVT signal som sendes når en
  // tidligere rapportert kjøp viser seg å være svindel/chargeback/inkasso
  // — Meta/TikTok/Google/Klaviyo skal da trekke konverteringen ut av
  // attribusjons-/lookalike-modellene.
  "lead",
  "purchase_excluded",
  "subscription_started",
  "subscription_cancelled",
  "ticket_opened",
  "review_submitted",
  "consent_changed",
] as const;
export type CustomerEventName = (typeof CUSTOMER_EVENT_NAMES)[number];

export const customerEventSchema = z.object({
  eventId: z.string().min(1),         // dedupe mot pixel
  eventName: z.string().min(1),       // åpen for tilpasning, men known-list anbefalt
  tenantId: z.string().nullable(),
  frontId: z.string().nullable(),
  customerId: z.string().nullable(),
  profileId: z.string().nullable(),
  anonymousId: z.string().nullable(),
  identityKey: z.string().nullable(), // fingeravtrykk fra identity-graf
  occurredAt: z.string().datetime(),
  payload: z.record(z.unknown()).default({}),
  consent: z.object({
    marketing: z.boolean().default(false),
    tracking: z.boolean().default(false),
    personalization: z.boolean().default(false),
  }).default({ marketing: false, tracking: false, personalization: false }),
});
export type CustomerEvent = z.infer<typeof customerEventSchema>;

// =====================================================================
// Aktivering ut til en destinasjon.
// =====================================================================
export const destinationActivationEventSchema = customerEventSchema.extend({
  destinationId: z.string().min(1),
  destinationType: z.string().min(1),
  hashedEmail: z.string().nullable().optional(),
  hashedPhone: z.string().nullable().optional(),
  // currency + amount for purchase-konverteringer
  conversion: z.object({
    valueOre: z.number().int().nonnegative(),
    currency: z.string().length(3),
    orderId: z.string().min(1),
  }).nullable().default(null),
});
export type DestinationActivationEvent = z.infer<typeof destinationActivationEventSchema>;

// Hvilke purposes en gitt event krever før den får forlate huset.
export function requiredConsentForEvent(eventName: string): Array<keyof CustomerEvent["consent"]> {
  switch (eventName) {
    case "purchase":
    case "subscription_started":
    case "subscription_cancelled":
      // Transaksjonelle events — relay krever marketing-consent for ads-CAPI
      return ["marketing"];
    case "purchase_excluded":
      // Task #3034 — negativt signal må ALLTID kunne sendes selv om kunden
      // har trukket marketing-consent i mellomtiden. Hvis vi rapporterte
      // kjøpet originalt har vi allerede behandlingsgrunnlaget. Å unnlate
      // å trekke det tilbake ville gi feilbasert ad-attribusjon og
      // forurense lookalike-modeller.
      return [];
    case "lead":
      // Lead-fallback (faktura hold-back). Tracking-consent dekker dette
      // som et engasjements-signal, ikke en konvertering.
      return ["tracking"];
    case "page_view":
    case "product_view":
    case "add_to_cart":
    case "checkout_started":
    case "checkout_step":
      return ["tracking"];
    default:
      return ["marketing"];
  }
}
