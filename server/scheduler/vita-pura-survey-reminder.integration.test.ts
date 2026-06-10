// Task #854 — Integrasjonstest for Ditt Selskap tilfredshets-påminnelses-jobben.
//
// Beskytter de tre kritiske invariantene fra Task #850:
//   1) Idempotens — samme invitasjon skal aldri få to påminnelser, selv om
//      jobben kjøres flere ganger på rad.
//   2) `answeredAt`-filtrering — invitasjoner kunden har svart på skal
//      aldri få påminnelse.
//   3) Feature-flagg-av — påminnelse skal ikke sendes for fronter som har
//      slått av `vita_pura_satisfaction_survey_2026`.
// + happy path: når alt er på plass skal e-post sendes og
//   `reminder_sent_at` settes på invitasjonen.
//
// Følger samme skip-pattern som `novelty-quality-alerts.integration.test.ts`
// (krever DATABASE_URL — hopper over ellers) og bruker `sender`-injection-
// seamen i `processVitaPuraSurveyReminders` for å unngå Resend-konnektoren.

import {
  test as nodeTest,
  before as nodeBefore,
  after as nodeAfter,
} from "node:test";
import { strict as assert } from "node:assert";
import { sql, eq } from "drizzle-orm";

import { db, pool } from "../db";
import {
  processVitaPuraSurveyReminders,
  type VitaPuraReminderSender,
} from "./vita-pura-survey-reminder";
import { ensureSurveyTables } from "../services/surveys-ensure";
import {
  ensureFrontFeatureDisabledMessageColumn,
  setFrontFeaturesBulk,
  invalidateFrontFeatureCache,
} from "../services/front-features";
import { surveyInvitations, surveys, surveyVersions } from "@shared/schema";

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over påminnelses-integrasjonstest (krever Postgres).";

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

const RUN_ID = `t854_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const FRONT_ID = `front_${RUN_ID}`;
const SURVEY_SLUG = "tilfredshets-undersokelse-2026";

let surveyId = "";
let versionId = "";

async function cleanup(): Promise<void> {
  await db.execute(sql`
    DELETE FROM survey_invitations
    WHERE token_id LIKE ${`tok_${RUN_ID}_%`}
  `);
  // Front-feature-overrides for vår test-front
  await db.execute(sql`
    DELETE FROM front_feature_flags WHERE front_id = ${FRONT_ID}
  `);
  invalidateFrontFeatureCache(FRONT_ID);
}

before(async () => {
  await ensureSurveyTables();
  await ensureFrontFeatureDisabledMessageColumn();
  await cleanup();

  // Opprett én survey + version som alle invitasjoner peker på. Slug må
  // matche `VITA_PURA_SURVEY_SLUG` i påminnelses-jobben.
  const [s] = await db
    .insert(surveys)
    .values({
      frontId: FRONT_ID,
      slug: SURVEY_SLUG,
      title: `Test ${RUN_ID}`,
      status: "published",
    })
    .returning({ id: surveys.id });
  surveyId = s.id;

  const [v] = await db
    .insert(surveyVersions)
    .values({
      surveyId,
      version: 1,
      graphJson: { nodes: [], edges: [] },
      checklistJson: {},
      publishedAt: new Date(),
    })
    .returning({ id: surveyVersions.id });
  versionId = v.id;

  await db
    .update(surveys)
    .set({ currentVersionId: versionId })
    .where(eq(surveys.id, surveyId));
});

after(async () => {
  await cleanup();
  if (surveyId) {
    await db.delete(surveyVersions).where(eq(surveyVersions.surveyId, surveyId));
    await db.delete(surveys).where(eq(surveys.id, surveyId));
  }
  await pool.end().catch(() => {});
});

interface SeedOpts {
  suffix: string;
  email?: string | null;
  sentDaysAgo: number;
  answered?: boolean;
  reminderAlreadySent?: boolean;
  expiresInDays?: number;
}

async function seedInvitation(opts: SeedOpts): Promise<string> {
  const tokenId = `tok_${RUN_ID}_${opts.suffix}`;
  const sentAt = new Date(Date.now() - opts.sentDaysAgo * 86400_000);
  const expiresAt = new Date(
    Date.now() + (opts.expiresInDays ?? 30) * 86400_000,
  );
  const [row] = await db
    .insert(surveyInvitations)
    .values({
      surveyId,
      versionId,
      frontId: FRONT_ID,
      tokenId,
      customerEmail: opts.email === undefined
        ? `${opts.suffix}-${RUN_ID}@test.local`
        : opts.email,
      status: "sent",
      sentAt,
      answeredAt: opts.answered ? new Date() : null,
      reminderSentAt: opts.reminderAlreadySent ? new Date() : null,
      expiresAt,
    })
    .returning({ id: surveyInvitations.id });
  return row.id;
}

async function setFeature(enabled: boolean): Promise<void> {
  await setFrontFeaturesBulk(
    FRONT_ID,
    [{ key: "vita_pura_satisfaction_survey_2026", isEnabled: enabled }],
    null,
  );
}

async function getInvitation(id: string) {
  const [row] = await db
    .select()
    .from(surveyInvitations)
    .where(eq(surveyInvitations.id, id))
    .limit(1);
  return row;
}

function makeRecordingSender(): {
  sender: VitaPuraReminderSender;
  calls: Array<{ to: string; invitationId: string }>;
} {
  const calls: Array<{ to: string; invitationId: string }> = [];
  const sender: VitaPuraReminderSender = async (params) => {
    calls.push({ to: params.to, invitationId: params.invitationId });
    return true;
  };
  return { sender, calls };
}

test("happy path: sender e-post og setter reminder_sent_at", async () => {
  await cleanup();
  await setFeature(true);
  const id = await seedInvitation({ suffix: "happy", sentDaysAgo: 8 });

  const { sender, calls } = makeRecordingSender();
  const r = await processVitaPuraSurveyReminders(new Date(), { sender });

  assert.equal(r.sent, 1, "skal sende én påminnelse");
  assert.equal(r.failed, 0);
  assert.equal(calls.length, 1, "sender skal kalles én gang");
  assert.equal(calls[0].invitationId, id);

  const inv = await getInvitation(id);
  assert.ok(inv?.reminderSentAt, "reminder_sent_at skal være satt");
});

test("idempotens: andre kjøring sender ikke ny påminnelse", async () => {
  await cleanup();
  await setFeature(true);
  const id = await seedInvitation({ suffix: "idemp", sentDaysAgo: 10 });

  const first = makeRecordingSender();
  const r1 = await processVitaPuraSurveyReminders(new Date(), { sender: first.sender });
  assert.equal(r1.sent, 1, "første pass: én sendt");
  assert.equal(first.calls.length, 1);

  const second = makeRecordingSender();
  const r2 = await processVitaPuraSurveyReminders(new Date(), { sender: second.sender });
  assert.equal(r2.scanned, 0, "andre pass: ingen kandidater (filtrert i SQL)");
  assert.equal(r2.sent, 0);
  assert.equal(second.calls.length, 0, "sender skal ikke kalles igjen");

  const inv = await getInvitation(id);
  assert.ok(inv?.reminderSentAt, "reminder_sent_at skal fortsatt være satt");
});

test("answeredAt satt: ingen påminnelse selv om sentAt er gammel nok", async () => {
  await cleanup();
  await setFeature(true);
  const id = await seedInvitation({
    suffix: "answered",
    sentDaysAgo: 14,
    answered: true,
  });

  const { sender, calls } = makeRecordingSender();
  const r = await processVitaPuraSurveyReminders(new Date(), { sender });
  assert.equal(r.scanned, 0, "answeredAt skal filtreres i SQL");
  assert.equal(r.sent, 0);
  assert.equal(calls.length, 0, "sender må aldri kalles for besvarte invitasjoner");

  const inv = await getInvitation(id);
  assert.equal(inv?.reminderSentAt, null, "reminder_sent_at skal forbli null");
});

test("feature-flagg av: påminnelse skippes og reminder_sent_at forblir null", async () => {
  await cleanup();
  await setFeature(false);
  const id = await seedInvitation({ suffix: "flagoff", sentDaysAgo: 9 });

  const { sender, calls } = makeRecordingSender();
  const r = await processVitaPuraSurveyReminders(new Date(), { sender });

  assert.equal(r.sent, 0, "ingen påminnelser skal sendes når flagget er av");
  assert.equal(r.skipped, 1, "raden skal telles som skipped");
  assert.equal(calls.length, 0, "sender må aldri kalles når flagget er av");

  const inv = await getInvitation(id);
  assert.equal(
    inv?.reminderSentAt,
    null,
    "reminder_sent_at skal forbli null så jobben kan plukke den opp igjen når flagget slås på",
  );
});
