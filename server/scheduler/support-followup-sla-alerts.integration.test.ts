// Task #885 — Integrasjonstest for SLA-overvåkeren.
//
// Hovedkontrakten vi beskytter:
//   1) Hver overdue support_followup-rad får én admin-notifikasjon
//      (idempotent — ingen duplikater når jobben kjøres flere ganger)
//   2) Når antall overdue rader > BATCH_SIZE (200) skal *alle* fortsatt
//      bli varslet, ikke kun de første 200. Dette er regresjonstesten
//      mot at jobben "sulter" senere rader fordi NOT EXISTS-filteret
//      ikke ble brukt på SQL-siden.
//   3) Allerede-godkjente eller ikke-overdue rader skal aldri få varsel.

import {
  test as nodeTest,
  before as nodeBefore,
  after as nodeAfter,
} from "node:test";
import { strict as assert } from "node:assert";
import { sql } from "drizzle-orm";

import { db, pool } from "../db";
import {
  buildSupportSlaLink,
  processSupportFollowupSlaAlerts,
} from "./support-followup-sla-alerts";

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over SLA-integrasjonstest (krever Postgres).";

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

const RUN_ID = `t885_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const FRONT_ID = `front_${RUN_ID}`;
const SUBJECT_PREFIX = `subj_${RUN_ID}_`;

async function ensureFront(): Promise<void> {
  // Vi trenger ikke en ekte front-rad for denne testen siden
  // surveyApprovalQueue.frontId ikke har FK-constraint i schema,
  // men vi rydder uansett.
}

async function cleanup(): Promise<void> {
  // Slett varsler vi har laget (link inneholder kø-id-en, men vi
  // sletter på type + by-link-prefix som matcher run-IDen via
  // subqueries til survey_approval_queue).
  await db.execute(sql`
    DELETE FROM admin_notifications
    WHERE type = 'support_sla_breach'
      AND link IN (
        SELECT '/admin/marked/godkjennings-ko?tab=support&id=' || id
        FROM survey_approval_queue
        WHERE front_id = ${FRONT_ID}
      )
  `);
  await db.execute(sql`
    DELETE FROM survey_approval_queue WHERE front_id = ${FRONT_ID}
  `);
}

before(async () => {
  await ensureFront();
  await cleanup();
});

after(async () => {
  await cleanup();
  await pool.end().catch(() => {});
});

async function seedQueueRow(opts: {
  index: number;
  kind: "support_followup" | "ugc";
  status: "pending" | "approved" | "rejected";
  slaHoursFromNow: number; // negativ = over SLA
}): Promise<void> {
  const subjectId = `${SUBJECT_PREFIX}${opts.kind}_${opts.status}_${opts.index}`;
  await db.execute(sql`
    INSERT INTO survey_approval_queue
      (front_id, kind, subject_id, status, sla_due_at, created_at, updated_at)
    VALUES (
      ${FRONT_ID},
      ${opts.kind},
      ${subjectId},
      ${opts.status},
      NOW() + (${opts.slaHoursFromNow} || ' hours')::interval,
      NOW() - INTERVAL '14 days',
      NOW()
    )
  `);
}

async function countNotificationsForFront(): Promise<number> {
  const result = await db.execute<{ n: string }>(sql`
    SELECT COUNT(*)::text AS n FROM admin_notifications
    WHERE type = 'support_sla_breach'
      AND link IN (
        SELECT '/admin/marked/godkjennings-ko?tab=support&id=' || id
        FROM survey_approval_queue
        WHERE front_id = ${FRONT_ID}
      )
  `);
  const row = (result.rows ?? result)[0] as { n: string } | undefined;
  return row ? Number(row.n) : 0;
}

test("idempotent: andre kjøring oppretter ingen nye varsler for samme rader", async () => {
  await cleanup();
  for (let i = 0; i < 5; i += 1) {
    await seedQueueRow({
      index: i,
      kind: "support_followup",
      status: "pending",
      slaHoursFromNow: -48,
    });
  }

  const first = await processSupportFollowupSlaAlerts();
  assert.equal(first.notified, 5, "første kjøring skal varsle alle 5 overdue rader");
  assert.equal(first.failed, 0);

  const second = await processSupportFollowupSlaAlerts();
  assert.equal(second.notified, 0, "andre kjøring skal ikke opprette duplikater");
  assert.equal(second.candidates, 0, "kandidater er filtrert bort i SQL");

  assert.equal(
    await countNotificationsForFront(),
    5,
    "totalt antall varsler er fortsatt 5 etter to kjøringer",
  );
});

test("filtrerer bort ikke-pending og ikke-overdue rader", async () => {
  await cleanup();
  await seedQueueRow({ index: 0, kind: "support_followup", status: "pending", slaHoursFromNow: -24 });
  await seedQueueRow({ index: 1, kind: "support_followup", status: "approved", slaHoursFromNow: -24 });
  await seedQueueRow({ index: 2, kind: "support_followup", status: "rejected", slaHoursFromNow: -24 });
  await seedQueueRow({ index: 3, kind: "support_followup", status: "pending", slaHoursFromNow: 24 });
  await seedQueueRow({ index: 4, kind: "ugc", status: "pending", slaHoursFromNow: -24 });

  const out = await processSupportFollowupSlaAlerts();
  assert.equal(out.notified, 1, "kun den ene pending+overdue+support_followup-raden skal varsles");
  assert.equal(await countNotificationsForFront(), 1);
});

test("varsler alle rader selv når antall overdue overstiger BATCH_SIZE (200)", async () => {
  // Regresjonstest mot starvasjon: når vi seeder 250 overdue rader, må
  // jobben varsle alle 250 — ikke bare de første 200.
  await cleanup();
  // Bruk litt forskjellig slaDueAt så ORDER BY-en blir deterministisk
  // og ikke avhenger av insert-rekkefølge.
  for (let i = 0; i < 250; i += 1) {
    await seedQueueRow({
      index: i,
      kind: "support_followup",
      status: "pending",
      // Alle 250 må være overdue (negativ): -250h..-1h.
      slaHoursFromNow: -(250 - i),
    });
  }

  const out = await processSupportFollowupSlaAlerts();
  assert.equal(out.failed, 0, "ingen rader skal feile i happy-path");
  assert.equal(out.notified, 250, "alle 250 overdue rader skal få ett varsel");
  assert.equal(await countNotificationsForFront(), 250);

  // Andre kjøring skal være no-op.
  const again = await processSupportFollowupSlaAlerts();
  assert.equal(again.notified, 0);
  assert.equal(await countNotificationsForFront(), 250);
});

test("link på opprettet varsel matcher buildSupportSlaLink-kontrakten", async () => {
  await cleanup();
  await seedQueueRow({ index: 99, kind: "support_followup", status: "pending", slaHoursFromNow: -48 });

  const out = await processSupportFollowupSlaAlerts();
  assert.equal(out.notified, 1);

  const r = await db.execute<{ id: string; link: string }>(sql`
    SELECT q.id::text AS id, n.link
    FROM survey_approval_queue q
    JOIN admin_notifications n
      ON n.type = 'support_sla_breach'
     AND n.link = '/admin/marked/godkjennings-ko?tab=support&id=' || q.id
    WHERE q.front_id = ${FRONT_ID}
  `);
  const rows = (r.rows ?? r) as Array<{ id: string; link: string }>;
  assert.equal(rows.length, 1, "skal finne det ene paret");
  assert.equal(rows[0].link, buildSupportSlaLink(rows[0].id));
});
