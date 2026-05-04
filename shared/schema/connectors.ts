// Task #481 — Connector-fundament. Tabeller for universell connector-
// installering, kryptert SecretStore, generisk webhook-mottaker, mapping-
// editor og audit-logg. Brukes av `server/services/connectors/*` og
// `/api/webhooks/:kind/:id`.
//
// Designprinsipper:
//  - Eksisterende `accounting_connectors` og `payment_providers` blir
//    liggende. `connectors_installed` er den nye universelle tabellen
//    som alle nye connector-typer (mail, sms, crm, frakt, …) installeres
//    i. Eksisterende rader bro-loades inn i registry-en ved boot uten
//    DB-flytting (zero-downtime).
//  - `connector_secrets` lagrer felt-kryptert ciphertext (AES-256-GCM)
//    sammen med IV og auth-tag. Klartekst-verdier skal ALDRI returneres
//    i listing-API-er.
//  - `webhook_inbox` er felles for alle providere: rå payload, status
//    (pending|processed|failed|dead), retry-counter og siste feil.
//  - `webhook_mappings` lar admin koble innkomne payload-felter til vår
//    interne event-modell via en enkel JSONPath-aktig syntaks (se
//    `mapping-evaluator.ts`).
//  - `connector_audit_log` registrerer alle livssyklus-hendelser
//    (installert, oppdatert, fjernet, secret rotert, mapping endret).

import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, integer, boolean, index, uniqueIndex, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// =====================================================================
// connectors_installed — én rad per installasjon av en connector-type
// for en gitt front (NULL = system-default på tvers av fronter).
// =====================================================================
export const connectorsInstalled = pgTable("connectors_installed", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),                  // null = system-default
  // 'accounting' | 'payment' | 'email' | 'sms' | 'crm' | 'shipping'
  // | 'email_marketing' | 'notification' | 'data' | 'esign' | 'storage'
  kind: text("kind").notNull(),
  // Connector-implementasjons-id (registry-key). Eksempel: 'tripletex',
  // 'stripe', 'resend', 'twilio', 'shopify', 'shipmondo', 'docusign'.
  provider: text("provider").notNull(),
  // Fri menneskelig label: "Tripletex (produksjon)", "Klaviyo NO".
  displayName: text("display_name"),
  // 'inactive' | 'active' | 'error' | 'pending_test'
  status: text("status").notNull().default("inactive"),
  // Ikke-hemmelig konfig (selectede miljø, region, voucherType-id, etc.).
  // Felter merket som secret havner i `connector_secrets`, ikke her.
  config: jsonb("config").notNull().default(sql`'{}'::jsonb`),
  lastTestAt: timestamp("last_test_at"),
  lastTestOk: boolean("last_test_ok"),
  lastTestMessage: text("last_test_message"),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("connectors_installed_kind_idx").on(table.kind),
  index("connectors_installed_provider_idx").on(table.provider),
  index("connectors_installed_status_idx").on(table.status),
  // Uniqueness inkluderer `kind` slik at samme provider-navn (f.eks.
  // "hubspot") kan installeres for ulike connector-kategorier (CRM +
  // marketing) på samme front uten å kollidere.
  uniqueIndex("connectors_installed_front_kind_provider_uq").on(table.frontId, table.kind, table.provider),
]);

export const insertConnectorInstalledSchema = createInsertSchema(connectorsInstalled).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  lastTestAt: true,
  lastTestOk: true,
  lastTestMessage: true,
});
export type InsertConnectorInstalled = z.infer<typeof insertConnectorInstalledSchema>;
export type ConnectorInstalled = typeof connectorsInstalled.$inferSelect;

// =====================================================================
// connector_secrets — kryptert lagring av API-nøkler / tokens / shared
// signature secrets pr. connector-installasjon. Verdier krypteres med
// AES-256-GCM ved skriving og dekrypteres bare i SecretStore-tjenesten.
// =====================================================================
export const connectorSecrets = pgTable("connector_secrets", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  connectorId: varchar("connector_id").notNull(),  // -> connectors_installed.id
  key: text("key").notNull(),                      // f.eks. 'api_key', 'webhook_secret'
  // Base64-kodet ciphertext, IV (12 bytes) og GCM-authTag (16 bytes).
  ciphertext: text("ciphertext").notNull(),
  iv: text("iv").notNull(),
  authTag: text("auth_tag").notNull(),
  // Versjon av master-key som ble brukt — la oss gjøre nøkkel-rotering
  // mulig uten å re-kryptere alt i samme operasjon.
  keyVersion: integer("key_version").notNull().default(1),
  lastRotatedAt: timestamp("last_rotated_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("connector_secrets_connector_idx").on(table.connectorId),
  uniqueIndex("connector_secrets_connector_key_uq").on(table.connectorId, table.key),
]);

export type ConnectorSecret = typeof connectorSecrets.$inferSelect;

// =====================================================================
// webhook_mappings — admin kobler innkomne payload-felter til vår
// interne event-modell. `sourcePath` er et JSONPath-aktig uttrykk
// (`$.data.email_id`, `$.items[*].sku`); `targetEvent` er den interne
// event-typen vi mapper til (f.eks. 'order.created'); `transform` er
// valgfri (`uppercase`, `lowercase`, `trim`, `to_int`, eller JS-uttrykk
// for fremtidig utvidelse).
// =====================================================================
export const webhookMappings = pgTable("webhook_mappings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  connectorId: varchar("connector_id").notNull(),  // -> connectors_installed.id
  // Match: hvilke innkommende event-typer (Resend `email.delivered`,
  // Shopify `orders/create` etc.) denne mappingen gjelder. `*` = alle.
  sourceEventType: text("source_event_type").notNull().default("*"),
  // JSONPath-uttrykk for hvor i payload kilden ligger.
  sourcePath: text("source_path").notNull(),
  // Vår interne event-type/feltbeskrivelse (`order.created.id`,
  // `customer.email`, `payment.amount_ore`).
  targetEvent: text("target_event").notNull(),
  // Optional transform: 'identity' | 'uppercase' | 'lowercase' | 'trim'
  // | 'to_int' | 'to_bool' | 'iso_date'.
  transform: text("transform").notNull().default("identity"),
  // 'true' når mappingen er den primære for et target — brukes av
  // dispatcher til å bygge event-objekt.
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("webhook_mappings_connector_idx").on(table.connectorId),
  index("webhook_mappings_event_idx").on(table.sourceEventType),
]);

export const insertWebhookMappingSchema = createInsertSchema(webhookMappings).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertWebhookMapping = z.infer<typeof insertWebhookMappingSchema>;
export type WebhookMapping = typeof webhookMappings.$inferSelect;

// =====================================================================
// webhook_inbox — felles innkomstkø for alle connector-webhooks.
// Lagres rått (etter signaturverifisering) før dispatch til intern
// event-buss. Status sporer pending → processed eller failed → dead
// etter maks-retries.
// =====================================================================
export const webhookInbox = pgTable("webhook_inbox", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  connectorId: varchar("connector_id").notNull(),  // -> connectors_installed.id
  kind: text("kind").notNull(),                    // duplisert for raske listinger
  provider: text("provider").notNull(),            // duplisert for filtrering
  // Vendor sin unike event-id (Stripe `evt_…`, Shopify x-shopify-webhook-id,
  // generert hvis vendor ikke gir oss en). Brukes for dedupe.
  externalEventId: text("external_event_id"),
  eventType: text("event_type"),                   // tolket fra payload
  status: text("status").notNull().default("pending"),
  // 'pending' | 'processing' | 'processed' | 'failed' | 'dead'
  retries: integer("retries").notNull().default(0),
  rawHeaders: jsonb("raw_headers").notNull().default(sql`'{}'::jsonb`),
  rawPayload: jsonb("raw_payload").notNull(),
  parsedEvent: jsonb("parsed_event"),
  lastError: text("last_error"),
  nextAttemptAt: timestamp("next_attempt_at"),
  processedAt: timestamp("processed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("webhook_inbox_connector_idx").on(table.connectorId),
  index("webhook_inbox_status_idx").on(table.status),
  index("webhook_inbox_created_idx").on(table.createdAt),
  uniqueIndex("webhook_inbox_dedupe_uq").on(table.connectorId, table.externalEventId),
]);

export type WebhookInbox = typeof webhookInbox.$inferSelect;

// =====================================================================
// connector_audit_log — append-only logg over alle livssyklus-
// hendelser på connectors. Vises i admin-panelet og er sporbar for
// sikkerhetsrevisjoner.
// =====================================================================
export const connectorAuditLog = pgTable("connector_audit_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  connectorId: varchar("connector_id"),            // null = registry-event uten installasjon
  // 'installed' | 'updated' | 'uninstalled' | 'tested' | 'secret_set'
  // | 'secret_rotated' | 'secret_deleted' | 'mapping_created'
  // | 'mapping_updated' | 'mapping_deleted' | 'webhook_received'
  // | 'webhook_replayed'
  action: text("action").notNull(),
  actorUserId: text("actor_user_id"),
  details: jsonb("details").notNull().default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("connector_audit_log_connector_idx").on(table.connectorId),
  index("connector_audit_log_action_idx").on(table.action),
  index("connector_audit_log_created_idx").on(table.createdAt),
]);

export type ConnectorAuditLog = typeof connectorAuditLog.$inferSelect;

// =====================================================================
// connector_mapping_alerts — Task #513. Sporer hvilke mapping-regler som
// for øyeblikket er i alarm-status (hitRate under terskel). Brukes til
// de-duplisering: så lenge en rad finnes for en mappingId varsler vi
// IKKE igjen, og raden slettes først når regelen er friskmeldt
// (recovery — egen "friskmeldt"-melding sendes da).
// =====================================================================
export const connectorMappingAlerts = pgTable("connector_mapping_alerts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  mappingId: varchar("mapping_id").notNull(),     // -> webhook_mappings.id
  connectorId: varchar("connector_id").notNull(), // -> connectors_installed.id (for raske listinger)
  // Snapshot av den siste vurderingen som utløste alarmen.
  hitRate: integer("hit_rate").notNull(),         // i basispunkter (0-10000) for stabilitet
  evaluated: integer("evaluated").notNull(),
  hits: integer("hits").notNull(),
  thresholdBp: integer("threshold_bp").notNull(), // terskelen som var aktiv da alarm ble utløst
  // Sist gang alarmen ble utløst — alarm de-dupes til mappingen er friskmeldt
  // (raden slettes), så denne kolonnen gir kun audit-info.
  triggeredAt: timestamp("triggered_at").defaultNow().notNull(),
  // Task #988 — drift kan kvittere ut en alarm de allerede har sett på
  // ("vi har varslet leverandør, vent 24t"). Når disse feltene er satt
  // skjules raden fra default-listen, men kan vises via "Vis kvitterte"-
  // toggle. Auto-friskmelding sletter hele raden og dermed også ack-
  // status — neste alarm for samme mapping er fersk og må kvitteres på
  // nytt.
  ackedAt: timestamp("acked_at"),
  ackedBy: text("acked_by"),                       // user-id som kvitterte
  ackComment: text("ack_comment"),                 // valgfri notat
  snoozeUntil: timestamp("snooze_until"),          // skjul fra default-list inntil
}, (table) => [
  uniqueIndex("connector_mapping_alerts_mapping_uq").on(table.mappingId),
  index("connector_mapping_alerts_connector_idx").on(table.connectorId),
]);

export type ConnectorMappingAlert = typeof connectorMappingAlerts.$inferSelect;

// =====================================================================
// connector_mapping_alert_history — Task #989. Append-only logg over
// alarmer som er friskmeldt. Brukes av Mapping-helse-fanen (drift) til
// å vise historikken under den aktive listen, slik at man kan oppdage
// mønstre ("denne mappingen har alarmert tre ganger denne uken") uten
// å grave i admin_notifications-feeden.
//
// En rad opprettes når monitoren rydder en aktiv alarm-rad fra
// `connector_mapping_alerts` etter recovery. Vi snapshotter både
// hitRate-en som var registrert da alarmen ble utløst og hitRate-en
// ved friskmelding, samt utløst/friskmeldt-tidspunktene slik at vi
// kan kalkulere varigheten og vise før/etter i UI-en.
// =====================================================================
export const connectorMappingAlertHistory = pgTable("connector_mapping_alert_history", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  mappingId: varchar("mapping_id").notNull(),     // -> webhook_mappings.id (kan være orphan)
  connectorId: varchar("connector_id").notNull(), // -> connectors_installed.id (kan være orphan)
  // Snapshot av terskelen som var aktiv da alarmen ble utløst, samt
  // hitRate ved utløsning og friskmelding. Lagret i basispunkter (0-10000)
  // for stabilitet, akkurat som connector_mapping_alerts.
  thresholdBp: integer("threshold_bp").notNull(),
  hitRateAtTriggerBp: integer("hit_rate_at_trigger_bp").notNull(),
  hitRateAtRecoveryBp: integer("hit_rate_at_recovery_bp").notNull(),
  evaluatedAtTrigger: integer("evaluated_at_trigger").notNull(),
  hitsAtTrigger: integer("hits_at_trigger").notNull(),
  evaluatedAtRecovery: integer("evaluated_at_recovery").notNull(),
  hitsAtRecovery: integer("hits_at_recovery").notNull(),
  triggeredAt: timestamp("triggered_at").notNull(),
  resolvedAt: timestamp("resolved_at").defaultNow().notNull(),
}, (table) => [
  index("connector_mapping_alert_history_connector_idx").on(table.connectorId),
  index("connector_mapping_alert_history_mapping_idx").on(table.mappingId),
  index("connector_mapping_alert_history_resolved_idx").on(table.resolvedAt),
]);

export type ConnectorMappingAlertHistory = typeof connectorMappingAlertHistory.$inferSelect;
