// Task #2263 — Ende-til-ende-tester for snooze-loggen.
//
// Dekker:
//   1) snoozeAlert → history-rad med action='snoozed' og status='active'
//   2) "tidsfremrykning" (snooze med expiresAt i fortid) → status='expired'
//   3) unsnoozeAlert → ny rad med action='unsnoozed', status='cancelled' og
//      bevart reason fra den aktive snoozen
//   4) processDriftskoSnoozeHistoryPrune → rader eldre enn retention slettes
//
// Følger HAS_DB-gating-mønsteret fra ai-copilot-task769.test.ts og rydder
// opp egne rader (alle med deterministiske kind/entityKey-prefikser) i
// after().

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { sql } from "drizzle-orm";

import { db } from "../db";
import {
  ensureDriftskoSnoozeTable,
  isAlertSnoozed,
  listSnoozeHistory,
  processDriftskoSnoozeHistoryPrune,
  snoozeAlert,
  unsnoozeAlert,
} from "../services/notifications/driftsko-alerts";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

// Alle test-rader bruker dette prefikset i `kind` så vi trygt kan slette
// uten å treffe ekte snooze-historikk. Per-run-suffiks isolerer parallelle
// kjøringer og rydder etter krasjede tidligere kjøringer som ikke fikk
// after()-cleanup.
const RUN_TAG = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const KIND_PREFIX = `test_task2263_${RUN_TAG}_`;

async function cleanup(): Promise<void> {
  if (!HAS_DB) return;
  await db.execute(sql`
    DELETE FROM driftsko_alert_snooze_history
    WHERE kind LIKE ${KIND_PREFIX + "%"}
  `);
  await db.execute(sql`
    DELETE FROM driftsko_alert_snoozes
    WHERE kind LIKE ${KIND_PREFIX + "%"}
  `);
}

describe("driftsko snooze-historikk (Task #2263)", { skip: SKIP }, () => {
  before(async () => {
    // Defensiv cleanup i tilfelle tidligere kjøring krasjet før after().
    await cleanup();
  });
  after(async () => {
    await cleanup();
  });

  it("snoozeAlert skriver history-rad med action='snoozed' og status='active'", async () => {
    await ensureDriftskoSnoozeTable();
    const kind = `${KIND_PREFIX}active` as const;
    const entityKey = "front-active";
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // +1t
    await snoozeAlert({
      // Bevisst cast — testen bruker en syntetisk kind utenfor AlertKind-unionen
      // for å unngå kollisjon med ekte snooze-historikk.
      kind: kind as unknown as Parameters<typeof snoozeAlert>[0]["kind"],
      entityKey,
      expiresAt,
      reason: "pilot uten avsender",
      snoozedBy: "ops-alice",
    });

    assert.equal(await isAlertSnoozed(kind, entityKey), true);

    const history = await listSnoozeHistory({ kind, entityKey });
    assert.equal(history.length, 1, "skal være én history-rad");
    const row = history[0]!;
    assert.equal(row.action, "snoozed");
    assert.equal(row.status, "active");
    assert.equal(row.reason, "pilot uten avsender");
    assert.equal(row.actor, "ops-alice");
    assert.equal(row.entityKey, entityKey);
    assert.ok(row.expiresAt && new Date(row.expiresAt).getTime() > Date.now());
  });

  it("snooze med utløpt expiresAt gir status='expired' i historikken", async () => {
    await ensureDriftskoSnoozeTable();
    const kind = `${KIND_PREFIX}expired` as const;
    const entityKey = "front-expired";
    // "Tidsfremrykning" — vi setter expiresAt i fortiden for å simulere at
    // klokken har passert utløpet uten å måtte vente.
    const expiresAt = new Date(Date.now() - 5_000);
    await snoozeAlert({
      kind: kind as unknown as Parameters<typeof snoozeAlert>[0]["kind"],
      entityKey,
      expiresAt,
      reason: "kort test",
      snoozedBy: "ops-bob",
    });

    // Snooze er ikke lenger aktiv (isAlertSnoozed sjekker expires_at > NOW()).
    assert.equal(await isAlertSnoozed(kind, entityKey), false);

    const history = await listSnoozeHistory({ kind, entityKey });
    assert.equal(history.length, 1);
    const row = history[0]!;
    assert.equal(row.action, "snoozed");
    assert.equal(row.status, "expired", "utløpt snooze skal markeres som expired");
    assert.equal(row.reason, "kort test");
  });

  it("unsnoozeAlert skriver ny rad med action='unsnoozed', status='cancelled' og bevarer reason", async () => {
    await ensureDriftskoSnoozeTable();
    const kind = `${KIND_PREFIX}cancel` as const;
    const entityKey = "front-cancel";
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await snoozeAlert({
      kind: kind as unknown as Parameters<typeof snoozeAlert>[0]["kind"],
      entityKey,
      expiresAt,
      reason: "midlertidig pilot",
      snoozedBy: "ops-carol",
    });

    await unsnoozeAlert(kind, entityKey, "ops-dan");

    // Aktiv-tabellen skal være tømt for denne (kind, entityKey).
    assert.equal(await isAlertSnoozed(kind, entityKey), false);

    const history = await listSnoozeHistory({ kind, entityKey });
    assert.equal(history.length, 2, "snooze + unsnooze skal gi to rader");
    // listSnoozeHistory ordner DESC på created_at — nyeste først.
    const [unsnoozedRow, snoozedRow] = history;
    assert.ok(unsnoozedRow && snoozedRow);

    assert.equal(unsnoozedRow.action, "unsnoozed");
    assert.equal(unsnoozedRow.status, "cancelled");
    assert.equal(
      unsnoozedRow.reason,
      "midlertidig pilot",
      "reason fra aktiv snooze skal snapshottes inn i unsnooze-raden",
    );
    assert.equal(unsnoozedRow.actor, "ops-dan");
    assert.ok(
      unsnoozedRow.expiresAt &&
        Math.abs(new Date(unsnoozedRow.expiresAt).getTime() - expiresAt.getTime()) < 2_000,
      "expiresAt fra aktiv snooze skal beholdes",
    );

    assert.equal(snoozedRow.action, "snoozed");
    assert.equal(snoozedRow.actor, "ops-carol");
  });

  it("processDriftskoSnoozeHistoryPrune sletter rader eldre enn retention", async () => {
    await ensureDriftskoSnoozeTable();
    const kindOld = `${KIND_PREFIX}prune_old` as const;
    const kindFresh = `${KIND_PREFIX}prune_fresh` as const;

    // Seed én "fersk" rad og én "gammel" rad.
    await snoozeAlert({
      kind: kindOld as unknown as Parameters<typeof snoozeAlert>[0]["kind"],
      entityKey: "old",
      expiresAt: new Date(Date.now() + 60_000),
      reason: "gammel",
      snoozedBy: "seed",
    });
    await snoozeAlert({
      kind: kindFresh as unknown as Parameters<typeof snoozeAlert>[0]["kind"],
      entityKey: "fresh",
      expiresAt: new Date(Date.now() + 60_000),
      reason: "fersk",
      snoozedBy: "seed",
    });

    // Backdate gammel rad til 200 dager tilbake.
    await db.execute(sql`
      UPDATE driftsko_alert_snooze_history
      SET created_at = NOW() - INTERVAL '200 days'
      WHERE kind = ${kindOld}
    `);

    const before = await db.execute(sql`
      SELECT COUNT(*)::int AS c FROM driftsko_alert_snooze_history
      WHERE kind IN (${kindOld}, ${kindFresh})
    `);
    assert.equal(Number((before.rows[0] as { c: number }).c), 2);

    // Backdate fersk rad nok til at den fortsatt ligger godt innenfor MIN
    // retention (7 d) — så testen er robust uavhengig av om en operatør
    // har overstyrt retention via env eller system_settings.
    const result = await processDriftskoSnoozeHistoryPrune();
    assert.equal(result.status, "completed");
    assert.ok(
      result.retentionDays >= 7 && result.retentionDays <= 365,
      `retentionDays skal ligge i tillatt range (fikk ${result.retentionDays})`,
    );
    assert.ok(result.deleted >= 1, "minst én rad skal være slettet");

    const remaining = (await db.execute(sql`
      SELECT kind FROM driftsko_alert_snooze_history
      WHERE kind IN (${kindOld}, ${kindFresh})
    `)).rows as Array<{ kind: string }>;
    const kinds = remaining.map((r) => r.kind);
    assert.ok(!kinds.includes(kindOld), "gammel rad skal være prunet");
    assert.ok(kinds.includes(kindFresh), "fersk rad skal være intakt");
  });
});
