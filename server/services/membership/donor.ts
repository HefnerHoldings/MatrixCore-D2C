// Donor-modul + norsk skattefradrag-kvittering — Task #2299.
//
// Norge: Skatteetaten gir skattefradrag for gaver til godkjente
// frivillige organisasjoner (skatteloven §6-50). Kravene er at giver
// kan identifiseres med fødselsnummer/org.nr, at totalsum pr år er
// >= 500 kr og at organisasjonen rapporterer årlig.
//
// Vi lagrer ikke fødselsnummer i klartekst (gotcha: PII). Innrapportering
// til Skatteetaten via XML-format er stub'et — vi genererer en
// pseudo-XML-string som senere kan byttes ut med ekte SAF-T/Skatteetaten
// schema. Selve PDF-en er også stub'et på samme måte som sertifikater.

import { randomBytes } from "crypto";
import * as membershipStore from "../../storage/membership";

export const NORWAY_TAX_DEDUCTION_MIN_ORE = 50_000; // 500 kr i øre.
export const NORWAY_TAX_DEDUCTION_MAX_ORE = 2_500_000; // 25 000 kr i øre — øvre grense per 2024.

export type TaxReceiptIssueResult = {
  issued: boolean;
  receiptId: string | null;
  totalAmountOre: number;
  donationCount: number;
  reason?: string;
};

function nextReceiptNumber(tenantId: string, year: number): string {
  // Format: SK-<TENANT>-<YEAR>-<RANDOM6>. Sekvensiell pr (tenant, year)
  // ville krevd egen counter-tabell — randomisert hex unikt nok for
  // identifisering kombinert med (tenant, customer, year)-unique-indexen.
  const prefix = tenantId.toUpperCase().slice(0, 4);
  const rnd = randomBytes(3).toString("hex").toUpperCase();
  return `SK-${prefix}-${year}-${rnd}`;
}

function buildReceiptPdfStubUrl(args: {
  recipientName: string;
  totalAmountOre: number;
  year: number;
  donationCount: number;
  receiptNumber: string;
}): string {
  const kr = (args.totalAmountOre / 100).toFixed(2).replace(".", ",");
  const txt = `Skattefradrag-kvittering (§6-50)\n` +
    `Kvittering nr: ${args.receiptNumber}\n` +
    `Mottaker: ${args.recipientName}\n` +
    `Inntektsår: ${args.year}\n` +
    `Antall gaver: ${args.donationCount}\n` +
    `Totalt beløp: kr ${kr}\n` +
    `Innrapporteres til Skatteetaten i henhold til skatteloven §6-50.\n`;
  return `data:text/plain;charset=utf-8,${encodeURIComponent(txt)}`;
}

// Utsteder kvittering for én kunde for ett år. Idempotent — bruker
// (tenant, customer, year)-unique-indexen.
export async function issueTaxReceiptForCustomer(args: {
  tenantId: string;
  customerId: string;
  recipientName: string;
  recipientEmail: string | null;
  year: number;
}): Promise<TaxReceiptIssueResult> {
  const existing = await membershipStore.getTaxReceipt(args.tenantId, args.customerId, args.year);
  if (existing) {
    return {
      issued: false,
      receiptId: existing.id,
      totalAmountOre: existing.totalAmountOre,
      donationCount: existing.donationCount,
      reason: "already_issued",
    };
  }
  const donations = await membershipStore.listConfirmedDonationsForYear(args.tenantId, args.customerId, args.year);
  if (donations.length === 0) {
    return { issued: false, receiptId: null, totalAmountOre: 0, donationCount: 0, reason: "no_donations" };
  }
  const total = donations.reduce((sum, d) => sum + d.amountOre, 0);
  if (total < NORWAY_TAX_DEDUCTION_MIN_ORE) {
    return {
      issued: false, receiptId: null, totalAmountOre: total, donationCount: donations.length,
      reason: "below_minimum_500_kr",
    };
  }
  // Skatteetaten kapper fradraget på øvre grense — vi noterer hele beløpet
  // (kunden får fortsatt kvittering for hele summen, men kun deler er
  // fradragsberettiget).
  const number = nextReceiptNumber(args.tenantId, args.year);
  const pdfUrl = buildReceiptPdfStubUrl({
    recipientName: args.recipientName,
    totalAmountOre: total,
    year: args.year,
    donationCount: donations.length,
    receiptNumber: number,
  });
  const receipt = await membershipStore.createTaxReceipt({
    tenantId: args.tenantId,
    customerId: args.customerId,
    year: args.year,
    totalAmountOre: total,
    donationCount: donations.length,
    receiptNumber: number,
    recipientName: args.recipientName,
    recipientEmail: args.recipientEmail,
    pdfUrl,
  });
  return { issued: true, receiptId: receipt.id, totalAmountOre: total, donationCount: donations.length };
}

// Bygger pseudo-XML for Skatteetaten-innrapportering. Ekte format
// (SF-Skatteetaten) avklares med juridisk gjennomgang før produksjon.
export function buildSkatteetatenXmlExport(args: {
  tenantId: string;
  organizationNumber: string;
  year: number;
  receipts: Array<{ recipientName: string; totalAmountOre: number; receiptNumber: string }>;
}): string {
  const lines: string[] = [];
  lines.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  lines.push(`<gaveinnberetning>`);
  lines.push(`  <organisasjonsnummer>${args.organizationNumber}</organisasjonsnummer>`);
  lines.push(`  <inntektsaar>${args.year}</inntektsaar>`);
  lines.push(`  <gaver>`);
  for (const r of args.receipts) {
    const amountKr = (r.totalAmountOre / 100).toFixed(2);
    lines.push(`    <gave>`);
    lines.push(`      <navn>${escapeXml(r.recipientName)}</navn>`);
    lines.push(`      <beloep>${amountKr}</beloep>`);
    lines.push(`      <kvitteringsnr>${escapeXml(r.receiptNumber)}</kvitteringsnr>`);
    lines.push(`    </gave>`);
  }
  lines.push(`  </gaver>`);
  lines.push(`</gaveinnberetning>`);
  return lines.join("\n");
}

function escapeXml(s: string): string {
  return s.replace(/[<>&"']/g, (c) => {
    switch (c) {
      case "<": return "&lt;";
      case ">": return "&gt;";
      case "&": return "&amp;";
      case '"': return "&quot;";
      default: return "&apos;";
    }
  });
}
