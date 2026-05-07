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
  buildSupportSlaEmailUrl,
  buildSupportSlaEmailHtml,
  resolveSupportRecipients,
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

test("buildSupportSlaEmailUrl: legger på PUBLIC_BASE_URL hvis satt", () => {
  const before = process.env.PUBLIC_BASE_URL;
  process.env.PUBLIC_BASE_URL = "https://admin.example.com/";
  try {
    const url = buildSupportSlaEmailUrl("queue-42");
    assert.equal(url, "https://admin.example.com/admin/marked/godkjennings-ko?tab=support&id=queue-42");
  } finally {
    if (before === undefined) delete process.env.PUBLIC_BASE_URL;
    else process.env.PUBLIC_BASE_URL = before;
  }
});

test("buildSupportSlaEmailUrl: faller tilbake til relativ path uten env", () => {
  const beforePublic = process.env.PUBLIC_BASE_URL;
  const beforeBase = process.env.BASE_URL;
  delete process.env.PUBLIC_BASE_URL;
  delete process.env.BASE_URL;
  try {
    const url = buildSupportSlaEmailUrl("q");
    assert.equal(url, "/admin/marked/godkjennings-ko?tab=support&id=q");
  } finally {
    if (beforePublic !== undefined) process.env.PUBLIC_BASE_URL = beforePublic;
    if (beforeBase !== undefined) process.env.BASE_URL = beforeBase;
  }
});

test("buildSupportSlaEmailHtml: inneholder tittel, melding og deep-link-knapp", () => {
  const html = buildSupportSlaEmailHtml({
    title: "Negativ-svar-sak over SLA",
    message: "En negativ-svar-sak har vært i kø i 9 dager.",
    url: "https://admin.example.com/admin/marked/godkjennings-ko?tab=support&id=q1",
  });
  assert.match(html, /Negativ-svar-sak over SLA/);
  assert.match(html, /9 dager/);
  assert.match(html, /href="https:\/\/admin\.example\.com\/admin\/marked\/godkjennings-ko\?tab=support&amp;id=q1"/);
  assert.match(html, /Åpne i Godkjennings-køen/);
});

test("buildSupportSlaEmailHtml: HTML-escaper potensielt farlig input", () => {
  const html = buildSupportSlaEmailHtml({
    title: "<script>alert(1)</script>",
    message: "tag & co \"quote\" 'apos'",
    url: "https://x.test/?a=1&b=2",
  });
  assert.ok(!html.includes("<script>alert(1)</script>"), "rå <script> må escapes");
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /tag &amp; co &quot;quote&quot; &#39;apos&#39;/);
  assert.match(html, /a=1&amp;b=2/);
});

test("resolveSupportRecipients: tom uten env", () => {
  const before = { s: process.env.SUPPORT_EMAIL, a: process.env.ADMIN_EMAIL };
  delete process.env.SUPPORT_EMAIL;
  delete process.env.ADMIN_EMAIL;
  try {
    assert.deepEqual(resolveSupportRecipients(), []);
  } finally {
    if (before.s !== undefined) process.env.SUPPORT_EMAIL = before.s;
    if (before.a !== undefined) process.env.ADMIN_EMAIL = before.a;
  }
});

test("resolveSupportRecipients: splitter komma-liste og de-duper case-insensitivt", () => {
  const before = { s: process.env.SUPPORT_EMAIL, a: process.env.ADMIN_EMAIL };
  process.env.SUPPORT_EMAIL = "ops@example.com, support@example.com,Ops@Example.com";
  delete process.env.ADMIN_EMAIL;
  try {
    const out = resolveSupportRecipients();
    assert.deepEqual(out, ["ops@example.com", "support@example.com"]);
  } finally {
    if (before.s !== undefined) process.env.SUPPORT_EMAIL = before.s;
    else delete process.env.SUPPORT_EMAIL;
    if (before.a !== undefined) process.env.ADMIN_EMAIL = before.a;
  }
});

test("resolveSupportRecipients: faller tilbake til ADMIN_EMAIL", () => {
  const before = { s: process.env.SUPPORT_EMAIL, a: process.env.ADMIN_EMAIL };
  delete process.env.SUPPORT_EMAIL;
  process.env.ADMIN_EMAIL = "andre@example.com";
  try {
    assert.deepEqual(resolveSupportRecipients(), ["andre@example.com"]);
  } finally {
    if (before.s !== undefined) process.env.SUPPORT_EMAIL = before.s;
    if (before.a !== undefined) process.env.ADMIN_EMAIL = before.a;
    else delete process.env.ADMIN_EMAIL;
  }
});

// Task #1387 — DB-vedlikeholdt mottakerliste (fra Innstillinger-UI-et) skal
// overstyre env helt. Env brukes kun som fallback når DB-lista er tom eller
// ingen poster er aktive.
test("resolveSupportRecipients: DB-liste overstyrer env", async () => {
  const mod = await import("./support-followup-sla-alerts");
  const before = { s: process.env.SUPPORT_EMAIL, a: process.env.ADMIN_EMAIL };
  process.env.SUPPORT_EMAIL = "fra-env@example.com";
  process.env.ADMIN_EMAIL = "admin@example.com";
  try {
    const out = mod.resolveSupportRecipients([
      { name: "Kari", email: "kari@royaltan.no", enabled: true },
      { name: "Per",  email: "per@royaltan.no",  enabled: false },
      { name: "Ola",  email: "Kari@RoyalTan.no", enabled: true },
    ]);
    assert.deepEqual(out, ["kari@royaltan.no"]);
  } finally {
    if (before.s !== undefined) process.env.SUPPORT_EMAIL = before.s; else delete process.env.SUPPORT_EMAIL;
    if (before.a !== undefined) process.env.ADMIN_EMAIL = before.a; else delete process.env.ADMIN_EMAIL;
  }
});

test("resolveSupportRecipients: tom DB-liste faller tilbake til env", async () => {
  const mod = await import("./support-followup-sla-alerts");
  const before = { s: process.env.SUPPORT_EMAIL, a: process.env.ADMIN_EMAIL };
  process.env.SUPPORT_EMAIL = "fallback@example.com";
  delete process.env.ADMIN_EMAIL;
  try {
    assert.deepEqual(mod.resolveSupportRecipients([]), ["fallback@example.com"]);
    assert.deepEqual(
      mod.resolveSupportRecipients([{ name: "X", email: "x@x.no", enabled: false }]),
      ["fallback@example.com"],
    );
  } finally {
    if (before.s !== undefined) process.env.SUPPORT_EMAIL = before.s; else delete process.env.SUPPORT_EMAIL;
    if (before.a !== undefined) process.env.ADMIN_EMAIL = before.a;
  }
});

test("parseSupportRecipientsRaw: tilgivende parser hopper over ugyldig input", async () => {
  const mod = await import("./support-followup-sla-alerts");
  assert.deepEqual(mod.parseSupportRecipientsRaw(null), []);
  assert.deepEqual(mod.parseSupportRecipientsRaw(""), []);
  assert.deepEqual(mod.parseSupportRecipientsRaw("ikke-json"), []);
  assert.deepEqual(mod.parseSupportRecipientsRaw('{"not":"array"}'), []);
  const parsed = mod.parseSupportRecipientsRaw(JSON.stringify([
    { name: "A", email: "a@x.no" },                   // enabled defaultes til true
    { name: "B", email: "b@x.no", enabled: false },   // tas med, men markert av
    { name: "C" },                                     // mangler email — droppes
    null,                                              // ikke objekt — droppes
    { email: "  d@x.no  ", enabled: true },           // trimmes; navn defaultes til ""
  ]));
  assert.deepEqual(parsed, [
    { name: "A", email: "a@x.no", enabled: true },
    { name: "B", email: "b@x.no", enabled: false },
    { name: "",  email: "d@x.no", enabled: true },
  ]);
});

test("notifications.ts har egen NotificationType for support_sla_breach", () => {
  const src = readFileSync(
    path.join(ROOT, "server/notifications.ts"),
    "utf8",
  );
  assert.match(src, /"support_sla_breach"/, "notification-typen må være registrert");
});
