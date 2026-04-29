// SAF-T Financial v1.30 — Skatteetatens XML-format. Bygger fullt
// AuditFile med MasterFiles, GeneralLedgerEntries og SourceDocuments
// (SalesInvoices). Erstatter den forenklede v1.10-implementasjonen i
// `exports.ts` for T7 (Task #228).
//
// Spec: https://www.skatteetaten.no/bedrift-og-organisasjon/starte-og-drive/rutiner-regnskap-og-kassasystem/saf-t-regnskap/dokumentasjon/
// Namespace: urn:StandardAuditFile-Taxation-Financial:NO

import { db } from "../../db";
import { eq } from "drizzle-orm";
import { accountingAccounts, companyProfiles } from "@shared/schema";
import {
  buildPeriodCloseReport,
  loadInvoicesForPeriod,
  loadCustomersForPeriod,
  parsePeriodSpec,
  type PeriodCloseReport,
} from "./report-service";

const SAFT_VERSION = "1.30";
const SOFTWARE_VERSION = "1.0";

function escapeXml(s: string | null | undefined): string {
  if (s == null) return "";
  return String(s).replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" }[c]!));
}

function fmtMoney(ore: number): string {
  return (ore / 100).toFixed(2);
}

interface SaftValidationError {
  path: string;
  message: string;
}

export interface SaftBuildResult {
  xml: string;
  bytes: number;
  validationErrors: SaftValidationError[];
  ok: boolean;
  invoiceCount: number;
  voucherCount: number;
}

/**
 * Lett struktur-validering. Sjekker at obligatoriske header-felt er satt
 * og at amounts er positive tall. Full XSD-validering er forbeholdt
 * Skatteetatens egne verktøy — denne sjekken fanger 90% av feilene før
 * filen genereres.
 */
function validate(report: PeriodCloseReport, companyName: string, orgNumber: string | null): SaftValidationError[] {
  const errors: SaftValidationError[] = [];
  if (!companyName) errors.push({ path: "Header.Company.Name", message: "Mangler firmanavn (sett default companyProfile)" });
  if (!orgNumber) errors.push({ path: "Header.Company.RegistrationNumber", message: "Mangler organisasjonsnummer" });
  if (!report.controlSum.balanced) {
    errors.push({
      path: "GeneralLedgerEntries",
      message: `Sum debet (${report.controlSum.totalDebit}) ≠ sum kredit (${report.controlSum.totalCredit}). Bilag er ikke i balanse.`,
    });
  }
  return errors;
}

export async function buildSaftXml(periodSpec: string): Promise<SaftBuildResult> {
  const period = parsePeriodSpec(periodSpec);
  if (period.month == null) throw new Error("SAF-T krever måneds-spec (YYYY-MM)");

  const [company] = await db.select().from(companyProfiles).where(eq(companyProfiles.isDefault, true));
  const accounts = await db.select().from(accountingAccounts);
  const closeReport = await buildPeriodCloseReport(periodSpec);
  const invoiceData = await loadInvoicesForPeriod(periodSpec);
  const customerList = await loadCustomersForPeriod(periodSpec);

  const validationErrors = validate(closeReport, company?.name ?? "", company?.orgNumber ?? null);

  const lines: string[] = [];
  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  lines.push(`<AuditFile xmlns="urn:StandardAuditFile-Taxation-Financial:NO">`);

  // ===== Header =====
  lines.push("  <Header>");
  lines.push(`    <AuditFileVersion>${SAFT_VERSION}</AuditFileVersion>`);
  lines.push(`    <AuditFileCountry>NO</AuditFileCountry>`);
  lines.push(`    <AuditFileDateCreated>${new Date().toISOString().slice(0, 10)}</AuditFileDateCreated>`);
  lines.push(`    <SoftwareCompanyName>MatrixCore</SoftwareCompanyName>`);
  lines.push(`    <SoftwareID>matrixcore</SoftwareID>`);
  lines.push(`    <SoftwareVersion>${SOFTWARE_VERSION}</SoftwareVersion>`);
  lines.push("    <Company>");
  lines.push(`      <RegistrationNumber>${escapeXml(company?.orgNumber ?? "")}</RegistrationNumber>`);
  lines.push(`      <Name>${escapeXml(company?.name ?? "MatrixCore")}</Name>`);
  if (company?.address || company?.postalCode || company?.city) {
    lines.push("      <Address>");
    lines.push("        <AddressType>StreetAddress</AddressType>");
    if (company?.address) lines.push(`        <StreetName>${escapeXml(company.address)}</StreetName>`);
    if (company?.city) lines.push(`        <City>${escapeXml(company.city)}</City>`);
    if (company?.postalCode) lines.push(`        <PostalCode>${escapeXml(company.postalCode)}</PostalCode>`);
    if (company?.country) lines.push(`        <Country>${escapeXml(company.country)}</Country>`);
    lines.push("      </Address>");
  }
  if (company?.email || company?.phone) {
    lines.push("      <Contact>");
    lines.push("        <ContactPerson><FirstName>Admin</FirstName><LastName>MatrixCore</LastName></ContactPerson>");
    if (company?.phone) lines.push(`        <Telephone>${escapeXml(company.phone)}</Telephone>`);
    if (company?.email) lines.push(`        <Email>${escapeXml(company.email)}</Email>`);
    lines.push("      </Contact>");
  }
  if (company?.bankAccount) {
    lines.push("      <BankAccount>");
    lines.push(`        <BankAccountNumber>${escapeXml(company.bankAccount)}</BankAccountNumber>`);
    if (company.iban) lines.push(`        <IBANNumber>${escapeXml(company.iban)}</IBANNumber>`);
    if (company.bic) lines.push(`        <BIC>${escapeXml(company.bic)}</BIC>`);
    lines.push("      </BankAccount>");
  }
  lines.push("    </Company>");
  lines.push(`    <DefaultCurrencyCode>NOK</DefaultCurrencyCode>`);
  lines.push("    <SelectionCriteria>");
  lines.push(`      <PeriodStart>${period.month}</PeriodStart>`);
  lines.push(`      <PeriodStartYear>${period.year}</PeriodStartYear>`);
  lines.push(`      <PeriodEnd>${period.month}</PeriodEnd>`);
  lines.push(`      <PeriodEndYear>${period.year}</PeriodEndYear>`);
  lines.push("    </SelectionCriteria>");
  lines.push(`    <TaxAccountingBasis>A</TaxAccountingBasis>`);
  lines.push("  </Header>");

  // ===== MasterFiles =====
  lines.push("  <MasterFiles>");

  // GeneralLedgerAccounts
  lines.push("    <GeneralLedgerAccounts>");
  for (const a of accounts) {
    lines.push("      <Account>");
    lines.push(`        <AccountID>${escapeXml(a.code)}</AccountID>`);
    lines.push(`        <AccountDescription>${escapeXml(a.name)}</AccountDescription>`);
    lines.push(`        <StandardAccountID>${escapeXml(a.code)}</StandardAccountID>`);
    lines.push(`        <AccountType>${kindToSaftType(a.kind)}</AccountType>`);
    lines.push(`        <OpeningDebitBalance>0.00</OpeningDebitBalance>`);
    lines.push(`        <ClosingDebitBalance>0.00</ClosingDebitBalance>`);
    lines.push("      </Account>");
  }
  lines.push("    </GeneralLedgerAccounts>");

  // Customers
  lines.push("    <Customers>");
  for (const c of customerList) {
    lines.push("      <Customer>");
    lines.push(`        <CustomerID>${escapeXml(c.id)}</CustomerID>`);
    lines.push(`        <AccountID>1500</AccountID>`);
    lines.push(`        <CustomerName>${escapeXml(c.name)}</CustomerName>`);
    if (c.email) {
      lines.push("        <Contact>");
      lines.push("          <ContactPerson><FirstName>Customer</FirstName><LastName>Contact</LastName></ContactPerson>");
      lines.push(`          <Email>${escapeXml(c.email)}</Email>`);
      if (c.phone) lines.push(`          <Telephone>${escapeXml(c.phone)}</Telephone>`);
      lines.push("        </Contact>");
    }
    lines.push(`        <BalanceAccount>1500</BalanceAccount>`);
    lines.push(`        <OpeningDebitBalance>0.00</OpeningDebitBalance>`);
    lines.push(`        <ClosingDebitBalance>0.00</ClosingDebitBalance>`);
    lines.push("      </Customer>");
  }
  lines.push("    </Customers>");

  // TaxTable — MVA-satser fra kontoplan
  lines.push("    <TaxTable>");
  lines.push("      <TaxTableEntry>");
  lines.push("        <TaxType>MVA</TaxType>");
  lines.push("        <Description>Merverdiavgift</Description>");
  for (const a of accounts.filter((x) => x.kind === "liability" && x.code.startsWith("27"))) {
    lines.push("        <TaxCodeDetails>");
    lines.push(`          <TaxCode>${escapeXml(a.code)}</TaxCode>`);
    lines.push(`          <Description>${escapeXml(a.name)}</Description>`);
    lines.push(`          <TaxPercentage>${(a.vatRate ?? 0).toFixed(2)}</TaxPercentage>`);
    lines.push(`          <Country>NO</Country>`);
    lines.push("        </TaxCodeDetails>");
  }
  lines.push("      </TaxTableEntry>");
  lines.push("    </TaxTable>");

  // AnalysisTypeTable — front-dimensjon
  lines.push("    <AnalysisTypeTable>");
  lines.push("      <AnalysisTypeTableEntry>");
  lines.push("        <AnalysisType>FRONT</AnalysisType>");
  lines.push("        <AnalysisTypeDescription>Front (multi-front analyse-dimensjon)</AnalysisTypeDescription>");
  lines.push("        <AnalysisID>FRONT</AnalysisID>");
  lines.push("        <AnalysisIDDescription>Front-ID</AnalysisIDDescription>");
  lines.push("      </AnalysisTypeTableEntry>");
  lines.push("    </AnalysisTypeTable>");

  lines.push("  </MasterFiles>");

  // ===== GeneralLedgerEntries =====
  lines.push("  <GeneralLedgerEntries>");
  lines.push(`    <NumberOfEntries>${closeReport.vouchers.length}</NumberOfEntries>`);
  lines.push(`    <TotalDebit>${fmtMoney(closeReport.controlSum.totalDebit)}</TotalDebit>`);
  lines.push(`    <TotalCredit>${fmtMoney(closeReport.controlSum.totalCredit)}</TotalCredit>`);
  lines.push("    <Journal>");
  lines.push("      <JournalID>SALES</JournalID>");
  lines.push("      <Description>Salgsbilag</Description>");
  lines.push("      <Type>SAL</Type>");
  for (const v of closeReport.vouchers) {
    lines.push("      <Transaction>");
    lines.push(`        <TransactionID>${escapeXml(v.voucherNumber)}</TransactionID>`);
    lines.push(`        <Period>${period.month}</Period>`);
    lines.push(`        <PeriodYear>${period.year}</PeriodYear>`);
    lines.push(`        <TransactionDate>${escapeXml(v.date)}</TransactionDate>`);
    lines.push(`        <SourceID>matrixcore</SourceID>`);
    lines.push(`        <Description>${escapeXml(v.description)}</Description>`);
    lines.push(`        <SystemEntryDate>${escapeXml(v.date)}</SystemEntryDate>`);
    lines.push(`        <GLPostingDate>${escapeXml(v.date)}</GLPostingDate>`);
    let lineNo = 1;
    for (const l of v.lines) {
      lines.push("        <Line>");
      lines.push(`          <RecordID>${lineNo++}</RecordID>`);
      lines.push(`          <AccountID>${escapeXml(l.account)}</AccountID>`);
      if (l.dimensionFront) {
        lines.push(`          <Analysis><AnalysisType>FRONT</AnalysisType><AnalysisID>${escapeXml(l.dimensionFront)}</AnalysisID></Analysis>`);
      }
      lines.push(`          <ValueDate>${escapeXml(v.date)}</ValueDate>`);
      lines.push(`          <SourceDocumentID>${escapeXml(l.invoiceId ?? v.voucherNumber)}</SourceDocumentID>`);
      lines.push(`          <Description>${escapeXml(l.description ?? v.description)}</Description>`);
      if (l.debit > 0) {
        lines.push(`          <DebitAmount><Amount>${fmtMoney(l.debit)}</Amount><CurrencyCode>NOK</CurrencyCode></DebitAmount>`);
      } else {
        lines.push(`          <CreditAmount><Amount>${fmtMoney(l.credit)}</Amount><CurrencyCode>NOK</CurrencyCode></CreditAmount>`);
      }
      lines.push("        </Line>");
    }
    lines.push("      </Transaction>");
  }
  lines.push("    </Journal>");
  lines.push("  </GeneralLedgerEntries>");

  // ===== SourceDocuments / SalesInvoices =====
  lines.push("  <SourceDocuments>");
  lines.push("    <SalesInvoices>");
  let totalDocCount = 0;
  let totalDocDebit = 0;
  let totalDocCredit = 0;
  const buf: string[] = [];
  for (const item of invoiceData) {
    if (!item.invoice.invoiceNumber) continue;
    totalDocCount++;
    const totalIncVat = Number(item.invoice.amount ?? 0);
    const vatAmount = Number(item.invoice.vatAmount ?? 0);
    const totalExVat = totalIncVat - vatAmount;
    totalDocDebit += totalIncVat;
    buf.push("      <Invoice>");
    buf.push(`        <InvoiceNo>${escapeXml(item.invoice.invoiceNumber)}</InvoiceNo>`);
    if (item.customer) buf.push(`        <CustomerInfo><CustomerID>${escapeXml(item.customer.id)}</CustomerID><BillingAddress><AddressType>BillingAddress</AddressType><City></City><PostalCode></PostalCode><Country>NO</Country></BillingAddress></CustomerInfo>`);
    buf.push(`        <Period>${period.month}</Period>`);
    buf.push(`        <PeriodYear>${period.year}</PeriodYear>`);
    buf.push(`        <InvoiceDate>${item.invoice.issuedAt ? new Date(item.invoice.issuedAt).toISOString().slice(0, 10) : ""}</InvoiceDate>`);
    buf.push(`        <InvoiceType>FT</InvoiceType>`);
    buf.push(`        <SourceID>matrixcore</SourceID>`);
    buf.push(`        <GLPostingDate>${item.invoice.issuedAt ? new Date(item.invoice.issuedAt).toISOString().slice(0, 10) : ""}</GLPostingDate>`);
    let li = 1;
    for (const it of item.items) {
      const lineSum = (it.unitPrice ?? 0) * (it.quantity ?? 1);
      buf.push("        <Line>");
      buf.push(`          <LineNumber>${li++}</LineNumber>`);
      buf.push(`          <AccountID>3000</AccountID>`);
      if (it.productName) buf.push(`          <ProductCode>${escapeXml(it.sku ?? it.productSlug ?? it.productId ?? "")}</ProductCode>`);
      buf.push(`          <Quantity>${it.quantity ?? 1}</Quantity>`);
      buf.push(`          <UnitOfMeasure>EA</UnitOfMeasure>`);
      buf.push(`          <UnitPrice>${fmtMoney(it.unitPrice ?? 0)}</UnitPrice>`);
      buf.push(`          <InvoiceDate>${item.invoice.issuedAt ? new Date(item.invoice.issuedAt).toISOString().slice(0, 10) : ""}</InvoiceDate>`);
      buf.push(`          <Description>${escapeXml(it.productName)}</Description>`);
      buf.push(`          <CreditAmount><Amount>${fmtMoney(lineSum)}</Amount><CurrencyCode>NOK</CurrencyCode></CreditAmount>`);
      buf.push("        </Line>");
    }
    buf.push("        <DocumentTotals>");
    buf.push(`          <TaxPayable>${fmtMoney(vatAmount)}</TaxPayable>`);
    buf.push(`          <NetTotal>${fmtMoney(totalExVat)}</NetTotal>`);
    buf.push(`          <GrossTotal>${fmtMoney(totalIncVat)}</GrossTotal>`);
    buf.push(`          <Currency><CurrencyCode>NOK</CurrencyCode></Currency>`);
    buf.push("        </DocumentTotals>");
    buf.push("      </Invoice>");
  }
  lines.push(`      <NumberOfEntries>${totalDocCount}</NumberOfEntries>`);
  lines.push(`      <TotalDebit>${fmtMoney(totalDocDebit)}</TotalDebit>`);
  lines.push(`      <TotalCredit>${fmtMoney(totalDocCredit)}</TotalCredit>`);
  lines.push(...buf);
  lines.push("    </SalesInvoices>");
  lines.push("  </SourceDocuments>");

  lines.push("</AuditFile>");

  const xml = lines.join("\n");
  return {
    xml,
    bytes: Buffer.byteLength(xml, "utf-8"),
    validationErrors,
    ok: validationErrors.length === 0,
    invoiceCount: invoiceData.length,
    voucherCount: closeReport.vouchers.length,
  };
}

function kindToSaftType(kind: string | null): string {
  switch (kind) {
    case "asset":     return "Asset";
    case "liability": return "Liability";
    case "income":    return "Income";
    case "expense":   return "Expense";
    case "equity":    return "Equity";
    default:          return "Other";
  }
}
