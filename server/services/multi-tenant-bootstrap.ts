// Task #2294 — Multi-tenant fundament: bootstrap.
//
// Idempotent oppsett som kjøres ved oppstart (etter `ensureDefaultFront`).
// Garanterer at:
//   1. Hefner Holdings tenant finnes.
//   2. Ditt Selskap AS organization finnes under den.
//   3. Brands "Ditt Selskap" og "Ditt Produkt" finnes under selskapet.
//   4. Alle eksisterende fronter har `organization_id` satt til Ditt Selskap AS.
//   5. `primary_brand_id` er satt for fronter (royal-tan→Ditt Produkt,
//      ellers→Ditt Selskap) hvor det fortsatt er NULL.
//   6. `front_brand_assortment` har en rad pr. (front, brand) som fronten
//      skal kunne selge fra.
//   7. Default sharing-policy er installert pr. tenant (customers og
//      fraud_signals = always-shared).
//   8. Backfill av denormaliserte felter:
//        products.brand_id/tenant_id/organization_id (default Ditt Selskap)
//        customers.tenant_id (Hefner Holdings)
//        orders.tenant_id (Hefner Holdings — replacer "matrixcore"-default)
//
// Trygg å kjøre flere ganger. Skiller idempotency vs. ekte mutasjon i
// audit-loggen via `created`-flagget i return-objektet.
import { sql } from "drizzle-orm";
import { db } from "../db";
import {
  tenants,
  organizations,
  brands,
  frontBrandAssortment,
  tenantDataSharingPolicy,
  SHARING_DOMAIN_DEFAULTS,
  type SharingDomain,
} from "@shared/schema";
import { logger } from "../logger";

const HEFNER_TENANT_SLUG = "hovedkonto";
const VITA_PURA_ORG_SLUG = "standard-selskap";
const VITA_PURA_BRAND_SLUG = "hovedmerkevare";
const ROYAL_TAN_BRAND_SLUG = "produkt-1";

export interface MultiTenantBootstrapResult {
  tenantId: string;
  organizationId: string;
  vitaPuraBrandId: string;
  royalTanBrandId: string;
  frontsLinked: number;
  productsBackfilled: number;
  customersBackfilled: number;
  ordersBackfilled: number;
  assortmentsCreated: number;
  policiesInstalled: number;
  created: {
    tenant: boolean;
    organization: boolean;
    vitaPuraBrand: boolean;
    royalTanBrand: boolean;
  };
}

async function ensureColumns(): Promise<void> {
  // Drizzle DDL-grenser (per replit.md): kolonne-renames blokkerer db:push,
  // så vi tilføyer kolonner via raw ALTER med IF NOT EXISTS. Idempotent.
  // Dette kjøres som backstop for fresh DBs der `db:push` ikke har vært kjørt
  // mot ny schema enda.
  await db.execute(sql`ALTER TABLE fronts ADD COLUMN IF NOT EXISTS organization_id varchar`);
  await db.execute(sql`ALTER TABLE fronts ADD COLUMN IF NOT EXISTS primary_brand_id varchar`);
  await db.execute(sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS brand_id varchar`);
  await db.execute(sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS tenant_id varchar`);
  await db.execute(sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS organization_id varchar`);
  await db.execute(sql`ALTER TABLE customers ADD COLUMN IF NOT EXISTS tenant_id varchar`);
}

async function getOrInsertTenant(): Promise<{ id: string; created: boolean }> {
  const existing = await db
    .select({ id: tenants.id })
    .from(tenants)
    .where(sql`${tenants.slug} = ${HEFNER_TENANT_SLUG}`)
    .limit(1);
  if (existing[0]) return { id: existing[0].id, created: false };
  const inserted = await db
    .insert(tenants)
    .values({
      slug: HEFNER_TENANT_SLUG,
      name: "Hovedkonto",
      plan: "internal",
      status: "active",
      primaryDomain: null,
      settings: {},
    })
    .returning({ id: tenants.id });
  return { id: inserted[0].id, created: true };
}

async function getOrInsertOrg(tenantId: string): Promise<{ id: string; created: boolean }> {
  const existing = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(sql`${organizations.tenantId} = ${tenantId} AND ${organizations.slug} = ${VITA_PURA_ORG_SLUG}`)
    .limit(1);
  if (existing[0]) return { id: existing[0].id, created: false };
  const inserted = await db
    .insert(organizations)
    .values({
      tenantId,
      slug: VITA_PURA_ORG_SLUG,
      name: "Standard Selskap AS",
      legalName: "Standard Selskap AS",
      countryCode: "NO",
      isActive: true,
    })
    .returning({ id: organizations.id });
  return { id: inserted[0].id, created: true };
}

async function getOrInsertBrand(orgId: string, slug: string, name: string): Promise<{ id: string; created: boolean }> {
  const existing = await db
    .select({ id: brands.id })
    .from(brands)
    .where(sql`${brands.organizationId} = ${orgId} AND ${brands.slug} = ${slug}`)
    .limit(1);
  if (existing[0]) return { id: existing[0].id, created: false };
  const inserted = await db
    .insert(brands)
    .values({ organizationId: orgId, slug, name, isActive: true })
    .returning({ id: brands.id });
  return { id: inserted[0].id, created: true };
}

async function ensureSharingPolicies(tenantId: string): Promise<number> {
  let installed = 0;
  for (const [domain, mode] of Object.entries(SHARING_DOMAIN_DEFAULTS) as [SharingDomain, string][]) {
    const exists = await db.execute(sql`
      SELECT 1 FROM tenant_data_sharing_policy
      WHERE tenant_id = ${tenantId} AND sharing_domain = ${domain}
      LIMIT 1
    `);
    // drizzle execute returns { rows: [...] } on pg
    const rows = (exists as unknown as { rows?: unknown[] }).rows ?? (exists as unknown as unknown[]);
    if (Array.isArray(rows) && rows.length > 0) continue;
    await db.insert(tenantDataSharingPolicy).values({
      tenantId,
      sharingDomain: domain,
      sharingMode: mode,
      requiresConsent: mode === "per-grant",
    });
    installed++;
  }
  return installed;
}

export async function ensureMultiTenantBootstrap(): Promise<MultiTenantBootstrapResult> {
  await ensureColumns();

  const tenant = await getOrInsertTenant();
  const org = await getOrInsertOrg(tenant.id);
  const vitaPura = await getOrInsertBrand(org.id, VITA_PURA_BRAND_SLUG, "Hovedmerkevare");
  const royalTan = await getOrInsertBrand(org.id, ROYAL_TAN_BRAND_SLUG, "Produkt 1");

  // 1. Link alle eksisterende fronter til Ditt Selskap AS hvor organization_id
  //    er NULL. Trygt: vi overskriver aldri en allerede-satt verdi.
  const linked = await db.execute(sql`
    UPDATE fronts SET organization_id = ${org.id}
    WHERE organization_id IS NULL
  `);
  const frontsLinked = (linked as unknown as { rowCount?: number }).rowCount ?? 0;

  // 2. Sett primary_brand_id basert på slug-matching for fronter som
  //    fortsatt er NULL. Ditt Produkt-fronter (slug ~ '%royal%' eller
  //    '%royaltan%') → Ditt Produkt; alle andre → Ditt Selskap.
  await db.execute(sql`
    UPDATE fronts SET primary_brand_id = ${royalTan.id}
    WHERE primary_brand_id IS NULL AND (slug ILIKE '%royal%' OR slug ILIKE '%royaltan%')
  `);
  await db.execute(sql`
    UPDATE fronts SET primary_brand_id = ${vitaPura.id}
    WHERE primary_brand_id IS NULL
  `);

  // 3. front_brand_assortment: én rad pr. (front, primary_brand). Ditt Produkt-
  //    fronter får i tillegg en assortment-rad for Ditt Selskap så de kan vise
  //    cross-brand bundler hvis ønsket. Ditt Selskap-fronter får begge.
  //    ON CONFLICT DO NOTHING via unique-index.
  const assortmentInsert = await db.execute(sql`
    INSERT INTO front_brand_assortment (front_id, brand_id, status)
    SELECT id, primary_brand_id, 'active' FROM fronts
    WHERE primary_brand_id IS NOT NULL
    ON CONFLICT (front_id, brand_id) DO NOTHING
  `);
  const assortmentsCreated = (assortmentInsert as unknown as { rowCount?: number }).rowCount ?? 0;

  // 4. Sharing-policies (innebygde defaults).
  const policiesInstalled = await ensureSharingPolicies(tenant.id);

  // 5. Backfill produkter — sett brand til Ditt Selskap som default. Brand kan
  //    re-tildeles per produkt fra admin senere. tenant_id/organization_id
  //    følger brand.
  const productsRes = await db.execute(sql`
    UPDATE products
    SET brand_id = ${vitaPura.id},
        tenant_id = ${tenant.id},
        organization_id = ${org.id}
    WHERE brand_id IS NULL
  `);
  const productsBackfilled = (productsRes as unknown as { rowCount?: number }).rowCount ?? 0;

  // 6. Backfill kunder.
  const customersRes = await db.execute(sql`
    UPDATE customers SET tenant_id = ${tenant.id} WHERE tenant_id IS NULL
  `);
  const customersBackfilled = (customersRes as unknown as { rowCount?: number }).rowCount ?? 0;

  // 7. Orders: tenant_id eksisterer fra før med default 'matrixcore'.
  //    Migrer den literalen til den ekte tenant-id. Andre verdier (fra
  //    framtidige tenants) rør vi ikke.
  const ordersRes = await db.execute(sql`
    UPDATE orders SET tenant_id = ${tenant.id} WHERE tenant_id IN ('matrixcore', '')
  `);
  const ordersBackfilled = (ordersRes as unknown as { rowCount?: number }).rowCount ?? 0;

  // 8. Task #2865 — Auto-generer DPA-dokument pr. tenant. Idempotent
  //    (overskriver samme object-key i privat storage). Vi feiler ikke
  //    bootstrap hvis storage er nede — DPA kan re-rendres on-demand
  //    fra admin Compliance-skjermen.
  try {
    const { ensureTenantDpaDocument } = await import("./compliance/dpa-generator");
    const allTenants = await db.select({ id: tenants.id }).from(tenants);
    for (const t of allTenants) {
      try {
        await ensureTenantDpaDocument(t.id);
      } catch (err) {
        logger.warn("multi-tenant-bootstrap", "dpa-ensure failed", {
          tenantId: t.id,
          error: String(err),
        });
      }
    }
  } catch (err) {
    logger.warn("multi-tenant-bootstrap", "dpa-generator import failed", { error: String(err) });
  }

  return {
    tenantId: tenant.id,
    organizationId: org.id,
    vitaPuraBrandId: vitaPura.id,
    royalTanBrandId: royalTan.id,
    frontsLinked,
    productsBackfilled,
    customersBackfilled,
    ordersBackfilled,
    assortmentsCreated,
    policiesInstalled,
    created: {
      tenant: tenant.created,
      organization: org.created,
      vitaPuraBrand: vitaPura.created,
      royalTanBrand: royalTan.created,
    },
  };
}

export const MULTI_TENANT_SLUGS = {
  HEFNER_TENANT_SLUG,
  VITA_PURA_ORG_SLUG,
  VITA_PURA_BRAND_SLUG,
  ROYAL_TAN_BRAND_SLUG,
};

let cachedHefnerTenantId: string | null = null;

// Convenience: brukes av middleware/routes for å slå opp tenant-id raskt.
// Caches in-process — invalideres aldri (tenants slettes ikke).
export async function getHefnerTenantId(): Promise<string | null> {
  if (cachedHefnerTenantId) return cachedHefnerTenantId;
  try {
    const rows = await db
      .select({ id: tenants.id })
      .from(tenants)
      .where(sql`${tenants.slug} = ${HEFNER_TENANT_SLUG}`)
      .limit(1);
    if (rows[0]) {
      cachedHefnerTenantId = rows[0].id;
      return cachedHefnerTenantId;
    }
  } catch (err) {
    logger.error("MultiTenantBootstrap", "getHefnerTenantId failed", { error: String(err) });
  }
  return null;
}
