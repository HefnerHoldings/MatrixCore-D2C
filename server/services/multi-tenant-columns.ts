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
  // Task #3015 — `ad_spend` må ha tenant_id for at lønnsomhets-konsollens
  // snapshot-jobb skal kunne scope ad-spend pr. tenant. Eksisterende rader
  // uten tenant tilhører plattform-default-tenant 'matrixcore'.
  await db.execute(sql`ALTER TABLE ad_spend ADD COLUMN IF NOT EXISTS tenant_id varchar`);
  // Task #3033 — Single-pixel-modell. Per-front bryter for hvordan
  // tracking-events utfanges (dual/server_only/legacy). Default "dual"
  // bevarer dagens oppførsel ved oppgradering — drift kan rulle fronter
  // over til "server_only" én av gangen fra admin-konsollen.
  await db.execute(sql`ALTER TABLE fronts ADD COLUMN IF NOT EXISTS tracking_mode text DEFAULT 'dual'`);
}
