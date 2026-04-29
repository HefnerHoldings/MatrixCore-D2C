// SIE 4-konnektor — bygger på `aggregateToSie` fra exports.ts som gir
// en gyldig SIE 4-fil. SIE er svensk standard som de fleste norske
// regnskaps-systemer (Visma, PowerOffice, Fiken) har en import-veiviser
// for. Denne konnektoren produserer filen — admin laster ned og
// importerer i sitt system.

import type { AccountingConnectorImpl, PushContext, PushResult, TestResult, RemoteAccount } from "./types";
import { aggregateToSie } from "../exports";
import { storeExportArtifact } from "../export-storage";

export const sie4Connector: AccountingConnectorImpl = {
  id: "sie4",
  displayName: "SIE 4 (universell import-fil)",
  description:
    "Eksporterer perioden som SIE 4-fil. Visma, PowerOffice og Fiken " +
    "har alle en SIE-import-veiviser. Bruk denne hvis du vil samle " +
    "perioden som én fil i stedet for å bruke direkte API-kobling.",
  supportsTest: false,
  requiredConfigFields: [],

  async pushJournal(report, _ctx): Promise<PushResult> {
    const sie = await aggregateToSie(
      "n/a",
      report.year,
      report.month ?? 1,
      report.aggregates,
    );
    const stored = await storeExportArtifact({
      kind: "connector-push",
      ext: "sie",
      contentType: "application/x-sie",
      content: sie,
    });
    return {
      ok: true,
      externalRef: `sie4:${stored.path}`,
      voucherCount: report.vouchers.length,
      raw: { storagePath: stored.path },
    };
  },

  async pushCustomers(customers, _ctx): Promise<PushResult> {
    // SIE 4 har egne #KUND-rader; vi inkluderer dem ikke automatisk her.
    return { ok: true, externalRef: `sie4:n/a`, voucherCount: customers.length, raw: { skipped: true } };
  },

  async fetchChartOfAccounts(_ctx): Promise<RemoteAccount[]> {
    return [];
  },

  async testConnection(_ctx): Promise<TestResult> {
    return { ok: true, message: "SIE 4-eksport krever ingen tilkobling. Klar til bruk." };
  },
};
