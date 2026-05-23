// Task #3132 / #3135 — Idempotens-test for scripts/prod-snapshot-mask.sql.
//
// Vi gjenoppretter ikke en hel shadow-DB her — testen er kjapp og
// hermetisk: vi oppretter TEMP-tabeller med samme kolonner som
// `customers`, `orders`, `customer_addresses`, `communication_logs`,
// `invoices`, `invoice_extra`, `sales_offers` og `dsar_requests`,
// setter `search_path` så mask-SQL-en treffer TEMP-versjonen i stedet
// for produksjons-tabellen, og verifiserer at:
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

    CREATE TEMP TABLE communication_logs (
      id text PRIMARY KEY,
      channel text NOT NULL,
      recipient_address text NOT NULL,
      recipient_name text,
      sender_address text,
      subject text,
      html_content text,
      text_content text,
      error_message text,
      metadata jsonb
    ) ON COMMIT PRESERVE ROWS;

    CREATE TEMP TABLE invoices (
      id text PRIMARY KEY,
      customer_org_number text,
      notes text
    ) ON COMMIT PRESERVE ROWS;

    CREATE TEMP TABLE invoice_extra (
      invoice_id text PRIMARY KEY,
      free_text_note text,
      void_reason text
    ) ON COMMIT PRESERVE ROWS;

    CREATE TEMP TABLE sales_offers (
      id text PRIMARY KEY,
      customer_name text NOT NULL,
      customer_email text,
      customer_phone text,
      customer_company_name text,
      customer_org_number text,
      customer_address text,
      customer_zip_code text,
      customer_city text,
      notes text,
      internal_notes text
    ) ON COMMIT PRESERVE ROWS;

    CREATE TEMP TABLE dsar_requests (
      id text PRIMARY KEY,
      email text,
      phone text,
      admin_note text,
      reject_reason text,
      audit_payload jsonb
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

    INSERT INTO communication_logs (id, channel, recipient_address, recipient_name, sender_address, subject, html_content, text_content, error_message, metadata) VALUES
      ('comm-email-1111', 'email', 'ola@example.com', 'Ola Nordmann', 'noreply@royal-tan.no', 'Ordrebekreftelse #4242', '<p>Hei Ola, takk for ordren</p>', 'Hei Ola, takk for ordren', NULL, '{"resend_id":"abc","to":"ola@example.com"}'::jsonb),
      ('comm-sms-2222', 'sms', '+4791234567', NULL, '+4798000000', NULL, NULL, 'Pakken er pa vei', 'Twilio 21610: Message body blocked', '{"twilio_sid":"SM123"}'::jsonb),
      ('comm-email-3333', 'email', 'kari@example.com', NULL, NULL, NULL, NULL, NULL, NULL, NULL);

    INSERT INTO invoices (id, customer_org_number, notes) VALUES
      ('inv-aaaa1111', '987654321', 'Faktura til Hansen AS, levert til Storgata 1'),
      ('inv-bbbb2222', NULL, NULL);

    INSERT INTO invoice_extra (invoice_id, free_text_note, void_reason) VALUES
      ('inv-aaaa1111', 'Ref: Ola Nordmann, ordre 4242', 'Feil mottaker — Kari Hansen'),
      ('inv-bbbb2222', NULL, NULL);

    INSERT INTO sales_offers (id, customer_name, customer_email, customer_phone, customer_company_name, customer_org_number, customer_address, customer_zip_code, customer_city, notes, internal_notes) VALUES
      ('offer-aaaa1111', 'Ola Nordmann', 'ola@example.com', '+4791234567', 'Nordmann AS', '123456789', 'Storgata 1', '0150', 'Oslo', 'Tilbud paa abonnement', 'Ring foer utlop'),
      ('offer-bbbb2222', 'Kari Hansen', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);

    INSERT INTO dsar_requests (id, email, phone, admin_note, reject_reason, audit_payload) VALUES
      ('dsar-aaaa1111', 'ola@example.com', '+4791234567', 'Verifisert med pass, slettet 2026-05-01', 'Ikke vaar kunde — Kari Hansen', '{"customer":{"email":"ola@example.com"}}'::jsonb),
      ('dsar-bbbb2222', NULL, NULL, NULL, NULL, NULL);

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
    SELECT 'COMMUNICATION_LOGS' AS section;
    SELECT id, channel, recipient_address, recipient_name, sender_address,
           subject, html_content, text_content, error_message, metadata
      FROM communication_logs ORDER BY id;
    SELECT 'INVOICES' AS section;
    SELECT id, customer_org_number, notes FROM invoices ORDER BY id;
    SELECT 'INVOICE_EXTRA' AS section;
    SELECT invoice_id, free_text_note, void_reason FROM invoice_extra ORDER BY invoice_id;
    SELECT 'SALES_OFFERS' AS section;
    SELECT id, customer_name, customer_email, customer_phone, customer_company_name,
           customer_org_number, customer_address, customer_zip_code, customer_city,
           notes, internal_notes
      FROM sales_offers ORDER BY id;
    SELECT 'DSAR_REQUESTS' AS section;
    SELECT id, email, phone, admin_note, reject_reason, audit_payload
      FROM dsar_requests ORDER BY id;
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

  // Task #3135 — communication_logs / invoices / sales_offers / dsar_requests
  // skal også være maskert.
  assert.match(once.stdout, /masked-comm-email-1111@example\.invalid/);
  assert.match(once.stdout, /Maskert emne/);
  assert.match(once.stdout, /<p>Maskert innhold<\/p>/);
  assert.match(once.stdout, /Maskert feilmelding/);
  assert.match(once.stdout, /masked-sender@example\.invalid/);
  assert.match(once.stdout, /Maskert Kunde-offer-aa/);
  assert.match(once.stdout, /masked-offer-aaaa1111@example\.invalid/);
  assert.match(once.stdout, /masked-dsar-aaaa1111@example\.invalid/);
  assert.match(once.stdout, /Maskert notat/);
  assert.match(once.stdout, /Maskert intern notat/);
  assert.match(once.stdout, /Maskert grunn/);

  // Originalt klartekst-PII fra nye tabeller skal være borte.
  assert.doesNotMatch(once.stdout, /Ordrebekreftelse #4242/);
  assert.doesNotMatch(once.stdout, /Hei Ola, takk for ordren/);
  assert.doesNotMatch(once.stdout, /noreply@royal-tan\.no/);
  assert.doesNotMatch(once.stdout, /Twilio 21610/);
  assert.doesNotMatch(once.stdout, /resend_id/);
  assert.doesNotMatch(once.stdout, /twilio_sid/);
  assert.doesNotMatch(once.stdout, /Faktura til Hansen AS/);
  assert.doesNotMatch(once.stdout, /Ref: Ola Nordmann/);
  assert.doesNotMatch(once.stdout, /Feil mottaker/);
  assert.doesNotMatch(once.stdout, /Nordmann AS/);
  assert.doesNotMatch(once.stdout, /Tilbud paa abonnement/);
  assert.doesNotMatch(once.stdout, /Ring foer utlop/);
  assert.doesNotMatch(once.stdout, /Verifisert med pass/);
  assert.doesNotMatch(once.stdout, /Ikke vaar kunde/);
  assert.doesNotMatch(once.stdout, /987654321/);
  assert.doesNotMatch(once.stdout, /123456789/);

  // NULL-rader i de nye tabellene skal forbli NULL etter mask
  // (tom kolonne mellom pipes i psql -A -t-output).
  const dsar2 = once.stdout
    .split("\n")
    .find((l) => l.startsWith("dsar-bbbb2222|"));
  assert.ok(dsar2, `fant ikke dsar-bbbb2222 i output: ${once.stdout}`);
  // id|email|phone|admin_note|reject_reason|audit_payload
  const dsarCols = dsar2!.split("|");
  assert.equal(dsarCols[1], "", "dsar email skulle forblitt NULL");
  assert.equal(dsarCols[2], "", "dsar phone skulle forblitt NULL");
  assert.equal(dsarCols[5], "", "dsar audit_payload skulle forblitt NULL");

  const comm3 = once.stdout
    .split("\n")
    .find((l) => l.startsWith("comm-email-3333|"));
  assert.ok(comm3, `fant ikke comm-email-3333 i output: ${once.stdout}`);
  const commCols = comm3!.split("|");
  // id|channel|recipient_address|recipient_name|sender_address|subject|html|text|error|metadata
  assert.equal(commCols[3], "", "recipient_name skulle forblitt NULL");
  assert.equal(commCols[4], "", "sender_address skulle forblitt NULL");
  assert.equal(commCols[5], "", "subject skulle forblitt NULL");
  assert.equal(commCols[9], "", "metadata skulle forblitt NULL");

  // SMS-rad: recipient_address skal være et maskert telefon-nummer, ikke en
  // email-placeholder (channel-spesifikk gren i mask-SQL-en).
  const smsRow = once.stdout
    .split("\n")
    .find((l) => l.startsWith("comm-sms-2222|"));
  assert.ok(smsRow, `fant ikke comm-sms-2222 i output: ${once.stdout}`);
  const smsCols = smsRow!.split("|");
  assert.match(smsCols[2], /^\+4700\d{8}$/, `SMS-mottaker skal være telefon-placeholder, fikk: ${smsCols[2]}`);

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
