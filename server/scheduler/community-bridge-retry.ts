// Task #2498 — community-bridge retry-pipeline.
// Sørger for at rolle-sync konvergerer innen ett minutt etter en
// tier-endring selv om det første kallet feilet. Strategien:
//   - Kjøres hvert minutt (fra `runMinutelyTasks`).
//   - Plukker community_links med status='linked' og lastSyncedAt
//     enten NULL eller eldre enn 30s, der memberships.tierId for
//     samme (tenant, customer) endret seg etter lastSyncedAt.
//   - Best-effort: bounded antall pr kjøring (50) for å unngå
//     thundering herd mot Discord/Slack.
import { logger } from "../logger";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { syncMembershipRoles } from "../services/membership/community-bridge";

export async function runCommunityBridgeRetry(): Promise<{ retried: number; ok: number; failed: number }> {
  const result = await db.execute(sql`
    SELECT cl.tenant_id, cl.customer_id
    FROM community_links cl
    LEFT JOIN memberships m
      ON m.tenant_id = cl.tenant_id AND m.customer_id = cl.customer_id
    WHERE cl.status = 'linked'
      AND (cl.last_synced_at IS NULL
           OR cl.last_synced_at < NOW() - INTERVAL '30 seconds'
           OR (m.updated_at IS NOT NULL AND m.updated_at > cl.last_synced_at))
    GROUP BY cl.tenant_id, cl.customer_id
    LIMIT 50
  `);
  const rows = (result as { rows: Array<{ tenant_id: string; customer_id: string }> }).rows ?? [];
  let ok = 0;
  let failed = 0;
  for (const r of rows) {
    try {
      const res = await syncMembershipRoles(r.tenant_id, r.customer_id);
      if (res.synced.length > 0 || res.skipped.length === 0) ok++;
      else failed++;
    } catch (err) {
      failed++;
      logger.warn("CommunityBridgeRetry", "sync feilet", {
        tenantId: r.tenant_id, customerId: r.customer_id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return { retried: rows.length, ok, failed };
}
