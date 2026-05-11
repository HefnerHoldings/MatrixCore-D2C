// Backfill — Task #2004 (RR-2): for hver subscription, finn første ordre
// med en levert shipment og sett `subscriptions.first_delivery_order_id`
// + `first_delivery_delivered_at`. Idempotent: hopper over rader hvor
// feltet allerede er satt. Kjør med:
//   npx tsx scripts/backfill-subscription-first-delivery.ts
//
// Bakgrunn: før denne tasken hadde vi ikke noe sted å lagre "hva var
// første leveranse?" på et abonnement, så vi må gå tilbake til
// shipments-historikken én gang og fylle opp før motoren stoler på
// flagget for `subscription_not_first_delivery`.

import { db } from "../server/db";
import { sql } from "drizzle-orm";

async function main(): Promise<void> {
  // Vi gjør jobben i ren SQL — det er én pass over (subscriptions ⨝
  // orders ⨝ shipments) hvor vi velger den eldste leverte shipment-en
  // pr. subscription. Bruker LATERAL så vi får én rad per sub.
  const r = await db.execute(sql`
    WITH first_delivery AS (
      SELECT s.id AS sub_id,
             ord.id AS order_id,
             COALESCE(sh.delivered_at, sh.created_at) AS delivered_at
      FROM subscriptions s
      JOIN orders ord ON (ord.subscription_id = s.id OR ord.id = s.source_order_id)
      JOIN shipments sh ON sh.order_id = ord.id
      WHERE s.first_delivery_order_id IS NULL
        AND (sh.status = 'delivered' OR sh.delivered_at IS NOT NULL)
      ORDER BY COALESCE(sh.delivered_at, sh.created_at) ASC
    ),
    one_per_sub AS (
      SELECT DISTINCT ON (sub_id) sub_id, order_id, delivered_at
      FROM first_delivery
      ORDER BY sub_id, delivered_at ASC
    )
    UPDATE subscriptions
    SET first_delivery_order_id = ops.order_id,
        first_delivery_delivered_at = ops.delivered_at,
        updated_at = NOW()
    FROM one_per_sub ops
    WHERE subscriptions.id = ops.sub_id
    RETURNING subscriptions.id;
  `);
  const rows = (r as { rows?: unknown[] }).rows ?? (Array.isArray(r) ? r : []);
  console.log(`[backfill-rr2] Oppdaterte ${rows.length} abonnementer.`);
}

main().then(() => process.exit(0)).catch((err) => {
  console.error("[backfill-rr2] feilet", err);
  process.exit(1);
});
