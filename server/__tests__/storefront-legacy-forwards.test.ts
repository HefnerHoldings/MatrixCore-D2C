// Task #2267 — Tester for persistert legacy-forward-telemetri.
//
// Dekker:
//   1) recordLegacyForward + flushPendingNow → DB-rad opprettes
//   2) snapshotLegacyForwards rehydrerer historikken fra DB etter at
//      in-memory bufferet er reset (simulerer admin-prosess-restart)
//   3) processStorefrontLegacyForwardsPrune sletter buckets eldre enn
//      retention-vinduet
//
// Følger HAS_DB-gating-mønsteret fra driftsko-snooze-history.test.ts og
// rydder egne rader (alle med deterministisk kind-prefiks) i after().

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { sql } from "drizzle-orm";

import { db } from "../db";
import {
  recordLegacyForward,
  flushPendingNow,
  snapshotLegacyForwards,
  _resetLegacyForwardsForTests,
  _ensureLegacyForwardsTableForTests,
} from "../services/legacy-forwarding-telemetry";
import { processStorefrontLegacyForwardsPrune } from "../scheduler/storefront-legacy-forwards-prune";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const RUN_TAG = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const KIND_PREFIX = `TEST_task2267_${RUN_TAG}_`;

async function cleanup(): Promise<void> {
  if (!HAS_DB) return;
  await db.execute(sql`
    DELETE FROM storefront_legacy_forward_buckets
    WHERE kind LIKE ${KIND_PREFIX + "%"}
  `);
}

describe("storefront-legacy-forwards persistens (Task #2267)", { skip: SKIP }, () => {
  before(async () => {
    await _ensureLegacyForwardsTableForTests();
    await cleanup();
    _resetLegacyForwardsForTests();
  });
  after(async () => {
    await cleanup();
    _resetLegacyForwardsForTests();
  });

  it("recordLegacyForward + flushPendingNow skriver rad til DB", async () => {
    const kind = `${KIND_PREFIX}flush`;
    recordLegacyForward(kind);
    recordLegacyForward(kind);
    recordLegacyForward(kind);
    const flushed = await flushPendingNow();
    assert.ok(flushed >= 1, "flush skal ha flushet minst én bøtte");

    const rows = (await db.execute(sql`
      SELECT kind, count FROM storefront_legacy_forward_buckets
      WHERE kind = ${kind}
    `)).rows as Array<{ kind: string; count: number }>;
    assert.equal(rows.length, 1, "én bøtte for én time");
    assert.equal(Number(rows[0]!.count), 3, "tre forwards i samme time");
  });

  it("snapshotLegacyForwards rehydrerer historikk fra DB etter restart", async () => {
    const kind = `${KIND_PREFIX}rehydrate`;
    recordLegacyForward(kind);
    recordLegacyForward(kind);
    await flushPendingNow();

    // Simulér admin-restart: tøm in-memory state.
    _resetLegacyForwardsForTests();

    const snap = await snapshotLegacyForwards();
    const found = snap.endpoints.find((e) => e.endpoint === kind);
    assert.ok(found, "rehydrert endpoint skal være med i snapshot");
    assert.equal(found!.last24h, 2, "to forwards skal overleve restart");
    assert.equal(found!.lastHour, 2, "telleren skal ligge i siste time");
    assert.ok(snap.startedAt, "startedAt skal være satt fra DB");
  });

  it("processStorefrontLegacyForwardsPrune sletter buckets eldre enn retention", async () => {
    const kindOld = `${KIND_PREFIX}prune_old`;
    const kindFresh = `${KIND_PREFIX}prune_fresh`;

    recordLegacyForward(kindOld);
    recordLegacyForward(kindFresh);
    await flushPendingNow();

    // Backdate gammel rad til 200 dager tilbake.
    await db.execute(sql`
      UPDATE storefront_legacy_forward_buckets
      SET bucket_start = NOW() - INTERVAL '200 days'
      WHERE kind = ${kindOld}
    `);

    const result = await processStorefrontLegacyForwardsPrune();
    assert.equal(result.status, "completed");
    assert.ok(
      result.retentionDays >= 7 && result.retentionDays <= 365,
      `retentionDays skal ligge i tillatt range (fikk ${result.retentionDays})`,
    );
    assert.ok(result.deleted >= 1, "minst én bucket skal være prunet");

    const remaining = (await db.execute(sql`
      SELECT kind FROM storefront_legacy_forward_buckets
      WHERE kind IN (${kindOld}, ${kindFresh})
    `)).rows as Array<{ kind: string }>;
    const kinds = remaining.map((r) => r.kind);
    assert.ok(!kinds.includes(kindOld), "gammel bucket skal være prunet");
    assert.ok(kinds.includes(kindFresh), "fersk bucket skal være intakt");
  });
});
