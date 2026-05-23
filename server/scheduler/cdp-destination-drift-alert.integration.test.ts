// Task #3092 — Verifiserer at CDP-destinasjon-drift-watcheren ruter
// alarmer gjennom dispatch() slik at de havner i orb_notifications med
// (category='drift', tenant_id=<destinasjonens tenant>, dedup_key=
// 'cdp_destination_drift:<dest>').

import { test as nodeTest, before as nodeBefore, after as nodeAfter } from "node:test";
import { strict as assert } from "node:assert";
import { sql } from "drizzle-orm";

import { db } from "../db";
import { ensureOrbTables } from "../orb-memory";
import { __testing, type DriftBreach } from "./cdp-destination-drift-alert";

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over cdp-destination-drift-alert-integrasjonstest.";

type TestBody = (t: unknown) => unknown | Promise<unknown>;
type HookBody = () => unknown | Promise<unknown>;

function test(name: string, fn: TestBody): void {
  if (SKIP_REASON) nodeTest(name, { skip: SKIP_REASON }, fn as never);
  else nodeTest(name, fn as never);
}
function before(fn: HookBody): void { if (!SKIP_REASON) nodeBefore(fn); }
function after(fn: HookBody): void { if (!SKIP_REASON) nodeAfter(fn); }

const RUN_ID = `t3092cdp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const TENANT_ID = `tenant_${RUN_ID}`;
const DEST_ID = `dest-${RUN_ID}`;

async function cleanup(): Promise<void> {
  await db.execute(sql`
    DELETE FROM orb_notifications
    WHERE dedup_key = ${`cdp_destination_drift:${DEST_ID}`}
       OR metadata::text LIKE ${`%${RUN_ID}%`}
  `);
}

before(async () => { await ensureOrbTables(); await cleanup(); });
after(async () => { await cleanup(); });

function breach(): DriftBreach {
  return {
    destinationId: DEST_ID,
    destinationName: `Meta CAPI [${RUN_ID}]`,
    destinationType: "meta_capi",
    kinds: ["silent", "delivery_rate_critical"],
    dropRate: 0,
    successRate: 0.3,
    p95LatencyMs: 0,
    totalEvents: 200,
    deliveryRate: 0.3,
    hoursSinceLastSuccess: 12,
    deliveryWindowEvents: 200,
    tenantId: TENANT_ID,
  };
}

test("cdp-watcher: drift-breach lander i orb_notifications som drift/critical med tenant_id", async () => {
  const ok = await __testing.dispatchAlert(breach());
  assert.equal(ok, true);

  const rows = await db.execute(sql`
    SELECT category, tenant_id, dedup_key, severity, type
    FROM orb_notifications
    WHERE dedup_key = ${`cdp_destination_drift:${DEST_ID}`}
  `);
  assert.equal(rows.rows.length, 1, "én rad skal være skrevet");
  const row = rows.rows[0] as { category: string; tenant_id: string | null; dedup_key: string; severity: string; type: string };
  assert.equal(row.category, "drift");
  assert.equal(row.tenant_id, TENANT_ID);
  assert.equal(row.dedup_key, `cdp_destination_drift:${DEST_ID}`);
  assert.equal(row.severity, "critical");
  assert.equal(row.type, "cdp_destination_drift");
});

test("cdp-watcher: andre kall innen cooldown gir dedup-skip", async () => {
  // Første kall har allerede landet rad i forrige test — andre kall her
  // verifiserer at samme dedup_key blokkerer.
  await __testing.dispatchAlert(breach());

  const rows = await db.execute(sql`
    SELECT COUNT(*)::int AS c FROM orb_notifications
    WHERE dedup_key = ${`cdp_destination_drift:${DEST_ID}`}
  `);
  assert.equal(Number((rows.rows[0] as { c: number }).c), 1, "kun én rad selv etter to dispatch-kall");
});
