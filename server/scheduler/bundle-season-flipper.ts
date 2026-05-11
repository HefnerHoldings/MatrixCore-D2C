// Task #1976 — Bundles B-3: Sesong-scheduler.
//
// Hekt på `runQuickTasks` (5-min-tick). Flipper `bundles.status` mellom
// `active` og `scheduled`/`expired` basert på `valid_from`/`valid_to`:
//   - status='scheduled' AND valid_from <= NOW() AND (valid_to IS NULL
//     OR valid_to > NOW()) ⇒ aktiver.
//   - status='active' AND valid_to IS NOT NULL AND valid_to < NOW()
//     ⇒ utløp (status='expired').
//   - status='active' AND valid_from IS NOT NULL AND valid_from > NOW()
//     ⇒ tilbake til scheduled (sjelden, men dekker manuell endring av
//       valid_from etter at den ble aktivert).
//
// Idempotent: bare bundles som faktisk endrer status logges. Hver
// transition får én `bundle_audit_log`-rad (actor=null = automatisk) +
// én `automation_runs`-rad (kind='bundle_season_flip', status='completed',
// referenceId=bundleId).

import { sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { startRun, finishRun } from "../services/automation/run-history";

interface FlipRow {
  id: string;
  bundle_sku: string;
  before_status: string;
  after_status: string;
  valid_from: Date | null;
  valid_to: Date | null;
}

async function applyTransition(
  rows: FlipRow[],
  reason: "activate" | "expire" | "rewind",
): Promise<void> {
  for (const r of rows) {
    try {
      const runId = await startRun({
        kind: "bundle_season_flip",
        referenceId: r.id,
        details: {
          bundleSku: r.bundle_sku,
          reason,
          before: r.before_status,
          after: r.after_status,
          validFrom: r.valid_from,
          validTo: r.valid_to,
        },
      });
      await db.execute(sql`
        INSERT INTO bundle_audit_log (bundle_id, bundle_sku, action, actor, diff, notes)
        VALUES (
          ${r.id},
          ${r.bundle_sku},
          'status_toggle',
          NULL,
          ${JSON.stringify({
            before: { status: r.before_status },
            after: { status: r.after_status },
            changedFields: ["status"],
            reason: `season:${reason}`,
          })}::jsonb,
          ${`Sesong-scheduler: ${reason} (${r.before_status} → ${r.after_status})`}
        )
      `);
      await finishRun({
        runId,
        status: "completed",
        details: {
          bundleSku: r.bundle_sku,
          reason,
          before: r.before_status,
          after: r.after_status,
        },
      });
    } catch (err) {
      logger.warn("BundleSeasonFlipper", "Audit/run-history feilet for bundle",
        { bundleId: r.id, error: err instanceof Error ? err.message : String(err) });
    }
  }
}

export async function processBundleSeasonFlipper(): Promise<void> {
  try {
    // 1) Aktiver scheduled-bundles hvis vi er innenfor vinduet.
    const activated = await db.execute<FlipRow>(sql`
      UPDATE bundles
      SET status = 'active', updated_at = NOW()
      WHERE status = 'scheduled'
        AND valid_from IS NOT NULL
        AND valid_from <= NOW()
        AND (valid_to IS NULL OR valid_to > NOW())
      RETURNING id, bundle_sku, 'scheduled'::text AS before_status,
                'active'::text AS after_status, valid_from, valid_to
    `);
    // 2) Utløp aktive bundles som har passert valid_to.
    const expired = await db.execute<FlipRow>(sql`
      UPDATE bundles
      SET status = 'expired', updated_at = NOW()
      WHERE status = 'active'
        AND valid_to IS NOT NULL
        AND valid_to < NOW()
      RETURNING id, bundle_sku, 'active'::text AS before_status,
                'expired'::text AS after_status, valid_from, valid_to
    `);
    // 3) Defensiv "rewind": aktiv bundle hvor admin har flyttet
    //    valid_from frem i tid igjen — tilbake til scheduled.
    const rewound = await db.execute<FlipRow>(sql`
      UPDATE bundles
      SET status = 'scheduled', updated_at = NOW()
      WHERE status = 'active'
        AND valid_from IS NOT NULL
        AND valid_from > NOW()
      RETURNING id, bundle_sku, 'active'::text AS before_status,
                'scheduled'::text AS after_status, valid_from, valid_to
    `);

    const aRows = (activated as { rows?: FlipRow[] }).rows ?? [];
    const eRows = (expired as { rows?: FlipRow[] }).rows ?? [];
    const rRows = (rewound as { rows?: FlipRow[] }).rows ?? [];

    if (aRows.length === 0 && eRows.length === 0 && rRows.length === 0) return;

    await applyTransition(aRows, "activate");
    await applyTransition(eRows, "expire");
    await applyTransition(rRows, "rewind");

    logger.info("BundleSeasonFlipper",
      `Aktivert ${aRows.length}, utløpt ${eRows.length}, rewound ${rRows.length}`,
      {
        activated: aRows.map(r => r.bundle_sku),
        expired: eRows.map(r => r.bundle_sku),
        rewound: rRows.map(r => r.bundle_sku),
      });
  } catch (err) {
    logger.warn("BundleSeasonFlipper", "Tick feilet",
      { error: err instanceof Error ? err.message : String(err) });
  }
}
