#!/usr/bin/env tsx
// Task #1983 — Backfill av health_score, predicted_next_order_at,
// predicted_clv_12m_ore, last_nps_score og 90 dager med
// `customer_health_history`-snapshots for alle eksisterende kunder.
//
// Idempotent — UPSERT på (customer_id, snapshot_date) gjør at gjentatte
// kjøringer er trygge. RFM/churn/NPS/support hentes likt for hver historisk
// dag (vi har ikke tidsmaskin for de underliggende komponentene), men selve
// snapshot-skjemaet er per-dag slik at K-2 kan filtrere på dato. Når daglig
// scheduler tar over fra og med i morgen, vil trend-grafen begynne å vise
// faktiske endringer.
//
// Bruk:
//   npx tsx scripts/backfill-customer-health.ts            # 90 dager
//   npx tsx scripts/backfill-customer-health.ts --days 30  # custom vindu
import { db } from "../server/db";
import { sql } from "drizzle-orm";
import {
  computeHealthForCustomer,
  loadHealthWeights,
  persistHealthSnapshot,
} from "../server/services/customer-health-service";

async function main() {
  const args = process.argv.slice(2);
  const daysIdx = args.indexOf("--days");
  const days = daysIdx >= 0 ? Math.max(1, parseInt(args[daysIdx + 1] ?? "90", 10)) : 90;

  console.log(`[backfill-customer-health] starter — vindu ${days} dager`);
  const weights = await loadHealthWeights();

  const customerIds = (await db.execute(sql`
    SELECT id FROM customers ORDER BY created_at ASC
  `)).rows as Array<{ id: string }>;
  console.log(`[backfill-customer-health] ${customerIds.length} kunder funnet`);

  let processed = 0;
  let failed = 0;
  const today = new Date();

  for (let i = 0; i < customerIds.length; i++) {
    const id = customerIds[i].id;
    try {
      const snap = await computeHealthForCustomer(id, weights);
      if (!snap) continue;
      // I dag-snapshot oppdaterer både customers + dagens history-rad.
      await persistHealthSnapshot(snap, today);
      // Resten av vinduet — kun history-rader (ikke gjenta UPDATE av
      // `customers`-feltene som allerede ble satt over).
      for (let d = 1; d < days; d++) {
        const snapshotDate = new Date(today);
        snapshotDate.setUTCDate(snapshotDate.getUTCDate() - d);
        const dateKey = snapshotDate.toISOString().split("T")[0];
        await db.execute(sql`
          INSERT INTO customer_health_history
            (customer_id, snapshot_date, health_score, components)
          VALUES (${id}, ${dateKey}, ${snap.healthScore},
                  ${JSON.stringify(snap.components)}::jsonb)
          ON CONFLICT (customer_id, snapshot_date) DO NOTHING
        `);
      }
      processed += 1;
      if (processed % 100 === 0) {
        console.log(`[backfill-customer-health] ${processed}/${customerIds.length}`);
      }
    } catch (err) {
      failed += 1;
      console.error(`[backfill-customer-health] kunde ${id} feilet:`, err);
    }
  }

  console.log(
    `[backfill-customer-health] ferdig — ${processed} oppdatert, ${failed} feilet`,
  );
  process.exit(0);
}

main().catch((err) => {
  console.error("[backfill-customer-health] fatal:", err);
  process.exit(1);
});
