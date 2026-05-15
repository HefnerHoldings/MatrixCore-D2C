// Task #2488 — idempotent kolonne-ensure for nye DSR-felter.
// Kjøres ved oppstart slik at Drizzle-select på nye felter ikke krasjer
// før neste db:push. Trygt å kjøre flere ganger.
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";

export async function ensureDsrColumns(): Promise<void> {
  // Fail-fast: hvis schema-ensure feiler kaster vi videre slik at
  // boot-sekvensen aborterer. Senere DSR-rute-treff ville ellers krasje
  // med uklare runtime-feil — bedre å oppdage at DB er i feil tilstand
  // umiddelbart ved oppstart.
  try {
    await db.execute(sql`ALTER TABLE dsar_requests ADD COLUMN IF NOT EXISTS tenant_id varchar`);
    await db.execute(sql`ALTER TABLE dsar_requests ADD COLUMN IF NOT EXISTS acked_at timestamp`);
    await db.execute(sql`ALTER TABLE dsar_requests ADD COLUMN IF NOT EXISTS export_object_path text`);
    await db.execute(sql`ALTER TABLE dsar_requests ADD COLUMN IF NOT EXISTS export_expires_at timestamp`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS dsar_requests_tenant_idx ON dsar_requests (tenant_id)`);
  } catch (err) {
    logger.error("Gdpr", "ensureDsrColumns failed — aborterer boot", { error: String(err) });
    throw err;
  }
}
