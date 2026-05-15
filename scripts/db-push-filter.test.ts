// Task #745: regresjonstester for `scripts/db-push-filter.py`.
//
// Filteret klassifiserer hver SET DEFAULT-statement som drizzle-kit
// emitterer som enten "kosmetisk" (no-op pga. v0.31.4 array/jsonb-
// diff-bug) eller "reell schema-endring". Disse testene fôrer det
// fixturer på stdin (uten DATABASE_URL, så filteret faller tilbake til
// det snevre syntaks-mønsteret `'{}'::TYPE(\[\])?`) og verifiserer at:
//
//   1. Tom verbose-blokk -> OK-status, ingen statements rapportert.
//   2. Bare empty-array/jsonb-defaults -> alle filtrert som kosmetiske.
//   3. Reell ADD COLUMN / DROP INDEX -> rapportert som reell.
//   4. SET DEFAULT med ikke-tom litteral i fallback-modus -> rapportert
//      som reell (safe direction når DB-lookup ikke er tilgjengelig).
//   5. ANSI-escapes og spinner-CR i loggen forstyrrer ikke parsingen.
//
// Vi spawnen python3 direkte og asserter på stdout. Ingen DB påkrevet.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";

const __dirname = dirname(fileURLToPath(import.meta.url));
const FILTER = resolve(__dirname, "db-push-filter.py");

function runFilter(
  input: string,
  preDefaults?: Record<string, string>,
): { stdout: string; stderr: string; code: number | null } {
  const env = { ...process.env };
  delete env.DATABASE_URL;
  const args: string[] = [FILTER];
  if (preDefaults) {
    const dir = mkdtempSync(resolve(tmpdir(), "db-push-filter-test-"));
    const snap = resolve(dir, "snap.json");
    writeFileSync(snap, JSON.stringify(preDefaults));
    args.push("--pre-defaults", snap);
  }
  args.push("-");
  const res = spawnSync("python3", args, { input, encoding: "utf-8", env });
  return { stdout: res.stdout, stderr: res.stderr, code: res.status };
}

test("db-push-filter: tom logg → ingen verbose-blokk-melding", () => {
  const { stdout, code } = runFilter("");
  assert.equal(code, 0);
  assert.match(stdout, /ingen verbose-statement-blokk funnet/);
});

test("db-push-filter: kun empty-array/jsonb-defaults → alle kosmetiske", () => {
  const log = [
    " Warning  You are about to execute current statements:",
    "",
    `ALTER TABLE "report_definitions" ALTER COLUMN "recipients" SET DEFAULT '{}'::text[];`,
    `ALTER TABLE "marketing_knowledge_base" ALTER COLUMN "related_entries" SET DEFAULT '{}'::int[];`,
    `ALTER TABLE "marketing_flows" ALTER COLUMN "definition" SET DEFAULT '{}'::jsonb;`,
    "",
    "[✓] Changes applied",
  ].join("\n");
  const { stdout, code } = runFilter(log);
  assert.equal(code, 0);
  assert.match(stdout, /OK — schema er i sync med DB \(3 kosmetiske/);
  assert.doesNotMatch(stdout, /REELLE/);
});

test("db-push-filter: ADD COLUMN og DROP INDEX → reelle endringer", () => {
  const log = [
    " Warning  You are about to execute current statements:",
    "",
    `ALTER TABLE "users" ADD COLUMN "email_verified" boolean DEFAULT false;`,
    `DROP INDEX "orb_memory_key_idx";`,
    "",
    "[✓] Changes applied",
  ].join("\n");
  const { stdout, stderr, code } = runFilter(log);
  // Task #2381 — DROP INDEX er nå klassifisert som destruktivt → exit 3.
  assert.equal(code, 3);
  assert.match(stdout, /REELLE schema-endringer/);
  assert.match(stdout, /ADD COLUMN "email_verified"/);
  assert.match(stderr, /DROP INDEX "orb_memory_key_idx"/);
});

test("db-push-filter: ikke-tom array-default i fallback-modus → reell", () => {
  // Uten DATABASE_URL kan vi ikke verifisere semantisk likhet, så vi
  // er konservative og rapporterer alt som ikke er '{}'::TYPE som reelt.
  const log = [
    " Warning  You are about to execute current statements:",
    "",
    `ALTER TABLE "cross_channel_sends" ALTER COLUMN "priority" SET DEFAULT '{push,email,sms}'::text[];`,
    "",
    "[✓] Changes applied",
  ].join("\n");
  const { stdout, code } = runFilter(log);
  assert.equal(code, 0);
  assert.match(stdout, /REELLE schema-endringer/);
  assert.match(stdout, /'\{push,email,sms\}'::text\[\]/);
});

test("db-push-filter: blandet — empty-defaults + ADD COLUMN → 1 reell, 2 kosmetiske", () => {
  const log = [
    " Warning  You are about to execute current statements:",
    "",
    `ALTER TABLE "a" ALTER COLUMN "x" SET DEFAULT '{}'::text[];`,
    `ALTER TABLE "b" ALTER COLUMN "y" SET DEFAULT '{}'::int[];`,
    `ALTER TABLE "users" ADD COLUMN "phone" text;`,
    "",
    "[✓] Changes applied",
  ].join("\n");
  const { stdout, code } = runFilter(log);
  assert.equal(code, 0);
  assert.match(stdout, /REELLE schema-endringer/);
  assert.match(stdout, /ADD COLUMN "phone"/);
  assert.match(stdout, /2 kosmetiske SET DEFAULT-no-ops filtrert/);
});

test("db-push-filter: ANSI-escapes og CR-spinner-frames forstyrrer ikke parsingen", () => {
  // Simuler drizzle-kit-spinner-output som blander \r-overskrivinger og
  // ANSI-fargekoder inn i loggen før verbose-blokken.
  const spinner =
    "\x1b[36m[⣷]\x1b[0m Pulling schema...\r" +
    "\x1b[36m[⣯]\x1b[0m Pulling schema...\r" +
    "\x1b[32m[✓]\x1b[0m Pulling schema...\n";
  const log =
    spinner +
    "\n Warning  You are about to execute current statements:\n\n" +
    `ALTER TABLE "a" ALTER COLUMN "x" SET DEFAULT '{}'::text[];\n` +
    "\n[✓] Changes applied\n";
  const { stdout, code } = runFilter(log);
  assert.equal(code, 0);
  assert.match(stdout, /OK — schema er i sync med DB \(1 kosmetisk/);
});

test("db-push-filter: reell endring + ANSI/CR-støy → reell rapporteres", () => {
  const log =
    "\x1b[36m[⣷]\x1b[0m Pulling...\r\x1b[32m[✓]\x1b[0m Pulled.\n" +
    "\n Warning  You are about to execute current statements:\n\n" +
    `CREATE TABLE "new_table" ("id" serial PRIMARY KEY);\n` +
    "\n[✓] Changes applied\n";
  const { stdout, code } = runFilter(log);
  assert.equal(code, 0);
  assert.match(stdout, /REELLE schema-endringer/);
  assert.match(stdout, /CREATE TABLE "new_table"/);
});

test("db-push-filter: snapshot — uendret default → kosmetisk", () => {
  const log = [
    " Warning  You are about to execute current statements:",
    "",
    `ALTER TABLE "report_definitions" ALTER COLUMN "recipients" SET DEFAULT '{}'::text[];`,
    "",
    "[✓] Changes applied",
  ].join("\n");
  const { stdout, code } = runFilter(log, {
    "report_definitions.recipients": "'{}'::text[]",
  });
  assert.equal(code, 0);
  assert.match(stdout, /OK — schema er i sync med DB \(1 kosmetisk/);
  assert.doesNotMatch(stdout, /REELLE/);
});

test("db-push-filter: snapshot — REELL default-endring (non-empty array) → reell", () => {
  // DB hadde '{}'::text[] før, men ny verdi er '{push,email}'::text[]
  // -> dette er en ekte default-endring og MÅ rapporteres.
  const log = [
    " Warning  You are about to execute current statements:",
    "",
    `ALTER TABLE "cross_channel_sends" ALTER COLUMN "priority" SET DEFAULT '{push,email}'::text[];`,
    "",
    "[✓] Changes applied",
  ].join("\n");
  const { stdout, code } = runFilter(log, {
    "cross_channel_sends.priority": "'{}'::text[]",
  });
  assert.equal(code, 0);
  assert.match(stdout, /REELLE schema-endringer/);
  assert.match(stdout, /'\{push,email\}'::text\[\]/);
});

test("db-push-filter: snapshot — type-alias normalisering ({}::int[] == {}::integer[])", () => {
  const log = [
    " Warning  You are about to execute current statements:",
    "",
    `ALTER TABLE "kb" ALTER COLUMN "ids" SET DEFAULT '{}'::int[];`,
    "",
    "[✓] Changes applied",
  ].join("\n");
  const { stdout, code } = runFilter(log, {
    "kb.ids": "'{}'::integer[]",
  });
  assert.equal(code, 0);
  assert.match(stdout, /OK — schema er i sync med DB \(1 kosmetisk/);
});

test("db-push-filter: snapshot — jsonb key-rekkefølge normalisering", () => {
  const log = [
    " Warning  You are about to execute current statements:",
    "",
    `ALTER TABLE "marketing_flows" ALTER COLUMN "definition" SET DEFAULT '{"nodes":[],"edges":[]}'::jsonb;`,
    "",
    "[✓] Changes applied",
  ].join("\n");
  const { stdout, code } = runFilter(log, {
    "marketing_flows.definition": `'{"edges": [], "nodes": []}'::jsonb`,
  });
  assert.equal(code, 0);
  assert.match(stdout, /OK — schema er i sync med DB \(1 kosmetisk/);
});

test("db-push-filter: snapshot — kolonne uten pre-default → reell (ny default lagt til)", () => {
  const log = [
    " Warning  You are about to execute current statements:",
    "",
    `ALTER TABLE "users" ALTER COLUMN "role" SET DEFAULT 'member'::text;`,
    "",
    "[✓] Changes applied",
  ].join("\n");
  const { stdout, code } = runFilter(log, {});
  assert.equal(code, 0);
  assert.match(stdout, /REELLE schema-endringer/);
  assert.match(stdout, /SET DEFAULT 'member'::text/);
});

test("db-push-filter: CRLF line-endings — kosmetisk SET DEFAULT klassifiseres riktig", () => {
  // PTY-output bruker CRLF. strip_noise må normalisere først,
  // ellers ville hele verbose-blokken blitt "spinner-overskrevet"
  // til tom og statementene forsvinne sporløst.
  const log = [
    " Warning  You are about to execute current statements:",
    "",
    `ALTER TABLE "report_definitions" ALTER COLUMN "recipients" SET DEFAULT '{}'::text[];`,
    "",
    "[✓] Changes applied",
  ].join("\r\n");
  const { stdout, code } = runFilter(log, {
    "report_definitions.recipients": "'{}'::text[]",
  });
  assert.equal(code, 0);
  assert.match(stdout, /OK — schema er i sync med DB \(1 kosmetisk/);
  assert.doesNotMatch(stdout, /ingen verbose-statement-blokk/);
});

test("db-push-filter: CRLF — REELL DDL forblir synlig", () => {
  // Regresjonstest: før CRLF-fix ble DDL-linjer stripped til tom
  // streng og REELLE endringer ble feilaktig "skjult som OK".
  const log = [
    " Warning  You are about to execute current statements:",
    "",
    `CREATE TABLE "audit_log" ("id" serial PRIMARY KEY);`,
    `ALTER TABLE "report_definitions" ALTER COLUMN "recipients" SET DEFAULT '{}'::text[];`,
    "",
    "[✓] Changes applied",
  ].join("\r\n");
  const { stdout, code } = runFilter(log, {
    "report_definitions.recipients": "'{}'::text[]",
  });
  assert.equal(code, 0);
  assert.match(stdout, /REELLE schema-endringer/);
  assert.match(stdout, /CREATE TABLE "audit_log"/);
  assert.match(stdout, /1 kosmetisk/);
});

test("db-push-filter: CRLF + ANSI spinner-frames — siste frame vinner, DDL bevart", () => {
  // Realistisk PTY-fixture: spinner-frames separert med CR uten LF
  // (overskriver samme linje), CRLF mellom faktiske linjer.
  const log =
    "\x1b[36m[⣷]\x1b[0m Reading schema...\r" +
    "\x1b[36m[⣯]\x1b[0m Reading schema...\r" +
    "\x1b[32m[✓]\x1b[0m Schema read.\r\n" +
    " Warning  You are about to execute current statements:\r\n" +
    "\r\n" +
    `DROP INDEX "stale_idx";\r\n` +
    "\r\n" +
    "[✓] Changes applied\r\n";
  const { stdout, stderr, code } = runFilter(log);
  // Task #2381 — DROP INDEX er nå destruktivt → exit 3.
  assert.equal(code, 3);
  assert.match(stdout, /REELLE schema-endringer/);
  assert.match(stderr, /DROP INDEX "stale_idx"/);
});

test("db-push-filter: fail-open — DDL i loggen uten parsbar verbose-blokk → exit 2", () => {
  const log = [
    "Some unexpected output format",
    `ALTER TABLE "x" ADD COLUMN "y" text;`,
    "Done",
  ].join("\n");
  const { code, stderr } = runFilter(log);
  assert.equal(code, 2);
  assert.match(stderr, /kunne ikke parse verbose-statement-blokken/);
});

// Task #2381 — destruktiv-operasjon-detektor.
test("db-push-filter: DROP TABLE → exit-kode 3", () => {
  const log = [
    " Warning  You are about to execute current statements:",
    "",
    `DROP TABLE "driftsko_alert_dispatches";`,
    "",
    "[✓] Changes applied",
  ].join("\n");
  const { stdout, stderr, code } = runFilter(log);
  assert.equal(code, 3);
  assert.match(stdout, /REELLE schema-endringer/);
  assert.match(stderr, /DESTRUKTIVE operasjoner/);
  assert.match(stderr, /DROP TABLE "driftsko_alert_dispatches"/);
});

test("db-push-filter: DROP COLUMN → exit-kode 3", () => {
  const log = [
    " Warning  You are about to execute current statements:",
    "",
    `ALTER TABLE "products" DROP COLUMN "source_platform";`,
    "",
    "[✓] Changes applied",
  ].join("\n");
  const { code, stderr } = runFilter(log);
  assert.equal(code, 3);
  assert.match(stderr, /DROP COLUMN "source_platform"/);
});

test("db-push-filter: DROP INDEX → exit-kode 3", () => {
  const log = [
    " Warning  You are about to execute current statements:",
    "",
    `DROP INDEX "products_source_per_front_uq";`,
    "",
    "[✓] Changes applied",
  ].join("\n");
  const { code, stderr } = runFilter(log);
  assert.equal(code, 3);
  assert.match(stderr, /DROP INDEX "products_source_per_front_uq"/);
});

test("db-push-filter: DROP CONSTRAINT → exit-kode 3", () => {
  const log = [
    " Warning  You are about to execute current statements:",
    "",
    `ALTER TABLE "orders" DROP CONSTRAINT "orders_reorder_invitation_id_fkey";`,
    "",
    "[✓] Changes applied",
  ].join("\n");
  const { code, stderr } = runFilter(log);
  assert.equal(code, 3);
  assert.match(stderr, /DROP CONSTRAINT/);
});

test("db-push-filter: ALLOW_DESTRUCTIVE_DB_PUSH=1 → exit-kode 0 selv ved DROP TABLE", () => {
  const log = [
    " Warning  You are about to execute current statements:",
    "",
    `DROP TABLE "old_table";`,
    "",
    "[✓] Changes applied",
  ].join("\n");
  const env = { ...process.env, ALLOW_DESTRUCTIVE_DB_PUSH: "1" } as Record<string, string>;
  delete env.DATABASE_URL;
  const res = spawnSync("python3", [FILTER, "-"], { input: log, encoding: "utf-8", env });
  assert.equal(res.status, 0);
  assert.match(res.stderr, /godkjent via ALLOW_DESTRUCTIVE_DB_PUSH/);
});

test("db-push-filter: ADD COLUMN er IKKE destruktivt → exit-kode 0", () => {
  const log = [
    " Warning  You are about to execute current statements:",
    "",
    `ALTER TABLE "users" ADD COLUMN "phone" text;`,
    "",
    "[✓] Changes applied",
  ].join("\n");
  const { code } = runFilter(log);
  assert.equal(code, 0);
});
