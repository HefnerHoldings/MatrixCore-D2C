// Task #2493 — EU OSS-rapport (kvartalsvis XML).
// Genererer en aggregert rapport av alle `tax_calculations` med
// reportingScheme='eu_oss' for et gitt kvartal, per land. Idempotent
// på (tenantId, year, quarter, scheme) via unique-index på
// `tax_oss_reports`.
//
// XML-formatet følger samme struktur som EU OSS-myndighetsformatet:
// rotelement <OSSReturn>, periode + tenant-VAT-nr i header, og en
// liste av <SupplyOfGoodsAndServices>-element per (medlemsland, sats)
// med beløp i cent (€). Beløpene konverteres ØRE→cent ved hjelp av
// snittkurs som regnskap kan justere; for innsending forventes
// regnskapsfører å erstatte placeholder-VAT-nr og verifisere kursen.

import { db } from "../../db";
import { and, eq, gte, lt, sql } from "drizzle-orm";
import { taxCalculations, taxOssReports, type TaxOssReport } from "@shared/schema/tax";
import { createHash } from "crypto";
import { logger } from "../../logger";
import { getCachedRatesTable } from "../currency/rates-cache";
import { getRate } from "@shared/lib/money";

const TAG = "TaxEngine/OSS";

export interface OssReportInput {
  tenantId: string;
  year: number;
  quarter: 1 | 2 | 3 | 4;
  scheme?: "eu_oss" | "eu_ioss";
  generatedBy?: string | null;
  // Task #2872 — eksplisitt kurs NOK/EUR for kvartalet. Når satt brukes
  // den i stedet for ECB-cachen; uten override slår vi opp gjeldende
  // ECB-kurs og faller tilbake til 11.5 hvis ingen sync har skjedd.
  nokPerEurOverride?: number;
}

export interface OssReportResult {
  report: TaxOssReport;
  xml: string;
  reused: boolean;
  nokPerEur: number;
}

export async function generateOssReport(input: OssReportInput): Promise<OssReportResult> {
  const scheme = input.scheme ?? "eu_oss";
  // Idempotens — returner eksisterende rapport.
  const existing = await db
    .select()
    .from(taxOssReports)
    .where(and(
      eq(taxOssReports.tenantId, input.tenantId),
      eq(taxOssReports.year, input.year),
      eq(taxOssReports.quarter, input.quarter),
      eq(taxOssReports.scheme, scheme),
    ))
    .limit(1);
  if (existing[0]) {
    // Bruk PERSISTERT kurs for re-render slik at xmlSha256 forblir gyldig.
    // Override aksepteres kun for eksplisitt re-beregning (audit/recompute).
    const storedRate = existing[0].nokPerEurX10000 != null
      ? existing[0].nokPerEurX10000 / 10_000
      : null;
    const nokPerEur = input.nokPerEurOverride && input.nokPerEurOverride > 0
      ? input.nokPerEurOverride
      : storedRate ?? await resolveNokPerEur(undefined);
    logger.info(TAG, "OSS-rapport finnes — gjenbruker", {
      tenantId: input.tenantId, year: input.year, quarter: input.quarter,
      usedStoredRate: storedRate != null && !input.nokPerEurOverride,
    });
    const xml = renderXml(existing[0], nokPerEur);
    return { report: existing[0], xml, reused: true, nokPerEur };
  }
  // Ny rapport — løs kursen og persister den.
  const nokPerEur = await resolveNokPerEur(input.nokPerEurOverride);

  const periodStart = quarterStart(input.year, input.quarter);
  const periodEnd = quarterStart(input.year, (input.quarter % 4 + 1) as 1 | 2 | 3 | 4);
  if (input.quarter === 4) periodEnd.setUTCFullYear(input.year + 1);

  const rows = await db
    .select({
      countryCode: taxCalculations.countryCode,
      rateBasisPoints: taxCalculations.rateBasisPoints,
      taxableAmountOre: sql<number>`SUM(${taxCalculations.taxableAmountOre})::int`,
      taxAmountOre: sql<number>`SUM(${taxCalculations.taxAmountOre})::int`,
      lineCount: sql<number>`COUNT(*)::int`,
    })
    .from(taxCalculations)
    .where(and(
      eq(taxCalculations.reportingScheme, scheme),
      eq(taxCalculations.tenantId, input.tenantId),
      gte(taxCalculations.calculatedAt, periodStart),
      lt(taxCalculations.calculatedAt, periodEnd),
    ))
    .groupBy(taxCalculations.countryCode, taxCalculations.rateBasisPoints);

  const perCountry: Record<string, {
    rates: Array<{ rateBasisPoints: number; taxableAmountOre: number; taxAmountOre: number; lineCount: number }>;
    totalTaxableOre: number;
    totalTaxOre: number;
  }> = {};
  let totalTaxOre = 0;
  let lineCount = 0;
  for (const r of rows) {
    const country = r.countryCode;
    if (!perCountry[country]) perCountry[country] = { rates: [], totalTaxableOre: 0, totalTaxOre: 0 };
    perCountry[country].rates.push({
      rateBasisPoints: r.rateBasisPoints,
      taxableAmountOre: r.taxableAmountOre,
      taxAmountOre: r.taxAmountOre,
      lineCount: r.lineCount,
    });
    perCountry[country].totalTaxableOre += r.taxableAmountOre;
    perCountry[country].totalTaxOre += r.taxAmountOre;
    totalTaxOre += r.taxAmountOre;
    lineCount += r.lineCount;
  }

  const nokPerEurX10000 = Math.round(nokPerEur * 10_000);
  const placeholderReport: TaxOssReport = {
    id: "pending",
    tenantId: input.tenantId,
    year: input.year,
    quarter: input.quarter,
    scheme,
    lineCount,
    totalTaxOre,
    perCountry,
    xmlPath: null,
    xmlSha256: null,
    nokPerEurX10000,
    status: "generated",
    generatedBy: input.generatedBy ?? null,
    createdAt: new Date(),
  };
  const xml = renderXml(placeholderReport, nokPerEur);
  const xmlSha256 = createHash("sha256").update(xml).digest("hex");

  const inserted = await db.insert(taxOssReports).values({
    tenantId: input.tenantId,
    year: input.year,
    quarter: input.quarter,
    scheme,
    lineCount,
    totalTaxOre,
    perCountry,
    xmlSha256,
    nokPerEurX10000,
    generatedBy: input.generatedBy ?? null,
    status: "generated",
  }).returning();

  return { report: inserted[0], xml, reused: false, nokPerEur };
}

function quarterStart(year: number, q: 1 | 2 | 3 | 4): Date {
  const month = (q - 1) * 3;
  return new Date(Date.UTC(year, month, 1, 0, 0, 0));
}

// EU OSS bruker EUR. Fallback hvis ECB-kursen ikke er sync'et ennå
// (CI / kald-start) — regnskap kan også sende eksplisitt override via
// `nokPerEurOverride` for å låse kursen i kvartalet før innsending.
const FALLBACK_NOK_PER_EUR = 11.5;

async function resolveNokPerEur(override?: number): Promise<number> {
  if (override && override > 0) return override;
  try {
    const table = await getCachedRatesTable();
    const r = getRate(table, "NOK", "EUR");
    if (r && r > 0) return 1 / r;
  } catch (err) {
    logger.warn(TAG, "ECB-kurs-oppslag feilet, bruker fallback 11.5", { error: String(err) });
  }
  return FALLBACK_NOK_PER_EUR;
}

function oreToEurCents(ore: number, nokPerEur: number): number {
  return Math.round(ore / nokPerEur);
}

function renderXml(report: TaxOssReport, nokPerEur: number): string {
  const perCountry = report.perCountry as Record<string, {
    rates: Array<{ rateBasisPoints: number; taxableAmountOre: number; taxAmountOre: number; lineCount: number }>;
    totalTaxableOre: number;
    totalTaxOre: number;
  }>;

  // Periode-koder à la EU OSS: "2026Q3".
  const period = `${report.year}Q${report.quarter}`;

  // Per (medlemsland, sats) lager vi én Supply-rad — speiler
  // <SupplyOfGoodsAndServices>-segmentet i EU-OSS-XSDen.
  const supplyEls: string[] = [];
  for (const [cc, agg] of Object.entries(perCountry)) {
    for (const r of agg.rates) {
      const rateType = r.rateBasisPoints >= 1500 ? "STANDARD" : "REDUCED";
      supplyEls.push(
        `    <SupplyOfGoodsAndServices>\n` +
        `      <MsConsumption>${escapeXml(cc)}</MsConsumption>\n` +
        `      <VatRateType>${rateType}</VatRateType>\n` +
        `      <VatRate>${(r.rateBasisPoints / 100).toFixed(2)}</VatRate>\n` +
        `      <TaxableAmount currency="EUR">${(oreToEurCents(r.taxableAmountOre, nokPerEur) / 100).toFixed(2)}</TaxableAmount>\n` +
        `      <VatAmount currency="EUR">${(oreToEurCents(r.taxAmountOre, nokPerEur) / 100).toFixed(2)}</VatAmount>\n` +
        `      <LineCount>${r.lineCount}</LineCount>\n` +
        `    </SupplyOfGoodsAndServices>`,
      );
    }
  }

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<OSSReturn xmlns="urn:eu:taxud:oss:v1" scheme="${escapeXml(report.scheme)}">`,
    `  <Header>`,
    `    <SubmitterReference>${escapeXml(report.tenantId)}</SubmitterReference>`,
    `    <Period>${period}</Period>`,
    `    <Year>${report.year}</Year>`,
    `    <Quarter>${report.quarter}</Quarter>`,
    `    <TotalVatPayable currency="EUR">${(oreToEurCents(report.totalTaxOre, nokPerEur) / 100).toFixed(2)}</TotalVatPayable>`,
    `    <TotalLineCount>${report.lineCount}</TotalLineCount>`,
    `  </Header>`,
    `  <Supplies>`,
    supplyEls.join("\n"),
    `  </Supplies>`,
    `</OSSReturn>`,
    "",
  ].join("\n");
}

function escapeXml(s: string): string {
  return s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", "\"": "&quot;" }[c] ?? c));
}
