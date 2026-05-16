// Faktura + 3PL — Task #223 (T2). Bygger på `invoices`-fundamentet fra
// T1 (`shared/schema/fronts.ts`) og legger til sekvens, ledger, arkiv og
// shipments. Se `docs/architecture/04-invoice-lifecycle.md` og
// `docs/architecture/05-3pl-integration.md`.

import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, integer, bigint, boolean, index, uniqueIndex, jsonb, date } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// =====================================================================
// invoice_sequence — atomisk per kalender-år. Postgres advisory lock
// pr. år beskytter inkrement. Format på endelig nummer: YYYY-NN-NNNNN.
// =====================================================================
export const invoiceSequence = pgTable("invoice_sequence", {
  year: integer("year").primaryKey(),
  nextNumber: integer("next_number").notNull().default(1),
  prefix: text("prefix").notNull().default("01"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export type InvoiceSequence = typeof invoiceSequence.$inferSelect;

// =====================================================================
// invoice_ledger — uendret hendelses-logg. INSERT-only (aldri UPDATE/
// DELETE). Restkontroll = SUM(amount) per invoiceId. Positive beløp =
// fordring, negative = innbetaling/kredit.
// =====================================================================
export const invoiceLedger = pgTable("invoice_ledger", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  invoiceId: varchar("invoice_id").notNull(),
  eventType: text("event_type").notNull(), // 'issued' | 'payment' | 'credit' | 'writeoff' | 'void' | 'reminder' | 'inkasso'
  amount: bigint("amount", { mode: "number" }).notNull(), // i øre
  currency: text("currency").default("NOK"),
  reference: text("reference"),
  description: text("description"),
  occurredAt: timestamp("occurred_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("invoice_ledger_invoice_idx").on(table.invoiceId),
  index("invoice_ledger_event_idx").on(table.eventType),
  index("invoice_ledger_occurred_idx").on(table.occurredAt),
]);

export const insertInvoiceLedgerSchema = createInsertSchema(invoiceLedger).omit({
  id: true,
  createdAt: true,
});
export type InsertInvoiceLedger = z.infer<typeof insertInvoiceLedgerSchema>;
export type InvoiceLedger = typeof invoiceLedger.$inferSelect;

// =====================================================================
// invoice_archive — sha256 + retention pr. fakturanummer. 10 års
// oppbevaringsplikt iht. Bokføringsloven §13.
// =====================================================================
export const invoiceArchive = pgTable("invoice_archive", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  invoiceId: varchar("invoice_id").notNull(),
  invoiceNumber: text("invoice_number").notNull(),
  pdfPath: text("pdf_path").notNull(),
  pdfHash: text("pdf_hash").notNull(),
  byteLength: integer("byte_length"),
  archivedAt: timestamp("archived_at").defaultNow().notNull(),
  retentionUntil: timestamp("retention_until").notNull(),
}, (table) => [
  uniqueIndex("invoice_archive_number_uq").on(table.invoiceNumber),
  index("invoice_archive_invoice_idx").on(table.invoiceId),
  index("invoice_archive_retention_idx").on(table.retentionUntil),
]);

export const insertInvoiceArchiveSchema = createInsertSchema(invoiceArchive).omit({
  id: true,
  archivedAt: true,
});
export type InsertInvoiceArchive = z.infer<typeof insertInvoiceArchiveSchema>;
export type InvoiceArchive = typeof invoiceArchive.$inferSelect;

// =====================================================================
// invoice_extra — utvider eksisterende `invoices` (T1) med T2-felt som
// IKKE rommes i T1-skjemaet. Lagres som separat sidekick-tabell for å
// ikke endre kontrakten på `invoices` mens andre features bygges. 1:1 på
// invoiceId.
// =====================================================================
export const invoiceExtra = pgTable("invoice_extra", {
  invoiceId: varchar("invoice_id").primaryKey(),
  deliveryMethod: text("delivery_method").notNull().default("portal_only"), // 'in_package' | 'email' | 'portal_only'
  kid: text("kid"),
  vatBreakdown: jsonb("vat_breakdown").default(sql`'[]'::jsonb`), // [{rate, base, vat}]
  freeTextNote: text("free_text_note"),
  pdfHash: text("pdf_hash"),
  archivedAt: timestamp("archived_at"),
  voidedAt: timestamp("voided_at"),
  voidReason: text("void_reason"),
  creditNoteOf: varchar("credit_note_of"), // -> invoices.id (originalen)
  reminderCount: integer("reminder_count").default(0),
  lastReminderAt: timestamp("last_reminder_at"),
  inkassoNoticeAt: timestamp("inkasso_notice_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("invoice_extra_kid_idx").on(table.kid),
  index("invoice_extra_delivery_idx").on(table.deliveryMethod),
  index("invoice_extra_credit_of_idx").on(table.creditNoteOf),
]);

export const insertInvoiceExtraSchema = createInsertSchema(invoiceExtra).omit({
  createdAt: true,
  updatedAt: true,
});
export type InsertInvoiceExtra = z.infer<typeof insertInvoiceExtraSchema>;
export type InvoiceExtra = typeof invoiceExtra.$inferSelect;

// =====================================================================
// shipments — 3PL-sendinger pr. ordre. providerRef er idempotency-key
// inn. events-arrayen aggregerer carrier-tracking-events.
// =====================================================================
export const shipments = pgTable("shipments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orderId: varchar("order_id").notNull(),
  frontId: varchar("front_id"),
  partnerId: text("partner_id"),         // matcher system_settings.threepl_partners.{id}
  // Task #1971 — hvilket lager pakket sendingen. Settes ved 3PL-pull
  // (via `pickWarehouseForOrder`) eller ved manuell label-generering.
  warehouseId: varchar("warehouse_id"),
  providerRef: text("provider_ref"),      // 3PL-side idempotency-key
  trackingNumber: text("tracking_number"),
  trackingUrl: text("tracking_url"),
  labelUrl: text("label_url"),
  labelId: text("label_id"),
  serviceCode: text("service_code"),
  weightGrams: integer("weight_grams"),
  carrier: text("carrier"),               // 'postnord' | 'bring' | 'helthjem'
  status: text("status").notNull().default("pending"), // pending|picking|shipped|delivered|returned|cancelled
  events: jsonb("events").default(sql`'[]'::jsonb`),
  shippedAt: timestamp("shipped_at"),
  deliveredAt: timestamp("delivered_at"),
  cancelledAt: timestamp("cancelled_at"),
  cancelReason: text("cancel_reason"),
  withdrawalDeadline: timestamp("withdrawal_deadline"),
  // Task #1862 — Persistent timestamp for siste vellykkede carrier-poll
  // (auto-poller ELLER manuell refresh). Lagres i DB slik at cooldown
  // overlever prosess-restart og deles på tvers av Node-instanser. Både
  // scheduler-jobben og manuell refresh-rute leser/skriver feltet og
  // ekskluderer rader som er innenfor cooldown-vinduet.
  lastTrackingPollAt: timestamp("last_tracking_poll_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("shipments_order_idx").on(table.orderId),
  index("shipments_tracking_idx").on(table.trackingNumber),
  index("shipments_status_idx").on(table.status),
  index("shipments_partner_idx").on(table.partnerId),
  index("shipments_warehouse_idx").on(table.warehouseId),
  uniqueIndex("shipments_partner_ref_uq").on(table.partnerId, table.providerRef),
]);

export const insertShipmentSchema = createInsertSchema(shipments).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertShipment = z.infer<typeof insertShipmentSchema>;
export type Shipment = typeof shipments.$inferSelect;

// Tracking-event-form (lagres i shipments.events som array av disse)
export interface TrackingEvent {
  type: string; // pickup | in_transit | out_for_delivery | delivered | returned | failed
  occurredAt: string; // iso
  location?: string;
  rawId?: string; // dedup-id fra carrier
  raw?: unknown;
}

// =====================================================================
// shipment_tracking_events — Task #615. Normalisert hendelses-logg for
// PostNord/Bring-sporing. Polymorf på "subject" slik at både utgående
// shipments og inngående retur-pakker (withdrawal_requests) deler samme
// timeline-tabell. Dedup på (subjectType, subjectId, rawId) sikrer at
// gjentatte poller ikke blåser opp tabellen. shipments.events JSONB
// beholdes parallelt for back-compat med eksisterende callers.
// =====================================================================
export const shipmentTrackingEvents = pgTable("shipment_tracking_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // 'shipment' | 'withdrawal'
  subjectType: text("subject_type").notNull(),
  subjectId: varchar("subject_id").notNull(),
  carrier: text("carrier"), // 'postnord' | 'bring' | 'helthjem'
  // Normalisert event-type — pickup | in_transit | out_for_delivery |
  // delivered | returned | failed | label_issued | event
  type: text("type").notNull(),
  status: text("status"), // raw status-tekst fra carrier
  occurredAt: timestamp("occurred_at").notNull(),
  location: text("location"),
  description: text("description"),
  rawId: text("raw_id"), // dedup-id fra carrier
  raw: jsonb("raw"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("shipment_tracking_events_subject_idx").on(table.subjectType, table.subjectId, table.occurredAt),
  uniqueIndex("shipment_tracking_events_dedup_uq").on(table.subjectType, table.subjectId, table.rawId),
]);

export const insertShipmentTrackingEventSchema = createInsertSchema(shipmentTrackingEvents).omit({
  id: true,
  createdAt: true,
});
export type InsertShipmentTrackingEvent = z.infer<typeof insertShipmentTrackingEventSchema>;
export type ShipmentTrackingEvent = typeof shipmentTrackingEvents.$inferSelect;

// =====================================================================
// customer_documents — Task #224 (T3). Hver PDF eller dokument-asset
// vi har sendt til kunden. Driver Kunde-360 (T6) sin dokument-historikk
// og gjør at innloggede kunder kan re-laste fakturaer / angrerett-
// skjema fra portalen.
// =====================================================================
export const customerDocuments = pgTable("customer_documents", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  customerId: varchar("customer_id"),
  relatedOrderId: varchar("related_order_id"),
  // 'invoice' | 'credit_note' | 'withdrawal_form' | 'shipping_label' | 'other'
  kind: text("kind").notNull(),
  pdfPath: text("pdf_path").notNull(),
  pdfHash: text("pdf_hash"),
  byteLength: integer("byte_length"),
  recipientEmail: text("recipient_email"),
  // Bindeledd til email_outbox.message_id når dokumentet ble sendt som vedlegg.
  emailMessageId: text("email_message_id"),
  sentAt: timestamp("sent_at"),
  metadata: jsonb("metadata").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("customer_documents_customer_idx").on(table.customerId),
  index("customer_documents_order_idx").on(table.relatedOrderId),
  index("customer_documents_kind_idx").on(table.kind),
  index("customer_documents_front_idx").on(table.frontId),
]);

export const insertCustomerDocumentSchema = createInsertSchema(customerDocuments).omit({
  id: true,
  createdAt: true,
});
export type InsertCustomerDocument = z.infer<typeof insertCustomerDocumentSchema>;
export type CustomerDocument = typeof customerDocuments.$inferSelect;

// =====================================================================
// withdrawal_requests — Task #224 (T3). Angrerett-saker fra kunde-
// portalen. Per Angrerettloven §20 har kunden 14 dager fra varen er
// mottatt på å ombestemme seg. Vi snapshotter `terms_versions` ved
// opprettelse så vi alltid vet hvilke vilkår saken gjelder.
// =====================================================================
export const withdrawalRequests = pgTable("withdrawal_requests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orderId: varchar("order_id").notNull(),
  frontId: varchar("front_id"),
  customerId: varchar("customer_id"),
  requestedAt: timestamp("requested_at").defaultNow().notNull(),
  reason: text("reason"),
  // 'pending' | 'approved' | 'rejected' | 'refunded' | 'in_transit' | 'received'
  status: text("status").notNull().default("pending"),
  refundedAt: timestamp("refunded_at"),
  refundAmount: integer("refund_amount"), // i øre
  refundReference: text("refund_reference"),
  adminNote: text("admin_note"),
  termsVersionId: varchar("terms_version_id"),
  withdrawalFormDocumentId: varchar("withdrawal_form_document_id"),
  // Task #449 — selvbetjent retur. Linjevalg: array av { orderItemId, quantity }.
  lineSelections: jsonb("line_selections").default(sql`'[]'::jsonb`),
  // URL/sti til opplastet bilde fra kunde (for skadede varer / dokumentasjon).
  customerPhotoPath: text("customer_photo_path"),
  // Foreslått refusjon i øre — auto-beregnet fra lineSelections.
  proposedRefundAmount: integer("proposed_refund_amount"),
  // Fraktlapp utstedt av PostNord/Bring (id og tracking-nr).
  shippingLabelId: varchar("shipping_label_id"),
  shippingLabelUrl: text("shipping_label_url"),
  trackingNumber: text("tracking_number"),
  carrier: text("carrier"), // 'postnord' | 'bring' | 'manual'
  carrierState: text("carrier_state"), // siste statusoppdatering fra fraktselskap
  carrierUpdatedAt: timestamp("carrier_updated_at"),
  receivedAt: timestamp("received_at"), // når lager mottok returen
  // Task #2003 (RR-1) — kunde-styrt retur-skjema. Disse feltene fanger
  // hva slags retur det er, en standardisert årsakskode + fri tekst, og
  // et JSON-spor for auto-evaluering (policy-vurdering, fraud-flags) som
  // RR-2..RR-5 bygger videre på. Alle er nullable for bakoverkompat med
  // eksisterende rader fra admin-flyten / kunde-portalen.
  requestType: text("request_type"),          // 'angrerett' | 'reklamasjon' | 'bytt' | 'annet'
  idempotencyKey: text("idempotency_key"),    // klient-generert UUID — UNIQUE (order_id, idempotency_key)
  customerReasonCode: text("customer_reason_code"), // standardisert taksonomi (se RETURN_REASON_CODES)
  customerReasonText: text("customer_reason_text"), // fri tekst (≤ 1000 tegn)
  autoDecisionReason: jsonb("auto_decision_reason"), // { policyChecks: [...], fraudSignals: [...], autoApprovedAmountOre?: number }
  // Task #2004 (RR-2) — auto-decision-motor.
  // 'auto_approve' | 'manual_review' | 'auto_reject' | 'snoozed' | null (motoren har ikke kjørt enda)
  autoDecision: text("auto_decision"),
  // Når motoren kjørte (siste avgjørelse). Brukes som audit-tidsstempel.
  autoDecisionAt: timestamp("auto_decision_at"),
  // Antall snooze-retries så langt (maks fra policy.snoozeMaxRetries).
  // Når vi når maks rutes saken automatisk til manual_review.
  autoDecisionRetryCount: integer("auto_decision_retry_count").default(0),
  // Når neste snooze-retry skal kjøres. Snooze-jobben i scheduler-en
  // velger ut rader hvor `auto_decision='snoozed' AND
  // auto_decision_next_attempt_at <= NOW()`.
  autoDecisionNextAttemptAt: timestamp("auto_decision_next_attempt_at"),
  // Når en agent eller systemet manuelt overstyrer auto-beslutningen
  // (POST /api/admin/withdrawals/:id/auto-decision/override). Lagres
  // sammen med adminUser i audit_logs.
  autoDecisionOverriddenAt: timestamp("auto_decision_overridden_at"),
  autoDecisionOverriddenBy: varchar("auto_decision_overridden_by"),
  // Task #2004 (RR-2) — type B/C/D (reklamasjon/bytt/annet) eller saker
  // som ble flagget for soft-gates oppretter automatisk en support-tråd
  // som kundeservice kan jobbe med (forberedt for RR-5 sin AI-drafts).
  supportThreadId: varchar("support_thread_id"),
  // Task #2006 (RR-4) — regel-basert valgt retur-metode for godkjente
  // saker. Settes av `pickReturnMethod()` rett etter auto/manuell
  // approve. Verdier: 'printable_label' | 'dropoff_qr' |
  // 'pickup_at_home' | 'mail_to_address'. Brukes av e-post-dispatcher
  // til å velge riktig metode-spesifikk mal og av admin-UI for
  // sortering/rapport.
  returnMethod: text("return_method"),
  // Task #2007 (RR-5) — Bytte-flyt: når kunden velger requestType='bytt'
  // og ev. ny variant, oppretter admin et placeholder draft_order
  // (sales_offers) som krediteres mot returen ved as_new-utfall.
  exchangeRequestedVariantId: varchar("exchange_requested_variant_id"),
  exchangeOrderId: varchar("exchange_order_id"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("withdrawal_requests_order_idx").on(table.orderId),
  index("withdrawal_requests_status_idx").on(table.status),
  index("withdrawal_requests_front_idx").on(table.frontId),
  index("withdrawal_requests_customer_idx").on(table.customerId),
  // Task #2004 (RR-2) — snooze-jobben filtrerer på (auto_decision,
  // auto_decision_next_attempt_at) hver 6. time. Egen index sikrer at
  // den kjører som en index-scan også når tabellen vokser.
  index("withdrawal_requests_auto_decision_idx").on(table.autoDecision, table.autoDecisionNextAttemptAt),
]);

// =====================================================================
// return_fraud_signals — Task #2003 (RR-1). Rullerende 90-dagers teller
// for retur-frekvens per kunde + per kontaktpunkt (e-post/telefon for
// gjeste-kjøp). RR-2 vil legge til flere signaler (samme bilde brukt på
// flere saker, samme adresse på flere kontoer, osv.) — denne tabellen
// er fundamentet de fyller.
// =====================================================================
export const returnFraudSignals = pgTable("return_fraud_signals", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // Identifikator-type: 'customer' | 'email' | 'phone'.
  identifierType: text("identifier_type").notNull(),
  identifierValue: text("identifier_value").notNull(),
  // Antall retur-saker innenfor 90-dagers vinduet, beregnet ved insert.
  returnsCount90d: integer("returns_count_90d").notNull().default(0),
  // Sist sett — `withdrawalRequestId` peker på saken som trigget oppdatering.
  lastWithdrawalRequestId: varchar("last_withdrawal_request_id"),
  // Markert for review når terskel passeres (RR-2 enforcer; RR-1 logger).
  flaggedAt: timestamp("flagged_at"),
  flagReason: text("flag_reason"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("return_fraud_signals_identifier_uq").on(table.identifierType, table.identifierValue),
  index("return_fraud_signals_flagged_idx").on(table.flaggedAt),
]);

export const insertReturnFraudSignalSchema = createInsertSchema(returnFraudSignals).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertReturnFraudSignal = z.infer<typeof insertReturnFraudSignalSchema>;
export type ReturnFraudSignal = typeof returnFraudSignals.$inferSelect;

// Standardisert årsaks-taksonomi for kunde-retur-skjemaet (Task #2003 RR-1).
// Frontend mapper disse til lokaliserte labels; admin-rapporter og
// auto-decision-engine (RR-2) bruker den samme enumen.
export const RETURN_REASON_CODES = [
  "not_as_described",
  "damaged",
  "wrong_item",
  "changed_mind",
  "too_late",
  "quality",
  "other",
] as const;
export type ReturnReasonCode = (typeof RETURN_REASON_CODES)[number];

export const RETURN_REQUEST_TYPES = [
  "angrerett",
  "reklamasjon",
  "bytt",
  "annet",
] as const;
export type ReturnRequestType = (typeof RETURN_REQUEST_TYPES)[number];

export const insertWithdrawalRequestSchema = createInsertSchema(withdrawalRequests).omit({
  id: true,
  requestedAt: true,
  updatedAt: true,
});
export type InsertWithdrawalRequest = z.infer<typeof insertWithdrawalRequestSchema>;
export type WithdrawalRequest = typeof withdrawalRequests.$inferSelect;

// =====================================================================
// refunds / RMA — Task #739. Inntil nå har Refusjoner-skjermen i admin
// proxiet kansellerte/refunderte ordre fra `orders`, men det skiller
// ikke mellom kunde-angre, betalings-feil og varereturer (RMA). Denne
// tabellen er den kanoniske refusjons-/RMA-loggen som brukes både til
// Refusjoner-listing, økonomi-rapporter og lager-tilbakeføring.
//
// Forholdet til andre tabeller:
//   - `withdrawal_requests` (angrerett) — separat 14-dagers konsept fra
//     kunde-portalen. Når en angrerett-sak refunderes kan vi opprette
//     en refunds-rad som peker på samme orderId for økonomi-sporing,
//     men de to tabellene er uavhengige.
//   - `payment_events` — gjelder selve PSP-bevegelsen. `refunds` lagrer
//     RMA-saksbehandlingen rundt den (godkjenning, varemottak, lager-
//     tilbakeføring).
//
// Linjevise returer ligger i `refund_line_items` med peker til
// `order_items` slik at vi kan returnere kun deler av en ordre og
// tilbakeføre eksakt riktig antall til lager.
// =====================================================================
export const refunds = pgTable("refunds", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orderId: varchar("order_id").notNull(),
  frontId: varchar("front_id"),
  customerId: varchar("customer_id"),
  // 'full' eller 'partial' — partial krever line_items.
  type: text("type").notNull().default("full"),
  // Beløp i øre. For 'full' = ordrens total; for 'partial' = sum av linjer + ev. frakt-andel.
  amountOre: integer("amount_ore").notNull().default(0),
  currency: text("currency").notNull().default("NOK"),
  // Enum-årsak. Fri tekst i `reasonText` for kontekst.
  // 'damaged' | 'wrong_item' | 'not_as_described' | 'late_delivery' |
  // 'duplicate' | 'fraudulent' | 'requested_by_customer' | 'other'
  reason: text("reason").notNull().default("other"),
  reasonText: text("reason_text"),
  // 'open' | 'approved' | 'rejected' | 'received' | 'done'
  // - open:     opprettet, venter behandling
  // - approved: godkjent, venter retur eller PSP-refusjon
  // - rejected: avvist, ingen pengeflyt
  // - received: vare mottatt på lager, lager tilbakeført
  // - done:     PSP-refusjon utført OG vare mottatt (eller full uten retur)
  status: text("status").notNull().default("open"),
  createdBy: text("created_by"),                // admin-bruker som opprettet
  approvedBy: text("approved_by"),              // admin-bruker som godkjente
  approvedAt: timestamp("approved_at"),
  rejectedAt: timestamp("rejected_at"),
  rejectionReason: text("rejection_reason"),
  receivedAt: timestamp("received_at"),         // varemottak (RMA)
  restocked: boolean("restocked").default(false).notNull(),
  // PSP-referanse fra adapter (Stripe refund.id, Klarna refund_id osv.).
  pspRefundReference: text("psp_refund_reference"),
  pspRefundedAt: timestamp("psp_refunded_at"),
  adminNote: text("admin_note"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("refunds_order_idx").on(table.orderId),
  index("refunds_status_idx").on(table.status),
  index("refunds_reason_idx").on(table.reason),
  index("refunds_front_idx").on(table.frontId),
  index("refunds_customer_idx").on(table.customerId),
  index("refunds_created_idx").on(table.createdAt),
]);

export const insertRefundSchema = createInsertSchema(refunds).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertRefund = z.infer<typeof insertRefundSchema>;
export type Refund = typeof refunds.$inferSelect;

// Linjer for delvise returer. Én rad per `order_items`-linje som
// returneres. Når refundet markeres `received` med `restock=true` blir
// det opprettet én `stock_adjustments`-rad per linje (delta = +qty,
// reason='rma_return'), og `stock_adjustment_id` lagres her for audit-
// sporbarhet.
export const refundLineItems = pgTable("refund_line_items", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  refundId: varchar("refund_id").notNull(),
  orderItemId: varchar("order_item_id").notNull(),
  sku: text("sku"),
  productName: text("product_name").notNull(),
  // Antall enheter som returneres (≤ orderItem.quantity).
  quantity: integer("quantity").notNull().default(1),
  // Snapshot av enhetspris i øre når refusjonen ble opprettet.
  unitPriceOre: integer("unit_price_ore").notNull().default(0),
  // Sum-refusjon for denne linjen i øre (typisk quantity * unitPriceOre).
  lineAmountOre: integer("line_amount_ore").notNull().default(0),
  // Lager-tilbakeføring: id på warehouse hvor varen ble tilbakeført,
  // og id på `stock_adjustments`-raden vi skrev ved varemottak.
  warehouseId: varchar("warehouse_id"),
  stockAdjustmentId: varchar("stock_adjustment_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("refund_line_items_refund_idx").on(table.refundId),
  index("refund_line_items_order_item_idx").on(table.orderItemId),
]);

export const insertRefundLineItemSchema = createInsertSchema(refundLineItems).omit({
  id: true,
  createdAt: true,
});
export type InsertRefundLineItem = z.infer<typeof insertRefundLineItemSchema>;
export type RefundLineItem = typeof refundLineItems.$inferSelect;

// =====================================================================
// email_template_overrides — Task #224 (T3). Per-front-overstyring av
// en mal. Mal velges via prioritet front-overstyring → admin-redigert
// global → kompilert default. `engineMode` styrer om vi sender selv
// eller overlater til Woo i woo_only/hybrid-modus.
// =====================================================================
export const emailTemplateOverrides = pgTable("email_template_overrides", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id").notNull(),
  templateType: text("template_type").notNull(),
  language: text("language").notNull().default("nb-NO"),
  subject: text("subject"),
  htmlContent: text("html_content"),
  // 'always' | 'never' | 'if_woo_off'
  engineMode: text("engine_mode").default("always"),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("email_template_overrides_uq").on(table.frontId, table.templateType, table.language),
  index("email_template_overrides_front_idx").on(table.frontId),
  index("email_template_overrides_type_idx").on(table.templateType),
]);

export const insertEmailTemplateOverrideSchema = createInsertSchema(emailTemplateOverrides).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertEmailTemplateOverride = z.infer<typeof insertEmailTemplateOverrideSchema>;
export type EmailTemplateOverride = typeof emailTemplateOverrides.$inferSelect;

// =====================================================================
// invoice_reminders — Task #227 (T6). En rad per påminnelse / inkasso-
// utsending. Idempotens-nøkkel = (invoiceId, kind), så vi aldri sender
// samme reminder to ganger. Felt `dueByLawAt` er hva loven tvinger oss
// til å vente på før neste steg (Inkassoloven §9 = +14 dager).
// =====================================================================
export const invoiceReminders = pgTable("invoice_reminders", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  invoiceId: varchar("invoice_id").notNull(),
  // 'reminder_1' = vennlig påminnelse, 'inkasso_notice' = §9-varsel,
  // 'handoff' = sendt til inkassopartner.
  kind: text("kind").notNull(),
  sentAt: timestamp("sent_at").defaultNow().notNull(),
  // Når neste steg lovlig kan utføres. F.eks. for 'inkasso_notice':
  // sentAt + 14 dager = tidligste 'handoff'-dato.
  dueByLawAt: timestamp("due_by_law_at"),
  // Eventuelt påminnelses-/inkassogebyr i øre (lagres her selv om det
  // også havner som ledger-rad, så vi kan rapportere uten join).
  feeAmount: bigint("fee_amount", { mode: "number" }).default(0),
  channel: text("channel").default("email"), // 'email' | 'sms' | 'portal'
  templateType: text("template_type"),       // ref T3-malsystem
  emailMessageId: text("email_message_id"),  // Resend message id
  // Hva utsendingen viste — snapshot for revisjon.
  snapshot: jsonb("snapshot").default(sql`'{}'::jsonb`),
  createdBy: text("created_by").default("system"), // 'system' | admin-username
  // Task #1142 — Retry/backoff-state for inkasso-flush. `retryCount`
  // teller hvor mange ganger flush-jobben har forsøkt utsending uten
  // suksess. `nextRetryAt` styrer eksponentiell backoff (15min/1h/6h).
  // Når `retryCount` >= MAX_INKASSO_RETRY_ATTEMPTS markeres raden som
  // permanent feilet i `snapshot.flushFinalFailedAt` og daglig alert-
  // jobben varsler driftsteamet.
  retryCount: integer("retry_count").notNull().default(0),
  nextRetryAt: timestamp("next_retry_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("invoice_reminders_uq").on(table.invoiceId, table.kind),
  index("invoice_reminders_invoice_idx").on(table.invoiceId),
  index("invoice_reminders_kind_idx").on(table.kind),
  index("invoice_reminders_sent_idx").on(table.sentAt),
  index("invoice_reminders_next_retry_idx").on(table.nextRetryAt),
]);

export const insertInvoiceReminderSchema = createInsertSchema(invoiceReminders).omit({
  id: true,
  sentAt: true,
  createdAt: true,
});
export type InsertInvoiceReminder = z.infer<typeof insertInvoiceReminderSchema>;
export type InvoiceReminder = typeof invoiceReminders.$inferSelect;

// =====================================================================
// payment_matches — Task #227 (T6). Audit-tabell for hver match mellom
// en `unmatched_payments`-rad og en `invoices`-rad. Auto-match (KID +
// ±1 NOK toleranse) og manuell match logges begge her. INSERT-only,
// reverseringer skrives som ny rad med `matchKind='reversal'`.
// =====================================================================
export const paymentMatches = pgTable("payment_matches", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  paymentId: varchar("payment_id").notNull(), // -> unmatched_payments.id
  invoiceId: varchar("invoice_id").notNull(),
  matchKind: text("match_kind").notNull(),    // 'auto' | 'manual' | 'reversal'
  // Beløp matchet i øre. Kan være < payment.amount ved delvis match.
  amountMatched: bigint("amount_matched", { mode: "number" }).notNull(),
  // For auto-match: differanse mellom payment.amount og outstanding.
  // 0 = eksakt, 1–100 = innenfor toleranse, > 100 = manuell.
  amountDiff: bigint("amount_diff", { mode: "number" }).default(0),
  matchedBy: text("matched_by").default("system"), // 'system' | admin-username
  // Fri-tekst notat fra admin ved manuell match.
  note: text("note"),
  // Snapshot av relevant data ved match-tidspunkt.
  snapshot: jsonb("snapshot").default(sql`'{}'::jsonb`),
  matchedAt: timestamp("matched_at").defaultNow().notNull(),
}, (table) => [
  index("payment_matches_payment_idx").on(table.paymentId),
  index("payment_matches_invoice_idx").on(table.invoiceId),
  index("payment_matches_kind_idx").on(table.matchKind),
  index("payment_matches_matched_idx").on(table.matchedAt),
]);

export const insertPaymentMatchSchema = createInsertSchema(paymentMatches).omit({
  id: true,
  matchedAt: true,
});
export type InsertPaymentMatch = z.infer<typeof insertPaymentMatchSchema>;
export type PaymentMatch = typeof paymentMatches.$inferSelect;

// =====================================================================
// dsar_requests — Task #449. GDPR Data Subject Access Requests.
// Type 'export' lar kunden laste ned alt vi har om dem (JSON-eksport).
// Type 'delete' starter 30 dagers angre-vindu, deretter anonymiseres
// kunden. Kunder har rett til å trekke tilbake forespørselen i denne
// perioden. Admin må verifisere identitet før noe slettes.
// =====================================================================
export const dsarRequests = pgTable("dsar_requests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  customerId: varchar("customer_id"),
  // Snapshot av kontaktdata ved opprettelse — overlever sletting av kunde.
  email: text("email"),
  phone: text("phone"),
  frontId: varchar("front_id"),
  // Task #2488 — multi-tenant scoping. Snapshot av tenant_id fra fronten
  // når DSR-en opprettes så admin-køen kan filtrere uten å re-resolve.
  tenantId: varchar("tenant_id"),
  // 'export' | 'delete'
  kind: text("kind").notNull(),
  // 'pending' | 'in_progress' | 'completed' | 'cancelled' | 'rejected'
  status: text("status").notNull().default("pending"),
  requestedAt: timestamp("requested_at").defaultNow().notNull(),
  // Task #2488 — 72-timers mottak-bekreftelse (GDPR art. 12). Settes når
  // bekreftelses-e-posten sendes. Scheduler bruker NULL+gammel-rad som
  // signal om manglende ack.
  ackedAt: timestamp("acked_at"),
  completedAt: timestamp("completed_at"),
  // 30 dagers SLA fra requestedAt for både export og delete.
  slaDeadline: timestamp("sla_deadline").notNull(),
  // For delete: når 30-dagers angre-vinduet faktisk passerer (samme som SLA).
  scheduledDeleteAt: timestamp("scheduled_delete_at"),
  // For export: peker til ferdig generert JSON i customer_documents.
  exportDocumentId: varchar("export_document_id"),
  // Task #2488 — privat object-storage-path til ZIP-pakken (TTL 30 d).
  exportObjectPath: text("export_object_path"),
  exportExpiresAt: timestamp("export_expires_at"),
  adminNote: text("admin_note"),
  rejectReason: text("reject_reason"),
  // Audit-snapshot av hva som faktisk ble eksportert/slettet.
  auditPayload: jsonb("audit_payload").default(sql`'{}'::jsonb`),
  // Hvem som behandlet saken (admin-username eller 'system').
  processedBy: text("processed_by"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("dsar_requests_customer_idx").on(table.customerId),
  index("dsar_requests_status_idx").on(table.status),
  index("dsar_requests_kind_idx").on(table.kind),
  index("dsar_requests_sla_idx").on(table.slaDeadline),
  index("dsar_requests_front_idx").on(table.frontId),
  index("dsar_requests_tenant_idx").on(table.tenantId),
]);

export const insertDsarRequestSchema = createInsertSchema(dsarRequests).omit({
  id: true,
  requestedAt: true,
  updatedAt: true,
});
export type InsertDsarRequest = z.infer<typeof insertDsarRequestSchema>;
export type DsarRequest = typeof dsarRequests.$inferSelect;

// =====================================================================
// consent_log — Task #449. Cookie/CMP-samtykke per kunde eller besøkende.
// Append-only — hver gang brukeren endrer samtykke skrives ny rad.
// `purposes` er et map kategori → boolean (necessary alltid true).
// Lagres både per innlogget kunde (customerId) OG per anonym besøkende
// (visitorHash, en stabil hash av session-cookie + UA).
//
// Task #565 — `isCurrent` markerer den siste/aktive raden for et gitt
// (customerId|visitorHash, frontId)-par. Eldre rader beholdes for audit
// (GDPR krever historikk), men admin-rapporter kan filtrere på
// `isCurrent = true` for å få ett gjeldende svar per besøkende uten å
// måtte deduplisere mellom banner-skriv og SDK-skriv.
// =====================================================================
export const consentLog = pgTable("consent_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  customerId: varchar("customer_id"),
  visitorHash: text("visitor_hash"),
  frontId: varchar("front_id"),
  // { necessary: true, functional: true, analytics: false, marketing: false }
  purposes: jsonb("purposes").notNull().default(sql`'{}'::jsonb`),
  // Versjon av cookie_banner_config som var aktiv da samtykke ble gitt.
  bannerVersion: integer("banner_version"),
  // 'banner' | 'preferences_modal' | 'admin_override' | 'api'
  source: text("source").notNull().default("banner"),
  ip: text("ip"),
  userAgent: text("user_agent"),
  // Task #565 — true for siste rad per (customerId|visitorHash, frontId).
  // Settes til false når en nyere rad skrives for samme identitet+front.
  isCurrent: boolean("is_current").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("consent_log_customer_idx").on(table.customerId),
  index("consent_log_visitor_idx").on(table.visitorHash),
  index("consent_log_front_idx").on(table.frontId),
  index("consent_log_created_idx").on(table.createdAt),
  index("consent_log_current_idx").on(table.isCurrent),
  // Task #594 — Partielle unique-indekser som håndhever "én current
  // rad per identitet+front" på databasenivå. Disse fantes tidligere
  // bare i migrasjon `0010_consent_log_is_current.sql`, så miljøer som
  // bruker `db:push` (test-DB-en, friske preview-environments) hadde
  // ingen DB-side beskyttelse mot duplikate is_current=true-rader.
  // Helperen `recordConsent` baserte seg på dem som "siste forsvars-
  // linje" hvis to skriv kjørte parallelt — uten dem kan en race
  // produsere flere current-rader. Speilet i CRD-formatet i
  // migrasjonen (COALESCE(front_id, '') for å håndtere NULL-front).
  uniqueIndex("consent_log_current_customer_unique")
    .on(table.customerId, sql`COALESCE(${table.frontId}, '')`)
    .where(sql`is_current = true AND customer_id IS NOT NULL`),
  uniqueIndex("consent_log_current_visitor_unique")
    .on(table.visitorHash, sql`COALESCE(${table.frontId}, '')`)
    .where(sql`is_current = true AND customer_id IS NULL AND visitor_hash IS NOT NULL`),
]);

export const insertConsentLogSchema = createInsertSchema(consentLog).omit({
  id: true,
  createdAt: true,
});
export type InsertConsentLog = z.infer<typeof insertConsentLogSchema>;
export type ConsentLog = typeof consentLog.$inferSelect;

// =====================================================================
// cookie_banner_config — Task #449. CMP-redaktørens lagringsplass.
// Én rad per front (NULL frontId = global default som arves). Endringer
// bumper `version` slik at consent_log kan referere til hvilken banner-
// versjon kunden faktisk så.
// =====================================================================
export const cookieBannerConfig = pgTable("cookie_banner_config", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"), // NULL = global default
  version: integer("version").notNull().default(1),
  isActive: boolean("is_active").notNull().default(true),
  title: text("title").notNull().default("Vi bruker informasjonskapsler"),
  bodyMd: text("body_md").notNull().default(""),
  acceptAllLabel: text("accept_all_label").notNull().default("Godta alle"),
  rejectAllLabel: text("reject_all_label").notNull().default("Avvis alle"),
  savePreferencesLabel: text("save_preferences_label").notNull().default("Lagre valg"),
  preferencesLabel: text("preferences_label").notNull().default("Innstillinger"),
  // Array av { key, name, description, required, defaultOn, scriptTags? }
  // Standard: necessary, functional, analytics, marketing.
  purposes: jsonb("purposes").notNull().default(sql`'[]'::jsonb`),
  // Plassering av banner: 'bottom' | 'modal' | 'corner'.
  placement: text("placement").notNull().default("bottom"),
  // Personvernerklæring-link som vises i banneret.
  privacyPolicyUrl: text("privacy_policy_url").default("/integritetspolicy"),
  updatedBy: text("updated_by"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("cookie_banner_config_front_idx").on(table.frontId),
  index("cookie_banner_config_active_idx").on(table.isActive),
]);

export const insertCookieBannerConfigSchema = createInsertSchema(cookieBannerConfig).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  version: true,
});
export type InsertCookieBannerConfig = z.infer<typeof insertCookieBannerConfigSchema>;
export type CookieBannerConfig = typeof cookieBannerConfig.$inferSelect;

// =====================================================================
// return_inspection — Task #2005 (RR-3). Tilstandskontroll når retur-
// pakken ankommer lager. Én rad per `withdrawal_request`. Hard-gater
// PSP-refund: `POST /api/admin/refunds` returnerer 409 hvis det ikke
// finnes en inspeksjon med `calculatedRefundOre` satt for ordren.
// =====================================================================
export const returnInspection = pgTable("return_inspection", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  withdrawalRequestId: varchar("withdrawal_request_id").notNull(),
  orderId: varchar("order_id").notNull(),
  // 'as_new' | 'used' | 'damaged' | 'incomplete'
  conditionCode: text("condition_code").notNull(),
  inspectorId: text("inspector_id"),
  // Array av { url, uploadedAt, sha256? } — bilder lagret i object storage.
  photos: jsonb("photos").default(sql`'[]'::jsonb`).notNull(),
  notes: text("notes"),
  restockingFeeOre: integer("restocking_fee_ore").notNull().default(0),
  // Dette er den endelige refund-summen som hard-gater POST /api/admin/refunds.
  calculatedRefundOre: integer("calculated_refund_ore").notNull().default(0),
  // Trekk for retur-frakt når kunden betaler.
  returnShippingDeductionOre: integer("return_shipping_deduction_ore").notNull().default(0),
  // 'received_inspecting' | 'ready_for_refund' | 'disputed'
  status: text("status").notNull().default("received_inspecting"),
  inspectedAt: timestamp("inspected_at"),
  // For 'damaged' opprettes en support-tråd; lagrer FK her for sporing.
  disputeThreadId: varchar("dispute_thread_id"),
  // Snapshot av policy som ble brukt — sikrer at endringer i policy
  // senere ikke kan endre hva som ble besluttet.
  policySnapshot: jsonb("policy_snapshot").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("return_inspection_request_uq").on(table.withdrawalRequestId),
  index("return_inspection_order_idx").on(table.orderId),
  index("return_inspection_status_idx").on(table.status),
]);

export const insertReturnInspectionSchema = createInsertSchema(returnInspection).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertReturnInspection = z.infer<typeof insertReturnInspectionSchema>;
export type ReturnInspection = typeof returnInspection.$inferSelect;

// =====================================================================
// return_policies — Task #2005 (RR-3). Per condition-code (× evt.
// produkt-kategori) regler for restocking fee og refund-prosent.
// Default-radene seedes via `ensureReturnInspectionTables()`.
// =====================================================================
export const returnPolicies = pgTable("return_policies", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // 'as_new' | 'used' | 'damaged' | 'incomplete'
  conditionCode: text("condition_code").notNull(),
  // NULL = gjelder alle kategorier (default fallback).
  productCategory: text("product_category"),
  // Restocking fee i prosent (0–100). Trekkes fra refund-grunnlaget.
  restockingFeePct: integer("restocking_fee_pct").notNull().default(0),
  // Hvor mye av refund-grunnlaget kunden får tilbake (0–100). For
  // damaged er default 0 (ingen refund — håndteres som tvist).
  refundPct: integer("refund_pct").notNull().default(100),
  active: boolean("active").notNull().default(true),
  updatedBy: text("updated_by"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("return_policies_condition_category_uq")
    .on(table.conditionCode, sql`COALESCE(${table.productCategory}, '__default__')`),
  index("return_policies_condition_idx").on(table.conditionCode),
]);

export const insertReturnPolicySchema = createInsertSchema(returnPolicies).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertReturnPolicy = z.infer<typeof insertReturnPolicySchema>;
export type ReturnPolicy = typeof returnPolicies.$inferSelect;

// =====================================================================
// refund_idempotency_keys — Task #2005 (RR-3). Cacher respons på
// (key, endpoint, request_hash) i 24 timer slik at dobbeltklikk på
// "krediter"-knappen ikke utløser to PSP-refusjoner.
// =====================================================================
export const refundIdempotencyKeys = pgTable("refund_idempotency_keys", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  idempotencyKey: text("idempotency_key").notNull(),
  endpoint: text("endpoint").notNull(),
  requestHash: text("request_hash").notNull(),
  responseStatus: integer("response_status").notNull(),
  responseBody: jsonb("response_body").notNull(),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  expiresAt: timestamp("expires_at").notNull(),
}, (table) => [
  uniqueIndex("refund_idempotency_keys_uq").on(table.idempotencyKey, table.endpoint),
  index("refund_idempotency_keys_expires_idx").on(table.expiresAt),
]);

