// Tripletex-konnektor — full implementasjon for hele connector-interfacet.
// Task #2376 (real API) bygger på Task #455 (kontrakts-skissene).
//
// Auth: session-token-modellen (`tripletex-client.ts`). Når
// `consumerToken` + `employeeToken` er satt (i config eller via
// `TRIPLETEX_CONSUMER_TOKEN` / `TRIPLETEX_EMPLOYEE_TOKEN` env-fallback)
// kjører vi faktiske HTTP-kall mot Tripletex. Mangler tokens, faller vi
// tilbake til en logging-stub slik at dev/test-miljøet kan kjøre uten
// hemmeligheter.
//
// Idempotens: alle eksterne push-er logges i `accounting_sync_log`
// (kind, ref) og hopper over neste runde hvis samme `ref` allerede er
// pushet med suksess. Customer-mapping skrives også til
// `connector_customer_links` slik at tidligere svar (Task #455) blir
// brukbare.
//
// Feil: 4xx-feil kastes som permanent feil og logges i `automation_runs`
// med kind `tripletex_<operation>`. 5xx/429 retries i klienten.
//
// API-endepunkter brukt her:
//   POST   /v2/ledger/voucher                              — pushJournal
//   POST   /v2/ledger/voucher/{id}/attachment              — attachVoucherFile
//   GET    /v2/bank/statement/transaction?date=…           — fetchPayments
//   POST   /v2/customer / PUT /v2/customer/{id}            — syncCustomer
//   GET    /v2/customer?changedSince=…                     — fetchCustomers
//   PUT    /v2/ledger/accountingPeriod/{id}                — closePeriod
//   GET    /v2/ledger/account                              — fetchChartOfAccounts

import { and, desc, eq } from "drizzle-orm";
import type {
  AccountingConnectorImpl,
  PushContext,
  PushResult,
  TestResult,
  RemoteAccount,
  AttachVoucherInput,
  FetchPaymentsInput,
  FetchPaymentsResult,
  FetchCustomersInput,
  FetchCustomersResult,
  SyncCustomerInput,
  SyncCustomerResult,
  ClosePeriodInput,
  ClosePeriodResult,
  RemotePayment,
  RemoteCustomer,
} from "./types";
import { logger } from "../../../logger";
import { db } from "../../../db";
import { accountingSyncLog, connectorCustomerLinks, automationRuns } from "@shared/schema";
import { TripletexApiError, getSessionToken, tripletexFetch, type TripletexAuth } from "./tripletex-client";

const TAG = "TripletexConnector";

interface TripletexConfig {
  consumerToken?: string;
  employeeToken?: string;
  companyId?: string;
  apiBase?: string;
  voucherTypeId?: number;
  testMode?: boolean;
  chartOfAccountsMapping?: string;
  defaultCustomerAccount?: string;
}

function readConfig(ctx: PushContext): TripletexConfig {
  const cfg = ctx.config ?? {};
  const consumerToken = (typeof cfg.consumerToken === "string" && cfg.consumerToken)
    || process.env.TRIPLETEX_CONSUMER_TOKEN
    || undefined;
  const employeeToken = (typeof cfg.employeeToken === "string" && cfg.employeeToken)
    || process.env.TRIPLETEX_EMPLOYEE_TOKEN
    || undefined;
  return {
    consumerToken,
    employeeToken,
    companyId: typeof cfg.companyId === "string" ? cfg.companyId : undefined,
    apiBase: typeof cfg.apiBase === "string" ? cfg.apiBase : undefined,
    voucherTypeId: typeof cfg.voucherTypeId === "number" ? cfg.voucherTypeId : 1,
    testMode: cfg.testMode === true,
    chartOfAccountsMapping: typeof cfg.chartOfAccountsMapping === "string" ? cfg.chartOfAccountsMapping : undefined,
    defaultCustomerAccount: typeof cfg.defaultCustomerAccount === "string" ? cfg.defaultCustomerAccount : "1500",
  };
}

function hasTokens(cfg: TripletexConfig): boolean {
  return Boolean(cfg.consumerToken && cfg.employeeToken);
}

function toAuth(cfg: TripletexConfig): TripletexAuth {
  return {
    consumerToken: cfg.consumerToken!,
    employeeToken: cfg.employeeToken!,
    apiBase: cfg.apiBase,
    testMode: cfg.testMode === true,
  };
}

// =====================================================================
// Idempotens-helpers (accounting_sync_log)
// =====================================================================

async function findExistingSync(connectorRowId: string, kind: string, ref: string): Promise<string | null> {
  // Bevisst INGEN catch — accounting_sync_log er kjørt inn via migrasjon
  // 0044 og MÅ eksistere. Hvis tabellen mangler skal vi feile høyt så
  // operasjonen ikke "ser sunn ut" mens idempotensen er av.
  const [row] = await db.select().from(accountingSyncLog)
    .where(and(
      eq(accountingSyncLog.connectorRowId, connectorRowId),
      eq(accountingSyncLog.kind, kind),
      eq(accountingSyncLog.ref, ref),
    ))
    .limit(1);
  if (!row || row.status !== "ok") return null;
  return row.externalId ?? null;
}

async function recordSync(opts: {
  connectorRowId: string; kind: string; ref: string;
  externalId: string | null; status?: "ok" | "failed";
  errorMessage?: string | null; payload?: unknown;
}): Promise<void> {
  // INGEN catch — feil her betyr at neste kall vil dobbel-bokføre.
  await db.insert(accountingSyncLog).values({
    connectorRowId: opts.connectorRowId,
    kind: opts.kind,
    ref: opts.ref,
    externalId: opts.externalId,
    status: opts.status ?? "ok",
    errorMessage: opts.errorMessage ?? null,
    payload: (opts.payload ?? null) as never,
  }).onConflictDoUpdate({
    target: [accountingSyncLog.connectorRowId, accountingSyncLog.kind, accountingSyncLog.ref],
    set: {
      externalId: opts.externalId,
      status: opts.status ?? "ok",
      errorMessage: opts.errorMessage ?? null,
      syncedAt: new Date(),
      payload: (opts.payload ?? null) as never,
    },
  });
}

// Tripletex-side idempotens (Task #2376 review):
// Vi sender lokal ref i `externalVoucherNumber`. Krasjer vi mellom POST og
// recordSync, slår neste retry opp eksisterende voucher i Tripletex og
// gjenbruker id-en istedenfor å POST-e en ny.
async function findExistingVoucherInTripletex(
  auth: TripletexAuth, dateIso: string, externalVoucherNumber: string,
): Promise<string | null> {
  try {
    const res = await tripletexFetch<{ values?: Array<{ id: number; externalVoucherNumber?: string | null }> }>(
      auth,
      {
        method: "GET",
        path: "/ledger/voucher",
        query: { dateFrom: dateIso, dateTo: dateIso, count: 200, fields: "id,externalVoucherNumber" },
        maxAttempts: 1,
      },
    );
    const hit = (res.data.values ?? []).find((v) => v.externalVoucherNumber === externalVoucherNumber);
    return hit ? String(hit.id) : null;
  } catch (err) {
    logger.warn(TAG, "Tripletex voucher-lookup feilet", { error: (err as Error).message });
    return null;
  }
}

async function findExistingCustomerInTripletex(
  auth: TripletexAuth, q: { email?: string | null; orgNumber?: string | null },
): Promise<string | null> {
  try {
    const params: Record<string, string | number> = { count: 5, fields: "id,email,organizationNumber" };
    if (q.orgNumber) params.organizationNumber = q.orgNumber;
    else if (q.email) params.email = q.email;
    else return null;
    const res = await tripletexFetch<{ values?: Array<{ id: number }> }>(
      auth, { method: "GET", path: "/customer", query: params, maxAttempts: 1 },
    );
    const v = (res.data.values ?? [])[0];
    return v ? String(v.id) : null;
  } catch (err) {
    logger.warn(TAG, "Tripletex customer-lookup feilet", { error: (err as Error).message });
    return null;
  }
}

async function voucherHasAttachment(auth: TripletexAuth, voucherId: string): Promise<boolean> {
  try {
    const res = await tripletexFetch<{ value?: { attachment?: unknown } | null }>(
      auth,
      { method: "GET", path: `/ledger/voucher/${encodeURIComponent(voucherId)}`, query: { fields: "id,attachment" }, maxAttempts: 1 },
    );
    return Boolean(res.data?.value?.attachment);
  } catch (err) {
    logger.warn(TAG, "Tripletex attachment-lookup feilet", { error: (err as Error).message });
    return false;
  }
}

async function logAutomation(opts: {
  ctx: PushContext; operation: string; status: "completed" | "failed";
  errorMessage?: string; details?: Record<string, unknown>;
  startedAt: Date;
}): Promise<void> {
  try {
    await db.insert(automationRuns).values({
      kind: `tripletex_${opts.operation}`,
      referenceId: opts.ctx.connectorRowId,
      status: opts.status,
      errorMessage: opts.errorMessage ?? null,
      details: (opts.details ?? null) as never,
      startedAt: opts.startedAt,
      finishedAt: new Date(),
    });
  } catch (err) {
    logger.warn(TAG, "automation_runs-skriving feilet", { error: (err as Error).message });
  }
}

function describeError(err: unknown): { message: string; status: number; transient: boolean; body: unknown } {
  if (err instanceof TripletexApiError) {
    return { message: err.message, status: err.status, transient: err.transient, body: err.body };
  }
  return { message: err instanceof Error ? err.message : String(err), status: 0, transient: false, body: null };
}

// =====================================================================
// Voucher-payload bygger (samle-bilag pr. periode)
// =====================================================================

interface PeriodReportLite {
  period: string;
  vouchers: Array<{
    voucherNumber: string;
    date: string;
    description: string;
    lines: Array<{
      account: string;
      debit: number;
      credit: number;
      description?: string | null;
    }>;
  }>;
}

function buildVoucherPayload(v: PeriodReportLite["vouchers"][number], cfg: TripletexConfig, period: string): unknown {
  return {
    date: v.date,
    description: `MatrixCore ${period} ${v.voucherNumber}${v.description ? " — " + v.description : ""}`.slice(0, 255),
    // Tripletex-side idempotens-nøkkel — gjør at retry kan slå opp eksisterende voucher.
    externalVoucherNumber: `${period}#${v.voucherNumber}`,
    voucherType: { id: cfg.voucherTypeId ?? 1 },
    postings: v.lines.map((l) => ({
      account: { number: l.account },
      // Tripletex tar amount i NOK med 2 desimaler. Debet = positiv, kredit = negativ.
      amount: l.debit > 0 ? l.debit / 100 : -(l.credit / 100),
      description: (l.description ?? "").slice(0, 255),
    })),
  };
}

// =====================================================================
// Connector-implementasjonen
// =====================================================================

export const tripletexConnector: AccountingConnectorImpl = {
  id: "tripletex",
  displayName: "Tripletex",
  description:
    "Direkte kobling til Tripletex via session-token (consumer + employee). " +
    "Støtter periode-push, PDF-vedlegg, betalings-pull, toveis kunde-synk og " +
    "periode-lukking. Faller tilbake til loggings-stub når tokens mangler.",
  supportsTest: true,
  requiredConfigFields: [
    { key: "consumerToken", label: "Consumer token", type: "password", required: true, helpText: "Hentes av Tripletex-administrator under API-tilganger. Faller tilbake til env TRIPLETEX_CONSUMER_TOKEN." },
    { key: "employeeToken", label: "Employee token", type: "password", required: true, helpText: "Personlig nøkkel for brukeren som skal eie posteringene. Faller tilbake til env TRIPLETEX_EMPLOYEE_TOKEN." },
    { key: "companyId",     label: "Company ID",     type: "text",     required: false, helpText: "Valgfritt — settes hvis dere bruker konsern-modell." },
    { key: "voucherTypeId", label: "Bilags-type",    type: "text",     required: false, helpText: "Tripletex `voucherType.id`. Default er 1 (Manuelt bilag)." },
    { key: "defaultCustomerAccount", label: "Standard kunde-konto", type: "text", required: false, helpText: "Default kundefordrings-konto i Tripletex (typisk 1500)." },
    { key: "chartOfAccountsMapping", label: "Kontoplan-mapping (JSON)", type: "json", required: false, helpText: "Per-front mapping av lokale konto-koder til Tripletex-konti." },
    { key: "testMode",      label: "Testmiljø",      type: "boolean",  required: false, helpText: "Bruk Tripletex sandbox (api-test.tripletex.tech)." },
  ],

  // ---------------------------------------------------------------
  // pushJournal — sender ett bilag pr. unik voucherNumber i perioden.
  // Idempotens: kind='voucher', ref=`${period}#${voucherNumber}`.
  // ---------------------------------------------------------------
  async pushJournal(report, ctx): Promise<PushResult> {
    const cfg = readConfig(ctx);
    const startedAt = new Date();
    if (!hasTokens(cfg)) {
      logger.info(TAG, "Stub-modus (mangler tokens)", { period: report.period, vouchers: report.vouchers.length });
      return {
        ok: true,
        externalRef: `tripletex-stub:${report.period}`,
        voucherCount: report.vouchers.length,
        raw: { stub: true, vouchers: report.vouchers.length },
      };
    }

    const auth = toAuth(cfg);
    const externalRefs: string[] = [];
    let pushed = 0;
    let skipped = 0;
    try {
      for (const voucher of report.vouchers) {
        const ref = `${report.period}#${voucher.voucherNumber}`;
        const existing = await findExistingSync(ctx.connectorRowId, "voucher", ref);
        if (existing) {
          externalRefs.push(existing);
          skipped += 1;
          continue;
        }
        // Sjekk om Tripletex ALLEREDE har et bilag med samme externalVoucherNumber
        // (i tilfelle vi krasjet etter forrige POST men før recordSync).
        const remote = await findExistingVoucherInTripletex(auth, voucher.date, ref);
        if (remote) {
          await recordSync({
            connectorRowId: ctx.connectorRowId, kind: "voucher", ref,
            externalId: remote, payload: { voucherNumber: voucher.voucherNumber, recovered: true },
          });
          externalRefs.push(remote);
          skipped += 1;
          continue;
        }
        const payload = buildVoucherPayload(voucher, cfg, report.period);
        const res = await tripletexFetch<{ value?: { id?: number } }>(auth, {
          method: "POST",
          path: "/ledger/voucher",
          query: { sendToLedger: "true" },
          json: payload,
        });
        const externalId = String(res.data?.value?.id ?? "");
        if (!externalId) throw new TripletexApiError("Tripletex /ledger/voucher returnerte ingen id", {
          status: 200, path: "/ledger/voucher", body: res.data, transient: false,
        });
        await recordSync({
          connectorRowId: ctx.connectorRowId, kind: "voucher", ref,
          externalId, payload: { voucherNumber: voucher.voucherNumber, lines: voucher.lines.length },
        });
        externalRefs.push(externalId);
        pushed += 1;
      }
      await logAutomation({
        ctx, operation: "push_journal", status: "completed", startedAt,
        details: { period: report.period, pushed, skipped, total: report.vouchers.length },
      });
      return {
        ok: true,
        externalRef: externalRefs[0] ?? `tripletex:${report.period}`,
        voucherCount: pushed,
        raw: { externalRefs, pushed, skipped, total: report.vouchers.length },
      };
    } catch (err) {
      const e = describeError(err);
      logger.error(TAG, "pushJournal feilet", { period: report.period, status: e.status, message: e.message });
      await logAutomation({
        ctx, operation: "push_journal", status: "failed", startedAt,
        errorMessage: e.message,
        details: { period: report.period, pushed, skipped, status: e.status, transient: e.transient },
      });
      return { ok: false, voucherCount: pushed, errorMessage: e.message, raw: { status: e.status, body: e.body } };
    }
  },

  async pushCustomers(customers, ctx): Promise<PushResult> {
    const cfg = readConfig(ctx);
    if (!hasTokens(cfg)) {
      logger.info(TAG, "pushCustomers stub", { count: customers.length });
      return { ok: true, externalRef: `tripletex-stub-customers:${customers.length}`, voucherCount: customers.length, raw: { stub: true } };
    }
    let synced = 0;
    let failed = 0;
    const startedAt = new Date();
    for (const c of customers) {
      const result = await this.syncCustomer!({ customer: c }, ctx);
      if (result.ok) synced += 1; else failed += 1;
    }
    await logAutomation({
      ctx, operation: "push_customers",
      status: failed === 0 ? "completed" : "failed",
      startedAt,
      details: { synced, failed, total: customers.length },
    });
    return {
      ok: failed === 0,
      externalRef: `tripletex:customers:${synced}`,
      voucherCount: synced,
      errorMessage: failed > 0 ? `${failed} kunde(r) feilet` : undefined,
    };
  },

  async fetchChartOfAccounts(ctx): Promise<RemoteAccount[]> {
    const cfg = readConfig(ctx as PushContext);
    if (!hasTokens(cfg)) return [];
    try {
      const res = await tripletexFetch<{ values?: Array<{ number: string | number; name: string; type?: { name?: string } }> }>(
        toAuth(cfg),
        { method: "GET", path: "/ledger/account", query: { count: 1000, fields: "number,name,type" } },
      );
      return (res.data.values ?? []).map((a) => ({
        code: String(a.number),
        name: a.name,
        kind: a.type?.name,
      }));
    } catch (err) {
      logger.error(TAG, "fetchChartOfAccounts feilet", { error: (err as Error).message });
      return [];
    }
  },

  async testConnection(ctx): Promise<TestResult> {
    const cfg = readConfig(ctx);
    if (!hasTokens(cfg)) {
      return { ok: false, message: "Mangler consumer-token og/eller employee-token. Stub er aktiv." };
    }
    try {
      await getSessionToken(toAuth(cfg), { force: true });
      // Pingt om vi får hentet whoami.
      const res = await tripletexFetch<{ value?: { id?: number; firstName?: string; lastName?: string } }>(
        toAuth(cfg),
        { method: "GET", path: "/token/session/>whoAmI", maxAttempts: 1 },
      ).catch(() => null);
      return {
        ok: true,
        message: "Session-token OK." + (res?.data?.value?.id ? ` (employee-id ${res.data.value.id})` : ""),
        details: { apiBase: cfg.apiBase, testMode: cfg.testMode === true },
      };
    } catch (err) {
      const e = describeError(err);
      return { ok: false, message: `Tripletex auth feilet: ${e.message}`, details: { status: e.status } };
    }
  },

  // ---------------------------------------------------------------
  // attachVoucherFile — multipart-PDF til /ledger/voucher/{id}/attachment.
  // Idempotens: kind='attachment', ref=externalVoucherRef (én PDF pr. bilag).
  // ---------------------------------------------------------------
  async attachVoucherFile(input: AttachVoucherInput, ctx: PushContext): Promise<PushResult> {
    const cfg = readConfig(ctx);
    const startedAt = new Date();
    if (!hasTokens(cfg)) {
      logger.info(TAG, "attachVoucherFile stub", { externalVoucherRef: input.externalVoucherRef, bytes: input.pdf.byteLength });
      return { ok: true, externalRef: `tripletex-stub-att:${input.externalVoucherRef}`, voucherCount: 1, raw: { stub: true } };
    }
    const ref = input.externalVoucherRef;
    const existing = await findExistingSync(ctx.connectorRowId, "attachment", ref);
    if (existing) return { ok: true, externalRef: existing, voucherCount: 1, raw: { skipped: true } };
    const auth = toAuth(cfg);
    // Tripletex-side recovery: hvis vouchen allerede har vedlegg (forrige
    // POST gikk gjennom men recordSync krasjet), gjenbruk og logg lokalt.
    if (await voucherHasAttachment(auth, input.externalVoucherRef)) {
      await recordSync({
        connectorRowId: ctx.connectorRowId, kind: "attachment", ref,
        externalId: input.externalVoucherRef,
        payload: { recovered: true, filename: input.filename, bytes: input.pdf.byteLength },
      });
      return { ok: true, externalRef: input.externalVoucherRef, voucherCount: 1, raw: { recovered: true } };
    }

    try {
      await tripletexFetch(auth, {
        method: "POST",
        path: `/ledger/voucher/${encodeURIComponent(input.externalVoucherRef)}/attachment`,
        multipart: {
          fieldName: "file",
          filename: input.filename,
          contentType: input.contentType,
          body: input.pdf,
        },
      });
      await recordSync({
        connectorRowId: ctx.connectorRowId, kind: "attachment", ref,
        externalId: input.externalVoucherRef,
        payload: { filename: input.filename, bytes: input.pdf.byteLength, kind: input.kind, invoiceId: input.invoiceId ?? null },
      });
      await logAutomation({
        ctx, operation: "attach_voucher", status: "completed", startedAt,
        details: { externalVoucherRef: input.externalVoucherRef, bytes: input.pdf.byteLength },
      });
      return { ok: true, externalRef: input.externalVoucherRef, voucherCount: 1 };
    } catch (err) {
      const e = describeError(err);
      logger.error(TAG, "attachVoucherFile feilet", { externalVoucherRef: ref, status: e.status, message: e.message });
      await logAutomation({
        ctx, operation: "attach_voucher", status: "failed", startedAt,
        errorMessage: e.message,
        details: { externalVoucherRef: ref, status: e.status, transient: e.transient },
      });
      return { ok: false, voucherCount: 0, errorMessage: e.message, raw: { status: e.status, body: e.body } };
    }
  },

  // ---------------------------------------------------------------
  // fetchPayments — pull av bank-transaksjoner.
  // Idempotens: per pull lagres ref=`${since}_${until}` → resultat-cache.
  // ---------------------------------------------------------------
  async fetchPayments(input: FetchPaymentsInput, ctx: PushContext): Promise<FetchPaymentsResult> {
    const cfg = readConfig(ctx);
    const until = input.until ?? new Date().toISOString().slice(0, 10);
    const startedAt = new Date();
    if (!hasTokens(cfg)) {
      logger.info(TAG, "fetchPayments stub", { since: input.since, until });
      return { ok: true, payments: [], nextSince: until, raw: { stub: true } };
    }
    try {
      const res = await tripletexFetch<{ values?: Array<TripletexBankTransaction> }>(
        toAuth(cfg),
        {
          method: "GET",
          path: "/bank/statement/transaction",
          query: { dateFrom: input.since, dateTo: until, count: 1000, fields: "id,date,amountCurrency,description,matched" },
        },
      );
      const payments: RemotePayment[] = (res.data.values ?? [])
        .filter((t) => Number(t.amountCurrency ?? 0) > 0)
        .map((t) => ({
          externalId: String(t.id),
          valueDate: t.date,
          amountOre: Math.round(Number(t.amountCurrency ?? 0) * 100),
          currency: "NOK",
          payerName: t.description ?? null,
          externalInvoiceRef: t.matched?.posting?.voucher?.invoice?.invoiceNumber
            ? String(t.matched.posting.voucher.invoice.invoiceNumber)
            : null,
          reference: t.description ?? null,
          raw: t,
        }));
      // Logg payments_pull i sync-loggen så admin-statusen viser når
      // siste pull skjedde. Idempotens-ref er "siden_til" datointervallet.
      await recordSync({
        connectorRowId: ctx.connectorRowId, kind: "payments_pull",
        ref: `${input.since}_${until}`,
        externalId: String(payments.length),
        payload: { since: input.since, until, count: payments.length },
      });
      await logAutomation({
        ctx, operation: "fetch_payments", status: "completed", startedAt,
        details: { since: input.since, until, count: payments.length },
      });
      return { ok: true, payments, nextSince: until, raw: { count: payments.length } };
    } catch (err) {
      const e = describeError(err);
      logger.error(TAG, "fetchPayments feilet", { status: e.status, message: e.message });
      await logAutomation({
        ctx, operation: "fetch_payments", status: "failed", startedAt,
        errorMessage: e.message, details: { since: input.since, until, status: e.status },
      });
      return { ok: false, payments: [], errorMessage: e.message };
    }
  },

  // ---------------------------------------------------------------
  // fetchCustomers — pull endringer siden `since`.
  // ---------------------------------------------------------------
  async fetchCustomers(input: FetchCustomersInput, ctx: PushContext): Promise<FetchCustomersResult> {
    const cfg = readConfig(ctx);
    const since = input.since ?? new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);
    const startedAt = new Date();
    if (!hasTokens(cfg)) {
      return { ok: true, customers: [], raw: { stub: true } };
    }
    try {
      const res = await tripletexFetch<{ values?: Array<TripletexCustomer> }>(
        toAuth(cfg),
        {
          method: "GET",
          path: "/customer",
          query: {
            changedSince: since,
            count: 1000,
            fields: "id,name,email,phoneNumber,phoneNumberMobile,organizationNumber,lastModified",
          },
        },
      );
      const customers: RemoteCustomer[] = (res.data.values ?? []).map((c) => ({
        externalId: String(c.id),
        name: c.name,
        email: c.email ?? null,
        phone: c.phoneNumberMobile ?? c.phoneNumber ?? null,
        orgNumber: c.organizationNumber ?? null,
        remoteUpdatedAt: c.lastModified ?? null,
        raw: c,
      }));
      await logAutomation({
        ctx, operation: "fetch_customers", status: "completed", startedAt,
        details: { since, count: customers.length },
      });
      return { ok: true, customers };
    } catch (err) {
      const e = describeError(err);
      await logAutomation({
        ctx, operation: "fetch_customers", status: "failed", startedAt,
        errorMessage: e.message, details: { since, status: e.status },
      });
      return { ok: false, customers: [], errorMessage: e.message };
    }
  },

  // ---------------------------------------------------------------
  // syncCustomer — POST/PUT /customer.
  // Idempotens: kind='customer', ref=local customer.id; mapping speiles
  // også til connector_customer_links.
  // ---------------------------------------------------------------
  async syncCustomer(input: SyncCustomerInput, ctx: PushContext): Promise<SyncCustomerResult> {
    const cfg = readConfig(ctx);
    const action: SyncCustomerResult["action"] = input.externalId ? "updated" : "created";
    const startedAt = new Date();
    if (!hasTokens(cfg)) {
      const externalId = input.externalId ?? `tripletex-stub-cust:${input.customer.id}`;
      return { ok: true, externalId, action, raw: { stub: true } };
    }
    const localRef = input.customer.id;
    const auth = toAuth(cfg);
    if (!input.externalId) {
      const existing = await findExistingSync(ctx.connectorRowId, "customer", localRef);
      if (existing) {
        return { ok: true, externalId: existing, action: "no_change", raw: { skipped: true } };
      }
      // Tripletex-side oppslag på email/orgnummer for å unngå dublett ved
      // recovery (forrige POST gikk gjennom, recordSync krasjet).
      const remote = await findExistingCustomerInTripletex(auth, {
        email: input.customer.email, orgNumber: input.customer.orgNumber,
      });
      if (remote) {
        await recordSync({
          connectorRowId: ctx.connectorRowId, kind: "customer", ref: localRef,
          externalId: remote, payload: { name: input.customer.name, recovered: true },
        });
        return { ok: true, externalId: remote, action: "no_change", raw: { recovered: true } };
      }
    }
    const body: Record<string, unknown> = {
      name: input.customer.name,
      email: input.customer.email ?? undefined,
      phoneNumberMobile: input.customer.phone ?? undefined,
      organizationNumber: input.customer.orgNumber ?? undefined,
      isCustomer: true,
    };
    if (cfg.defaultCustomerAccount) {
      body.customerAccountNumber = cfg.defaultCustomerAccount;
    }
    try {
      const path = input.externalId
        ? `/customer/${encodeURIComponent(input.externalId)}`
        : "/customer";
      const res = await tripletexFetch<{ value?: { id?: number } }>(
        auth,
        { method: input.externalId ? "PUT" : "POST", path, json: body },
      );
      const externalId = String(res.data?.value?.id ?? input.externalId ?? "");
      if (!externalId) throw new TripletexApiError("Tripletex /customer returnerte ingen id", {
        status: 200, path, body: res.data, transient: false,
      });
      await recordSync({
        connectorRowId: ctx.connectorRowId, kind: "customer", ref: localRef,
        externalId, payload: { name: input.customer.name },
      });
      try {
        await db.insert(connectorCustomerLinks).values({
          connectorRowId: ctx.connectorRowId,
          customerId: input.customer.id,
          externalId,
          lastSyncDirection: "to_remote",
          payload: { name: input.customer.name } as never,
        }).onConflictDoUpdate({
          target: [connectorCustomerLinks.connectorRowId, connectorCustomerLinks.customerId],
          set: { externalId, lastSyncDirection: "to_remote", lastSyncAt: new Date(), updatedAt: new Date() },
        });
      } catch (linkErr) {
        logger.warn(TAG, "connector_customer_links skriving feilet", { error: (linkErr as Error).message });
      }
      await logAutomation({
        ctx, operation: "sync_customer", status: "completed", startedAt,
        details: { customerId: input.customer.id, externalId, action },
      });
      return { ok: true, externalId, action };
    } catch (err) {
      const e = describeError(err);
      logger.error(TAG, "syncCustomer feilet", { customerId: input.customer.id, status: e.status, message: e.message });
      await logAutomation({
        ctx, operation: "sync_customer", status: "failed", startedAt,
        errorMessage: e.message,
        details: { customerId: input.customer.id, status: e.status, transient: e.transient },
      });
      return { ok: false, externalId: input.externalId ?? null, action: "failed", errorMessage: e.message };
    }
  },

  // ---------------------------------------------------------------
  // closePeriod — finn period-id og lås.
  // ---------------------------------------------------------------
  async closePeriod(input: ClosePeriodInput, ctx: PushContext): Promise<ClosePeriodResult> {
    const cfg = readConfig(ctx);
    const startedAt = new Date();
    if (!hasTokens(cfg)) {
      return {
        ok: true, status: "pending_review",
        externalRef: `tripletex-stub-close:${input.period}`,
        message: "Stub-modus — periode markert som forespurt lukking. Aktiver tokens for ekte lukking.",
        raw: { stub: true },
      };
    }
    const existing = await findExistingSync(ctx.connectorRowId, "period_close", input.period);
    if (existing) {
      return { ok: true, status: "already_closed", externalRef: existing, message: "Periode allerede lukket via tidligere kall." };
    }
    const [year, month] = input.period.split("-");
    const lockedDate = `${year}-${month.padStart(2, "0")}-${new Date(Number(year), Number(month), 0).getDate()}`;
    try {
      // Tripletex har ikke en direkte "lock period"-endpoint i public API;
      // closePeriod settes via accountingPeriod-PUT med startDate/endDate +
      // `lockDate`. Vi finner periode-id basert på start/end.
      const list = await tripletexFetch<{ values?: Array<{ id: number; startDate: string; endDate: string }> }>(
        toAuth(cfg),
        {
          method: "GET", path: "/ledger/accountingPeriod",
          query: { dateFrom: `${year}-${month.padStart(2, "0")}-01`, dateTo: lockedDate, count: 50 },
        },
      );
      const period = (list.data.values ?? [])
        .find((p) => p.startDate <= `${year}-${month.padStart(2, "0")}-01` && p.endDate >= lockedDate);
      if (!period) {
        await logAutomation({
          ctx, operation: "close_period", status: "failed", startedAt,
          errorMessage: `Fant ingen accountingPeriod for ${input.period}`,
          details: { period: input.period },
        });
        return { ok: false, status: "failed", message: `Fant ingen accountingPeriod for ${input.period} i Tripletex.` };
      }
      await tripletexFetch(toAuth(cfg), {
        method: "PUT",
        path: `/ledger/accountingPeriod/${period.id}`,
        json: { id: period.id, lockDate: lockedDate, lockNote: input.note ?? "Lukket fra MatrixCore" },
      });
      const externalRef = `accountingPeriod:${period.id}`;
      await recordSync({
        connectorRowId: ctx.connectorRowId, kind: "period_close", ref: input.period,
        externalId: externalRef, payload: { lockedDate, note: input.note ?? null },
      });
      await logAutomation({
        ctx, operation: "close_period", status: "completed", startedAt,
        details: { period: input.period, lockedDate, externalId: externalRef },
      });
      return { ok: true, status: "closed", externalRef, message: `Periode ${input.period} låst.`, raw: { lockedDate } };
    } catch (err) {
      const e = describeError(err);
      logger.error(TAG, "closePeriod feilet", { period: input.period, status: e.status, message: e.message });
      await logAutomation({
        ctx, operation: "close_period", status: "failed", startedAt,
        errorMessage: e.message,
        details: { period: input.period, status: e.status, transient: e.transient },
      });
      return { ok: false, status: "failed", message: e.message };
    }
  },
};

// =====================================================================
// Hjelpe-typer for Tripletex-respons
// =====================================================================

interface TripletexBankTransaction {
  id: number;
  date: string;
  amountCurrency?: number;
  description?: string;
  matched?: {
    posting?: {
      voucher?: {
        invoice?: {
          invoiceNumber?: string | number;
        };
      };
    };
  };
}

interface TripletexCustomer {
  id: number;
  name: string;
  email?: string | null;
  phoneNumber?: string | null;
  phoneNumberMobile?: string | null;
  organizationNumber?: string | null;
  lastModified?: string | null;
}

// =====================================================================
// Lese-helper for status-UI: siste vellykkede synk pr. kind.
// =====================================================================

export interface TripletexSyncSummary {
  kind: string;
  lastSyncedAt: string | null;
  externalId: string | null;
  status: string | null;
  ref: string | null;
  // Feilrate siste 7 døgn — basert på automation_runs for tripletex_<op>.
  // 0..1, hvor 1 = alle siste kjøringer feilet.
  errorRate7d: number;
  totalRuns7d: number;
  failedRuns7d: number;
}

const KIND_TO_OPERATION: Record<string, string> = {
  voucher: "push_journal",
  customer: "sync_customer",
  attachment: "attach_voucher",
  period_close: "close_period",
  payments_pull: "fetch_payments",
};

export async function loadTripletexSyncSummary(connectorRowId: string): Promise<TripletexSyncSummary[]> {
  const kinds = Object.keys(KIND_TO_OPERATION);
  const sevenDaysAgo = new Date(Date.now() - 7 * 86_400_000);
  const out: TripletexSyncSummary[] = [];
  for (const kind of kinds) {
    // INGEN catch — accounting_sync_log MÅ finnes (migrasjon 0044).
    const [row] = await db.select().from(accountingSyncLog)
      .where(and(eq(accountingSyncLog.connectorRowId, connectorRowId), eq(accountingSyncLog.kind, kind)))
      .orderBy(desc(accountingSyncLog.syncedAt))
      .limit(1);
    const opKind = `tripletex_${KIND_TO_OPERATION[kind]}`;
    const runs = await db.select({ status: automationRuns.status, startedAt: automationRuns.startedAt })
      .from(automationRuns)
      .where(and(
        eq(automationRuns.kind, opKind),
        eq(automationRuns.referenceId, connectorRowId),
      ))
      .orderBy(desc(automationRuns.startedAt))
      .limit(200);
    const recent = runs.filter((r) => r.startedAt && r.startedAt >= sevenDaysAgo);
    const failed = recent.filter((r) => r.status === "failed").length;
    const total = recent.length;
    out.push({
      kind,
      lastSyncedAt: row?.syncedAt ? row.syncedAt.toISOString() : null,
      externalId: row?.externalId ?? null,
      status: row?.status ?? null,
      ref: row?.ref ?? null,
      errorRate7d: total === 0 ? 0 : failed / total,
      totalRuns7d: total,
      failedRuns7d: failed,
    });
  }
  return out;
}
