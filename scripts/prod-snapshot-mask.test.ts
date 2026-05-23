// Task #3132 — Idempotens-test for scripts/prod-snapshot-mask.sql.
//
// Vi gjenoppretter ikke en hel shadow-DB her — testen er kjapp og
// hermetisk: vi oppretter TEMP-tabeller med samme kolonner som
// `customers`, `orders` og `customer_addresses`, setter `search_path`
// så mask-SQL-en treffer TEMP-versjonen i stedet for produksjons-
// tabellen, og verifiserer at:
//
//   1. Maskerings-skriptet kjører feilfritt på "ekte" testdata.
//   2. En andre kjøring er en no-op (samme resultat — idempotent).
//   3. UNIQUE-constraint-en på `customers.phone` brytes ikke selv om
//      flere kunder eksisterer (deterministisk avledning fra id).
//
// Kjøres som del av `bash scripts/run-tests.sh` (node:test-discovery
// under scripts/). Krever DATABASE_URL og at `psql` er på PATH.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";

const __dirname = dirname(fileURLToPath(import.meta.url));
const MASK_SQL = resolve(__dirname, "prod-snapshot-mask.sql");
const MASK_SQL_SRC = readFileSync(MASK_SQL, "utf-8");

const DATABASE_URL = process.env.DATABASE_URL;

function runPsql(sql: string): { stdout: string; stderr: string; code: number | null } {
  const res = spawnSync(
    "psql",
    [DATABASE_URL!, "-v", "ON_ERROR_STOP=1", "-X", "-A", "-t", "-f", "-"],
    { input: sql, encoding: "utf-8" },
  );
  return { stdout: res.stdout, stderr: res.stderr, code: res.status };
}

// Bygg en SQL-blokk som setter opp TEMP-tabeller, kjører mask-SQL-en
// i samme session, og dumper den maskerte tilstanden. TEMP-tabellene
// lever bare i sessionen — ingen opprydning nødvendig.
function buildHarness(maskRuns: number): string {
  const setup = `
    CREATE TEMP TABLE customers (
      id text PRIMARY KEY,
      phone text UNIQUE,
      email text,
      first_name text,
      last_name text,
      company_name text,
      org_number text
    ) ON COMMIT PRESERVE ROWS;

    CREATE TEMP TABLE orders (
      id text PRIMARY KEY,
      email text NOT NULL,
      phone text NOT NULL,
      first_name text NOT NULL,
      last_name text NOT NULL,
      address text,
      zip_code text,
      city text,
      ip_address text,
      user_agent text,
      org_number text
    ) ON COMMIT PRESERVE ROWS;

    CREATE TEMP TABLE customer_addresses (
      id text PRIMARY KEY,
      address text NOT NULL,
      zip_code text NOT NULL,
      city text NOT NULL,
      phone text,
      normalized_address text
    ) ON COMMIT PRESERVE ROWS;

    INSERT INTO customers (id, phone, email, first_name, last_name, company_name, org_number) VALUES
      ('cust-aaaa1111', '+4791234567', 'ola@example.com', 'Ola', 'Nordmann', NULL, NULL),
      ('cust-bbbb2222', '+4798765432', 'kari@example.com', 'Kari', 'Hansen', 'Hansen AS', '987654321'),
      ('cust-cccc3333', NULL, NULL, NULL, NULL, NULL, NULL);

    INSERT INTO orders (id, email, phone, first_name, last_name, address, zip_code, city, ip_address, user_agent, org_number) VALUES
      ('ord-aaaa1111', 'ola@example.com', '+4791234567', 'Ola', 'Nordmann', 'Storgata 1', '0150', 'Oslo', '192.168.1.1', 'Mozilla/5.0', NULL),
      ('ord-bbbb2222', 'kari@example.com', '+4798765432', 'Kari', 'Hansen', 'Lillegata 5', '5000', 'Bergen', NULL, NULL, '987654321');

    INSERT INTO customer_addresses (id, address, zip_code, city, phone, normalized_address) VALUES
      ('addr-aaaa1111', 'Storgata 1', '0150', 'Oslo', '+4791234567', 'storgata 1'),
      ('addr-bbbb2222', 'Lillegata 5', '5000', 'Bergen', NULL, NULL);

    SET search_path TO pg_temp, public;
  `;

  const mask = MASK_SQL_SRC.repeat(0) + Array(maskRuns).fill(MASK_SQL_SRC).join("\n");

  const dump = `
    SELECT 'CUSTOMERS' AS section;
    SELECT id, email, phone, first_name, last_name, company_name, org_number
      FROM customers ORDER BY id;
    SELECT 'ORDERS' AS section;
    SELECT id, email, phone, first_name, last_name, address, zip_code, city, ip_address, user_agent, org_number
      FROM orders ORDER BY id;
    SELECT 'CUSTOMER_ADDRESSES' AS section;
    SELECT id, address, zip_code, city, phone, normalized_address
      FROM customer_addresses ORDER BY id;
  `;

  return setup + "\n" + mask + "\n" + dump;
}

test("prod-snapshot-mask: kjører feilfritt og er idempotent", { skip: !DATABASE_URL }, () => {
  // Kjør én gang.
  const once = runPsql(buildHarness(1));
  assert.equal(once.code, 0, `psql feilet: ${once.stderr}`);

  // Kjør to ganger i samme session — andre kjøring skal være no-op.
  const twice = runPsql(buildHarness(2));
  assert.equal(twice.code, 0, `psql feilet ved andre kjøring: ${twice.stderr}`);

  // Output etter én vs. to kjøringer skal være identisk (idempotens).
  // Vi sammenligner kun den endelige tabell-dumpen — psql ekko-er
  // BEGIN/UPDATE/COMMIT pr. kjøring og de linjene varierer naturlig
  // med antall kjøringer.
  const dumpOf = (s: string) => {
    const idx = s.indexOf("CUSTOMERS");
    return idx >= 0 ? s.slice(idx) : s;
  };
  assert.equal(
    dumpOf(twice.stdout),
    dumpOf(once.stdout),
    "andre kjøring av maskerings-SQL endret data — ikke idempotent",
  );

  // Spot-check: PII er faktisk erstattet.
  assert.match(once.stdout, /masked-cust-aaaa1111@example\.invalid/);
  assert.match(once.stdout, /masked-ord-aaaa1111@example\.invalid/);
  assert.match(once.stdout, /Maskert vei /);
  assert.match(once.stdout, /Maskert by/);
  assert.match(once.stdout, /\+4700\d{8}/);

  // Original-verdier skal være borte.
  assert.doesNotMatch(once.stdout, /ola@example\.com/);
  assert.doesNotMatch(once.stdout, /kari@example\.com/);
  assert.doesNotMatch(once.stdout, /Storgata 1/);
  assert.doesNotMatch(once.stdout, /Mozilla\/5\.0/);
  assert.doesNotMatch(once.stdout, /192\.168\.1\.1/);

  // NULL-felter forblir NULL (CASE-grenene i mask-SQL-en).
  // cust-cccc3333 hadde alle nullable felt som NULL; etter mask skal
  // company_name og org_number fortsatt være tomme i psql -A -t-output
  // (en tom kolonne mellom pipes).
  const cust3 = once.stdout
    .split("\n")
    .find((l) => l.startsWith("cust-cccc3333|"));
  assert.ok(cust3, `fant ikke cust-cccc3333 i output: ${once.stdout}`);
  const cols = cust3!.split("|");
  // id|email|phone|first_name|last_name|company_name|org_number
  assert.equal(cols[5], "", "company_name skulle forblitt NULL");
  assert.equal(cols[6], "", "org_number skulle forblitt NULL");
});
