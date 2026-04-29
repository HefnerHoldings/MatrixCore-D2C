// Tripletex-konnektor — stub. Bygger riktig payload-shape og logger
// ville-ha-blitt-sendt-payload, men gjør ingen faktisk HTTP-kall enda.
// Når en kunde aktiverer Tripletex og legger inn `consumerToken` +
// `employeeToken` aktiverer vi den ekte API-klienten.
//
// Tripletex bruker session-token-modellen:
//   1) POST /token/session/:create med consumer- og employee-token gir
//      en kort-levd session-token.
//   2) Alle øvrige kall bruker Basic Auth: `0:<sessionToken>`.
//
// API-dok: https://tripletex.no/v2-docs/

import type { AccountingConnectorImpl, PushContext, PushResult, TestResult, RemoteAccount } from "./types";
import { logger } from "../../../logger";

const TAG = "TripletexConnector";

interface TripletexConfig {
  consumerToken?: string;
  employeeToken?: string;
  companyId?: string;
  apiBase?: string;
  voucherTypeId?: number;
  testMode?: boolean;
}

function readConfig(ctx: PushContext): TripletexConfig {
  return {
    consumerToken: typeof ctx.config.consumerToken === "string" ? ctx.config.consumerToken : undefined,
    employeeToken: typeof ctx.config.employeeToken === "string" ? ctx.config.employeeToken : undefined,
    companyId: typeof ctx.config.companyId === "string" ? ctx.config.companyId : undefined,
    apiBase: typeof ctx.config.apiBase === "string" ? ctx.config.apiBase : "https://tripletex.no/v2",
    voucherTypeId: typeof ctx.config.voucherTypeId === "number" ? ctx.config.voucherTypeId : 1,
    testMode: ctx.config.testMode === true,
  };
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
    "kunde aktiverer den.",
  supportsTest: true,
  requiredConfigFields: [
    { key: "consumerToken", label: "Consumer token", type: "password", required: true, helpText: "Hentes av Tripletex-administrator under API-tilganger." },
    { key: "employeeToken", label: "Employee token", type: "password", required: true, helpText: "Personlig nøkkel for brukeren som skal eie posteringene." },
    { key: "companyId",     label: "Company ID",     type: "text",     required: false, helpText: "Valgfritt — settes hvis dere bruker konsern-modell." },
    { key: "voucherTypeId", label: "Bilags-type",    type: "text",     required: false, helpText: "Tripletex `voucherType.id`. Default er 1 (Manuelt bilag)." },
    { key: "testMode",      label: "Testmiljø",      type: "boolean",  required: false, helpText: "Bruk Tripletex sandbox (api.tripletex.io)." },
  ],

  async pushJournal(report, ctx): Promise<PushResult> {
    const cfg = readConfig(ctx);
    const payload = buildVoucherPayload(report);
    if (!cfg.consumerToken || !cfg.employeeToken) {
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
    // Fremtidig: faktisk HTTP-kall.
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
    logger.info(TAG, "pushCustomers stub", { count: customers.length, hasTokens: Boolean(readConfig(ctx).consumerToken) });
    return { ok: true, externalRef: `tripletex-stub-customers:${customers.length}`, voucherCount: customers.length, raw: { stub: true } };
  },

  async fetchChartOfAccounts(_ctx): Promise<RemoteAccount[]> {
    // Stub — returnerer tom; aktiv versjon ville kalt /ledger/account
    return [];
  },

  async testConnection(ctx): Promise<TestResult> {
    const cfg = readConfig(ctx);
    if (!cfg.consumerToken || !cfg.employeeToken) {
      return { ok: false, message: "Mangler consumer-token og/eller employee-token. Stub er aktiv." };
    }
    return {
      ok: true,
      message: "Konfig OK. (Stub-modus — faktisk session-token-kall aktiveres når tester er på plass.)",
      details: { apiBase: cfg.apiBase, testMode: cfg.testMode === true },
    };
  },
};
