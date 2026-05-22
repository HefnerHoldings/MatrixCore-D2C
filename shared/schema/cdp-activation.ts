// Task #3014 — CDP-aktiveringslag.
//
// Tre nye tabeller:
//   - traits_snapshot: reaktivt oppdatert snapshot av Computed Traits
//     pr. (tenant, customerId). Skrives av RFM-/CLV-/segment-jobber og
//     leses av /api/admin/cdp/traits/:customerId.
//   - cdp_customer_event_outbox: outbox-mønster. Hver kunde-handling
//     committes hit i samme tx som domene-skrivingen, og en publisher
//     plukker dem opp og NOTIFY-er på `cdp_customer_events`-kanalen.
//   - cdp_destination_metrics: per (tenant, destinationId) rullende
//     telling av events sendt/dropped/feilet + latens-percentiler.
import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  timestamp,
  integer,
  jsonb,
  index,
  uniqueIndex,
  bigint,
} from "drizzle-orm/pg-core";

export const traitsSnapshot = pgTable("traits_snapshot", {
  tenantId: varchar("tenant_id").notNull().default("__null__"),
  customerId: varchar("customer_id").notNull(),
  profileId: varchar("profile_id"),
  clvPredictedOre: bigint("clv_predicted_ore", { mode: "number" }).default(0).notNull(),
  churnRisk: integer("churn_risk").default(0).notNull(), // 0–100
  nextOrderAt: timestamp("next_order_at"),
  preferredChannel: text("preferred_channel"), // 'email' | 'sms' | 'push' | 'none'
  rfmSegment: text("rfm_segment"),
  segmentMemberships: jsonb("segment_memberships")
    .$type<string[]>().default(sql`'[]'::jsonb`).notNull(),
  audienceMemberships: jsonb("audience_memberships")
    .$type<string[]>().default(sql`'[]'::jsonb`).notNull(),
  extras: jsonb("extras").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("traits_snapshot_unique_idx").on(t.tenantId, t.customerId),
  index("traits_snapshot_profile_idx").on(t.profileId),
  index("traits_snapshot_updated_idx").on(t.updatedAt),
]);

export type TraitsSnapshot = typeof traitsSnapshot.$inferSelect;

// =====================================================================
// cdp_customer_event_outbox — outbox-pattern.
//
// Skrives i samme transaksjon som domene-handlingen (purchase, cart-add,
// review etc.). Publisher tråden plukker `processed_at IS NULL`-rader
// og publiserer på `cdp_customer_events`-kanalen via cache-transport.
// =====================================================================
export const cdpCustomerEventOutbox = pgTable("cdp_customer_event_outbox", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id"),
  customerId: varchar("customer_id"),
  profileId: varchar("profile_id"),
  anonymousId: varchar("anonymous_id"),
  eventName: text("event_name").notNull(),
  eventId: text("event_id").notNull(), // dedupe-nøkkel mot pixel
  identityKey: text("identity_key"),    // fingeravtrykk fra identity-graf
  payload: jsonb("payload").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
  consentSnapshot: jsonb("consent_snapshot").$type<Record<string, boolean>>().default(sql`'{}'::jsonb`).notNull(),
  frontId: varchar("front_id"),
  occurredAt: timestamp("occurred_at").defaultNow().notNull(),
  processedAt: timestamp("processed_at"),
  publishedAt: timestamp("published_at"),
  attempts: integer("attempts").default(0).notNull(),
  lastError: text("last_error"),
}, (t) => [
  index("cdp_customer_event_outbox_pending_idx").on(t.processedAt, t.occurredAt),
  uniqueIndex("cdp_customer_event_outbox_event_unique_idx").on(t.eventId),
  index("cdp_customer_event_outbox_tenant_idx").on(t.tenantId, t.occurredAt),
  index("cdp_customer_event_outbox_customer_idx").on(t.customerId),
]);

export type CdpCustomerEventOutbox = typeof cdpCustomerEventOutbox.$inferSelect;

// =====================================================================
// cdp_destination_metrics — rullende telemetri pr. destinasjon.
//
// Én rad pr. (destinationId, bucketStart) hvor bucketStart er starten
// på et 5-minutters vindu. Inkrementeres via UPSERT av relay-laget.
// =====================================================================
export const cdpDestinationMetrics = pgTable("cdp_destination_metrics", {
  destinationId: varchar("destination_id").notNull(),
  tenantId: varchar("tenant_id").notNull().default("__null__"),
  bucketStart: timestamp("bucket_start").notNull(),
  eventsSent: integer("events_sent").default(0).notNull(),
  eventsDroppedConsent: integer("events_dropped_consent").default(0).notNull(),
  eventsDroppedDedupe: integer("events_dropped_dedupe").default(0).notNull(),
  eventsDroppedFraud: integer("events_dropped_fraud").default(0).notNull(),
  eventsFailed: integer("events_failed").default(0).notNull(),
  // Task #3034 — fraud-gate på konverterings-relay.
  // held_back: kjøp som er midlertidig stoppet på vei ut (høy fraud-score
  // eller ubetalt faktura). released: tidligere hold-back som ble sluppet
  // gjennom (manuell admin-approve eller faktura-paid). excluded: negativt
  // signal sendt til destinasjon for å trekke tilbake en allerede
  // rapportert konvertering.
  eventsHeldBack: integer("events_held_back").default(0).notNull(),
  eventsReleased: integer("events_released").default(0).notNull(),
  eventsExcluded: integer("events_excluded").default(0).notNull(),
  latencyMsSum: bigint("latency_ms_sum", { mode: "number" }).default(0).notNull(),
  latencyMsCount: integer("latency_ms_count").default(0).notNull(),
  // p95-estimering: vi lagrer kun max for hvert bucket-vindu og bruker
  // p95 ≈ max for små vinduer. For fullskala-percentiler trengs t-digest
  // (egen task hvis behov).
  latencyMsMax: integer("latency_ms_max").default(0).notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("cdp_destination_metrics_unique_idx").on(t.destinationId, t.bucketStart),
  index("cdp_destination_metrics_tenant_idx").on(t.tenantId, t.bucketStart),
]);

export type CdpDestinationMetrics = typeof cdpDestinationMetrics.$inferSelect;

// =====================================================================
// cdp_customer_activation_log — per-customer aktiverings-historikk
// (Task #3017). Skrives av activation-relay etter hver levering
// (sent/failed/dropped) slik at kunde-profilen kan vise en tidslinje
// over hva som ble sendt til hvilken destinasjon, og hvorfor noe ble
// droppet (consent/dedupe/fraud). Holdes adskilt fra
// `cdp_destination_metrics` (aggregert telemetri) for å unngå at hver
// kunde-event blåser opp metrics-bucketene.
// =====================================================================
export const cdpCustomerActivationLog = pgTable("cdp_customer_activation_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id"),
  customerId: varchar("customer_id").notNull(),
  destinationId: varchar("destination_id").notNull(),
  destinationType: text("destination_type").notNull(),
  eventName: text("event_name").notNull(),
  eventId: text("event_id").notNull(),
  // status: sent | failed | dropped
  status: text("status").notNull(),
  // reason: null for sent; ellers 'consent' | 'fraud' | 'dedupe' | 'error' | fri tekst
  reason: text("reason"),
  latencyMs: integer("latency_ms").default(0).notNull(),
  occurredAt: timestamp("occurred_at").defaultNow().notNull(),
}, (t) => [
  index("cdp_customer_activation_log_customer_idx").on(t.customerId, t.occurredAt),
  index("cdp_customer_activation_log_customer_dest_idx").on(t.customerId, t.destinationId, t.occurredAt),
  index("cdp_customer_activation_log_tenant_idx").on(t.tenantId, t.occurredAt),
]);

export type CdpCustomerActivationLog = typeof cdpCustomerActivationLog.$inferSelect;

// =====================================================================
// Task #3034 — cdp_pending_conversions: hold-back-kø for purchase-events
// som er stoppet på vei ut til ad-/CRM-destinasjoner.
//
// Raden opprettes av activation-relay når en purchase/subscription_started
// event treffer fraud-gate'n (composite_fraud_score >= terskel) eller
// faktura-policy (paymentMethod='invoice' og ennå ikke betalt). Den
// fjernes ikke når den slippes/avvises — i stedet flippes status, og raden
// blir et audit-spor for hvorfor en gitt ordre ikke (eller akkurat) ble
// rapportert til Meta/TikTok/Google/Klaviyo.
//
// Status-livssyklus:
//   pending           — venter på admin-avgjørelse eller faktura-paid
//   released          — sluppet gjennom; relay har republished eventet
//   rejected          — admin avslo; ingen aktivering, men intet purchase_excluded
//                       (kjøpet ble aldri rapportert, så ingen tilbaketrekking)
//   excluded          — purchase_excluded sendt (typisk: chargeback/inkasso
//                       traff EN ALLEREDE RELEASED rad)
//   invoice_pending   — egen status for faktura-fallback (skiller fra
//                       fraud-score hold-back); slippes automatisk ved
//                       markInvoicePaid
// =====================================================================
export const cdpPendingConversions = pgTable("cdp_pending_conversions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id"),
  frontId: varchar("front_id"),
  orderId: varchar("order_id"),
  customerId: varchar("customer_id"),
  // event_id matcher pixel-event_id slik at en eventuell release re-publishes
  // med SAMME event_id og bruker den eksisterende dedupe-mekanismen i relayen.
  eventId: text("event_id").notNull(),
  eventName: text("event_name").notNull(),
  // Hele CustomerEvent-payloaden serialisert. Brukes ved release/exclude.
  eventPayload: jsonb("event_payload").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
  fraudScore: integer("fraud_score"),
  // 'fraud_score' | 'invoice_pending' | 'manual_review' | 'fraud_cluster' | 'chargeback' | 'inkasso_handoff'
  reason: text("reason").notNull(),
  status: text("status").default("pending").notNull(),
  decidedBy: text("decided_by"),
  decidedAt: timestamp("decided_at"),
  // Fri-tekst-notat fra admin ved release/reject/exclude.
  decisionNote: text("decision_note"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("cdp_pending_conversions_tenant_status_idx").on(t.tenantId, t.status, t.createdAt),
  index("cdp_pending_conversions_order_idx").on(t.orderId),
  uniqueIndex("cdp_pending_conversions_event_unique_idx").on(t.eventId),
]);

export type CdpPendingConversion = typeof cdpPendingConversions.$inferSelect;
