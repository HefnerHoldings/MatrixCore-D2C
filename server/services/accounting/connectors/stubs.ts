// Stub-konnektorer for systemer hvor vi har bestemt format/API men ikke
// kjørt full integrasjons-test enda. Tre poenger:
//   1) Admin ser systemet som valg i UI-en med en tydelig "stub"-merking.
//   2) Konfig-feltene er riktige slik at admin kan legge inn tokens før
//      den ekte koblingen aktiveres.
//   3) Push returnerer `ok: true` og logger payload-shape — så vi får
//      data-modellen testet i drift før vi flipper bryteren.

import type { AccountingConnectorImpl, PushContext, PushResult, TestResult, RemoteAccount } from "./types";
import { logger } from "../../../logger";

function makeStub(opts: {
  id: string;
  displayName: string;
  description: string;
  fields: AccountingConnectorImpl["requiredConfigFields"];
}): AccountingConnectorImpl {
  return {
    id: opts.id,
    displayName: `${opts.displayName} (stub)`,
    description: opts.description,
    supportsTest: true,
    requiredConfigFields: opts.fields,

    async pushJournal(report, ctx): Promise<PushResult> {
      logger.info(`Connector:${opts.id}`, "pushJournal stub", {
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
      return { ok: true, externalRef: `${opts.id}-stub-cust:${customers.length}`, voucherCount: customers.length, raw: { stub: true } };
    },

    async fetchChartOfAccounts(_ctx): Promise<RemoteAccount[]> {
      return [];
    },

    async testConnection(_ctx): Promise<TestResult> {
      return { ok: true, message: `Stub aktiv for ${opts.displayName}. Konfigen lagres, men ingen faktisk push.` };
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
});

export const contaConnector = makeStub({
  id: "conta",
  displayName: "Conta",
  description: "Conta-kobling. Stub til Conta-API-token er bekreftet.",
  fields: [
    { key: "apiToken", label: "API-token", type: "password", required: true },
  ],
});
