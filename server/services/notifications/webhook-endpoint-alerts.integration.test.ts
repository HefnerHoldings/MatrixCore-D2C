// Task #3092 — Verifiserer at sendWebhookEndpointAlert ruter alarmer
// gjennom dispatch() og at de havner i orb_notifications med riktig
// (category, tenant_id, dedup_key). Tester også at dedup blokkerer
// repeterte alarmer fra samme endepunkt+kind innen cooldown-vinduet.

import { test as nodeTest, before as nodeBefore, after as nodeAfter } from "node:test";
import { strict as assert } from "node:assert";
import { sql } from "drizzle-orm";

import { db } from "../../db";
import { ensureOrbTables } from "../../orb-memory";
import { sendWebhookEndpointAlert } from "./webhook-endpoint-alerts";

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over webhook-endpoint-alerts-integrasjonstest.";

type TestBody = (t: unknown) => unknown | Promise<unknown>;
type HookBody = () => unknown | Promise<unknown>;

function test(name: string, fn: TestBody): void {
  if (SKIP_REASON) nodeTest(name, { skip: SKIP_REASON }, fn as never);
  else nodeTest(name, fn as never);
}
function before(fn: HookBody): void { if (!SKIP_REASON) nodeBefore(fn); }
function after(fn: HookBody): void { if (!SKIP_REASON) nodeAfter(fn); }

const RUN_ID = `t3092wh_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const TENANT_ID = `tenant_${RUN_ID}`;

async function cleanup(): Promise<void> {
  await db.execute(sql`
    DELETE FROM orb_notifications
    WHERE tenant_id = ${TENANT_ID}
       OR metadata::text LIKE ${`%${RUN_ID}%`}
  `);
}

before(async () => { await ensureOrbTables(); await cleanup(); });
after(async () => { await cleanup(); });

test("webhook auto_disabled lander som drift/critical med tenant_id + stabil dedup_key", async () => {
  const endpointId = `ep-${RUN_ID}`;
  await sendWebhookEndpointAlert("auto_disabled", {
    id: endpointId,
    url: `https://hooks.${RUN_ID}.test/foo`,
    description: `endpoint ${RUN_ID}`,
    tenantId: TENANT_ID,
    consecutiveFailures: 10,
    errorMessage: "connect ECONNREFUSED",
    responseCode: null,
  });

  const rows = await db.execute(sql`
    SELECT category, tenant_id, dedup_key, severity, type
    FROM orb_notifications
    WHERE dedup_key = ${`webhook_endpoint:${endpointId}:auto_disabled`}
  `);
  assert.equal(rows.rows.length, 1, "én rad skal være skrevet");
  const row = rows.rows[0] as { category: string; tenant_id: string | null; dedup_key: string; severity: string; type: string };
  assert.equal(row.category, "drift");
  assert.equal(row.tenant_id, TENANT_ID);
  assert.equal(row.dedup_key, `webhook_endpoint:${endpointId}:auto_disabled`);
  assert.equal(row.severity, "critical");
  assert.equal(row.type, "webhook_endpoint_auto_disabled");
});

test("webhook near_threshold lander som drift/warning", async () => {
  const endpointId = `ep-near-${RUN_ID}`;
  await sendWebhookEndpointAlert("near_threshold", {
    id: endpointId,
    url: `https://hooks.${RUN_ID}.test/bar`,
    description: null,
    tenantId: TENANT_ID,
    consecutiveFailures: 8,
    errorMessage: null,
    responseCode: 502,
  });

  const rows = await db.execute(sql`
    SELECT category, tenant_id, severity FROM orb_notifications
    WHERE dedup_key = ${`webhook_endpoint:${endpointId}:near_threshold`}
  `);
  assert.equal(rows.rows.length, 1);
  const row = rows.rows[0] as { category: string; tenant_id: string | null; severity: string };
  assert.equal(row.category, "drift");
  assert.equal(row.tenant_id, TENANT_ID);
  assert.equal(row.severity, "warning");
});

test("webhook dedup-cooldown blokkerer andre kall for samme endpoint+kind", async () => {
  const endpointId = `ep-dup-${RUN_ID}`;
  const ep = {
    id: endpointId,
    url: `https://hooks.${RUN_ID}.test/dup`,
    description: null,
    tenantId: TENANT_ID,
    consecutiveFailures: 10,
    errorMessage: null,
    responseCode: 500,
  };
  await sendWebhookEndpointAlert("auto_disabled", ep);
  await sendWebhookEndpointAlert("auto_disabled", ep);

  const rows = await db.execute(sql`
    SELECT COUNT(*)::int AS c FROM orb_notifications
    WHERE dedup_key = ${`webhook_endpoint:${endpointId}:auto_disabled`}
  `);
  assert.equal(Number((rows.rows[0] as { c: number }).c), 1, "kun én rad selv etter to alert-kall");
});
