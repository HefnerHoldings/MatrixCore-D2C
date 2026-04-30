// Tripletex-konnektor — referanse-implementasjon for hele connector-
// interfacet (Task #455). Bygger riktig payload-shape for alle Tripletex-
// endepunktene og logger ville-ha-blitt-sendt-payload, men gjør ingen
// faktisk HTTP-kall enda. Når en kunde aktiverer Tripletex og legger inn
// `consumerToken` + `employeeToken` aktiverer vi den ekte API-klienten.
//
// Tripletex bruker session-token-modellen:
//   1) POST /token/session/:create med consumer- og employee-token gir
//      en kort-levd session-token.
//   2) Alle øvrige kall bruker Basic Auth: `0:<sessionToken>`.
//
// API-endepunkter brukt her:
//   POST   /v2/ledger/voucher                              — opprett bilag (pushJournal)
//   POST   /v2/ledger/voucher/{id}/attachment              — last opp PDF (attachVoucherFile)
//   GET    /v2/bank/statement/transaction?date_from=…      — pull betalinger (fetchPayments)
//   POST   /v2/customer / PUT /v2/customer/{id}            — synk kunde (syncCustomer)
//   GET    /v2/customer?changedSince=…                     — hent kunde-endringer (fetchCustomers)
//   PUT    /v2/ledger/accountingPeriod/{id}                — lukk periode (closePeriod)
//   GET    /v2/ledger/account                              — kontoplan (fetchChartOfAccounts)
//
// API-dok: https://tripletex.no/v2-docs/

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
} from "./types";
import { logger } from "../../../logger";

const TAG = "TripletexConnector";

interface TripletexConfig {
  consumerToken?: string;
  employeeToken?: string;
  companyId?: string;
  apiBase?: string;
  voucherTypeId?: number;
  testMode?: boolean;
  // Kontoplan-mapping i fri JSON-form (matcher sales-konto, bank-konto,
  // mva-koder etc.). Kun lest av admin/operatøren — vi tolker den ikke
  // strengt, men sender den gjennom til payloads.
  chartOfAccountsMapping?: string;
  // Standard kunde-konto i Tripletex (typisk 1500). Hentes fra
  // chartOfAccountsMapping hvis satt der.
  defaultCustomerAccount?: string;
}

function readConfig(ctx: PushContext): TripletexConfig {
  return {
    consumerToken: typeof ctx.config.consumerToken === "string" ? ctx.config.consumerToken : undefined,
    employeeToken: typeof ctx.config.employeeToken === "string" ? ctx.config.employeeToken : undefined,
    companyId: typeof ctx.config.companyId === "string" ? ctx.config.companyId : undefined,
    apiBase: typeof ctx.config.apiBase === "string" ? ctx.config.apiBase : "https://tripletex.no/v2",
    voucherTypeId: typeof ctx.config.voucherTypeId === "number" ? ctx.config.voucherTypeId : 1,
    testMode: ctx.config.testMode === true,
    chartOfAccountsMapping: typeof ctx.config.chartOfAccountsMapping === "string"
      ? ctx.config.chartOfAccountsMapping
      : undefined,
    defaultCustomerAccount: typeof ctx.config.defaultCustomerAccount === "string"
      ? ctx.config.defaultCustomerAccount
      : "1500",
  };
}

function hasTokens(cfg: TripletexConfig): boolean {
  return Boolean(cfg.consumerToken && cfg.employeeToken);
}

function buildVoucherPayload(report: { period: string; vouchers: Array<{ voucherNumber: string; date: string; description: string; lines: Array<{ account: string; debit: number; credit: number; description?: string | null }> }>; }) {
  return report.vouchers.map((v) => ({
    date: v.date,
    description: `MatrixCore ${report.period} ${v.description}`,
    voucherType: { id: 1 },
    postings: v.lines.map((l) => ({
      account: { number: l.account },
      amount: l.debit > 0 ? l.debit / 100 : -(l.credit / 100),
      description: l.description ?? "",
    })),
  }));
}

export const tripletexConnector: AccountingConnectorImpl = {
  id: "tripletex",
  displayName: "Tripletex",
  description:
    "Direkte kobling til Tripletex. Krever consumer- og employee-token " +
    "fra Tripletex-administrasjonen. Stubben kjører i loggings-modus til " +
    "kunde aktiverer den. Støtter PDF-vedlegg, betalings-pull, toveis " +
    "kunde-synk og periode-lukking (Task #455).",
  supportsTest: true,
  requiredConfigFields: [
    { key: "consumerToken", label: "Consumer token", type: "password", required: true, helpText: "Hentes av Tripletex-administrator under API-tilganger." },
    { key: "employeeToken", label: "Employee token", type: "password", required: true, helpText: "Personlig nøkkel for brukeren som skal eie posteringene." },
    { key: "companyId",     label: "Company ID",     type: "text",     required: false, helpText: "Valgfritt — settes hvis dere bruker konsern-modell." },
    { key: "voucherTypeId", label: "Bilags-type",    type: "text",     required: false, helpText: "Tripletex `voucherType.id`. Default er 1 (Manuelt bilag)." },
    { key: "defaultCustomerAccount", label: "Standard kunde-konto", type: "text", required: false, helpText: "Default kundefordrings-konto i Tripletex (typisk 1500)." },
    { key: "chartOfAccountsMapping", label: "Kontoplan-mapping (JSON)", type: "json", required: false, helpText: "Per-front mapping av lokale konto-koder til Tripletex-konti. Eksempel: { \"3000\": \"3000\", \"2700\": \"2700\" }." },
    { key: "testMode",      label: "Testmiljø",      type: "boolean",  required: false, helpText: "Bruk Tripletex sandbox (api.tripletex.io)." },
  ],

  async pushJournal(report, ctx): Promise<PushResult> {
    const cfg = readConfig(ctx);
    const payload = buildVoucherPayload(report);
    if (!hasTokens(cfg)) {
      logger.info(TAG, "Stub-modus (mangler tokens). Loggfører payload uten å sende.", {
        period: report.period,
        vouchers: payload.length,
      });
      return {
        ok: true,
        externalRef: `tripletex-stub:${report.period}`,
        voucherCount: payload.length,
        raw: { stub: true, payloadPreview: payload.slice(0, 3) },
      };
    }
    // Fremtidig: faktisk HTTP-kall til POST /v2/ledger/voucher.
    logger.info(TAG, "Stub-modus med tokens (klar til aktivering). Kjører ikke faktisk push.", {
      period: report.period,
      vouchers: payload.length,
    });
    return {
      ok: true,
      externalRef: `tripletex-stub:${report.period}`,
      voucherCount: payload.length,
      raw: { stub: true, vouchers: payload.length },
    };
  },

  async pushCustomers(customers, ctx): Promise<PushResult> {
    logger.info(TAG, "pushCustomers stub", { count: customers.length, hasTokens: hasTokens(readConfig(ctx)) });
    return { ok: true, externalRef: `tripletex-stub-customers:${customers.length}`, voucherCount: customers.length, raw: { stub: true } };
  },

  async fetchChartOfAccounts(_ctx): Promise<RemoteAccount[]> {
    // Stub — returnerer tom; aktiv versjon ville kalt /v2/ledger/account
    return [];
  },

  async testConnection(ctx): Promise<TestResult> {
    const cfg = readConfig(ctx);
    if (!hasTokens(cfg)) {
      return { ok: false, message: "Mangler consumer-token og/eller employee-token. Stub er aktiv." };
    }
    return {
      ok: true,
      message: "Konfig OK. (Stub-modus — faktisk session-token-kall aktiveres når tester er på plass.)",
      details: { apiBase: cfg.apiBase, testMode: cfg.testMode === true },
    };
  },

  // -------------------------------------------------------------
  // Toveis-sync (Task #455). Alle metoder under er stub-modus —
  // payload-shape er bygget i forhold til Tripletex API-en, men
  // ingen faktiske HTTP-kall gjøres før kunde har aktivert.
  // -------------------------------------------------------------

  async attachVoucherFile(input: AttachVoucherInput, ctx: PushContext): Promise<PushResult> {
    const cfg = readConfig(ctx);
    // Tripletex forventer multipart/form-data POST til
    // /v2/ledger/voucher/{externalVoucherRef}/attachment med `file` som
    // PDF-binær og valgfritt `description`. Returnerer attachment-ID.
    const payloadShape = {
      endpoint: `POST ${cfg.apiBase}/ledger/voucher/${input.externalVoucherRef}/attachment`,
      filename: input.filename,
      contentType: input.contentType,
      kind: input.kind,
      bytes: input.pdf.byteLength,
      invoiceId: input.invoiceId ?? null,
    };
    if (!hasTokens(cfg)) {
      logger.info(TAG, "attachVoucherFile stub (mangler tokens)", payloadShape);
      return {
        ok: true,
        externalRef: `tripletex-stub-att:${input.externalVoucherRef}`,
        voucherCount: 1,
        raw: { stub: true, ...payloadShape },
      };
    }
    logger.info(TAG, "attachVoucherFile stub (har tokens, klar til aktivering)", payloadShape);
    return {
      ok: true,
      externalRef: `tripletex-stub-att:${input.externalVoucherRef}`,
      voucherCount: 1,
      raw: { stub: true, ...payloadShape },
    };
  },

  async fetchPayments(input: FetchPaymentsInput, ctx: PushContext): Promise<FetchPaymentsResult> {
    const cfg = readConfig(ctx);
    const until = input.until ?? new Date().toISOString().slice(0, 10);
    const payloadShape = {
      endpoint: `GET ${cfg.apiBase}/bank/statement/transaction?date_from=${input.since}&date_to=${until}&postings_with_invoice=true`,
      since: input.since,
      until,
    };
    if (!hasTokens(cfg)) {
      logger.info(TAG, "fetchPayments stub (mangler tokens) — returnerer tom liste", payloadShape);
      return { ok: true, payments: [], nextSince: until, raw: { stub: true, ...payloadShape } };
    }
    logger.info(TAG, "fetchPayments stub (har tokens, klar til aktivering) — returnerer tom liste", payloadShape);
    // Aktiv impl ville mappet hver `BankStatementTransaction` med
    // `matched.posting.voucher.invoice.invoiceNumber` til vår KID via
    // `kidFromInvoiceNumber` og returnert som `RemotePayment[]`.
    return { ok: true, payments: [], nextSince: until, raw: { stub: true, ...payloadShape } };
  },

  async fetchCustomers(input: FetchCustomersInput, ctx: PushContext): Promise<FetchCustomersResult> {
    const cfg = readConfig(ctx);
    const since = input.since ?? new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);
    const payloadShape = {
      endpoint: `GET ${cfg.apiBase}/customer?changedSince=${since}&fields=id,name,email,phoneNumber,organizationNumber,lastModified`,
      since,
    };
    if (!hasTokens(cfg)) {
      logger.info(TAG, "fetchCustomers stub (mangler tokens) — returnerer tom liste", payloadShape);
      return { ok: true, customers: [], raw: { stub: true, ...payloadShape } };
    }
    logger.info(TAG, "fetchCustomers stub (har tokens, klar til aktivering) — returnerer tom liste", payloadShape);
    return { ok: true, customers: [], raw: { stub: true, ...payloadShape } };
  },

  async syncCustomer(input: SyncCustomerInput, ctx: PushContext): Promise<SyncCustomerResult> {
    const cfg = readConfig(ctx);
    const action: SyncCustomerResult["action"] = input.externalId ? "updated" : "created";
    // Tripletex Customer-payload (forenklet):
    //   { name, email, phoneNumber, organizationNumber, isCustomer: true,
    //     accountManager?, customerAccountNumber }
    const payloadShape = {
      endpoint: input.externalId
        ? `PUT ${cfg.apiBase}/customer/${input.externalId}`
        : `POST ${cfg.apiBase}/customer`,
      body: {
        name: input.customer.name,
        email: input.customer.email,
        phoneNumber: input.customer.phone,
        organizationNumber: input.customer.orgNumber ?? null,
        isCustomer: true,
        customerAccountNumber: cfg.defaultCustomerAccount,
      },
    };
    if (!hasTokens(cfg)) {
      logger.info(TAG, "syncCustomer stub (mangler tokens)", { customerId: input.customer.id, action });
      // Stub returnerer pseudo-eksternt ID slik at mapping-tabellen kan
      // lagre noe — det blir overskrevet ved faktisk aktivering.
      const externalId = input.externalId ?? `tripletex-stub-cust:${input.customer.id}`;
      return { ok: true, externalId, action, raw: { stub: true, ...payloadShape } };
    }
    logger.info(TAG, "syncCustomer stub (har tokens, klar til aktivering)", { customerId: input.customer.id, action });
    const externalId = input.externalId ?? `tripletex-stub-cust:${input.customer.id}`;
    return { ok: true, externalId, action, raw: { stub: true, ...payloadShape } };
  },

  async closePeriod(input: ClosePeriodInput, ctx: PushContext): Promise<ClosePeriodResult> {
    const cfg = readConfig(ctx);
    // Tripletex: PUT /v2/ledger/accountingPeriod/{id} med `lockedDate` satt
    // til siste dag i måneden. Returnerer 204 ved suksess.
    const [year, month] = input.period.split("-");
    const lockedDate = `${year}-${month}-${new Date(Number(year), Number(month), 0).getDate()}`;
    const payloadShape = {
      endpoint: `PUT ${cfg.apiBase}/ledger/accountingPeriod/lock?period=${input.period}`,
      body: { lockedDate, note: input.note ?? null },
    };
    if (!hasTokens(cfg)) {
      logger.info(TAG, "closePeriod stub (mangler tokens)", payloadShape);
      return {
        ok: true,
        status: "pending_review",
        externalRef: `tripletex-stub-close:${input.period}`,
        message: "Stub-modus — periode markert som forespurt lukking. Aktiver tokens for ekte lukking.",
        raw: { stub: true, ...payloadShape },
      };
    }
    logger.info(TAG, "closePeriod stub (har tokens, klar til aktivering)", payloadShape);
    return {
      ok: true,
      status: "pending_review",
      externalRef: `tripletex-stub-close:${input.period}`,
      message: "Stub — faktisk lukke-kall aktiveres når API-klienten er på plass.",
      raw: { stub: true, ...payloadShape },
    };
  },
};
