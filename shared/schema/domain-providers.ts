// Task #2558 — Generisk Domain Provider-system.
//
// `domain_provider_connections` lagrer tenant-scopede koblinger til
// DNS/domain-registrarer (Domeneshop, Cloudflare, GoDaddy, …) slik at
// admin kan styre DNS direkte fra MatrixCORE.
//
// Hvert provider-API har sitt eget credentials-skjema (Bearer-token,
// API-key+secret, basic auth, …). Vi lagrer alle som ett kryptert JSON-
// blob (AES-256-GCM) — adapteret i `server/services/domain-providers/`
// parser blobben med sin egen Zod-schema når den brukes.
//
// Tenant-scoping: route-laget filtrerer på `tenantId` fra
// `req.tenantContext`. Superadmin kan se på tvers (samme mønster som
// resten av admin-API-ene).

import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, integer, index, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { tenants } from "./multi-tenant";

export const DOMAIN_PROVIDER_KINDS = ["domeneshop", "cloudflare", "godaddy"] as const;
export type DomainProviderKind = typeof DOMAIN_PROVIDER_KINDS[number];

export const domainProviderConnections = pgTable("domain_provider_connections", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  // 'domeneshop' | 'cloudflare' | 'godaddy' (utvidbart via registry).
  provider: text("provider").notNull(),
  // Menneskelig label valgt av admin, f.eks. "Cloudflare prod".
  label: text("label").notNull(),
  // Felt-kryptert credentials-blob (AES-256-GCM). Format: base64.
  credentialsCiphertext: text("credentials_ciphertext").notNull(),
  credentialsIv: text("credentials_iv").notNull(),
  credentialsAuthTag: text("credentials_auth_tag").notNull(),
  credentialsKeyVersion: integer("credentials_key_version").notNull().default(1),
  // Siste verifikasjon — UI bruker dette for grønt/rødt merke.
  lastTestedAt: timestamp("last_tested_at"),
  lastTestStatus: text("last_test_status"), // 'ok' | 'failed'
  lastTestError: text("last_test_error"),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("domain_provider_connections_tenant_idx").on(table.tenantId),
  index("domain_provider_connections_provider_idx").on(table.provider),
  uniqueIndex("domain_provider_connections_tenant_label_uq").on(table.tenantId, table.label),
]);

export const insertDomainProviderConnectionSchema = createInsertSchema(domainProviderConnections).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  lastTestedAt: true,
  lastTestStatus: true,
  lastTestError: true,
});

export type InsertDomainProviderConnection = z.infer<typeof insertDomainProviderConnectionSchema>;
export type DomainProviderConnection = typeof domainProviderConnections.$inferSelect;

// Task #2581 — Audit-logg for DNS-endringer fra MatrixCORE.
//
// En rad per write-operasjon (create/update/delete) eller auto-oppsett-kjøring
// fra `/api/admin/domain-providers/connections/:id/...`. UI viser de siste
// radene nederst på domene-administrasjons-siden så admin kan spore hvem
// som endret hva og når. Tenant-scopet — superadmin ser på tvers.
export const DNS_AUDIT_ACTIONS = ["created", "updated", "deleted", "unchanged"] as const;
export type DnsAuditAction = typeof DNS_AUDIT_ACTIONS[number];

export const domainDnsAuditLog = pgTable("domain_dns_audit_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  connectionId: varchar("connection_id").notNull(),
  provider: text("provider").notNull(),
  zone: text("zone").notNull(),
  host: text("host").notNull(),
  recordType: text("record_type").notNull(),
  action: text("action").notNull(),
  // JSON-stringa for før/etter (null hvis ikke relevant).
  dataBefore: text("data_before"),
  dataAfter: text("data_after"),
  actorUserId: text("actor_user_id"),
  providerResponseSummary: text("provider_response_summary"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("domain_dns_audit_log_tenant_created_idx").on(table.tenantId, table.createdAt),
  index("domain_dns_audit_log_connection_idx").on(table.connectionId),
]);

export type DomainDnsAuditLog = typeof domainDnsAuditLog.$inferSelect;
