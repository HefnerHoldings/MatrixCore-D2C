// Task #3092 — Verifiserer at det daglige sammendraget av avviste
// produkter ruter inbox-raden gjennom dispatch() med riktig
// (category='marked', tenant_id, dedup_key='daily_rejected_summary:
// <tenant>:<oslo-dato>'). Tester også dedup ved gjentatt kall samme dag.

import { test as nodeTest, before as nodeBefore, after as nodeAfter } from "node:test";
import { strict as assert } from "node:assert";
import { sql } from "drizzle-orm";

import { db } from "../db";
import { ensureOrbTables } from "../orb-memory";
import { dispatchRejectionsDigestToInbox } from "./channel-rejections-daily-summary";

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over channel-rejections-daily-summary-integrasjonstest.";

type TestBody = (t: unknown) => unknown | Promise<unknown>;
type HookBody = () => unknown | Promise<unknown>;

function test(name: string, fn: TestBody): void {
  if (SKIP_REASON) nodeTest(name, { skip: SKIP_REASON }, fn as never);
  else nodeTest(name, fn as never);
}
function before(fn: HookBody): void { if (!SKIP_REASON) nodeBefore(fn); }
function after(fn: HookBody): void { if (!SKIP_REASON) nodeAfter(fn); }

const RUN_ID = `t3092crs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const TENANT_ID = `tenant_${RUN_ID}`;
const OSLO_DATE = "2026-05-22";
const DEDUP = `daily_rejected_summary:${TENANT_ID}:${OSLO_DATE}`;

async function cleanup(): Promise<void> {
  await db.execute(sql`
    DELETE FROM orb_notifications
    WHERE dedup_key = ${DEDUP}
       OR metadata::text LIKE ${`%${RUN_ID}%`}
  `);
}

before(async () => { await ensureOrbTables(); await cleanup(); });
after(async () => { await cleanup(); });

function buildSummary(totalNew = 3) {
  return {
    tenantId: TENANT_ID,
    tenantName: `Tenant ${RUN_ID}`,
    total: 7,
    totalNewLast24h: totalNew,
    byChannel: [
      {
        channelId: `chan-${RUN_ID}`,
        channelName: "Amazon NO",
        channelType: "amazon",
        count: 5,
        newLast24h: totalNew,
        topReasons: [{ reason: "missing_gtin", count: 5 }],
      },
    ],
  };
}

test("daglig sammendrag lander som marked/warning med tenant_id + (tenant, dato)-dedup_key", async () => {
  await dispatchRejectionsDigestToInbox(TENANT_ID, `Tenant ${RUN_ID}`, buildSummary(3), OSLO_DATE);

  const rows = await db.execute(sql`
    SELECT category, tenant_id, dedup_key, severity, type
    FROM orb_notifications WHERE dedup_key = ${DEDUP}
  `);
  assert.equal(rows.rows.length, 1);
  const row = rows.rows[0] as { category: string; tenant_id: string | null; dedup_key: string; severity: string; type: string };
  assert.equal(row.category, "marked");
  assert.equal(row.tenant_id, TENANT_ID);
  assert.equal(row.dedup_key, DEDUP);
  assert.equal(row.severity, "warning", "totalNewLast24h>0 ⇒ warning");
  assert.equal(row.type, "daily_rejected_summary");
});

test("daglig sammendrag dedup-skip ved andre kall samme dag", async () => {
  // Første kall skjedde i forrige test; andre kall skal være dedup-blokkert.
  await dispatchRejectionsDigestToInbox(TENANT_ID, `Tenant ${RUN_ID}`, buildSummary(5), OSLO_DATE);

  const rows = await db.execute(sql`
    SELECT COUNT(*)::int AS c FROM orb_notifications WHERE dedup_key = ${DEDUP}
  `);
  assert.equal(Number((rows.rows[0] as { c: number }).c), 1, "kun én rad pr. tenant pr. Oslo-dato");
});

test("stabilt restparti (ingen nye siste 24t) lander som info", async () => {
  const tenantId = `${TENANT_ID}_stable`;
  const dedup = `daily_rejected_summary:${tenantId}:${OSLO_DATE}`;
  await db.execute(sql`DELETE FROM orb_notifications WHERE dedup_key = ${dedup}`);
  await dispatchRejectionsDigestToInbox(tenantId, `Tenant stable ${RUN_ID}`, {
    ...buildSummary(0),
    tenantId,
  }, OSLO_DATE);

  const rows = await db.execute(sql`
    SELECT category, severity, tenant_id FROM orb_notifications WHERE dedup_key = ${dedup}
  `);
  assert.equal(rows.rows.length, 1);
  const row = rows.rows[0] as { category: string; severity: string; tenant_id: string | null };
  assert.equal(row.category, "marked");
  assert.equal(row.severity, "info");
  assert.equal(row.tenant_id, tenantId);
  await db.execute(sql`DELETE FROM orb_notifications WHERE dedup_key = ${dedup}`);
});
