// Task #885 — Tester for negativ-svar-SLA-overvåkeren.
//
// Vi dekker:
//   - deep-link-en peker på riktig fane og bærer kø-id-en (kontrakten
//     mot GodkjenningsKo-siden)
//   - tittel/melding reflekterer hvor lenge raden har vært i kø og
//     hvor mange dager den er over fristen
//   - scheduler/index.ts importerer og kaller jobben som en daglig
//     oppgave (forhindrer regresjoner ved omorganisering av runDailyTasks)

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  __testHelpers,
  buildSupportSlaLink,
} from "./support-followup-sla-alerts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");

test("buildSupportSlaLink: peker på Godkjennings-kø, support-fanen, med kø-id", () => {
  const link = buildSupportSlaLink("queue-123");
  assert.equal(link, "/admin/marked/godkjennings-ko?tab=support&id=queue-123");
});

test("buildSupportSlaLink: encoder kø-id slik at spesialtegn ikke ødelegger URL-en", () => {
  const link = buildSupportSlaLink("a b/c?d");
  assert.match(link, /tab=support/);
  // encodeURIComponent enkoder space, /, ? slik at spørrestrengen forblir parsable.
  assert.match(link, /id=a%20b%2Fc%3Fd$/);
});

test("describeOverdue: melding inneholder antall dager over SLA og rad-alder", () => {
  const now = new Date("2026-05-04T12:00:00Z");
  // SLA-fristen var 3 dager siden, raden ble opprettet for 10 dager siden.
  const slaDueAt = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);
  const createdAt = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000);
  const out = __testHelpers.describeOverdue(
    { id: "q1", frontId: "f1", slaDueAt, createdAt },
    now,
  );
  assert.match(out.title, /3 d forsinket/);
  assert.match(out.message, /10 dager/);
  assert.match(out.message, /3 dag/);
});

test("describeOverdue: avrunder forsinkelse til minst 1 dag selv ved få timer", () => {
  // Kun 4 timer over SLA — vi skal fortsatt rapportere ≥ 1 dag for å
  // unngå "0 d forsinket"-meldinger.
  const now = new Date("2026-05-04T12:00:00Z");
  const slaDueAt = new Date(now.getTime() - 4 * 60 * 60 * 1000);
  const createdAt = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const out = __testHelpers.describeOverdue(
    { id: "q2", frontId: "f1", slaDueAt, createdAt },
    now,
  );
  assert.match(out.title, /1 d forsinket/);
});

test("scheduler/index.ts importerer og kaller processSupportFollowupSlaAlerts", () => {
  const src = readFileSync(
    path.join(ROOT, "server/scheduler/index.ts"),
    "utf8",
  );
  assert.match(
    src,
    /processSupportFollowupSlaAlerts.*await import\("\.\/support-followup-sla-alerts"\)/s,
    "scheduler/index.ts må importere prosessoren",
  );
  assert.match(
    src,
    /processSupportFollowupSlaAlerts\(\)/,
    "scheduler/index.ts må kalle prosessoren i runDailyTasks",
  );
});

test("scheduler-listen registrerer SupportFollowupSlaAlerts som daglig oppgave", () => {
  const src = readFileSync(
    path.join(ROOT, "server/scheduler/index.ts"),
    "utf8",
  );
  // Etiketten brukes til å logge feilede jobber — må stemme med
  // posisjonen i Promise.allSettled-arrayen.
  assert.match(src, /"SupportFollowupSlaAlerts"/);
});

test("notifications.ts har egen NotificationType for support_sla_breach", () => {
  const src = readFileSync(
    path.join(ROOT, "server/notifications.ts"),
    "utf8",
  );
  assert.match(src, /"support_sla_breach"/, "notification-typen må være registrert");
});
