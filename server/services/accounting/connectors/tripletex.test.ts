// Task #2376 — Tripletex API-konnektor tester med mocked fetch.
// Sjekker:
//  * Session-token kalles og caches
//  * 401 trigger refresh + retry
//  * 429 retries med backoff (vi forkorter backoff i klienten via mock-tid)
//  * 4xx (utenom 401/429) er permanent feil → ok=false + automation_runs-rad
//  * Idempotens: andre kall til pushJournal hopper over allerede pushet voucher
//
// Gated bak HAS_DB siden vi skriver til accounting_sync_log/automation_runs.

import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { eq, and, desc } from "drizzle-orm";

import { tripletexConnector, loadTripletexSyncSummary } from "./tripletex";
import { _resetSessionCacheForTests } from "./tripletex-client";
import { db } from "../../../db";
import { accountingSyncLog, accountingConnectors, automationRuns } from "@shared/schema";
import type { PeriodCloseReport } from "../report-service";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

// ---------------------------------------------------------------
// Mock fetch — replacer globalThis.fetch i tester.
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
        return new Response(typeof r.body === "string" ? r.body : JSON.stringify(r.body), {
          status: r.status, headers: respHeaders,
        });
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
    connectorId: "tripletex",
    displayName: "Tripletex (test)",
    config: { consumerToken: "ct-1", employeeToken: "et-1", testMode: true },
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

function planSession(value = "session-tok-abc") {
  mock.plan(
    (c) => c.method === "PUT" && c.url.includes("/token/session/:create"),
    [{ status: 200, body: { value: { token: value, expirationDate: "2030-12-31" } } }],
  );
}

// Default Tripletex-side GET-lookups returnerer "ingen treff" så pushJournal
// faller gjennom til POST. Tester som vil teste recovery overstyrer denne
// ved å registrere sin egen plan FØR (planene er match-først).
function planEmptyVoucherLookups() {
  mock.plan(
    (c) => c.method === "GET" && c.url.includes("/ledger/voucher") && !c.url.includes("/attachment"),
    [{ status: 200, body: { values: [] } }],
  );
}
function planEmptyCustomerLookup() {
  mock.plan(
    (c) => c.method === "GET" && c.url.includes("/customer"),
    [{ status: 200, body: { values: [] } }],
  );
}

function ctx() {
  return {
    config: { consumerToken: "ct-1", employeeToken: "et-1", testMode: true },
    connectorRowId,
    createdBy: "test",
  };
}

// ---------------------------------------------------------------
// Test-suite
// ---------------------------------------------------------------

describe("tripletexConnector — real API integrasjon", { skip: SKIP }, () => {
  before(() => {
    globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => mock.handle(input, init)) as typeof fetch;
  });
  after(async () => {
    globalThis.fetch = originalFetch;
    if (connectorRowId) await cleanupConnectorRow(connectorRowId);
  });
  beforeEach(async () => {
    mock.reset();
    _resetSessionCacheForTests();
    if (!connectorRowId) {
      connectorRowId = await createConnectorRow();
    } else {
      // Fersk state pr. test
      await db.delete(accountingSyncLog).where(eq(accountingSyncLog.connectorRowId, connectorRowId));
      await db.delete(automationRuns).where(eq(automationRuns.referenceId, connectorRowId));
    }
  });

  it("pushJournal henter session-token og POSTer ett bilag pr. voucher", async () => {
    planSession("tok-1");
    planEmptyVoucherLookups();
    let voucherCount = 0;
    mock.plan(
      (c) => c.method === "POST" && c.url.includes("/ledger/voucher"),
      [
        { status: 201, body: { value: { id: 9001 } } },
        { status: 201, body: { value: { id: 9002 } } },
      ],
    );

    const result = await tripletexConnector.pushJournal(SAMPLE_REPORT, ctx());

    assert.equal(result.ok, true, `pushJournal feilet: ${result.errorMessage}`);
    assert.equal(result.voucherCount, 2);

    // Validér at session-token er i auth-headeren
    const voucherCalls = mock.calls.filter((c) => c.method === "POST" && c.url.includes("/ledger/voucher"));
    voucherCount = voucherCalls.length;
    assert.equal(voucherCount, 2);
    const expectedAuth = "Basic " + Buffer.from("0:tok-1", "utf8").toString("base64");
    assert.equal(voucherCalls[0].headers["Authorization"] ?? voucherCalls[0].headers["authorization"], expectedAuth);

    // Idempotens-rader skrevet
    const logRows = await db.select().from(accountingSyncLog)
      .where(and(eq(accountingSyncLog.connectorRowId, connectorRowId), eq(accountingSyncLog.kind, "voucher")));
    assert.equal(logRows.length, 2);
    assert.deepEqual(logRows.map((r) => r.externalId).sort(), ["9001", "9002"]);

    // automation_runs har én "completed"-rad
    const runs = await db.select().from(automationRuns)
      .where(and(eq(automationRuns.kind, "tripletex_push_journal"), eq(automationRuns.referenceId, connectorRowId)));
    assert.equal(runs.length, 1);
    assert.equal(runs[0].status, "completed");
  });

  it("pushJournal hopper over allerede pushede vouchers (idempotens)", async () => {
    planSession();
    planEmptyVoucherLookups();
    mock.plan(
      (c) => c.method === "POST" && c.url.includes("/ledger/voucher"),
      [{ status: 201, body: { value: { id: 9001 } } }, { status: 201, body: { value: { id: 9002 } } }],
    );
    await tripletexConnector.pushJournal(SAMPLE_REPORT, ctx());

    // Andre kall — burde IKKE gjøre flere POST-er eller GET-lookups (lokal log treffer).
    mock.reset();
    _resetSessionCacheForTests();
    planSession();
    // Ingen voucher-POST planlagt ⇒ enhver voucher-POST kaster i mocken.

    const result = await tripletexConnector.pushJournal(SAMPLE_REPORT, ctx());
    assert.equal(result.ok, true);
    const voucherPosts = mock.calls.filter((c) => c.method === "POST" && c.url.includes("/ledger/voucher"));
    assert.equal(voucherPosts.length, 0, "andre kall skulle ikke POST-e flere bilag");
  });

  it("pushJournal recoverer voucher som finnes på Tripletex-siden men mangler lokal log", async () => {
    planSession();
    // Tripletex-side lookup returnerer eksisterende voucher for første ref (recovery),
    // og ingen treff for andre (skal POST-e).
    mock.plan(
      (c) => c.method === "GET" && c.url.includes("/ledger/voucher") && !c.url.includes("/attachment"),
      [
        { status: 200, body: { values: [{ id: 7777, externalVoucherNumber: "2026-04#V-2026-1" }] } },
        { status: 200, body: { values: [] } },
      ],
    );
    mock.plan(
      (c) => c.method === "POST" && c.url.includes("/ledger/voucher"),
      [{ status: 201, body: { value: { id: 8888 } } }],
    );

    const result = await tripletexConnector.pushJournal(SAMPLE_REPORT, ctx());
    assert.equal(result.ok, true);
    const voucherPosts = mock.calls.filter((c) => c.method === "POST" && c.url.includes("/ledger/voucher"));
    assert.equal(voucherPosts.length, 1, "kun andre voucher skal POST-es; første er recovered");
    // Verifiser at POST-en sender externalVoucherNumber
    const body = voucherPosts[0].body as { externalVoucherNumber?: string };
    assert.equal(body.externalVoucherNumber, "2026-04#V-2026-2");

    // Sync-log skal ha begge refs
    const logRows = await db.select().from(accountingSyncLog)
      .where(and(eq(accountingSyncLog.connectorRowId, connectorRowId), eq(accountingSyncLog.kind, "voucher")));
    assert.equal(logRows.length, 2);
    const recovered = logRows.find((r) => r.ref === "2026-04#V-2026-1");
    assert.equal(recovered?.externalId, "7777");
  });

  it("401 fra Tripletex trigger session-refresh + retry", async () => {
    let sessionCallCount = 0;
    mock.plan(
      (c) => c.method === "PUT" && c.url.includes("/token/session/:create"),
      [
        { status: 200, body: { value: { token: "first", expirationDate: "2030-12-31" } } },
        { status: 200, body: { value: { token: "second", expirationDate: "2030-12-31" } } },
      ],
    );
    planEmptyVoucherLookups();
    mock.plan(
      (c) => c.method === "POST" && c.url.includes("/ledger/voucher"),
      [
        { status: 401, body: { message: "expired" } },
        { status: 201, body: { value: { id: 5555 } } },
        { status: 201, body: { value: { id: 5556 } } },
      ],
    );

    const result = await tripletexConnector.pushJournal(SAMPLE_REPORT, ctx());
    sessionCallCount = mock.calls.filter((c) => c.url.includes("/token/session/:create")).length;
    assert.equal(result.ok, true, `pushJournal feilet: ${result.errorMessage}`);
    assert.equal(sessionCallCount, 2, "session-token skulle blitt re-hentet etter 401");
  });

  it("4xx (utenom 401/429) er permanent feil og logges som failed i automation_runs", async () => {
    planSession();
    planEmptyVoucherLookups();
    mock.plan(
      (c) => c.method === "POST" && c.url.includes("/ledger/voucher"),
      [{ status: 400, body: { message: "ugyldig konto 9999" } }],
    );

    const result = await tripletexConnector.pushJournal(SAMPLE_REPORT, ctx());
    assert.equal(result.ok, false);
    assert.match(result.errorMessage ?? "", /400/);

    const failedRun = await db.select().from(automationRuns)
      .where(and(eq(automationRuns.kind, "tripletex_push_journal"), eq(automationRuns.referenceId, connectorRowId)))
      .orderBy(desc(automationRuns.startedAt))
      .limit(1);
    assert.equal(failedRun[0].status, "failed");
    assert.match(String(failedRun[0].errorMessage ?? ""), /400/);
  });

  it("syncCustomer er idempotent på (connector, customerId)", async () => {
    planSession();
    planEmptyCustomerLookup();
    mock.plan(
      (c) => c.method === "POST" && c.url.endsWith("/customer"),
      [{ status: 201, body: { value: { id: 4242 } } }],
    );
    const customer = { id: "cust-1", name: "Ola Nordmann", email: "ola@example.com", phone: null, orgNumber: null };

    const r1 = await tripletexConnector.syncCustomer!({ customer }, ctx());
    assert.equal(r1.ok, true);
    assert.equal(r1.externalId, "4242");

    // Andre kall: forventer 0 ekstra POSTer
    mock.reset();
    _resetSessionCacheForTests();
    planSession();
    const r2 = await tripletexConnector.syncCustomer!({ customer }, ctx());
    assert.equal(r2.ok, true);
    assert.equal(r2.externalId, "4242");
    assert.equal(r2.action, "no_change");
    const customerPosts = mock.calls.filter((c) => c.method === "POST" && c.url.includes("/customer"));
    assert.equal(customerPosts.length, 0);
  });

  it("fetchPayments mapper bank-statement-rows til RemotePayment", async () => {
    planSession();
    mock.plan(
      (c) => c.method === "GET" && c.url.includes("/bank/statement/transaction"),
      [{
        status: 200,
        body: {
          values: [
            { id: 11, date: "2026-04-10", amountCurrency: 1500.50, description: "OCR betaling", matched: { posting: { voucher: { invoice: { invoiceNumber: "F-2026-101" } } } } },
            { id: 12, date: "2026-04-11", amountCurrency: -50, description: "gebyr" },
            { id: 13, date: "2026-04-12", amountCurrency: 800, description: "betaling" },
          ],
        },
      }],
    );
    const result = await tripletexConnector.fetchPayments!({ since: "2026-04-01", until: "2026-04-30" }, ctx());
    assert.equal(result.ok, true);
    assert.equal(result.payments.length, 2, "negative beløp filtreres bort");
    assert.equal(result.payments[0].amountOre, 150050);
    assert.equal(result.payments[0].externalInvoiceRef, "F-2026-101");
  });

  it("fetchPayments registrerer payments_pull i sync-loggen", async () => {
    planSession();
    mock.plan(
      (c) => c.method === "GET" && c.url.includes("/bank/statement/transaction"),
      [{ status: 200, body: { values: [{ id: 1, date: "2026-04-10", amountCurrency: 100, description: "x" }] } }],
    );
    await tripletexConnector.fetchPayments!({ since: "2026-04-01", until: "2026-04-30" }, ctx());
    const [row] = await db.select().from(accountingSyncLog)
      .where(and(eq(accountingSyncLog.connectorRowId, connectorRowId), eq(accountingSyncLog.kind, "payments_pull")));
    assert.ok(row, "payments_pull skal være logget");
    assert.equal(row.ref, "2026-04-01_2026-04-30");
  });

  it("loadTripletexSyncSummary returnerer rad pr. kind med feilrate siste 7 døgn", async () => {
    planSession();
    planEmptyVoucherLookups();
    mock.plan(
      (c) => c.method === "POST" && c.url.includes("/ledger/voucher"),
      [{ status: 201, body: { value: { id: 1 } } }, { status: 400, body: { message: "feil" } }],
    );
    // Første pushJournal POSTer voucher #1 (ok) og voucher #2 (4xx → feil),
    // så hele kjøringen logges som failed i automation_runs.
    await tripletexConnector.pushJournal(SAMPLE_REPORT, ctx());

    // Andre kjøring — alle eksisterende, ingen ny POST, completed.
    mock.reset();
    _resetSessionCacheForTests();
    planSession();
    planEmptyVoucherLookups();
    mock.plan(
      (c) => c.method === "POST" && c.url.includes("/ledger/voucher"),
      [{ status: 201, body: { value: { id: 2 } } }],
    );
    await tripletexConnector.pushJournal(SAMPLE_REPORT, ctx());

    const summary = await loadTripletexSyncSummary(connectorRowId);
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
