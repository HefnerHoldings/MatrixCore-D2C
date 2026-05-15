// Task #2491 — Mobile-app-backend MVP-1.
//
// Datamodell for native iOS/Android-apper koblet til MatrixCORE:
//   - mobile_devices       : registrerte enheter med push-token + os-info
//   - app_remote_config    : feature-flags pr tenant + app-versjon-segment
//   - iap_receipts         : Apple/Google in-app-purchase-kvitteringer
//
// Multi-tenant scoping: alle tre tabellene er tenant-scopede. Push-token er
// unik pr (tenant_id, push_token) — samme device kan teoretisk registrere
// seg på flere tenants (f.eks. Royal Tan + Vita Pura), men hver tenant ser
// bare sine egne tokens.

import { sql } from "drizzle-orm";
import {
  pgTable, text, varchar, timestamp, integer, boolean, jsonb,
  index, uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// =====================================================================
// mobile_devices — én rad pr installert app-instans.
// =====================================================================
// `deviceId` er en stabil, app-generert UUID som persisterer på enheten
// (ikke advertising-id). `pushToken` roterer ved app-restart eller når
// OS gir ny token; vi oppdaterer i stedet for å lage ny rad.
export const mobileDevices = pgTable("mobile_devices", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  // App-generert UUID, sendes som idempotency-nøkkel ved registrering.
  deviceId: varchar("device_id").notNull(),
  // FCM-registration-id (Android/web) eller APNS device token (iOS).
  // NULL hvis brukeren har slått av push men appen er fortsatt installert.
  pushToken: text("push_token"),
  // 'ios' | 'android' | 'web' — bestemmer hvilken transport-adapter
  // push-tjenesten velger.
  os: text("os").notNull(),
  osVersion: text("os_version"),
  appVersion: text("app_version").notNull(),
  // Bundle-id / package-name. Brukes for å rute push til riktig app
  // når en tenant har flere apper (f.eks. konsument-app + partner-app).
  appBundleId: text("app_bundle_id"),
  locale: text("locale"),
  timezone: text("timezone"),
  // Koble device til en innlogget bruker når sesjonen starter. NULL =
  // anonym device (gyldig — vi vil sende push for kampanjer / ordre selv
  // før login).
  userId: varchar("user_id"),
  // Free-form: device-modell, screen-størrelse, opt-ins (location, kamera).
  metadata: jsonb("metadata").default(sql`'{}'::jsonb`),
  lastSeenAt: timestamp("last_seen_at").defaultNow().notNull(),
  // Settes når enheten avregistreres (DELETE) eller pushen avvises som
  // "unregistered" av FCM/APNS. Vi soft-deleter for audit/historikk.
  unregisteredAt: timestamp("unregistered_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  // Idempotency: samme device-id pr tenant gir oppdatering, ikke duplikat.
  uniqueIndex("mobile_devices_tenant_device_unq").on(t.tenantId, t.deviceId),
  // Push-token er unik pr tenant (samme token kan dukke opp i flere
  // tenants hvis appen brukes på tvers — vi behandler dem som separate).
  uniqueIndex("mobile_devices_tenant_token_unq")
    .on(t.tenantId, t.pushToken)
    .where(sql`push_token IS NOT NULL AND unregistered_at IS NULL`),
  index("mobile_devices_tenant_idx").on(t.tenantId),
  index("mobile_devices_user_idx").on(t.tenantId, t.userId),
  index("mobile_devices_os_idx").on(t.tenantId, t.os),
]);

export const insertMobileDeviceSchema = createInsertSchema(mobileDevices).omit({
  id: true, createdAt: true, updatedAt: true, lastSeenAt: true, unregisteredAt: true,
});
export type InsertMobileDevice = z.infer<typeof insertMobileDeviceSchema>;
export type MobileDevice = typeof mobileDevices.$inferSelect;

export const MOBILE_OS_VALUES = ["ios", "android", "web"] as const;
export type MobileOs = typeof MOBILE_OS_VALUES[number];

// =====================================================================
// app_remote_config — feature-flags + konfig styrt fra admin uten
// at brukeren må oppdatere appen i App Store/Play Store.
// =====================================================================
// Lookup-strategi (i app-config-endpoint):
//   1. Filtrer på tenantId + (segment IS NULL OR segment matcher device).
//   2. Filtrer på app-versjon: appVersionMin <= klient <= appVersionMax.
//   3. Sorter: spesifikt segment > null-segment, høyeste min-versjon vinner.
// Resultatet returneres som flat key/value-map.
export const appRemoteConfig = pgTable("app_remote_config", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  // Bundle-id som scoper config'en. NULL = gjelder alle apper på tenanten.
  appBundleId: text("app_bundle_id"),
  // Flat key, f.eks. "feature.live_shopping" eller "ui.home_layout".
  key: text("key").notNull(),
  // Verdien lagres som JSONB for å støtte string/number/boolean/object.
  value: jsonb("value").notNull(),
  // Semver-grenser. NULL = ingen grense. Sammenligning gjøres i app-laget
  // (DB lagrer som tekst for å unngå semver-extension-avhengighet).
  appVersionMin: text("app_version_min"),
  appVersionMax: text("app_version_max"),
  // 'ios' | 'android' | 'web' | NULL (alle).
  osFilter: text("os_filter"),
  // Fritekst-segment-id, refererer til CDP-segment når marketing-targeting
  // er på. NULL = alle brukere.
  segmentId: varchar("segment_id"),
  // Cache-TTL hint i sekunder. Default 300 (5 min). App kan overstyre.
  ttlSeconds: integer("ttl_seconds").notNull().default(300),
  isActive: boolean("is_active").notNull().default(true),
  // Hvem opprettet/endret sist — brukes i audit-rapporter.
  updatedBy: varchar("updated_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("app_remote_config_tenant_key_seg_unq")
    .on(t.tenantId, t.appBundleId, t.key, t.segmentId, t.osFilter, t.appVersionMin),
  index("app_remote_config_tenant_idx").on(t.tenantId),
  index("app_remote_config_active_idx").on(t.tenantId, t.isActive),
]);

export const insertAppRemoteConfigSchema = createInsertSchema(appRemoteConfig).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertAppRemoteConfig = z.infer<typeof insertAppRemoteConfigSchema>;
export type AppRemoteConfig = typeof appRemoteConfig.$inferSelect;

// =====================================================================
// iap_receipts — In-app-purchase-kvitteringer fra Apple App Store og
// Google Play. Brukes for å verifisere medlemskap-kjøp gjort i appen
// (Kategori F-integrasjon) og for å oppdage refunderinger / cancels.
// =====================================================================
// Flyt:
//   1. App kjøper produkt via StoreKit/Play Billing.
//   2. App POST'er kvittering til /api/v1/iap/validate.
//   3. Server slår opp mot Apple/Google verify-API, lagrer rad her.
//   4. Ved success: opprett/oppdater membership-rad og returner entitlement.
//
// `transactionId` er server-side garantert unik pr provider (Apple +
// Google bruker hver sine ID-rom), men vi inkluderer `tenantId` i
// uniqueness-nøkkelen slik at upsert ON CONFLICT IKKE kan oppdatere
// en annen tenants rad ved et tilfeldig (eller ondsinnet) ID-sammenfall.
// Dette beskytter multi-tenant-isolasjon: én tenants verifisering kan
// aldri overskrive en annen tenants kvitterings-rad.
export const iapReceipts = pgTable("iap_receipts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  // 'apple' | 'google'.
  provider: text("provider").notNull(),
  transactionId: text("transaction_id").notNull(),
  // Original transaction id (Apple) eller purchase token (Google) — brukes
  // for å spore renewals tilbake til opprinnelig kjøp.
  originalTransactionId: text("original_transaction_id"),
  productId: text("product_id").notNull(),
  // 'subscription' | 'consumable' | 'non_consumable'.
  productType: text("product_type").notNull().default("subscription"),
  customerId: varchar("customer_id"),
  membershipId: varchar("membership_id"),
  membershipTierId: varchar("membership_tier_id"),
  // 'pending' | 'verified' | 'failed' | 'refunded' | 'expired'.
  status: text("status").notNull().default("pending"),
  // Rå kvittering-payload + verify-API-svar. Lagres for audit + re-verify.
  rawReceipt: text("raw_receipt"),
  verifyResponse: jsonb("verify_response"),
  purchasedAt: timestamp("purchased_at"),
  expiresAt: timestamp("expires_at"),
  refundedAt: timestamp("refunded_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("iap_receipts_tenant_provider_txn_unq").on(t.tenantId, t.provider, t.transactionId),
  index("iap_receipts_tenant_idx").on(t.tenantId),
  index("iap_receipts_customer_idx").on(t.tenantId, t.customerId),
  index("iap_receipts_membership_idx").on(t.membershipId),
  index("iap_receipts_status_idx").on(t.tenantId, t.status),
]);

export const insertIapReceiptSchema = createInsertSchema(iapReceipts).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertIapReceipt = z.infer<typeof insertIapReceiptSchema>;
export type IapReceipt = typeof iapReceipts.$inferSelect;

export const IAP_PROVIDERS = ["apple", "google"] as const;
export type IapProvider = typeof IAP_PROVIDERS[number];
