// Periode-eksport: CSV (intern), SIE 4 (svensk de-facto-standard som mange
// regnskaps-systemer aksepterer), SAF-T (Skattedirektoratets XML).
//
// Disse genereres ved periode-låsing og lagres immutabelt i object-storage.
// SAF-T-formatet er forenklet — full felt-dekning kommer i T7. Her dekker
// vi struktur og obligatoriske header-felt slik at en revisor kan validere
// at dataene flyter, og T7 kan utvide uten å bryte kontrakten.

import type { JournalAggregate } from "./periods";
import { db } from "../../db";
import { accountingEntries, accountingAccounts } from "@shared/schema";
import { eq, sql, and } from "drizzle-orm";

export function aggregateToCsv(rows: JournalAggregate[]): string {
  const out = ["account;dimension_front;debit;credit"];
  for (const r of rows) {
    out.push([r.account, r.dimensionFront ?? "", r.totalDebit, r.totalCredit].join(";"));
  }
  return out.join("\n");
}

export async function aggregateToSie(periodId: string, year: number, month: number, rows: JournalAggregate[]): Promise<string> {
  const accounts = await db.select().from(accountingAccounts);
  const accountByCode = new Map(accounts.map((a) => [a.code, a.name]));
  const out: string[] = [];
  out.push("#FLAGGA 0");
  out.push(`#PROGRAM "MatrixCore" "1.0"`);
  out.push(`#FORMAT PC8`);
  out.push(`#GEN ${new Date().toISOString().slice(0, 10)}`);
  out.push(`#SIETYP 4`);
  out.push(`#FNAMN "Periode ${year}-${String(month).padStart(2, "0")}"`);
  out.push(`#RAR 0 ${year}0101 ${year}1231`);
  for (const a of accounts) out.push(`#KONTO ${a.code} "${a.name}"`);
  // Voucher-aggregater per dimensjon ikke fullt SIE-kompatibelt; vi skriver
  // én "vouchersløyfe" pr konto med summert beløp som proof-of-concept.
  let vNum = 1;
  for (const r of rows) {
    const ds = `${year}${String(month).padStart(2, "0")}01`;
    out.push(`#VER A ${vNum} ${ds} "Aggregert ${r.account}"`);
    out.push("{");
    if (r.totalDebit > 0) out.push(`#TRANS ${r.account} {} ${(r.totalDebit / 100).toFixed(2)}`);
    if (r.totalCredit > 0) out.push(`#TRANS ${r.account} {} -${(r.totalCredit / 100).toFixed(2)}`);
    out.push("}");
    vNum++;
  }
  return out.join("\n");
}

export async function aggregateToSafT(year: number, month: number, rows: JournalAggregate[]): Promise<string> {
  const accounts = await db.select().from(accountingAccounts);
  const start = `${year}-${String(month).padStart(2, "0")}-01`;
  const periodEndDate = new Date(year, month, 0);
  const end = `${year}-${String(month).padStart(2, "0")}-${String(periodEndDate.getDate()).padStart(2, "0")}`;
  const lines: string[] = [];
  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  lines.push('<AuditFile xmlns="urn:StandardAuditFile-Taxation-Financial:NO">');
  lines.push("  <Header>");
  lines.push(`    <AuditFileVersion>1.10</AuditFileVersion>`);
  lines.push(`    <AuditFileCountry>NO</AuditFileCountry>`);
  lines.push(`    <AuditFileDateCreated>${new Date().toISOString().slice(0, 10)}</AuditFileDateCreated>`);
  lines.push(`    <SoftwareCompanyName>MatrixCore</SoftwareCompanyName>`);
  lines.push(`    <SoftwareID>MatrixCore</SoftwareID>`);
  lines.push(`    <SoftwareVersion>1.0</SoftwareVersion>`);
  lines.push(`    <SelectionCriteria><PeriodStart>${start}</PeriodStart><PeriodEnd>${end}</PeriodEnd></SelectionCriteria>`);
  lines.push("  </Header>");
  lines.push("  <MasterFiles><GeneralLedgerAccounts>");
  for (const a of accounts) {
    lines.push(`    <Account><AccountID>${a.code}</AccountID><AccountDescription>${escapeXml(a.name)}</AccountDescription></Account>`);
  }
  lines.push("  </GeneralLedgerAccounts></MasterFiles>");
  lines.push("  <GeneralLedgerEntries>");
  let entryNum = 1;
  for (const r of rows) {
    lines.push(`    <Journal><JournalID>J${entryNum}</JournalID><Description>Aggregert ${r.account}</Description>`);
    lines.push(`      <Transaction><TransactionID>T${entryNum}</TransactionID>`);
    if (r.totalDebit > 0) {
      lines.push(`        <Line><AccountID>${r.account}</AccountID><DebitAmount><Amount>${(r.totalDebit / 100).toFixed(2)}</Amount></DebitAmount></Line>`);
    }
    if (r.totalCredit > 0) {
      lines.push(`        <Line><AccountID>${r.account}</AccountID><CreditAmount><Amount>${(r.totalCredit / 100).toFixed(2)}</Amount></CreditAmount></Line>`);
    }
    lines.push(`      </Transaction></Journal>`);
    entryNum++;
  }
  lines.push("  </GeneralLedgerEntries>");
  lines.push("</AuditFile>");
  return lines.join("\n");
}

function escapeXml(s: string): string {
  return s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" }[c]!));
}
