// Task #2389 — SSO konfigurasjon for tenant/organisasjon.
//
// Lagrer IdP-konfigurasjon (SAML 2.0) for inntil én aktiv leverandør per
// organisasjon: domene, SSO URL, X.509-sertifikat, attributt-mapping og
// sikkerhets-innstillinger. Brukes av admin-UIet (`SsoKonfig`) og av
// auth-laget når en bruker initierer SSO-pålogging fra et domene som er
// bundet til en konfig-rad.
import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, boolean, integer, jsonb, uniqueIndex, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const ssoIdpConfigs = pgTable("sso_idp_configs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // Tenant-eier — settes alltid (også når organizationId er null) slik at
  // alle queries kan boundary-filtrere på `tenantId`. Hindrer at en bruker
  // i tenant A noensinne ser/endrer en SSO-konfig i tenant B, selv ikke
  // når denne har implicit cross-org-rolle.
  tenantId: varchar("tenant_id").notNull(),
  // Eier-org i tenant-en. NULL = tenant-wide default for alle org-er.
  organizationId: varchar("organization_id"),
  // Provider-type: "google", "microsoft", "okta", "saml-generic".
  provider: text("provider").notNull(),
  // Vises i admin-listen.
  displayName: text("display_name").notNull(),
  // E-post-domene som ruter til denne konfigen (én rad per domene+org).
  domain: text("domain").notNull(),
  // SAML 2.0 SSO-URL hos IdP.
  ssoUrl: text("sso_url"),
  // X.509 PEM-sertifikat brukt til å verifisere SAML-signaturen.
  certificatePem: text("certificate_pem"),
  // Attributt-mapping fra SAML-respons til våre interne felter.
  // Eksempel: { email: "email", name: "name", role: "groups" }
  attributeMapping: jsonb("attribute_mapping").notNull().default(sql`'{}'::jsonb`),
  // Sikkerhets-innstillinger: { force2fa: bool, maxSessionHours: number,
  //   ipAllowlist: string[], autoProvision: bool }
  securitySettings: jsonb("security_settings").notNull().default(sql`'{}'::jsonb`),
  isActive: boolean("is_active").notNull().default(false),
  // Antall brukere som er tilknyttet via denne konfigen (oppdateres ved
  // provisjonering/sync).
  linkedUserCount: integer("linked_user_count").notNull().default(0),
  lastTestedAt: timestamp("last_tested_at"),
  // "ok" | "error" | null — siste test-resultat.
  lastTestStatus: text("last_test_status"),
  lastSyncAt: timestamp("last_sync_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("sso_idp_configs_org_domain_uq").on(t.organizationId, t.domain),
  index("sso_idp_configs_active_idx").on(t.isActive),
  index("sso_idp_configs_tenant_idx").on(t.tenantId),
]);

// Task #2697 — SP-side nøkkelpar for å dekryptere `<saml:EncryptedAssertion>`
// fra IdP-er som Azure AD / Okta. Én rad per tenant + én global default
// (tenantId = NULL) som brukes hvis tenant-en ikke har egen nøkkel ennå.
// Nøkkelparet eksponeres som X.509-sertifikat i SP-metadata-XMLen som
// admin laster ned og uploader til IdP.
export const ssoSpKeys = pgTable("sso_sp_keys", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // NULL = global default; ellers per-tenant.
  tenantId: varchar("tenant_id"),
  // Selvsignert X.509 PEM med offentlig nøkkel — vises i SP-metadata.
  certificatePem: text("certificate_pem").notNull(),
  // RSA privat nøkkel i PEM (PKCS#8) — brukes til å dekryptere EncryptedKey
  // i `<saml:EncryptedAssertion>`. Lagres i klartekst (db-rad er sensitiv).
  privateKeyPem: text("private_key_pem").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("sso_sp_keys_tenant_uq").on(t.tenantId),
]);

export type SsoSpKey = typeof ssoSpKeys.$inferSelect;

export const insertSsoIdpConfigSchema = createInsertSchema(ssoIdpConfigs).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  linkedUserCount: true,
  lastTestedAt: true,
  lastTestStatus: true,
  lastSyncAt: true,
});

export type InsertSsoIdpConfig = z.infer<typeof insertSsoIdpConfigSchema>;
export type SsoIdpConfig = typeof ssoIdpConfigs.$inferSelect;
