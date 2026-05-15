// Task #2294 — Idempotent kolonne-ensure for multi-tenant fundament.
//
// Kjøres FØR ensureDefaultFront i oppstartsequencen så Drizzle-schemaet
// (som nå har organization_id/primary_brand_id på fronts og brand_id +
// tenant_id + organization_id på products + tenant_id på customers) ikke
// krasjer på første select. Trygt å kjøre flere ganger.
import { sql } from "drizzle-orm";
import { db } from "../db";

export async function ensureMultiTenantColumns(): Promise<void> {
  await db.execute(sql`ALTER TABLE fronts ADD COLUMN IF NOT EXISTS organization_id varchar`);
  await db.execute(sql`ALTER TABLE fronts ADD COLUMN IF NOT EXISTS primary_brand_id varchar`);
  await db.execute(sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS brand_id varchar`);
  await db.execute(sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS tenant_id varchar`);
  await db.execute(sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS organization_id varchar`);
  await db.execute(sql`ALTER TABLE customers ADD COLUMN IF NOT EXISTS tenant_id varchar`);
}
