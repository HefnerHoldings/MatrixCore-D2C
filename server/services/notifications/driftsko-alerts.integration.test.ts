// Task #3092 — Verifiserer at driftsko-alerts.ts ruter alarmer gjennom
// dispatch() slik at de havner i orb_notifications med riktig
// (category, tenant_id, dedup_key) — og at en andre kall innen
// cooldown-vinduet hopper over via dedup.

import { test as nodeTest, before as nodeBefore, after as nodeAfter } from "node:test";
import { strict as assert } from "node:assert";
import { sql } from "drizzle-orm";

import { db } from "../../db";
import { ensureOrbTables } from "../../orb-memory";
import {
  __testing,
  getDriftskoAlertSettings,
  type AlertCandidate,
} from "./driftsko-alerts";

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over driftsko-alerts-integrasjonstest.";

type TestBody = (t: unknown) => unknown | Promise<unknown>;
type HookBody = () => unknown | Promise<unknown>;

function test(name: string, fn: TestBody): void {
  if (SKIP_REASON) nodeTest(name, { skip: SKIP_REASON }, fn as never);
  else nodeTest(name, fn as never);
}
function before(fn: HookBody): void { if (!SKIP_REASON) nodeBefore(fn); }
function after(fn: HookBody): void { if (!SKIP_REASON) nodeAfter(fn); }

const RUN_ID = `t3092ds_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

async function cleanup(): Promise<void> {
  await db.execute(sql`
    DELETE FROM orb_notifications
    WHERE metadata::text LIKE ${`%${RUN_ID}%`}
  `);
}

before(async () => { await ensureOrbTables(); await cleanup(); });
after(async () => { await cleanup(); });

test("driftsko: payout_missing havner i orb_notifications som kategori=betaling med tenant_id + dedup_key", async () => {
  const settings = await getDriftskoAlertSettings();
  const tenantId = `tenant_${RUN_ID}`;
  const entityKey = `payout-${RUN_ID}`;
  const candidate: AlertCandidate = {
    kind: "payout_missing",
    entityKey,
    title: `PSP-utbetaling savnet [${RUN_ID}]`,
    message: "Forventet utbetaling fra Stripe har ikke landet.",
    tenantId,
    link: "/admin/_shell/driftsko/payouts",
    logMeta: { runId: RUN_ID },
  };

  const r = await __testing.dispatchAlert(candidate, settings);
  assert.ok(r.channels.includes("inbox"), `forventet inbox-kanal, fikk ${JSON.stringify(r)}`);

  const rows = await db.execute(sql`
    SELECT category, tenant_id, dedup_key, severity
    FROM orb_notifications
    WHERE dedup_key = ${`driftsko:payout_missing:${entityKey}`}
  `);
  assert.equal(rows.rows.length, 1, "én rad skal være skrevet");
  const row = rows.rows[0] as { category: string; tenant_id: string | null; dedup_key: string; severity: string };
  assert.equal(row.category, "betaling", "payout_missing skal mappes til betaling");
  assert.equal(row.tenant_id, tenantId, "tenantId må propageres til orb_notifications.tenant_id");
  assert.equal(row.dedup_key, `driftsko:payout_missing:${entityKey}`);
  assert.equal(row.severity, "critical");
});

test("driftsko: consent_log_duplicate_current mappes til sikkerhet-kategori", async () => {
  const settings = await getDriftskoAlertSettings();
  const entityKey = `consent-${RUN_ID}`;
  const candidate: AlertCandidate = {
    kind: "consent_log_duplicate_current",
    entityKey,
    title: `Dobbelt gjeldende samtykke [${RUN_ID}]`,
    message: "Identitet har to current=true samtykke-rader.",
    tenantId: null,
    logMeta: { runId: RUN_ID },
  };

  const r = await __testing.dispatchAlert(candidate, settings);
  assert.ok(r.channels.includes("inbox"));

  const rows = await db.execute(sql`
    SELECT category, tenant_id, dedup_key FROM orb_notifications
    WHERE dedup_key = ${`driftsko:consent_log_duplicate_current:${entityKey}`}
  `);
  assert.equal(rows.rows.length, 1);
  const row = rows.rows[0] as { category: string; tenant_id: string | null; dedup_key: string };
  assert.equal(row.category, "sikkerhet");
  assert.equal(row.tenant_id, null);
});

test("driftsko: andre kall innen cooldown-vindu gir dedup-skip", async () => {
  const settings = await getDriftskoAlertSettings();
  const entityKey = `dedup-${RUN_ID}`;
  const candidate: AlertCandidate = {
    kind: "schedule_run_failed",
    entityKey,
    title: `Skjedulert jobb feilet [${RUN_ID}]`,
    message: "Test-kjøring av schedule_runs feilet.",
    tenantId: null,
    logMeta: { runId: RUN_ID },
  };

  const first = await __testing.dispatchAlert(candidate, settings);
  assert.ok(first.channels.includes("inbox"));

  const second = await __testing.dispatchAlert(candidate, settings);
  // dispatch() returnerer skippedDedup=true → dispatchAlert ser
  // ingen "inbox"-kanal og legger ikke til feil.
  assert.ok(!second.channels.includes("inbox"), "andre kall skal være dedup-hoppet");

  const rows = await db.execute(sql`
    SELECT COUNT(*)::int AS c FROM orb_notifications
    WHERE dedup_key = ${`driftsko:schedule_run_failed:${entityKey}`}
  `);
  assert.equal(Number((rows.rows[0] as { c: number }).c), 1, "kun én rad selv etter to dispatch-kall");
});
