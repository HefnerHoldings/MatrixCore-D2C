// Fiken-konnektor — full implementasjon for hele connector-interfacet.
// Task #2243 erstatter `fikenConnector` fra `stubs.ts` med ekte HTTP-kall
// mot Fiken API v2.
//
// Auth: Bearer-token (`apiToken` i config). Tokenet hentes av en Fiken-
// bruker under "Min profil → API-tilganger" og kobles til et selskap via
// `companySlug`. Mangler tokens, faller vi tilbake til en logging-stub
// slik at dev/test-miljøet kan kjøre uten hemmeligheter (uten å aktivere
// stub-blokken i prod — `isStub` er false fordi den ekte konnektoren
// faktisk eksisterer; admin får en tydelig feilmelding fra `testConnection`
// i stedet).
//
// Idempotens: alle eksterne push-er logges i `accounting_sync_log`
// (kind, ref) og hopper over neste runde hvis samme `ref` allerede er
// pushet med suksess. Customer-mapping skrives også til
// `connector_customer_links` slik at tidligere svar blir gjenbrukbare.
//
// Tripletex-paritet: vi følger samme operasjons-modell og kind-navn som
// `tripletex.ts` (voucher / attachment / payments_pull / customer /
// period_close) slik at `loadTripletexSyncSummary`-lignende verktøy kan
// generaliseres senere.
//
// API-endepunkter brukt her (alle under `/companies/{slug}`):
//   POST   /generalJournalEntries                      — pushJournal
//   GET    /generalJournalEntries?date=…               — recovery-lookup
//   POST   /journalEntries/{id}/attachments            — attachVoucherFile
//   GET    /journalEntries/{id}                        — attachment-lookup
//   GET    /invoices?lastModified=…                    — fetchPayments
//   POST   /contacts / PUT /contacts/{id}              — syncCustomer
//   GET    /contacts?email=…&organizationNumber=…      — recovery-lookup
//   GET    /contacts?lastModified=…                    — fetchCustomers
//   GET    /accounts                                   — fetchChartOfAccounts
//   GET    /accountingPeriods                          — closePeriod (lookup)
//   PUT    /accountingPeriods/{id}                     — closePeriod (lock)
//   GET    /user                                       — testConnection
//
// Periode-lukking: Fiken har ikke et 1:1 "lås måned"-endepunkt på linje
// med Tripletex; vi setter `lockedDate` på den månedlige accountingPeriod
// som dekker `period`. Hvis Fiken-instansen ikke har en periode som
// matcher, returnerer vi `pending_review` med klar beskjed slik at admin
// kan låse manuelt.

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
import { FikenApiError, fikenFetch, extractIdFromLocation, type FikenAuth } from "./fiken-client";

const TAG = "FikenConnector";

interface FikenConfig {
  apiToken?: string;
  companySlug?: string;
  apiBase?: string;
  chartOfAccountsMapping?: string;
  defaultBankAccountCode?: string;
}

function readConfig(ctx: PushContext): FikenConfig {
  const cfg = ctx.config ?? {};
  return {
    apiToken: typeof cfg.apiToken === "string" && cfg.apiToken ? cfg.apiToken : undefined,
    companySlug: typeof cfg.companySlug === "string" && cfg.companySlug ? cfg.companySlug : undefined,
    apiBase: typeof cfg.apiBase === "string" ? cfg.apiBase : undefined,
    chartOfAccountsMapping: typeof cfg.chartOfAccountsMapping === "string" ? cfg.chartOfAccountsMapping : undefined,
    defaultBankAccountCode: typeof cfg.defaultBankAccountCode === "string" ? cfg.defaultBankAccountCode : undefined,
  };
}

function hasCredentials(cfg: FikenConfig): boolean {
  return Boolean(cfg.apiToken && cfg.companySlug);
}

function toAuth(cfg: FikenConfig): FikenAuth {
  return {
    apiToken: cfg.apiToken!,
    companySlug: cfg.companySlug!,
    apiBase: cfg.apiBase,
  };
}

// =====================================================================
// Idempotens-helpers (accounting_sync_log)
// =====================================================================

async function findExistingSync(connectorRowId: string, kind: string, ref: string): Promise<string | null> {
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

// Fiken-side recovery: hvis vi krasjet etter POST men før recordSync,
// slår vi opp eksisterende journal-entry på datointervallet og matcher
// på `description` (som inneholder vår lokale ref).
async function findExistingJournalInFiken(
  auth: FikenAuth, dateIso: string, marker: string,
): Promise<string | null> {
  try {
    const res = await fikenFetch<Array<{ journalEntryId?: number; entryId?: number; description?: string }>>(
      auth,
      { method: "GET", path: "/generalJournalEntries", query: { date: dateIso, pageSize: 100 }, maxAttempts: 1 },
    );
    const rows = Array.isArray(res.data) ? res.data : [];
    const hit = rows.find((r) => typeof r.description === "string" && r.description.includes(marker));
    if (!hit) return null;
    const id = hit.journalEntryId ?? hit.entryId;
    return id ? String(id) : null;
  } catch (err) {
    logger.warn(TAG, "Fiken journal-lookup feilet", { error: (err as Error).message });
    return null;
  }
}

async function findExistingContactInFiken(
  auth: FikenAuth, q: { email?: string | null; orgNumber?: string | null },
): Promise<string | null> {
  try {
    const query: Record<string, string | number> = { pageSize: 5 };
    if (q.orgNumber) query.organizationNumber = q.orgNumber;
    else if (q.email) query.email = q.email;
    else return null;
    const res = await fikenFetch<Array<{ contactId?: number }>>(
      auth, { method: "GET", path: "/contacts", query, maxAttempts: 1 },
    );
    const rows = Array.isArray(res.data) ? res.data : [];
    const first = rows[0];
    return first?.contactId ? String(first.contactId) : null;
  } catch (err) {
    logger.warn(TAG, "Fiken contact-lookup feilet", { error: (err as Error).message });
    return null;
  }
}

async function journalEntryHasAttachment(auth: FikenAuth, journalEntryId: string): Promise<boolean> {
  try {
    const res = await fikenFetch<{ attachments?: unknown[] }>(
      auth,
      { method: "GET", path: `/journalEntries/${encodeURIComponent(journalEntryId)}`, maxAttempts: 1 },
    );
    return Array.isArray(res.data?.attachments) && res.data.attachments.length > 0;
  } catch (err) {
    logger.warn(TAG, "Fiken attachment-lookup feilet", { error: (err as Error).message });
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
      kind: `fiken_${opts.operation}`,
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
  if (err instanceof FikenApiError) {
    return { message: err.message, status: err.status, transient: err.transient, body: err.body };
  }
  return { message: err instanceof Error ? err.message : String(err), status: 0, transient: false, body: null };
}

// =====================================================================
// Voucher-payload bygger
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

/** Fiken-line: én entry pr. (debet, kredit, amount). Vi parer debet- og
 *  kredit-linjer fra vårt bilag og lager én Fiken-line pr. par. Hvis
 *  bilaget har 1:N debet/kredit (sammen-trekt), aggregerer vi og legger
 *  flere linjer som "rest"-pairings. Enkelt scenario (debet=kredit) er
 *  normal-flyten — multi-line vouchers handteres ved at hver kredit-linje
 *  matches mot en tilsvarende debet-linje med samme beløp. */
function buildLines(voucher: PeriodReportLite["vouchers"][number]): Array<{
  amount: number; debitAccount: string; creditAccount: string; description?: string;
}> {
  const debits = voucher.lines.filter((l) => l.debit > 0).map((l) => ({ ...l }));
  const credits = voucher.lines.filter((l) => l.credit > 0).map((l) => ({ ...l }));
  const out: Array<{ amount: number; debitAccount: string; creditAccount: string; description?: string }> = [];

  // Grådig parring: for hver kredit-linje, finn debet-linje med samme/største
  // gjenværende beløp og match. Beløp er i øre — Fiken `amount` er øre.
  for (const c of credits) {
    let remaining = c.credit;
    while (remaining > 0) {
      const d = debits.find((x) => x.debit > 0);
      if (!d) break;
      const amount = Math.min(remaining, d.debit);
      out.push({
        amount,
        debitAccount: d.account,
        creditAccount: c.account,
        description: (c.description ?? d.description ?? undefined) || undefined,
      });
      remaining -= amount;
      d.debit -= amount;
    }
  }
  return out;
}

function buildJournalPayload(v: PeriodReportLite["vouchers"][number], period: string) {
  const marker = `[mc:${period}#${v.voucherNumber}]`;
  return {
    date: v.date,
    description: `MatrixCore ${period} ${v.voucherNumber}${v.description ? " — " + v.description : ""} ${marker}`.slice(0, 500),
    lines: buildLines(v),
  };
}

// =====================================================================
// Connector-implementasjonen
// =====================================================================

export const fikenConnector: AccountingConnectorImpl = {
  id: "fiken",
  displayName: "Fiken",
  description:
    "Direkte kobling til Fiken via API v2 (Bearer-token). " +
    "Støtter periode-push, PDF-vedlegg, kunde-sync, betalings-pull og " +
    "periode-lukking. Krever et personlig API-token + companySlug.",
  supportsTest: true,
  isStub: false,
  requiredConfigFields: [
    { key: "apiToken", label: "API-token", type: "password", required: true, helpText: "Personlig token fra Fiken under 'Min profil → API-tilganger'. Sendes som Bearer-token." },
    { key: "companySlug", label: "Company slug", type: "text", required: true, helpText: "Fiken bruker en slug i URL-en (f.eks. firma-as). Finnes øverst i Fiken etter du har valgt selskap." },
    { key: "apiBase", label: "API-base (valgfri)", type: "text", required: false, helpText: "Override for testmiljø/mock. Default: https://api.fiken.no/api/v2." },
    { key: "defaultBankAccountCode", label: "Standard bank-konto", type: "text", required: false, helpText: "NS 4102-konto som brukes som motpost ved automatisk betaling-bokføring (typisk 1920)." },
    { key: "chartOfAccountsMapping", label: "Kontoplan-mapping (JSON)", type: "json", required: false, helpText: "Per-front mapping av lokale konto-koder til Fiken-konti. Eksempel: { \"3000\": \"3000\", \"1500\": \"1500\" }." },
  ],

  // ---------------------------------------------------------------
  // pushJournal — én Fiken-journalEntry pr. unik voucherNumber i perioden.
  // Idempotens: kind='voucher', ref=`${period}#${voucherNumber}`.
  // ---------------------------------------------------------------
  async pushJournal(report, ctx): Promise<PushResult> {
    const cfg = readConfig(ctx);
    const startedAt = new Date();
    if (!hasCredentials(cfg)) {
      logger.info(TAG, "Stub-modus (mangler credentials)", { period: report.period, vouchers: report.vouchers.length });
      return {
        ok: true,
        externalRef: `fiken-stub:${report.period}`,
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
        const marker = `[mc:${ref}]`;
        const existing = await findExistingSync(ctx.connectorRowId, "voucher", ref);
        if (existing) {
          externalRefs.push(existing);
          skipped += 1;
          continue;
        }
        // Fiken-side recovery: lokal log mangler men entry kan ligge der allerede.
        const remote = await findExistingJournalInFiken(auth, voucher.date, marker);
        if (remote) {
          await recordSync({
            connectorRowId: ctx.connectorRowId, kind: "voucher", ref,
            externalId: remote, payload: { voucherNumber: voucher.voucherNumber, recovered: true },
          });
          externalRefs.push(remote);
          skipped += 1;
          continue;
        }
        const payload = buildJournalPayload(voucher, report.period);
        const res = await fikenFetch<{ journalEntryId?: number; entryId?: number }>(auth, {
          method: "POST",
          path: "/generalJournalEntries",
          json: payload,
        });
        // Fiken returnerer typisk 201 + Location-header. Body kan også
        // inneholde `journalEntryId`/`entryId` (varierer pr. ressurs).
        const fromBody = res.data?.journalEntryId ?? res.data?.entryId;
        const externalId = fromBody ? String(fromBody) : extractIdFromLocation(res.location);
        if (!externalId) throw new FikenApiError("Fiken /generalJournalEntries returnerte ingen id (verken body eller Location)", {
          status: res.status, path: "/generalJournalEntries", body: res.data, transient: false,
        });
        await recordSync({
          connectorRowId: ctx.connectorRowId, kind: "voucher", ref,
          externalId, payload: { voucherNumber: voucher.voucherNumber, lines: payload.lines.length },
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
        externalRef: externalRefs[0] ?? `fiken:${report.period}`,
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
    if (!hasCredentials(cfg)) {
      logger.info(TAG, "pushCustomers stub", { count: customers.length });
      return { ok: true, externalRef: `fiken-stub-customers:${customers.length}`, voucherCount: customers.length, raw: { stub: true } };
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
      externalRef: `fiken:customers:${synced}`,
      voucherCount: synced,
      errorMessage: failed > 0 ? `${failed} kunde(r) feilet` : undefined,
    };
  },

  async fetchChartOfAccounts(ctx): Promise<RemoteAccount[]> {
    const cfg = readConfig(ctx as PushContext);
    if (!hasCredentials(cfg)) return [];
    try {
      const res = await fikenFetch<Array<{ code: string | number; name: string; type?: string }>>(
        toAuth(cfg),
        { method: "GET", path: "/accounts", query: { pageSize: 1000 } },
      );
      const rows = Array.isArray(res.data) ? res.data : [];
      return rows.map((a) => ({
        code: String(a.code),
        name: a.name,
        kind: a.type,
      }));
    } catch (err) {
      logger.error(TAG, "fetchChartOfAccounts feilet", { error: (err as Error).message });
      return [];
    }
  },

  async testConnection(ctx): Promise<TestResult> {
    const cfg = readConfig(ctx);
    if (!hasCredentials(cfg)) {
      return { ok: false, message: "Mangler apiToken og/eller companySlug. Sett begge for å aktivere konnektoren." };
    }
    try {
      // /user er bruker-scopet (ikke selskap), så vi går utenom /companies/{slug}.
      const res = await fikenFetch<{ name?: string; email?: string }>(
        toAuth(cfg),
        { method: "GET", path: "/user", absolutePath: true, maxAttempts: 1 },
      ).catch(() => null);
      // Verifiser også at selskapet finnes / token har tilgang til det.
      const company = await fikenFetch<{ name?: string; organizationNumber?: string }>(
        toAuth(cfg),
        { method: "GET", path: "", maxAttempts: 1 },
      );
      return {
        ok: true,
        message: `Fiken OK${company.data?.name ? ` (${company.data.name})` : ""}${res?.data?.email ? ` — bruker ${res.data.email}` : ""}.`,
        details: { apiBase: cfg.apiBase, companySlug: cfg.companySlug, orgNumber: company.data?.organizationNumber ?? null },
      };
    } catch (err) {
      const e = describeError(err);
      return { ok: false, message: `Fiken auth feilet: ${e.message}`, details: { status: e.status } };
    }
  },

  // ---------------------------------------------------------------
  // attachVoucherFile — multipart-PDF til /journalEntries/{id}/attachments.
  // ---------------------------------------------------------------
  async attachVoucherFile(input: AttachVoucherInput, ctx: PushContext): Promise<PushResult> {
    const cfg = readConfig(ctx);
    const startedAt = new Date();
    if (!hasCredentials(cfg)) {
      logger.info(TAG, "attachVoucherFile stub", { externalVoucherRef: input.externalVoucherRef, bytes: input.pdf.byteLength });
      return { ok: true, externalRef: `fiken-stub-att:${input.externalVoucherRef}`, voucherCount: 1, raw: { stub: true } };
    }
    const ref = input.externalVoucherRef;
    const existing = await findExistingSync(ctx.connectorRowId, "attachment", ref);
    if (existing) return { ok: true, externalRef: existing, voucherCount: 1, raw: { skipped: true } };
    const auth = toAuth(cfg);
    if (await journalEntryHasAttachment(auth, input.externalVoucherRef)) {
      await recordSync({
        connectorRowId: ctx.connectorRowId, kind: "attachment", ref,
        externalId: input.externalVoucherRef,
        payload: { recovered: true, filename: input.filename, bytes: input.pdf.byteLength },
      });
      return { ok: true, externalRef: input.externalVoucherRef, voucherCount: 1, raw: { recovered: true } };
    }

    try {
      await fikenFetch(auth, {
        method: "POST",
        path: `/journalEntries/${encodeURIComponent(input.externalVoucherRef)}/attachments`,
        multipart: {
          fieldName: "file",
          filename: input.filename,
          contentType: input.contentType,
          body: input.pdf,
          extraFields: {
            filename: input.filename,
            description: `${input.kind}${input.invoiceId ? ` ${input.invoiceId}` : ""}`,
            attachToPayment: "false",
          },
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
  // fetchPayments — pull av kunde-innbetalinger via faktura-payments.
  // Fiken har ikke en samlet "inbound payments"-endpoint i public API,
  // så vi lister fakturaer endret siden `since` og emiterer en RemotePayment
  // pr. registrert betaling. Idempotens pr. (invoice, payment).
  // ---------------------------------------------------------------
  async fetchPayments(input: FetchPaymentsInput, ctx: PushContext): Promise<FetchPaymentsResult> {
    const cfg = readConfig(ctx);
    const until = input.until ?? new Date().toISOString().slice(0, 10);
    const startedAt = new Date();
    if (!hasCredentials(cfg)) {
      logger.info(TAG, "fetchPayments stub", { since: input.since, until });
      return { ok: true, payments: [], nextSince: until, raw: { stub: true } };
    }
    const auth = toAuth(cfg);
    try {
      // Fiken `lastModified` aksepterer YYYY-MM-DD; vi sender vår `since` rett inn.
      const res = await fikenFetch<Array<FikenInvoice>>(auth, {
        method: "GET",
        path: "/invoices",
        query: { lastModified: input.since, pageSize: 500 },
      });
      const invoices = Array.isArray(res.data) ? res.data : [];
      const payments: RemotePayment[] = [];
      for (const inv of invoices) {
        const invoicePayments = Array.isArray(inv.payments) ? inv.payments : [];
        for (const p of invoicePayments) {
          if (!p || typeof p.amount !== "number" || p.amount <= 0) continue;
          if (typeof p.date === "string" && p.date > until) continue;
          payments.push({
            externalId: String(p.paymentId ?? p.transactionId ?? `${inv.invoiceId}-${p.date}-${p.amount}`),
            valueDate: p.date,
            // Fiken `amount` på payments er i øre allerede.
            amountOre: p.amount,
            currency: inv.currency ?? "NOK",
            kid: inv.kid ?? null,
            payerName: inv.customer?.name ?? null,
            externalInvoiceRef: inv.invoiceNumber ? String(inv.invoiceNumber) : (inv.invoiceId ? String(inv.invoiceId) : null),
            reference: p.description ?? null,
            raw: { invoiceId: inv.invoiceId, payment: p },
          });
        }
      }
      await recordSync({
        connectorRowId: ctx.connectorRowId, kind: "payments_pull",
        ref: `${input.since}_${until}`,
        externalId: String(payments.length),
        payload: { since: input.since, until, count: payments.length, invoices: invoices.length },
      });
      await logAutomation({
        ctx, operation: "fetch_payments", status: "completed", startedAt,
        details: { since: input.since, until, count: payments.length, invoices: invoices.length },
      });
      return { ok: true, payments, nextSince: until, raw: { count: payments.length, invoices: invoices.length } };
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
    if (!hasCredentials(cfg)) {
      return { ok: true, customers: [], raw: { stub: true } };
    }
    try {
      const res = await fikenFetch<Array<FikenContact>>(toAuth(cfg), {
        method: "GET",
        path: "/contacts",
        query: { lastModified: since, customer: true, pageSize: 500 },
      });
      const rows = Array.isArray(res.data) ? res.data : [];
      const customers: RemoteCustomer[] = rows.map((c) => ({
        externalId: String(c.contactId),
        name: c.name,
        email: c.email ?? null,
        phone: c.phoneNumber ?? null,
        orgNumber: c.organizationNumber ?? null,
        remoteUpdatedAt: c.lastModifiedDate ?? c.lastModified ?? null,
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
  // syncCustomer — POST/PUT /contacts.
  // ---------------------------------------------------------------
  async syncCustomer(input: SyncCustomerInput, ctx: PushContext): Promise<SyncCustomerResult> {
    const cfg = readConfig(ctx);
    const action: SyncCustomerResult["action"] = input.externalId ? "updated" : "created";
    const startedAt = new Date();
    if (!hasCredentials(cfg)) {
      const externalId = input.externalId ?? `fiken-stub-cust:${input.customer.id}`;
      return { ok: true, externalId, action, raw: { stub: true } };
    }
    const localRef = input.customer.id;
    const auth = toAuth(cfg);
    if (!input.externalId) {
      const existing = await findExistingSync(ctx.connectorRowId, "customer", localRef);
      if (existing) {
        return { ok: true, externalId: existing, action: "no_change", raw: { skipped: true } };
      }
      const remote = await findExistingContactInFiken(auth, {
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
      phoneNumber: input.customer.phone ?? undefined,
      organizationNumber: input.customer.orgNumber ?? undefined,
      customer: true,
    };
    try {
      const path = input.externalId
        ? `/contacts/${encodeURIComponent(input.externalId)}`
        : "/contacts";
      const res = await fikenFetch<{ contactId?: number }>(auth, {
        method: input.externalId ? "PUT" : "POST", path, json: body,
      });
      const externalId = input.externalId
        ?? (res.data?.contactId ? String(res.data.contactId) : extractIdFromLocation(res.location));
      if (!externalId) throw new FikenApiError("Fiken /contacts returnerte ingen id", {
        status: res.status, path, body: res.data, transient: false,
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
  // closePeriod — finn månedlig accountingPeriod og sett lockedDate.
  // Fiken kjører normalt med ett accountingPeriod pr. regnskapsår; vi
  // forsøker først å matche en periode hvor `period` faller innenfor
  // start/end, og setter `lockedDate` til siste dag i `period`. Fungerer
  // ikke endepunktet (404/501), returnerer vi `pending_review` slik at
  // admin kan låse manuelt.
  // ---------------------------------------------------------------
  async closePeriod(input: ClosePeriodInput, ctx: PushContext): Promise<ClosePeriodResult> {
    const cfg = readConfig(ctx);
    const startedAt = new Date();
    if (!hasCredentials(cfg)) {
      return {
        ok: true, status: "pending_review",
        externalRef: `fiken-stub-close:${input.period}`,
        message: "Stub-modus — periode markert som forespurt lukking. Sett apiToken+companySlug for ekte lukking.",
        raw: { stub: true },
      };
    }
    const existing = await findExistingSync(ctx.connectorRowId, "period_close", input.period);
    if (existing) {
      return { ok: true, status: "already_closed", externalRef: existing, message: "Periode allerede lukket via tidligere kall." };
    }
    const [yearStr, monthStr] = input.period.split("-");
    const year = Number(yearStr);
    const month = Number(monthStr);
    const lastDay = new Date(year, month, 0).getDate();
    const lockedDate = `${yearStr}-${monthStr.padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
    try {
      const list = await fikenFetch<Array<{ accountingPeriodId?: number; periodId?: number; startDate: string; endDate: string }>>(
        toAuth(cfg),
        { method: "GET", path: "/accountingPeriods", query: { pageSize: 50 } },
      );
      const rows = Array.isArray(list.data) ? list.data : [];
      const period = rows.find((p) => p.startDate <= `${yearStr}-${monthStr.padStart(2, "0")}-01` && p.endDate >= lockedDate);
      if (!period) {
        await logAutomation({
          ctx, operation: "close_period", status: "failed", startedAt,
          errorMessage: `Fant ingen accountingPeriod som dekker ${input.period}`,
          details: { period: input.period },
        });
        return { ok: false, status: "failed", message: `Fant ingen accountingPeriod i Fiken som dekker ${input.period}.` };
      }
      const periodId = period.accountingPeriodId ?? period.periodId;
      if (!periodId) {
        return { ok: false, status: "failed", message: "Fiken accountingPeriod mangler id i responsen." };
      }
      await fikenFetch(toAuth(cfg), {
        method: "PUT",
        path: `/accountingPeriods/${periodId}`,
        json: { lockedDate, lockNote: input.note ?? "Lukket fra MatrixCore" },
      });
      const externalRef = `accountingPeriod:${periodId}`;
      await recordSync({
        connectorRowId: ctx.connectorRowId, kind: "period_close", ref: input.period,
        externalId: externalRef, payload: { lockedDate, note: input.note ?? null },
      });
      await logAutomation({
        ctx, operation: "close_period", status: "completed", startedAt,
        details: { period: input.period, lockedDate, externalId: externalRef },
      });
      return { ok: true, status: "closed", externalRef, message: `Periode ${input.period} låst i Fiken.`, raw: { lockedDate } };
    } catch (err) {
      const e = describeError(err);
      logger.error(TAG, "closePeriod feilet", { period: input.period, status: e.status, message: e.message });
      // Fiken-instans uten støtte for accountingPeriod-PUT (404/501) → pending_review.
      if (e.status === 404 || e.status === 501 || e.status === 405) {
        await logAutomation({
          ctx, operation: "close_period", status: "failed", startedAt,
          errorMessage: e.message,
          details: { period: input.period, status: e.status, fallback: "pending_review" },
        });
        return {
          ok: true, status: "pending_review",
          externalRef: null,
          message: `Fiken-instansen støtter ikke programmatisk lukking av månedlig periode (HTTP ${e.status}). Lås manuelt i Fiken.`,
          raw: { status: e.status, body: e.body },
        };
      }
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
// Hjelpe-typer for Fiken-respons
// =====================================================================

interface FikenInvoicePayment {
  paymentId?: number;
  transactionId?: number;
  amount: number;          // øre
  date: string;            // YYYY-MM-DD
  description?: string | null;
}

interface FikenInvoice {
  invoiceId: number;
  invoiceNumber?: string | number;
  currency?: string;
  kid?: string | null;
  customer?: { name?: string } | null;
  payments?: FikenInvoicePayment[];
}

interface FikenContact {
  contactId: number;
  name: string;
  email?: string | null;
  phoneNumber?: string | null;
  organizationNumber?: string | null;
  lastModified?: string | null;
  lastModifiedDate?: string | null;
}

// =====================================================================
// Lese-helper for status-UI: siste vellykkede synk pr. kind.
// Speiler `loadTripletexSyncSummary` slik at admin-status-UI kan
// generaliseres over begge konnektorer.
// =====================================================================

export interface FikenSyncSummary {
  kind: string;
  lastSyncedAt: string | null;
  externalId: string | null;
  status: string | null;
  ref: string | null;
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

export async function loadFikenSyncSummary(connectorRowId: string): Promise<FikenSyncSummary[]> {
  const kinds = Object.keys(KIND_TO_OPERATION);
  const sevenDaysAgo = new Date(Date.now() - 7 * 86_400_000);
  const out: FikenSyncSummary[] = [];
  for (const kind of kinds) {
    const [row] = await db.select().from(accountingSyncLog)
      .where(and(eq(accountingSyncLog.connectorRowId, connectorRowId), eq(accountingSyncLog.kind, kind)))
      .orderBy(desc(accountingSyncLog.syncedAt))
      .limit(1);
    const opKind = `fiken_${KIND_TO_OPERATION[kind]}`;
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
