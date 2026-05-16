// Task #2493 — Kvartalsvis EU OSS-rapport-jobb. Kjøres en gang pr.
// døgn fra `runDailyTasks`; idempotent på (tenantId, year, quarter).
// Vi genererer for FORRIGE kvartal (det aktive er ennå ikke avsluttet).

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";
import { generateOssReport } from "../services/tax/oss-report";

const TAG = "TaxOssQuarterlyJob";

export async function processTaxOssQuarterly(): Promise<{ generated: number; skipped: number }> {
  const now = new Date();
  const currentMonth = now.getUTCMonth(); // 0..11
  const currentYear = now.getUTCFullYear();
  const currentQuarter = Math.floor(currentMonth / 3) + 1;
  // Forrige kvartal:
  let year = currentYear;
  let quarter: 1 | 2 | 3 | 4;
  if (currentQuarter === 1) {
    year = currentYear - 1;
    quarter = 4;
  } else {
    quarter = (currentQuarter - 1) as 1 | 2 | 3 | 4;
  }

  // Hent alle tenanter som har minst én tax_calculations-rad for perioden.
  const tenants = await db.execute<{ tenant_id: string }>(sql`
    SELECT DISTINCT tenant_id FROM tax_calculations
    WHERE tenant_id IS NOT NULL
      AND reporting_scheme = 'eu_oss'
      AND date_part('year', calculated_at) = ${year}
      AND date_part('quarter', calculated_at) = ${quarter}
  `);

  let generated = 0;
  let skipped = 0;
  for (const row of tenants.rows ?? []) {
    if (!row.tenant_id) continue;
    try {
      const r = await generateOssReport({
        tenantId: row.tenant_id,
        year,
        quarter,
        scheme: "eu_oss",
        generatedBy: "scheduler",
      });
      if (r.reused) skipped += 1;
      else generated += 1;
    } catch (err) {
      logger.error(TAG, "OSS-generering feilet for tenant", {
        tenantId: row.tenant_id, year, quarter, error: String(err),
      });
    }
  }
  logger.info(TAG, `OSS kvartalsvis: generert=${generated}, eksisterte fra før=${skipped}, periode=${year}Q${quarter}`);
  return { generated, skipped };
}
