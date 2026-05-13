// Stub-konnektorer for systemer hvor vi har bestemt format/API men ikke
// kjørt full integrasjons-test enda. Tre poenger:
//   1) Admin ser systemet som valg i UI-en med en tydelig "stub"-merking.
//   2) Konfig-feltene er riktige slik at admin kan legge inn tokens før
//      den ekte koblingen aktiveres.
//   3) Push returnerer `ok: true` og logger payload-shape — så vi får
//      data-modellen testet i drift før vi flipper bryteren.
//
// Task #455: utvidet med stubs for `attachVoucherFile`, `fetchPayments`,
// `fetchCustomers`, `syncCustomer`, `closePeriod` slik at vi har 1:1
// connector-bredde med Tripletex.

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

function makeStub(opts: {
  id: string;
  displayName: string;
  description: string;
  fields: AccountingConnectorImpl["requiredConfigFields"];
  /** Endepunkt-skisse i fri tekst — brukes kun for logg-utskrift slik at
   *  utvikler kan se hva ekte impl ville pushet. */
  endpoints?: {
    voucher?: string;
    attachment?: string;
    payments?: string;
    customer?: string;
    customerList?: string;
    closePeriod?: string;
  };
}): AccountingConnectorImpl {
  const TAG = `Connector:${opts.id}`;
  const ep = opts.endpoints ?? {};
  // Sett alltid en kontoplan-mapping-konfig så admin kan justere uten kode.
  const fieldsWithMapping = [
    ...opts.fields,
    {
      key: "chartOfAccountsMapping",
      label: "Kontoplan-mapping (JSON)",
      type: "json" as const,
      required: false,
      helpText: `Per-front mapping fra MatrixCore-konti (NS 4102) til ${opts.displayName}-konti. Eksempel: { "3000": "3000", "1500": "1500" }.`,
    },
  ];

  return {
    id: opts.id,
    displayName: `${opts.displayName} (stub)`,
    description: opts.description,
    supportsTest: true,
    isStub: true,
    requiredConfigFields: fieldsWithMapping,

    async pushJournal(report, ctx): Promise<PushResult> {
      logger.info(TAG, "pushJournal stub", {
        endpoint: ep.voucher,
        period: report.period,
        vouchers: report.vouchers.length,
        hasConfig: Object.keys(ctx.config ?? {}).length > 0,
      });
      return {
        ok: true,
        externalRef: `${opts.id}-stub:${report.period}`,
        voucherCount: report.vouchers.length,
        raw: { stub: true },
      };
    },

    async pushCustomers(customers, _ctx): Promise<PushResult> {
      logger.info(TAG, "pushCustomers stub", { endpoint: ep.customer, count: customers.length });
      return { ok: true, externalRef: `${opts.id}-stub-cust:${customers.length}`, voucherCount: customers.length, raw: { stub: true } };
    },

    async fetchChartOfAccounts(_ctx): Promise<RemoteAccount[]> {
      return [];
    },

    async testConnection(_ctx): Promise<TestResult> {
      return { ok: true, message: `Stub aktiv for ${opts.displayName}. Konfigen lagres, men ingen faktisk push.` };
    },

    // -------- Toveis-sync (stubs) --------

    async attachVoucherFile(input: AttachVoucherInput, _ctx: PushContext): Promise<PushResult> {
      logger.info(TAG, "attachVoucherFile stub", {
        endpoint: ep.attachment,
        externalVoucherRef: input.externalVoucherRef,
        filename: input.filename,
        kind: input.kind,
        bytes: input.pdf.byteLength,
      });
      return {
        ok: true,
        externalRef: `${opts.id}-stub-att:${input.externalVoucherRef}`,
        voucherCount: 1,
        raw: { stub: true },
      };
    },

    async fetchPayments(input: FetchPaymentsInput, _ctx: PushContext): Promise<FetchPaymentsResult> {
      const until = input.until ?? new Date().toISOString().slice(0, 10);
      logger.info(TAG, "fetchPayments stub — returnerer tom liste", {
        endpoint: ep.payments,
        since: input.since,
        until,
      });
      return { ok: true, payments: [], nextSince: until, raw: { stub: true } };
    },

    async fetchCustomers(input: FetchCustomersInput, _ctx: PushContext): Promise<FetchCustomersResult> {
      logger.info(TAG, "fetchCustomers stub — returnerer tom liste", {
        endpoint: ep.customerList,
        since: input.since ?? null,
      });
      return { ok: true, customers: [], raw: { stub: true } };
    },

    async syncCustomer(input: SyncCustomerInput, _ctx: PushContext): Promise<SyncCustomerResult> {
      const action: SyncCustomerResult["action"] = input.externalId ? "updated" : "created";
      logger.info(TAG, "syncCustomer stub", {
        endpoint: ep.customer,
        customerId: input.customer.id,
        action,
      });
      const externalId = input.externalId ?? `${opts.id}-stub-cust:${input.customer.id}`;
      return { ok: true, externalId, action, raw: { stub: true } };
    },

    async closePeriod(input: ClosePeriodInput, _ctx: PushContext): Promise<ClosePeriodResult> {
      logger.info(TAG, "closePeriod stub", {
        endpoint: ep.closePeriod,
        period: input.period,
      });
      return {
        ok: true,
        status: "pending_review",
        externalRef: `${opts.id}-stub-close:${input.period}`,
        message: `Stub — ${opts.displayName}-periode markert som forespurt lukking. Aktiver konnektor for ekte lukking.`,
        raw: { stub: true },
      };
    },
  };
}

export const fikenConnector = makeStub({
  id: "fiken",
  displayName: "Fiken",
  description: "Fiken-kobling. Bruker token fra Fiken API-tilganger. Stub-modus til faktisk OAuth-flyt er på plass.",
  fields: [
    { key: "apiToken",     label: "API-token",     type: "password", required: true },
    { key: "companySlug",  label: "Company slug",  type: "text",     required: true, helpText: "Fiken bruker en slug i URL-en (f.eks. firma-as)." },
  ],
  endpoints: {
    voucher: "POST /api/v2/companies/{slug}/journalEntries",
    attachment: "POST /api/v2/companies/{slug}/journalEntries/{id}/attachments",
    payments: "GET  /api/v2/companies/{slug}/inboundPayments?fromDate=…",
    customer: "POST /api/v2/companies/{slug}/contacts",
    customerList: "GET  /api/v2/companies/{slug}/contacts?lastModified=…",
    closePeriod: "POST /api/v2/companies/{slug}/accountingPeriods/{year-month}/lock",
  },
});

export const powerofficeConnector = makeStub({
  id: "poweroffice",
  displayName: "PowerOffice Go",
  description: "PowerOffice Go via Go API. Stub-modus til subscription-key er testet.",
  fields: [
    { key: "applicationKey",   label: "Application key",  type: "password", required: true },
    { key: "subscriptionKey",  label: "Subscription key", type: "password", required: true },
    { key: "clientKey",        label: "Client key",       type: "text",     required: true },
  ],
  endpoints: {
    voucher: "POST /api/v2/Voucher",
    attachment: "POST /api/v2/Voucher/{id}/Attachment",
    payments: "GET  /api/v2/IncomingPayment?fromDate=…",
    customer: "POST /api/v2/Customer / PUT /api/v2/Customer/{id}",
    customerList: "GET  /api/v2/Customer?lastChangeDateTime=…",
    closePeriod: "POST /api/v2/AccountingPeriod/Lock",
  },
});

export const vismaConnector = makeStub({
  id: "visma",
  displayName: "Visma eAccounting",
  description: "Visma eAccounting via OAuth. Stub-modus til OAuth-flyt er bygget.",
  fields: [
    { key: "clientId",     label: "Client ID",     type: "text",     required: true },
    { key: "clientSecret", label: "Client secret", type: "password", required: true },
    { key: "refreshToken", label: "Refresh token", type: "password", required: true },
  ],
  endpoints: {
    voucher: "POST /v2/journalentries",
    attachment: "POST /v2/journalentries/{id}/attachments",
    payments: "GET  /v2/customerinvoicepayments?$filter=PaymentDate ge …",
    customer: "POST /v2/customers / PUT /v2/customers/{id}",
    customerList: "GET  /v2/customers?$filter=ChangedUtc gt …",
    closePeriod: "POST /v2/financialyears/{id}/lock",
  },
});

export const contaConnector = makeStub({
  id: "conta",
  displayName: "Conta",
  description: "Conta-kobling. Stub til Conta-API-token er bekreftet.",
  fields: [
    { key: "apiToken", label: "API-token", type: "password", required: true },
  ],
  endpoints: {
    voucher: "POST /v1/voucher",
    attachment: "POST /v1/voucher/{id}/attachment",
    payments: "GET  /v1/payments?from=…",
    customer: "POST /v1/customer",
    customerList: "GET  /v1/customer?changed_since=…",
    closePeriod: "POST /v1/period/{period}/lock",
  },
});
