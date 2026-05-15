// Task #2300 — Backfill av unified_profiles fra customers-tabellen.
// Idempotent: kjører kun for customers som ikke allerede har en
// unified_profile via identity_links (customer_id).
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { customers, unifiedProfiles, identityLinks } from "@shared/schema";
import { logger } from "../../logger";

export async function backfillProfilesFromCustomers(opts: { batchSize?: number } = {}): Promise<{ created: number }> {
  const batchSize = opts.batchSize ?? 500;
  // Hent customers som ikke allerede er linket via identity_links.customer_id
  const rows = await db.execute<{ id: string; email: string | null; phone: string | null; first_name: string | null; last_name: string | null; tenant_id: string | null; rfm_segment: string | null; total_orders: number | null; total_revenue: number | null; clv: number | null }>(sql`
    SELECT c.id, c.email, c.phone, c.first_name, c.last_name, c.tenant_id,
           c.rfm_segment, c.total_orders, c.total_revenue, c.clv
    FROM customers c
    WHERE NOT EXISTS (
      SELECT 1 FROM identity_links il
      WHERE il.identifier_type = 'customer_id' AND il.identifier_value = c.id
    )
    LIMIT ${batchSize}
  `);
  const list = (rows as unknown as { rows: Array<{ id: string; email: string | null; phone: string | null; first_name: string | null; last_name: string | null; tenant_id: string | null; rfm_segment: string | null; total_orders: number | null; total_revenue: number | null; clv: number | null }> }).rows
    ?? (rows as unknown as Array<{ id: string; email: string | null; phone: string | null; first_name: string | null; last_name: string | null; tenant_id: string | null; rfm_segment: string | null; total_orders: number | null; total_revenue: number | null; clv: number | null }>);

  let created = 0;
  for (const c of list as Array<{ id: string; email: string | null; phone: string | null; first_name: string | null; last_name: string | null; tenant_id: string | null; rfm_segment: string | null; total_orders: number | null; total_revenue: number | null; clv: number | null }>) {
    const computed = {
      rfmSegment: c.rfm_segment ?? null,
      totalOrders: c.total_orders ?? 0,
      totalRevenueOre: c.total_revenue ?? 0,
      clv: c.clv ?? 0,
    };
    const inserted = await db
      .insert(unifiedProfiles)
      .values({
        tenantId: c.tenant_id,
        customerId: c.id,
        primaryEmail: c.email?.toLowerCase() ?? null,
        primaryPhone: c.phone ?? null,
        firstName: c.first_name,
        lastName: c.last_name,
        computedAttributes: computed,
      })
      .returning({ id: unifiedProfiles.id });
    const profileId = inserted[0]!.id;

    const idents: Array<{ type: string; value: string }> = [
      { type: "customer_id", value: c.id },
    ];
    if (c.email) idents.push({ type: "email", value: c.email.toLowerCase() });
    if (c.phone) idents.push({ type: "phone", value: c.phone.replace(/[^\d+]/g, "") });
    for (const i of idents) {
      if (!i.value) continue;
      try {
        await db.execute(sql`
          INSERT INTO identity_links (profile_id, identifier_type, identifier_value)
          VALUES (${profileId}, ${i.type}, ${i.value})
          ON CONFLICT (identifier_type, identifier_value) DO NOTHING
        `);
      } catch (err) {
        logger.warn("CDP", "Backfill identifier insert failed", { customerId: c.id, error: String(err) });
      }
    }
    created++;
  }
  return { created };
}
