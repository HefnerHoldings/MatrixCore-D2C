// CSV-fallback-konnektor — fungerer for alle regnskapssystemer som
// kan importere generisk CSV. Returnerer alltid `ok: true` siden
// "pushet" består i å lagre CSV-en i object storage; admin laster
// den ned og importerer manuelt. Dette er default-konnektoren før
// admin har konfigurert noe annet.

import type { AccountingConnectorImpl, PushContext, PushResult, TestResult, RemoteAccount, CustomerExport } from "./types";
import type { PeriodCloseReport, CustomerLedgerExport } from "../report-service";
import { storeExportArtifact } from "../export-storage";
import crypto from "crypto";

function sha256(s: string): string {
  return crypto.createHash("sha256").update(s).digest("hex");
}

function csvEscape(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = String(v);
  if (s.includes(";") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function journalToCsv(report: PeriodCloseReport): string {
  const lines = [
    "voucher_number;date;account;debit;credit;description;dimension_front;invoice_id",
  ];
  for (const v of report.vouchers) {
    for (const l of v.lines) {
      lines.push([
        csvEscape(v.voucherNumber),
        csvEscape(v.date),
        csvEscape(l.account),
        (l.debit / 100).toFixed(2),
        (l.credit / 100).toFixed(2),
        csvEscape(l.description ?? ""),
        csvEscape(l.dimensionFront ?? ""),
        csvEscape(l.invoiceId ?? ""),
      ].join(";"));
    }
  }
  return lines.join("\n");
}

export const csvFallbackConnector: AccountingConnectorImpl = {
  id: "csv",
  displayName: "Generisk CSV (manuell import)",
  description:
    "Eksporterer perioden som standard CSV. Fungerer i alle regnskaps-" +
    "systemer som har en CSV-import-funksjon. Bruk denne hvis ditt " +
    "system ikke har en direkte kobling enda.",
  supportsTest: false,
  requiredConfigFields: [
    {
      key: "delimiter",
      label: "Skilletegn",
      type: "select",
      required: false,
      helpText: "Valgfritt — de fleste norske systemer foretrekker semikolon.",
      options: [
        { value: ";", label: "; (semikolon)" },
        { value: ",", label: ", (komma)" },
      ],
    },
  ],

  async pushJournal(report, ctx): Promise<PushResult> {
    const csv = journalToCsv(report);
    const stored = await storeExportArtifact({
      kind: "connector-push",
      ext: "csv",
      contentType: "text/csv; charset=utf-8",
      content: csv,
    });
    return {
      ok: true,
      externalRef: `csv:${stored.path}`,
      voucherCount: report.vouchers.length,
      raw: { storagePath: stored.path, payloadHash: sha256(csv) },
    };
  },

  async pushCustomers(customers, _ctx): Promise<PushResult> {
    const lines = ["id;name;email;phone"];
    for (const c of customers) {
      lines.push([csvEscape(c.id), csvEscape(c.name), csvEscape(c.email), csvEscape(c.phone)].join(";"));
    }
    const csv = lines.join("\n");
    const stored = await storeExportArtifact({
      kind: "connector-push",
      ext: "csv",
      contentType: "text/csv; charset=utf-8",
      content: csv,
    });
    return { ok: true, externalRef: `csv:${stored.path}`, voucherCount: customers.length };
  },

  async pushCustomerLedger(ledger, _ctx): Promise<PushResult> {
    const lines = ["date;type;reference;debit;credit;balance"];
    for (const m of ledger.movements) {
      lines.push([
        csvEscape(m.date),
        csvEscape(m.type),
        csvEscape(m.reference ?? ""),
        (m.debit / 100).toFixed(2),
        (m.credit / 100).toFixed(2),
        (m.runningBalance / 100).toFixed(2),
      ].join(";"));
    }
    const csv = lines.join("\n");
    const stored = await storeExportArtifact({
      kind: "connector-push",
      ext: "csv",
      contentType: "text/csv; charset=utf-8",
      content: csv,
    });
    return { ok: true, externalRef: `csv:${stored.path}`, voucherCount: ledger.movements.length };
  },

  async fetchChartOfAccounts(_ctx): Promise<RemoteAccount[]> {
    // Generisk CSV-konnektor har ikke en remote — returnerer tom liste.
    return [];
  },

  async testConnection(_ctx): Promise<TestResult> {
    return { ok: true, message: "CSV-eksport krever ingen tilkobling. Klar til bruk." };
  },
};
