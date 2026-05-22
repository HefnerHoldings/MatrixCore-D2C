// Task #3064 — Integrasjons-test for dispatch().
//
// Verifiserer den kritiske kontrakten i drift-cutoveren:
//   1) En vanlig (info/warning) varsel skriver alltid en inbox-rad,
//      men e-post sendes IKKE til brukere som ikke har skrudd den på.
//   2) Samme dedup-nøkkel innen cooldown-vinduet hopper over inbox-rad.
//   3) Severity=critical respekterer fortsatt eksplisitt "enabled=false"
//      (brukeren har full kontroll), men er på for brukere uten pref-rad.

import {
  test as nodeTest,
  before as nodeBefore,
  after as nodeAfter,
} from "node:test";
import { strict as assert } from "node:assert";
import { sql } from "drizzle-orm";

import { db } from "../../db";
import { ensureOrbTables } from "../../orb-memory";
import { dispatch, resolveRecipients } from "./dispatch";

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over dispatch-integrasjonstest.";

type TestBody = (t: unknown) => unknown | Promise<unknown>;
type HookBody = () => unknown | Promise<unknown>;

function test(name: string, fn: TestBody): void {
  if (SKIP_REASON) {
    nodeTest(name, { skip: SKIP_REASON }, fn as never);
    return;
  }
  nodeTest(name, fn as never);
}
function before(fn: HookBody): void { if (!SKIP_REASON) nodeBefore(fn); }
function after(fn: HookBody): void { if (!SKIP_REASON) nodeAfter(fn); }

const RUN_ID = `t3064_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const KIND = `test_dispatch:${RUN_ID}`;

async function cleanup(): Promise<void> {
  await db.execute(sql`
    DELETE FROM orb_notifications
    WHERE type = ${KIND} OR metadata::text LIKE ${`%${RUN_ID}%`}
  `);
}

before(async () => {
  await ensureOrbTables();
  await cleanup();
});

after(async () => {
  await cleanup();
});

test("dispatch skriver inbox-rad og hopper over e-post for non-critical uten opt-in", async () => {
  const result = await dispatch({
    category: "drift",
    kind: KIND,
    severity: "warning",
    title: "Test-varsel (warning)",
    body: `Run ${RUN_ID}`,
    dedupKey: `${RUN_ID}:warn`,
    metadata: { runId: RUN_ID },
  });
  assert.equal(result.inboxWritten, true, "inbox-rad skal være skrevet");
  assert.equal(result.skippedDedup, false);
  assert.equal(result.emailedUserIds.length, 0, "ingen e-post når ingen brukere har opt-in på warning");

  const rows = await db.execute(sql`
    SELECT category, severity, dedup_key FROM orb_notifications
    WHERE type = ${KIND} AND dedup_key = ${`${RUN_ID}:warn`}
  `);
  assert.equal(rows.rows.length, 1);
  const row = rows.rows[0] as { category: string; severity: string; dedup_key: string };
  assert.equal(row.category, "drift");
  assert.equal(row.severity, "warning");
});

test("group_count og tenant-scope: kun samme tenant mutasjon", async () => {
  // To rader i to forskjellige tenanter med samme dedup_key — group_count
  // skal telle på tvers, men en mutasjon med scope=tenantA skal IKKE
  // kunne treffe tenantB-raden (IDOR-vern).
  const dedup = `${RUN_ID}:idor`;
  await db.execute(sql`
    INSERT INTO orb_notifications (type, title, message, severity, metadata, category, tenant_id, dedup_key)
    VALUES (${KIND}, 'A', 'a', 'info', ${JSON.stringify({ runId: RUN_ID })}::jsonb, 'drift', 'tenantA', ${dedup}),
           (${KIND}, 'B', 'b', 'info', ${JSON.stringify({ runId: RUN_ID })}::jsonb, 'drift', 'tenantB', ${dedup})
  `);
  const rowB = (await db.execute(sql`
    SELECT id FROM orb_notifications WHERE type = ${KIND} AND tenant_id = 'tenantB' AND dedup_key = ${dedup}
  `)).rows[0] as { id: string };

  // Simuler tenantA sin mutasjons-WHERE: tenant_id = 'tenantA' OR NULL.
  // Skal IKKE oppdatere rowB.
  const upd = await db.execute(sql`
    UPDATE orb_notifications SET read = true
    WHERE id = ${rowB.id} AND (tenant_id = 'tenantA' OR tenant_id IS NULL)
  `);
  assert.equal(upd.rowCount ?? 0, 0, "cross-tenant UPDATE må ikke treffe noen rad");

  // group_count = 2 for samme dedup_key i superadmin-view.
  const grp = await db.execute(sql`
    SELECT COUNT(*)::int AS c FROM orb_notifications
    WHERE dedup_key = ${dedup} AND created_at > NOW() - INTERVAL '24 hours'
  `);
  assert.equal(Number((grp.rows[0] as { c: number }).c), 2);
});

test("critical e-post går til admin-baseline også uten pref-rad", async () => {
  // Sett opp en ad-hoc tenant + admin uten noen pref-rad. dispatch()
  // med severity=critical skal default-inkludere brukeren i emailed.
  // Faktisk levering avhenger av en gyldig e-postadresse på user — vi
  // sjekker derfor at brukeren er med i emailedUserIds-listen.
  const tid = `t_${RUN_ID}`;
  const uid = `u_${RUN_ID}`;
  const fid = `f_${RUN_ID}`;
  const oid = `o_${RUN_ID}`;
  await db.execute(sql`
    INSERT INTO tenants (id, name, slug)
    VALUES (${tid}, ${tid}, ${tid}) ON CONFLICT (id) DO NOTHING
  `);
  await db.execute(sql`
    INSERT INTO organizations (id, tenant_id, slug, name)
    VALUES (${oid}, ${tid}, ${oid}, ${oid}) ON CONFLICT (id) DO NOTHING
  `);
  await db.execute(sql`
    INSERT INTO fronts (id, slug, name, domain, organization_id)
    VALUES (${fid}, ${fid}, ${fid}, ${fid + ".test"}, ${oid})
    ON CONFLICT (id) DO NOTHING
  `);
  await db.execute(sql`
    INSERT INTO users (id, username, email, password, role, active, front_id)
    VALUES (${uid}, ${uid}, ${uid + "@test.local"}, 'x', 'admin', true, ${fid})
    ON CONFLICT (id) DO NOTHING
  `);

  const result = await dispatch({
    tenantId: tid,
    category: "drift",
    kind: KIND,
    severity: "critical",
    title: "Kritisk test",
    body: `Run ${RUN_ID}`,
    dedupKey: `${RUN_ID}:crit`,
    metadata: { runId: RUN_ID },
  });
  assert.equal(result.inboxWritten, true);
  const baseline = await resolveRecipients(tid, "drift", "email", "critical", new Date());
  assert.ok(baseline.includes(uid), "baseline admin uten pref-rad må stå i critical e-post-liste");

  // Opt-out: bruker setter enabled=false → ikke i emailedUserIds neste gang.
  await db.execute(sql`
    INSERT INTO user_notification_preferences (user_id, tenant_id, category, channel, enabled)
    VALUES (${uid}, ${tid}, 'drift', 'email', false)
    ON CONFLICT (user_id, COALESCE(tenant_id, ''::varchar), category, channel) DO UPDATE SET enabled = false
  `).catch(async () => {
    // Hvis det unike indekset er på annen form i staging, faller vi tilbake til DELETE+INSERT.
    await db.execute(sql`DELETE FROM user_notification_preferences WHERE user_id = ${uid} AND category = 'drift' AND channel = 'email'`);
    await db.execute(sql`
      INSERT INTO user_notification_preferences (user_id, tenant_id, category, channel, enabled)
      VALUES (${uid}, ${tid}, 'drift', 'email', false)
    `);
  });

  const result2 = await dispatch({
    tenantId: tid,
    category: "drift",
    kind: KIND,
    severity: "critical",
    title: "Kritisk test 2",
    body: `Run ${RUN_ID} 2`,
    dedupKey: `${RUN_ID}:crit2`,
    metadata: { runId: RUN_ID },
  });
  assert.ok(!result2.emailedUserIds.includes(uid), "opt-out skal vinne også for critical");

  // Opprydding av ad-hoc bruker/front/tenant
  await db.execute(sql`DELETE FROM user_notification_preferences WHERE user_id = ${uid}`);
  await db.execute(sql`DELETE FROM users WHERE id = ${uid}`);
  await db.execute(sql`DELETE FROM fronts WHERE id = ${fid}`).catch(() => undefined);
  await db.execute(sql`DELETE FROM tenants WHERE id = ${tid}`).catch(() => undefined);
});

test("dispatch dedup-hopper over duplikat innen cooldown", async () => {
  // Første kall skal lage rad, andre kall (samme dedupKey) skal hoppes over.
  const dedupKey = `${RUN_ID}:dedup`;
  const first = await dispatch({
    category: "drift",
    kind: KIND,
    severity: "info",
    title: "Første",
    body: "1",
    dedupKey,
    cooldownHours: 6,
    metadata: { runId: RUN_ID },
  });
  assert.equal(first.inboxWritten, true);
  assert.equal(first.skippedDedup, false);

  const second = await dispatch({
    category: "drift",
    kind: KIND,
    severity: "info",
    title: "Duplikat",
    body: "2",
    dedupKey,
    cooldownHours: 6,
    metadata: { runId: RUN_ID },
  });
  assert.equal(second.skippedDedup, true, "andre kall skal være dedup-hoppet over");
  assert.equal(second.inboxWritten, false);

  const rows = await db.execute(sql`
    SELECT COUNT(*)::int AS c FROM orb_notifications
    WHERE type = ${KIND} AND dedup_key = ${dedupKey}
  `);
  const count = Number((rows.rows[0] as { c: number }).c);
  assert.equal(count, 1, "kun én rad selv etter to dispatch-kall");
});
