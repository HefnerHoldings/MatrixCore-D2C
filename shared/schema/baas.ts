// Task #2295 — Backend-as-a-Service MVP.
//
// Tenant-scoped API-nøkler, webhooks, audit-log, idempotency og
// rate-limit. Egne tabeller (prefix `baas_`) for å ikke kollidere med
// legacy `api_keys`/`webhooks` som lever videre for marketing-API-et.
import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  timestamp,
  boolean,
  integer,
  index,
  uniqueIndex,
  jsonb,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// =====================================================================
// baas_api_keys — tenant-scoped nøkkel for /api/v1/*.
// =====================================================================
export const baasApiKeys = pgTable("baas_api_keys", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  organizationId: varchar("organization_id"),
  name: text("name").notNull(),
  // Vises i admin (mck_live_xxxx_…). Hash er det vi sammenligner mot.
  keyPrefix: text("key_prefix").notNull(),
  keyHash: text("key_hash").notNull().unique(),
  scopes: text("scopes").array().notNull().default(sql`'{}'::text[]`),
  // Per-key requests/min. NULL = bruk plan-default.
  rateLimitPerMin: integer("rate_limit_per_min"),
  environment: text("environment").notNull().default("live"), // live|test
  createdByUserId: varchar("created_by_user_id"),
  lastUsedAt: timestamp("last_used_at"),
  revokedAt: timestamp("revoked_at"),
  expiresAt: timestamp("expires_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("baas_api_keys_tenant_idx").on(t.tenantId),
  index("baas_api_keys_prefix_idx").on(t.keyPrefix),
]);

export const insertBaasApiKeySchema = createInsertSchema(baasApiKeys).omit({
  id: true, createdAt: true, lastUsedAt: true, revokedAt: true,
});
export type InsertBaasApiKey = z.infer<typeof insertBaasApiKeySchema>;
export type BaasApiKey = typeof baasApiKeys.$inferSelect;

// =====================================================================
// baas_webhook_endpoints — tenant-konfigurerte webhook-mottakere.
// =====================================================================
export const baasWebhookEndpoints = pgTable("baas_webhook_endpoints", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  url: text("url").notNull(),
  // Brukes til HMAC-SHA256 over `${timestamp}.${body}`.
  secret: text("secret").notNull(),
  // Hvilke event-typer skal levereres. ['*'] = alt.
  eventTypes: text("event_types").array().notNull().default(sql`'{*}'::text[]`),
  description: text("description"),
  enabled: boolean("enabled").notNull().default(true),
  // Etter X påfølgende feilede leveranser merker vi endpoint som broken
  // (men sletter ikke — tenant kan re-enable).
  consecutiveFailures: integer("consecutive_failures").notNull().default(0),
  disabledReason: text("disabled_reason"),
  // Task #2653 — Proaktiv varsling når endpoint nærmer seg auto-disable.
  // notifyOnFailure styres pr. endpoint (PATCH /webhooks/:id), default på.
  // notifiedNearThresholdAt / notifiedDisabledAt brukes både som dedup-vakt
  // (samme varsel sendes ikke to ganger for samme «episode») og som rate-
  // limit-stempel slik at vi heller ikke spammer ved hver retry mens
  // counter står på 6–9. Begge nullstilles når endpoint blir levert (i
  // success-grenen i finalizeAttempt) eller når admin re-enabler.
  notifyOnFailure: boolean("notify_on_failure").notNull().default(true),
  notifiedNearThresholdAt: timestamp("notified_near_threshold_at"),
  notifiedDisabledAt: timestamp("notified_disabled_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("baas_webhook_endpoints_tenant_idx").on(t.tenantId),
  index("baas_webhook_endpoints_enabled_idx").on(t.enabled),
]);

export const insertBaasWebhookEndpointSchema = createInsertSchema(baasWebhookEndpoints).omit({
  id: true, createdAt: true, updatedAt: true, consecutiveFailures: true, disabledReason: true,
  notifiedNearThresholdAt: true, notifiedDisabledAt: true,
});
export type InsertBaasWebhookEndpoint = z.infer<typeof insertBaasWebhookEndpointSchema>;
export type BaasWebhookEndpoint = typeof baasWebhookEndpoints.$inferSelect;

// =====================================================================
// baas_webhook_deliveries — hver leverings-status med retry-state.
// =====================================================================
export const baasWebhookDeliveries = pgTable("baas_webhook_deliveries", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  endpointId: varchar("endpoint_id").notNull().references(() => baasWebhookEndpoints.id, { onDelete: "cascade" }),
  tenantId: varchar("tenant_id").notNull(),
  // Stable id pr. fysisk event (slik at retries deler eventId og tenant
  // kan idempotent dedupere på sin side).
  eventId: varchar("event_id").notNull(),
  eventType: text("event_type").notNull(),
  payload: jsonb("payload").notNull(),
  status: text("status").notNull().default("pending"), // pending|delivered|failed|dead_letter|discarded
  attempt: integer("attempt").notNull().default(0),
  responseCode: integer("response_code"),
  responseBody: text("response_body"),
  errorMessage: text("error_message"),
  nextRetryAt: timestamp("next_retry_at"),
  deliveredAt: timestamp("delivered_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("baas_webhook_deliveries_endpoint_idx").on(t.endpointId, t.createdAt),
  index("baas_webhook_deliveries_status_idx").on(t.status, t.nextRetryAt),
  index("baas_webhook_deliveries_tenant_idx").on(t.tenantId, t.createdAt),
  // Unik pr. (endpoint, event) — dispatcher-dedupe (ON CONFLICT) bygger
  // på dette: samme event sendes aldri to ganger til samme endpoint.
  uniqueIndex("baas_webhook_deliveries_endpoint_event_uq").on(t.endpointId, t.eventId),
]);

export type BaasWebhookDelivery = typeof baasWebhookDeliveries.$inferSelect;

// =====================================================================
// baas_api_audit_log — strukturert API-trafikk pr. tenant.
// =====================================================================
export const baasApiAuditLog = pgTable("baas_api_audit_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id"),
  apiKeyId: varchar("api_key_id"),
  method: text("method").notNull(),
  route: text("route").notNull(),
  status: integer("status").notNull(),
  latencyMs: integer("latency_ms").notNull(),
  ip: text("ip"),
  userAgent: text("user_agent"),
  requestId: varchar("request_id"),
  errorCode: text("error_code"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("baas_api_audit_tenant_idx").on(t.tenantId, t.createdAt),
  index("baas_api_audit_apikey_idx").on(t.apiKeyId, t.createdAt),
  index("baas_api_audit_status_idx").on(t.status),
]);

export type BaasApiAuditLog = typeof baasApiAuditLog.$inferSelect;

// =====================================================================
// baas_idempotency_keys — (key, tenant) → cached response 24t.
// =====================================================================
export const baasIdempotencyKeys = pgTable("baas_idempotency_keys", {
  tenantId: varchar("tenant_id").notNull(),
  key: text("key").notNull(),
  requestHash: text("request_hash").notNull(),
  responseStatus: integer("response_status").notNull(),
  // Nullable: 204 / tomme svar lagres som NULL slik at replay kan
  // returnere status uten body istedenfor å sende "null".
  responseBody: jsonb("response_body"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  expiresAt: timestamp("expires_at").notNull(),
}, (t) => [
  uniqueIndex("baas_idempotency_keys_pk").on(t.tenantId, t.key),
  index("baas_idempotency_keys_expires_idx").on(t.expiresAt),
]);

export type BaasIdempotencyKey = typeof baasIdempotencyKeys.$inferSelect;

// =====================================================================
// baas_rate_limit_counters — sliding-window counter pr. (api_key, minute).
// =====================================================================
export const baasRateLimitCounters = pgTable("baas_rate_limit_counters", {
  apiKeyId: varchar("api_key_id").notNull(),
  windowStart: timestamp("window_start").notNull(),
  count: integer("count").notNull().default(0),
}, (t) => [
  uniqueIndex("baas_rate_limit_counters_pk").on(t.apiKeyId, t.windowStart),
  index("baas_rate_limit_counters_window_idx").on(t.windowStart),
]);

export type BaasRateLimitCounter = typeof baasRateLimitCounters.$inferSelect;

// Felles event-typer som BaaS-en støtter for webhooks. Holdes som union
// her så admin-UI kan bygge sjekklister og dispatcher kan validere.
export const BAAS_EVENT_TYPES = [
  "order.created",
  "order.paid",
  "order.fulfilled",
  "order.refunded",
  "order.cancelled",
  "customer.created",
  "customer.updated",
  "product.created",
  "product.updated",
  "inventory.adjusted",
  "inventory.updated",
  "inventory.low",
  "subscription.renewed",
  "fraud.flagged",
  "webhook.test",
] as const;
export type BaasEventType = typeof BAAS_EVENT_TYPES[number];

// Scopes som API-nøkler kan få.
export const BAAS_SCOPES = [
  "orders:read", "orders:write",
  "products:read", "products:write",
  "customers:read", "customers:write",
  "inventory:read", "inventory:write",
  "webhooks:read", "webhooks:write",
  // Task #2869 — Unified Profile API. Granuleres separat fra
  // `customers:read` slik at tredjeparts-personaliserings-apper kan få
  // tilgang til CDP-profil (segmenter, prediksjoner, identity-links) uten
  // å automatisk få lesetilgang på rå kunde-PII.
  "profile:read", "profile:write",
] as const;
export type BaasScope = typeof BAAS_SCOPES[number];

// =====================================================================
// Task #2304 — OAuth 2.0 (BaaS V1).
//
// Tre nye tabeller som skiller mellom client-registrering, autorisasjon
// (kortvarig kode) og utstedte tokens (access + refresh). Vi prefixer
// alle med `baas_oauth_` for å holde dem separate fra interne admin-
// auth-tabeller. Token-strenger lagres KUN som SHA-256-hash; rå-tokenet
// returneres bare én gang ved utstedelse.
// =====================================================================

export const baasOauthClients = pgTable("baas_oauth_clients", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  // Public client_id (vises i admin og brukes i auth-URL).
  clientId: text("client_id").notNull().unique(),
  // NULL for public klienter (PKCE-only). Hash for confidential.
  clientSecretHash: text("client_secret_hash"),
  name: text("name").notNull(),
  description: text("description"),
  type: text("type").notNull(), // "public" | "confidential"
  redirectUris: text("redirect_uris").array().notNull().default(sql`'{}'::text[]`),
  scopes: text("scopes").array().notNull().default(sql`'{}'::text[]`),
  // "authorization_code" og/eller "client_credentials" og/eller "refresh_token"
  grantTypes: text("grant_types").array().notNull().default(sql`'{authorization_code,refresh_token}'::text[]`),
  createdByUserId: varchar("created_by_user_id"),
  revokedAt: timestamp("revoked_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("baas_oauth_clients_tenant_idx").on(t.tenantId),
]);

export const insertBaasOauthClientSchema = createInsertSchema(baasOauthClients).omit({
  id: true, createdAt: true, updatedAt: true, revokedAt: true,
});
export type InsertBaasOauthClient = z.infer<typeof insertBaasOauthClientSchema>;
export type BaasOauthClient = typeof baasOauthClients.$inferSelect;

export const baasOauthAuthorizations = pgTable("baas_oauth_authorizations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  clientId: varchar("client_id").notNull().references(() => baasOauthClients.id, { onDelete: "cascade" }),
  tenantId: varchar("tenant_id").notNull(),
  userId: varchar("user_id").notNull(),
  scopes: text("scopes").array().notNull().default(sql`'{}'::text[]`),
  // SHA-256-hash av authorization code (raw vises bare i redirect).
  codeHash: text("code_hash").notNull().unique(),
  codeChallenge: text("code_challenge").notNull(),
  codeChallengeMethod: text("code_challenge_method").notNull().default("S256"),
  redirectUri: text("redirect_uri").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  usedAt: timestamp("used_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("baas_oauth_authorizations_client_idx").on(t.clientId),
  index("baas_oauth_authorizations_expires_idx").on(t.expiresAt),
]);

export type BaasOauthAuthorization = typeof baasOauthAuthorizations.$inferSelect;

export const baasOauthTokens = pgTable("baas_oauth_tokens", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  clientId: varchar("client_id").notNull().references(() => baasOauthClients.id, { onDelete: "cascade" }),
  tenantId: varchar("tenant_id").notNull(),
  userId: varchar("user_id"), // NULL for client_credentials
  accessTokenHash: text("access_token_hash").notNull().unique(),
  refreshTokenHash: text("refresh_token_hash").unique(),
  scopes: text("scopes").array().notNull().default(sql`'{}'::text[]`),
  grantType: text("grant_type").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  refreshExpiresAt: timestamp("refresh_expires_at"),
  // Foreldrenode i refresh-rotation-treet. NULL for første token i en
  // chain. Brukes til å oppdage refresh-token-replay (når noen prøver å
  // bruke en allerede-rotert refresh).
  parentTokenId: varchar("parent_token_id"),
  revokedAt: timestamp("revoked_at"),
  lastUsedAt: timestamp("last_used_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("baas_oauth_tokens_client_idx").on(t.clientId),
  index("baas_oauth_tokens_user_idx").on(t.userId),
  index("baas_oauth_tokens_expires_idx").on(t.expiresAt),
  index("baas_oauth_tokens_parent_idx").on(t.parentTokenId),
]);

export type BaasOauthToken = typeof baasOauthTokens.$inferSelect;

// =====================================================================
// baas_persisted_queries — registrerte GraphQL-queries pr. tenant.
// Klienten sender `?queryHash=…` i stedet for full query-streng.
// I prod aksepterer vi KUN persisted queries.
// =====================================================================
export const baasPersistedQueries = pgTable("baas_persisted_queries", {
  tenantId: varchar("tenant_id").notNull(),
  // SHA-256-hash av query-streng (hex).
  hash: varchar("hash", { length: 64 }).notNull(),
  query: text("query").notNull(),
  name: text("name"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  lastUsedAt: timestamp("last_used_at"),
}, (t) => [
  uniqueIndex("baas_persisted_queries_pk").on(t.tenantId, t.hash),
]);

export type BaasPersistedQuery = typeof baasPersistedQueries.$inferSelect;

// Realtime-kanaler som /api/v1/realtime (WS+SSE) eksponerer.
export const BAAS_REALTIME_CHANNELS = [
  "orders",
  "inventory",
  "notifications",
  "fraud",
] as const;
export type BaasRealtimeChannel = typeof BAAS_REALTIME_CHANNELS[number];
