// Task #2243 — Fiken API-konnektor tester med mocked fetch.
// Sjekker:
//  * Bearer-token sendes i Authorization-headeren
//  * pushJournal POSTer ett bilag pr. voucher og henter id fra Location-header
//  * Idempotens: andre kall til pushJournal hopper over allerede pushet voucher
//  * 5xx/429 retries med backoff, 4xx (utenom 401) er permanent feil
//  * Recovery: Fiken-side lookup gjenbruker eksisterende journal-entry
//  * syncCustomer er idempotent på (connector, customerId)
//  * fetchPayments mapper invoice-payments til RemotePayment + logger payments_pull
//  * closePeriod faller til pending_review hvis Fiken returnerer 404
//  * loadFikenSyncSummary aggregerer pr. kind
//
// Gated bak HAS_DB siden vi skriver til accounting_sync_log/automation_runs.

import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { eq, and, desc } from "drizzle-orm";

import { fikenConnector, loadFikenSyncSummary } from "./fiken";
import { db } from "../../../db";
import { accountingSyncLog, accountingConnectors, automationRuns } from "@shared/schema";
import type { PeriodCloseReport } from "../report-service";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

// ---------------------------------------------------------------
// Mock fetch
// ---------------------------------------------------------------

interface MockCall { method: string; url: string; body: unknown; headers: Record<string, string>; }

interface PlannedResponse {
  match: (call: MockCall) => boolean;
  responses: Array<{ status: number; body: unknown; headers?: Record<string, string> }>;
  cursor: number;
}

class FetchMock {
  calls: MockCall[] = [];
  plans: PlannedResponse[] = [];

  reset() { this.calls = []; this.plans = []; }

  plan(match: (c: MockCall) => boolean, responses: Array<{ status: number; body: unknown; headers?: Record<string, string> }>) {
    this.plans.push({ match, responses, cursor: 0 });
  }

  async handle(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = typeof input === "string" ? input : (input instanceof URL ? input.toString() : (input as Request).url);
    const method = (init?.method ?? "GET").toUpperCase();
    let body: unknown = null;
    if (init?.body) {
      try { body = typeof init.body === "string" ? JSON.parse(init.body) : init.body; }
      catch { body = init.body; }
    }
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const call: MockCall = { method, url, body, headers };
    this.calls.push(call);
    for (const plan of this.plans) {
      if (plan.match(call)) {
        const idx = Math.min(plan.cursor, plan.responses.length - 1);
        plan.cursor = Math.min(plan.cursor + 1, plan.responses.length);
        const r = plan.responses[idx];
        const respHeaders = new Headers({ "content-type": "application/json", ...(r.headers ?? {}) });
        return new Response(
          r.body === null || r.body === undefined ? null : (typeof r.body === "string" ? r.body : JSON.stringify(r.body)),
          { status: r.status, headers: respHeaders },
        );
      }
    }
    throw new Error(`Uventet fetch-kall i test: ${method} ${url}`);
  }
}

const mock = new FetchMock();
const originalFetch = globalThis.fetch;

// ---------------------------------------------------------------
// Test-fikstur
// ---------------------------------------------------------------

const SAMPLE_REPORT: PeriodCloseReport = {
  meta: {} as never,
  period: "2026-04",
  year: 2026,
  month: 4,
  periodId: "p1",
  status: "open",
  aggregates: [],
  vouchers: [
    {
      voucherNumber: "V-2026-1",
      date: "2026-04-15",
      description: "Salg",
      lines: [
        { account: "1500", debit: 12500, credit: 0, description: null, dimensionFront: null, invoiceId: null },
        { account: "3000", debit: 0, credit: 10000, description: null, dimensionFront: null, invoiceId: null },
        { account: "2700", debit: 0, credit: 2500, description: null, dimensionFront: null, invoiceId: null },
      ],
    },
    {
      voucherNumber: "V-2026-2",
      date: "2026-04-16",
      description: "Salg #2",
      lines: [
        { account: "1500", debit: 6250, credit: 0, description: null, dimensionFront: null, invoiceId: null },
        { account: "3000", debit: 0, credit: 5000, description: null, dimensionFront: null, invoiceId: null },
        { account: "2700", debit: 0, credit: 1250, description: null, dimensionFront: null, invoiceId: null },
      ],
    },
  ],
  controlSum: { totalDebit: 18750, totalCredit: 18750, balanced: true },
};

let connectorRowId = "";

async function createConnectorRow(): Promise<string> {
  const [row] = await db.insert(accountingConnectors).values({
    connectorId: "fiken",
    displayName: "Fiken (test)",
    config: { apiToken: "tok-abc", companySlug: "test-as", apiBase: "https://fiken.test.invalid/api/v2" },
    isActive: true,
    isDefault: false,
    autoExportOnClose: false,
    createdBy: "test",
  }).returning();
  return row.id;
}

async function cleanupConnectorRow(id: string) {
  await db.delete(accountingSyncLog).where(eq(accountingSyncLog.connectorRowId, id));
  await db.delete(automationRuns).where(eq(automationRuns.referenceId, id));
  await db.delete(accountingConnectors).where(eq(accountingConnectors.id, id));
}

function planEmptyJournalLookups() {
  mock.plan(
    (c) => c.method === "GET" && c.url.includes("/generalJournalEntries"),
    [{ status: 200, body: [] }],
  );
}

function planEmptyContactLookup() {
  mock.plan(
    (c) => c.method === "GET" && c.url.includes("/contacts"),
    [{ status: 200, body: [] }],
  );
}

function ctx() {
  return {
    config: { apiToken: "tok-abc", companySlug: "test-as", apiBase: "https://fiken.test.invalid/api/v2" },
    connectorRowId,
    createdBy: "test",
  };
}

// ---------------------------------------------------------------
// Test-suite
// ---------------------------------------------------------------

describe("fikenConnector — real API integrasjon", { skip: SKIP }, () => {
  before(() => {
    globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => mock.handle(input, init)) as typeof fetch;
  });
  after(async () => {
    globalThis.fetch = originalFetch;
    if (connectorRowId) await cleanupConnectorRow(connectorRowId);
  });
  beforeEach(async () => {
    mock.reset();
    if (!connectorRowId) {
      connectorRowId = await createConnectorRow();
    } else {
      await db.delete(accountingSyncLog).where(eq(accountingSyncLog.connectorRowId, connectorRowId));
      await db.delete(automationRuns).where(eq(automationRuns.referenceId, connectorRowId));
    }
  });

  it("pushJournal POSTer ett bilag pr. voucher med Bearer-auth og henter id fra Location", async () => {
    planEmptyJournalLookups();
    mock.plan(
      (c) => c.method === "POST" && c.url.includes("/generalJournalEntries"),
      [
        { status: 201, body: {}, headers: { Location: "https://fiken.test.invalid/api/v2/companies/test-as/generalJournalEntries/9001" } },
        { status: 201, body: { journalEntryId: 9002 } },
      ],
    );

    const result = await fikenConnector.pushJournal(SAMPLE_REPORT, ctx());

    assert.equal(result.ok, true, `pushJournal feilet: ${result.errorMessage}`);
    assert.equal(result.voucherCount, 2);

    const voucherCalls = mock.calls.filter((c) => c.method === "POST" && c.url.includes("/generalJournalEntries"));
    assert.equal(voucherCalls.length, 2);
    const authHeader = voucherCalls[0].headers["Authorization"] ?? voucherCalls[0].headers["authorization"];
    assert.equal(authHeader, "Bearer tok-abc");

    // Body har date + lines med amount i øre
    const firstBody = voucherCalls[0].body as { date: string; lines: Array<{ amount: number; debitAccount: string; creditAccount: string }> };
    assert.equal(firstBody.date, "2026-04-15");
    assert.ok(firstBody.lines.length >= 2, "skal ha minst to debet/kredit-par");
    // Total debet skal være 12500 øre over alle linjer (1500=12500 debet → splittet på 3000+2700)
    const totalAmount = firstBody.lines.reduce((s, l) => s + l.amount, 0);
    assert.equal(totalAmount, 12500);

    const logRows = await db.select().from(accountingSyncLog)
      .where(and(eq(accountingSyncLog.connectorRowId, connectorRowId), eq(accountingSyncLog.kind, "voucher")));
    assert.equal(logRows.length, 2);
    assert.deepEqual(logRows.map((r) => r.externalId).sort(), ["9001", "9002"]);

    const runs = await db.select().from(automationRuns)
      .where(and(eq(automationRuns.kind, "fiken_push_journal"), eq(automationRuns.referenceId, connectorRowId)));
    assert.equal(runs.length, 1);
    assert.equal(runs[0].status, "completed");
  });

  it("pushJournal hopper over allerede pushede vouchers (idempotens)", async () => {
    planEmptyJournalLookups();
    mock.plan(
      (c) => c.method === "POST" && c.url.includes("/generalJournalEntries"),
      [
        { status: 201, body: { journalEntryId: 9001 } },
        { status: 201, body: { journalEntryId: 9002 } },
      ],
    );
    await fikenConnector.pushJournal(SAMPLE_REPORT, ctx());

    mock.reset();
    const result = await fikenConnector.pushJournal(SAMPLE_REPORT, ctx());
    assert.equal(result.ok, true);
    const voucherPosts = mock.calls.filter((c) => c.method === "POST" && c.url.includes("/generalJournalEntries"));
    assert.equal(voucherPosts.length, 0, "andre kall skulle ikke POST-e flere bilag");
  });

  it("pushJournal recoverer voucher som finnes på Fiken-siden men mangler lokal log", async () => {
    mock.plan(
      (c) => c.method === "GET" && c.url.includes("/generalJournalEntries"),
      [
        // Første ref har match — recovery
        { status: 200, body: [{ journalEntryId: 7777, description: "MatrixCore 2026-04 V-2026-1 [mc:2026-04#V-2026-1]" }] },
        // Andre ref har ingen match → POST
        { status: 200, body: [] },
      ],
    );
    mock.plan(
      (c) => c.method === "POST" && c.url.includes("/generalJournalEntries"),
      [{ status: 201, body: { journalEntryId: 8888 } }],
    );

    const result = await fikenConnector.pushJournal(SAMPLE_REPORT, ctx());
    assert.equal(result.ok, true);
    const voucherPosts = mock.calls.filter((c) => c.method === "POST" && c.url.includes("/generalJournalEntries"));
    assert.equal(voucherPosts.length, 1, "kun andre voucher skal POST-es; første er recovered");

    const logRows = await db.select().from(accountingSyncLog)
      .where(and(eq(accountingSyncLog.connectorRowId, connectorRowId), eq(accountingSyncLog.kind, "voucher")));
    assert.equal(logRows.length, 2);
    const recovered = logRows.find((r) => r.ref === "2026-04#V-2026-1");
    assert.equal(recovered?.externalId, "7777");
  });

  it("4xx (utenom 401/429) er permanent feil og logges som failed i automation_runs", async () => {
    planEmptyJournalLookups();
    mock.plan(
      (c) => c.method === "POST" && c.url.includes("/generalJournalEntries"),
      [{ status: 400, body: { message: "ugyldig konto 9999" } }],
    );

    const result = await fikenConnector.pushJournal(SAMPLE_REPORT, ctx());
    assert.equal(result.ok, false);
    assert.match(result.errorMessage ?? "", /400/);

    const failedRun = await db.select().from(automationRuns)
      .where(and(eq(automationRuns.kind, "fiken_push_journal"), eq(automationRuns.referenceId, connectorRowId)))
      .orderBy(desc(automationRuns.startedAt))
      .limit(1);
    assert.equal(failedRun[0].status, "failed");
    assert.match(String(failedRun[0].errorMessage ?? ""), /400/);
  });

  it("5xx retries med backoff og lykkes etter retry", async () => {
    planEmptyJournalLookups();
    mock.plan(
      (c) => c.method === "POST" && c.url.includes("/generalJournalEntries"),
      [
        { status: 503, body: { message: "down" } },
        { status: 201, body: { journalEntryId: 1 } },
        { status: 201, body: { journalEntryId: 2 } },
      ],
    );
    const result = await fikenConnector.pushJournal(SAMPLE_REPORT, ctx());
    assert.equal(result.ok, true, `forventet retry-success: ${result.errorMessage}`);
    const posts = mock.calls.filter((c) => c.method === "POST" && c.url.includes("/generalJournalEntries"));
    assert.equal(posts.length, 3, "503 skulle gitt én ekstra retry → 3 totalt");
  });

  it("syncCustomer er idempotent på (connector, customerId) og henter contactId fra Location", async () => {
    planEmptyContactLookup();
    mock.plan(
      (c) => c.method === "POST" && c.url.endsWith("/contacts"),
      [{ status: 201, body: {}, headers: { Location: "https://fiken.test.invalid/api/v2/companies/test-as/contacts/4242" } }],
    );
    const customer = { id: "cust-1", name: "Ola Nordmann", email: "ola@example.com", phone: null, orgNumber: null };

    const r1 = await fikenConnector.syncCustomer!({ customer }, ctx());
    assert.equal(r1.ok, true);
    assert.equal(r1.externalId, "4242");

    mock.reset();
    const r2 = await fikenConnector.syncCustomer!({ customer }, ctx());
    assert.equal(r2.ok, true);
    assert.equal(r2.externalId, "4242");
    assert.equal(r2.action, "no_change");
    const customerPosts = mock.calls.filter((c) => c.method === "POST" && c.url.includes("/contacts"));
    assert.equal(customerPosts.length, 0);
  });

  it("fetchPayments mapper invoice-payments til RemotePayment og logger payments_pull", async () => {
    mock.plan(
      (c) => c.method === "GET" && c.url.includes("/invoices"),
      [{
        status: 200,
        body: [
          {
            invoiceId: 501, invoiceNumber: "F-2026-101", currency: "NOK", kid: "1234567",
            customer: { name: "Kunde AS" },
            payments: [
              { paymentId: 9001, amount: 150050, date: "2026-04-10", description: "OCR" },
              { paymentId: 9002, amount: -50, date: "2026-04-11", description: "gebyr" }, // filtreres bort
            ],
          },
          {
            invoiceId: 502, invoiceNumber: "F-2026-102",
            payments: [
              { paymentId: 9003, amount: 80000, date: "2026-04-12" },
              { paymentId: 9004, amount: 50000, date: "2026-05-15" }, // utenfor until
            ],
          },
        ],
      }],
    );
    const result = await fikenConnector.fetchPayments!({ since: "2026-04-01", until: "2026-04-30" }, ctx());
    assert.equal(result.ok, true);
    assert.equal(result.payments.length, 2, "kun positive innenfor periode skal med");
    assert.equal(result.payments[0].amountOre, 150050);
    assert.equal(result.payments[0].externalInvoiceRef, "F-2026-101");
    assert.equal(result.payments[0].kid, "1234567");

    const [row] = await db.select().from(accountingSyncLog)
      .where(and(eq(accountingSyncLog.connectorRowId, connectorRowId), eq(accountingSyncLog.kind, "payments_pull")));
    assert.ok(row, "payments_pull skal være logget");
    assert.equal(row.ref, "2026-04-01_2026-04-30");
  });

  it("closePeriod faller til pending_review når Fiken returnerer 404 på accountingPeriod-PUT", async () => {
    mock.plan(
      (c) => c.method === "GET" && c.url.includes("/accountingPeriods"),
      [{ status: 200, body: [{ accountingPeriodId: 12, startDate: "2026-01-01", endDate: "2026-12-31" }] }],
    );
    mock.plan(
      (c) => c.method === "PUT" && c.url.includes("/accountingPeriods/12"),
      [{ status: 404, body: { message: "ikke støttet" } }],
    );
    const result = await fikenConnector.closePeriod!({ period: "2026-04" }, ctx());
    assert.equal(result.ok, true, "404 → pending_review (ok=true)");
    assert.equal(result.status, "pending_review");
    assert.match(result.message ?? "", /404/);
  });

  it("loadFikenSyncSummary returnerer rad pr. kind med feilrate siste 7 døgn", async () => {
    planEmptyJournalLookups();
    mock.plan(
      (c) => c.method === "POST" && c.url.includes("/generalJournalEntries"),
      [{ status: 201, body: { journalEntryId: 1 } }, { status: 400, body: { message: "feil" } }],
    );
    await fikenConnector.pushJournal(SAMPLE_REPORT, ctx());

    mock.reset();
    planEmptyJournalLookups();
    mock.plan(
      (c) => c.method === "POST" && c.url.includes("/generalJournalEntries"),
      [{ status: 201, body: { journalEntryId: 2 } }],
    );
    await fikenConnector.pushJournal(SAMPLE_REPORT, ctx());

    const summary = await loadFikenSyncSummary(connectorRowId);
    assert.equal(summary.length, 5);
    const voucher = summary.find((s) => s.kind === "voucher");
    assert.ok(voucher?.lastSyncedAt, "voucher skal ha lastSyncedAt");
    assert.equal(voucher?.totalRuns7d, 2, "to push_journal-kjøringer registrert");
    assert.equal(voucher?.failedRuns7d, 1, "én feilet");
    assert.ok(voucher && voucher.errorRate7d > 0 && voucher.errorRate7d < 1, "feilrate 0..1");
    const customer = summary.find((s) => s.kind === "customer");
    assert.equal(customer?.lastSyncedAt, null, "customer skal være null før synk");
    assert.equal(customer?.totalRuns7d, 0);
  });
});
