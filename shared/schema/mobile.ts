// Task #2491 — Mobile-app-backend MVP-1.
//
// Datamodell for native iOS/Android-apper koblet til MatrixCORE:
//   - mobile_devices       : registrerte enheter med push-token + os-info
//   - app_remote_config    : feature-flags pr tenant + app-versjon-segment
//   - iap_receipts         : Apple/Google in-app-purchase-kvitteringer
//
// Multi-tenant scoping: alle tre tabellene er tenant-scopede. Push-token er
// unik pr (tenant_id, push_token) — samme device kan teoretisk registrere
// seg på flere tenants (f.eks. Ditt Produkt + Ditt Selskap), men hver tenant ser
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
  // Task #3107 — siste feilmelding fra push-transport (FCM/APNS/web-push).
  // Settes til NULL ved neste vellykkede levering, ellers oppdateres
  // til siste avviste-årsak (`fcm_404`, `apns_410`, ...). Brukes av
  // mobil-drift-UI og av Push-varsler-kortet for å fremheve "døde" tokens.
  lastPushError: text("last_push_error"),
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

// =====================================================================
// app_store_metadata — Lokalisert metadata pr. front + plattform som
// pushes til App Store Connect / Google Play via deres respektive
// management-API-er. Én rad pr (tenant, front, platform, locale).
// =====================================================================
// Felter:
//   - `name`           : Synlig app-navn i butikken
//   - `subtitle`       : Apple-spesifikk korttekst (max 30 tegn)
//   - `shortDescription`: Google-spesifikk (max 80 tegn) / Apple promo
//   - `description`    : Lang beskrivelse (Apple 4000 / Google 4000)
//   - `keywords`       : Komma-separert (Apple), tags-array (Google)
//   - `whatsNew`       : Release notes for siste versjon
//   - `screenshots`    : Liste av URL-er server-side henter
//   - `privacyUrl` / `supportUrl` / `marketingUrl`
//
// Sync-felter:
//   - `lastSyncedAt` / `syncStatus` ('pending'|'syncing'|'synced'|'failed')
//   - `syncError`    : siste feilmelding (debugg / vises i admin)
//   - `lastSyncedVersion`: app-versjon som ble synket (Apple og Google
//     krever versjons-spesifikk metadata)
export const appStoreMetadata = pgTable("app_store_metadata", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  frontId: varchar("front_id").notNull(),
  // 'apple' | 'google'.
  platform: text("platform").notNull(),
  // BCP-47-locale. Apple: nb / en-US / sv. Google: nb / en-US / sv-SE.
  // Mapping mellom Apple/Google sine locale-koder håndteres i adapteren.
  locale: text("locale").notNull(),
  name: text("name").notNull(),
  subtitle: text("subtitle"),
  shortDescription: text("short_description"),
  description: text("description"),
  // Apple: 100 tegn komma-separert. Google: liste av tags.
  keywords: text("keywords"),
  whatsNew: text("whats_new"),
  // URL-liste — adapteren laster og laster opp som binær.
  screenshots: jsonb("screenshots").default(sql`'[]'::jsonb`),
  privacyUrl: text("privacy_url"),
  supportUrl: text("support_url"),
  marketingUrl: text("marketing_url"),
  // 'pending' | 'syncing' | 'synced' | 'failed'.
  syncStatus: text("sync_status").notNull().default("pending"),
  syncError: text("sync_error"),
  lastSyncedAt: timestamp("last_synced_at"),
  lastSyncedVersion: text("last_synced_version"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("app_store_metadata_unq").on(t.tenantId, t.frontId, t.platform, t.locale),
  index("app_store_metadata_tenant_idx").on(t.tenantId),
  index("app_store_metadata_front_idx").on(t.tenantId, t.frontId),
]);

export const insertAppStoreMetadataSchema = createInsertSchema(appStoreMetadata).omit({
  id: true, createdAt: true, updatedAt: true, lastSyncedAt: true,
  syncStatus: true, syncError: true, lastSyncedVersion: true,
});
export type InsertAppStoreMetadata = z.infer<typeof insertAppStoreMetadataSchema>;
export type AppStoreMetadata = typeof appStoreMetadata.$inferSelect;

export const APP_STORE_PLATFORMS = ["apple", "google"] as const;
export type AppStorePlatform = typeof APP_STORE_PLATFORMS[number];

// =====================================================================
// app_version_policies — Task #2871. Minste støttet app-versjon pr.
// (tenant, bundle, os). Brukes av native-app ved oppstart for å avgjøre
// om vi må vise "tving oppgradering"-skjerm, "anbefalt oppgradering"-
// banner, eller bare fortsette stille.
// =====================================================================
// Semver-sammenligning gjøres i app-laget (DB lagrer som tekst). Hvis
// klient < `minSupportedVersion` → server svarer med `action='block'`
// og appen viser oppgraderings-skjerm uten "lukk"-knapp. Hvis klient
// < `latestVersion` → `action='upgrade'` (myk banner). Ellers `ok`.
export const appVersionPolicies = pgTable("app_version_policies", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  // Bundle-id / package-name. NULL = gjelder alle apper på tenanten.
  appBundleId: text("app_bundle_id"),
  // 'ios' | 'android' | 'web'.
  os: text("os").notNull(),
  // Klient-versjon under denne er blokkert (force-upgrade).
  minSupportedVersion: text("min_supported_version").notNull(),
  // Siste publiserte versjon — under denne vises myk oppgraderings-prompt.
  latestVersion: text("latest_version"),
  // URL appen åpner ved upgrade — App Store / Play Store dyplink.
  upgradeUrl: text("upgrade_url"),
  // Norsk hverdags-tekst som vises i oppgraderings-skjerm.
  message: text("message"),
  isActive: boolean("is_active").notNull().default(true),
  updatedBy: varchar("updated_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("app_version_policies_unq").on(t.tenantId, t.appBundleId, t.os),
  index("app_version_policies_tenant_idx").on(t.tenantId),
]);

export const insertAppVersionPolicySchema = createInsertSchema(appVersionPolicies).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type InsertAppVersionPolicy = z.infer<typeof insertAppVersionPolicySchema>;
export type AppVersionPolicy = typeof appVersionPolicies.$inferSelect;

export const APP_VERSION_ACTIONS = ["ok", "upgrade", "block"] as const;
export type AppVersionAction = typeof APP_VERSION_ACTIONS[number];

// =====================================================================
// mobile_pair_tokens — Task #3065. Engangs-token som genereres i admin-
// web (vist som QR) og scannes av admin-mobil-appen for å pare enheten
// mot riktig (tenant, user). Token har TTL 5 min og brennes ved
// confirm. Sletting beholdes for audit i 7 dager (cron).
// =====================================================================
export const mobilePairTokens = pgTable("mobile_pair_tokens", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  userId: varchar("user_id").notNull(),
  // Tilfeldig 32-tegn token. Lagres som klartekst — kort TTL gjør hash
  // overflødig, og admin ser den uansett i QR-koden.
  token: varchar("token").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  consumedAt: timestamp("consumed_at"),
  consumedByDeviceId: varchar("consumed_by_device_id"),
  // Hvilken admin-side / IP som genererte tokenet — audit.
  createdFromIp: text("created_from_ip"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("mobile_pair_tokens_token_unq").on(t.token),
  index("mobile_pair_tokens_user_idx").on(t.tenantId, t.userId),
  index("mobile_pair_tokens_expires_idx").on(t.expiresAt),
]);

export type MobilePairToken = typeof mobilePairTokens.$inferSelect;

// =====================================================================
// mobile_sessions — Task #3065. Langvarig session-token utstedt etter
// vellykket paring. Hashen lagres i DB (SHA-256), klartekst returneres
// kun til app-en én gang. Levetid 90 dager, fornyes automatisk ved hver
// /api/mobile/*-request.
// =====================================================================
export const mobileSessions = pgTable("mobile_sessions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  userId: varchar("user_id").notNull(),
  deviceId: varchar("device_id").notNull(),
  // SHA-256 hex av session-token. Aldri lagre klartekst.
  tokenHash: varchar("token_hash").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  revokedAt: timestamp("revoked_at"),
  lastUsedAt: timestamp("last_used_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("mobile_sessions_token_unq").on(t.tokenHash),
  index("mobile_sessions_user_idx").on(t.tenantId, t.userId),
  index("mobile_sessions_device_idx").on(t.tenantId, t.deviceId),
]);

export type MobileSession = typeof mobileSessions.$inferSelect;

// =====================================================================
// push_delivery_log — Task #3107. Rullerende historikk over push-leveringer
// per tenant og provider, slik at admin kan se fortløpende leveringsfeil
// (FCM 404 → token avregistrert, APNS BadDeviceToken, web-push 410 Gone)
// uten å åpne mobil-drift-loggen.
// =====================================================================
// Hver `sendPush()`-iterasjon legger inn én rad pr. forsøkt device, med
// status='ok' | 'failed' | 'skipped' + maskinlesbar feilkode (f.eks.
// `fcm_404`, `apns_410`, `webpush_410`, `web_invalid_subscription`,
// `no_credentials`). UI viser siste 20 rader pr. provider og teller
// hvor mange som har feilet siste 24t. Pruning gjøres av telemetri-
// pruner (samme retention som andre push-event-tabeller).
export const pushDeliveryLog = pgTable("push_delivery_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  // 'fcm' | 'apns' | 'web_push' — speiler `connectors_installed.provider`.
  provider: text("provider").notNull(),
  // 'ok' | 'failed' | 'skipped'.
  status: text("status").notNull(),
  // App-generert device-id (mobile_devices.device_id). Holdes som tekst
  // (ikke FK) så raden består selv om enheten slettes.
  deviceId: varchar("device_id"),
  // Innlogget bruker når device var koblet — hjelper admin å forstå
  // hvem som ble berørt.
  userId: varchar("user_id"),
  // Kort maskin-kode for feiltype (`fcm_404`, `apns_410`, ...). NULL
  // for status='ok'.
  errorCode: text("error_code"),
  // Full feilmelding inkl. evt. respons-snippet (begrenset til 500 tegn
  // i serveren før insert).
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("push_delivery_log_tenant_provider_idx").on(t.tenantId, t.provider, t.createdAt),
  index("push_delivery_log_tenant_status_idx").on(t.tenantId, t.status, t.createdAt),
]);

export type PushDeliveryLog = typeof pushDeliveryLog.$inferSelect;

export const PUSH_DELIVERY_STATUSES = ["ok", "failed", "skipped"] as const;
export type PushDeliveryStatus = typeof PUSH_DELIVERY_STATUSES[number];
