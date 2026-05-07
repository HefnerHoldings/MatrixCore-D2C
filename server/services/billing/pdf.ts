// Faktura-PDF-generator. Tre-seksjons-mal:
//   1. Avsender (firma fra company_profile)
//   2. Mottaker + faktura-detaljer (linjer, MVA-spes, totalsum)
//   3. Betaling (KID, konto, forfall) + fritekst
//
// Bruker pdfkit. Genererer en Buffer som arkiverings-laget hash-er og laster
// opp til /.private/invoices/{year}/{nummer}.pdf.

import PDFDocument from "pdfkit";
import type { Invoice, CompanyProfile, Order, OrderItem } from "@shared/schema";
import { formatPrice, type RatesTable } from "@shared/lib/money";

export interface InvoicePdfInput {
  invoice: Invoice;
  invoiceNumber: string;
  kid: string;
  vatBreakdown: Array<{ rate: number; base: number; vat: number }>;
  totalIncVat: number; // i øre
  freeTextNote: string;
  dueAt: Date;
  issuedAt: Date;
  company: CompanyProfile;
  customer: {
    name: string;
    address?: string | null;
    zipCode?: string | null;
    city?: string | null;
    country?: string | null;
    email?: string | null;
  };
  lines: Array<{
    description: string;
    qty: number;
    unitPrice: number; // øre
    vatRate: number; // %
    sum: number; // øre
  }>;
  order?: Pick<Order, "id" | "wooOrderId">;
  // Task #451 — B2B + OSS/IOSS-felt
  customerOrgNumber?: string | null;
  customerCompanyName?: string | null;
  ossScheme?: string | null;
  vatTreatment?: string | null;
  dueDays?: number | null;
  // Task #895 — visningsvalutaen kunden så i kassen. Når denne er satt
  // og forskjellig fra fakturaens regnskapsvaluta (`invoice.currency`),
  // rendres et tillegg «(ca. €X)» ved siden av sluttsummen + på
  // betalingsblokken. Den autoritative NOK-raden beholdes uendret av
  // hensyn til norsk regnskaps­lovgivning.
  displayCurrency?: string | null;
  rates?: RatesTable;
  // Task #1601 — eksakt valutakurs som var aktiv da ordren ble bokført
  // (orderCurrency → displayCurrency på orders.created_at). Lagres i
  // arkiv-PDF-en sammen med kilde + effective_date så finansteamet kan
  // peke fra fakturaen tilbake til den konkrete kursrad-en uten å
  // gjette. Når feltet ikke er satt, fall PDF-en tilbake til kun «ca.»-
  // konverteringene som før.
  displayRate?: {
    base: string;
    quote: string;
    rate: string;
    effectiveDate: string;
    source: string;
    isExactDate: boolean;
    orderDate: string;
  } | null;
}

function fmtNok(ore: number): string {
  const kr = ore / 100;
  return kr.toLocaleString("nb-NO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

// Task #895 — render «(ca. €39,90)» i visningsvalutaen, eller tom streng
// hvis vi mangler kurs eller display = base. Brukes som suffix etter
// «kr X» på sluttsum + betalingslinje.
function fmtDisplayParens(
  ore: number,
  baseCurrency: string,
  displayCurrency: string | null | undefined,
  rates: RatesTable | undefined,
): string {
  const inner = fmtDisplayOnly(ore, baseCurrency, displayCurrency, rates);
  return inner ? ` (${inner})` : "";
}

// Task #934 — render kun «ca. €39,90» (uten parens), brukes på linjenivå
// i tabellen og MVA-spes der vi vil ha NOK-tallet på én rad og
// visningsvalutaen på rad to under, for å holde kolonnebredden.
// Task #991 — bruker «ca.» i stedet for «≈» fordi pdfkit sin innebygde
// Helvetica bruker WinAnsi-encoding som ikke har U+2248, og symbolet
// rendres som «"H» i de fleste PDF-visere.
function fmtDisplayOnly(
  ore: number,
  baseCurrency: string,
  displayCurrency: string | null | undefined,
  rates: RatesTable | undefined,
): string {
  if (!displayCurrency || displayCurrency === baseCurrency) return "";
  const baseFmt = formatPrice({ amountMinor: ore, currency: baseCurrency, locale: "nb-NO" });
  const displayFmt = formatPrice({
    amountMinor: ore,
    currency: baseCurrency,
    locale: "nb-NO",
    displayCurrency,
    rates,
  });
  if (displayFmt === baseFmt) return ""; // konvertering feilet / mangler kurs
  return `ca. ${displayFmt}`;
}

function fmtDate(d: Date): string {
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}.${mm}.${d.getFullYear()}`;
}

/**
 * Genererer en faktura-PDF som en Buffer. Layout: A4-portrait, tre seksjoner
 * separert med tynne horisontale linjer.
 */
export async function generateInvoicePdf(input: InvoicePdfInput): Promise<Buffer> {
  return await new Promise<Buffer>((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: "A4", margin: 50 });
      const chunks: Buffer[] = [];
      doc.on("data", (chunk) => chunks.push(chunk as Buffer));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);

      // ===== SEKSJON 1: AVSENDER (firma) =====
      doc.fontSize(18).font("Helvetica-Bold").text(input.company.name, { align: "left" });
      doc.fontSize(9).font("Helvetica");
      const companyLines: string[] = [];
      if (input.company.legalName && input.company.legalName !== input.company.name) {
        companyLines.push(input.company.legalName);
      }
      if (input.company.address) companyLines.push(input.company.address);
      const cityLine = [input.company.postalCode, input.company.city].filter(Boolean).join(" ");
      if (cityLine) companyLines.push(cityLine);
      if (input.company.country && input.company.country !== "NO") {
        companyLines.push(input.company.country);
      }
      if (input.company.orgNumber) {
        const vatTag = input.company.vatRegistered ? " MVA" : "";
        companyLines.push(`Org.nr: ${input.company.orgNumber}${vatTag}`);
      }
      if (input.company.email) companyLines.push(`E-post: ${input.company.email}`);
      if (input.company.phone) companyLines.push(`Telefon: ${input.company.phone}`);
      doc.text(companyLines.join("\n"));

      // FAKTURA-tittel + nummer (høyre side)
      doc.font("Helvetica-Bold").fontSize(22)
        .text("FAKTURA", 400, 50, { align: "right", width: 145 });
      doc.font("Helvetica").fontSize(10)
        .text(`Nr: ${input.invoiceNumber}`, 400, 80, { align: "right", width: 145 })
        .text(`Dato: ${fmtDate(input.issuedAt)}`, 400, 95, { align: "right", width: 145 })
        .text(`Forfall: ${fmtDate(input.dueAt)}`, 400, 110, { align: "right", width: 145 });

      doc.moveTo(50, 180).lineTo(545, 180).strokeColor("#cccccc").stroke();

      // ===== SEKSJON 2: MOTTAKER + FAKTURA-DETALJER =====
      doc.fontSize(10).font("Helvetica-Bold").text("Faktureres til:", 50, 195);
      doc.font("Helvetica").fontSize(10);
      const customerLines = [
        input.customerCompanyName ?? input.customer.name,
        input.customerCompanyName && input.customer.name !== input.customerCompanyName ? `Att: ${input.customer.name}` : null,
        input.customer.address,
        [input.customer.zipCode, input.customer.city].filter(Boolean).join(" "),
        input.customer.country && input.customer.country !== "NO" ? input.customer.country : null,
        input.customerOrgNumber ? `Org.nr: ${input.customerOrgNumber}` : null,
        input.customer.email,
      ].filter(Boolean) as string[];
      doc.text(customerLines.join("\n"), 50, 210);

      // OSS/IOSS-merking (EU-salg)
      if (input.ossScheme && input.ossScheme !== "none") {
        const tag = input.ossScheme.toUpperCase();
        const note = input.vatTreatment === "exempt"
          ? `Salg uten MVA — omvendt avgiftsplikt (${tag})`
          : `MVA beregnet etter mottakerland (${tag}-ordningen)`;
        doc.font("Helvetica-Oblique").fontSize(8).fillColor("#555555")
          .text(note, 50, 280, { width: 320 });
        doc.fillColor("#000000");
      }

      // Linjer-tabell
      const tableTop = 300;
      doc.font("Helvetica-Bold").fontSize(9);
      doc.text("Beskrivelse", 50, tableTop);
      doc.text("Antall", 280, tableTop, { width: 50, align: "right" });
      doc.text("Enhetspris", 340, tableTop, { width: 70, align: "right" });
      doc.text("MVA%", 415, tableTop, { width: 40, align: "right" });
      doc.text("Sum", 460, tableTop, { width: 85, align: "right" });
      doc.moveTo(50, tableTop + 14).lineTo(545, tableTop + 14).stroke();

      // Task #934 — vis displayCurrency-ekvivalenten på en andre rad
      // under hver pris-celle når den avviker fra regnskapsvalutaen.
      const baseCurrency = input.invoice.currency || "NOK";
      const showLineDisplay = !!input.displayCurrency
        && input.displayCurrency !== baseCurrency;

      doc.font("Helvetica").fontSize(9);
      let y = tableTop + 22;
      for (const line of input.lines) {
        doc.font("Helvetica").fontSize(9).fillColor("#000000");
        doc.text(line.description, 50, y, { width: 220 });
        doc.text(String(line.qty), 280, y, { width: 50, align: "right" });
        doc.text(fmtNok(line.unitPrice), 340, y, { width: 70, align: "right" });
        doc.text(`${line.vatRate}%`, 415, y, { width: 40, align: "right" });
        doc.text(fmtNok(line.sum), 460, y, { width: 85, align: "right" });
        if (showLineDisplay) {
          const unitDisp = fmtDisplayOnly(line.unitPrice, baseCurrency, input.displayCurrency, input.rates);
          const sumDisp = fmtDisplayOnly(line.sum, baseCurrency, input.displayCurrency, input.rates);
          if (unitDisp || sumDisp) {
            doc.font("Helvetica-Oblique").fontSize(8).fillColor("#666666");
            if (unitDisp) doc.text(unitDisp, 340, y + 11, { width: 70, align: "right" });
            if (sumDisp) doc.text(sumDisp, 460, y + 11, { width: 85, align: "right" });
            doc.fillColor("#000000").font("Helvetica").fontSize(9);
            y += 28;
            continue;
          }
        }
        y += 18;
      }

      // MVA-spesifikasjon
      y += 10;
      doc.moveTo(50, y).lineTo(545, y).strokeColor("#cccccc").stroke();
      y += 10;
      doc.font("Helvetica-Bold").fontSize(9).text("MVA-spesifikasjon", 50, y);
      y += 14;
      doc.font("Helvetica").fontSize(9);
      doc.text("Sats", 50, y, { width: 60 });
      doc.text("Grunnlag", 110, y, { width: 100, align: "right" });
      doc.text("MVA", 215, y, { width: 100, align: "right" });
      y += 12;
      let totalBase = 0;
      let totalVat = 0;
      for (const v of input.vatBreakdown) {
        doc.font("Helvetica").fontSize(9).fillColor("#000000");
        doc.text(`${v.rate}%`, 50, y, { width: 60 });
        doc.text(fmtNok(v.base), 110, y, { width: 100, align: "right" });
        doc.text(fmtNok(v.vat), 215, y, { width: 100, align: "right" });
        totalBase += v.base;
        totalVat += v.vat;
        if (showLineDisplay) {
          const baseDisp = fmtDisplayOnly(v.base, baseCurrency, input.displayCurrency, input.rates);
          const vatDisp = fmtDisplayOnly(v.vat, baseCurrency, input.displayCurrency, input.rates);
          if (baseDisp || vatDisp) {
            doc.font("Helvetica-Oblique").fontSize(8).fillColor("#666666");
            if (baseDisp) doc.text(baseDisp, 110, y + 10, { width: 100, align: "right" });
            if (vatDisp) doc.text(vatDisp, 215, y + 10, { width: 100, align: "right" });
            doc.fillColor("#000000").font("Helvetica").fontSize(9);
            y += 22;
            continue;
          }
        }
        y += 12;
      }
      doc.font("Helvetica-Bold").fontSize(11);
      doc.text("Sum eks. MVA:", 340, y, { width: 120, align: "right" });
      doc.text(`kr ${fmtNok(totalBase)}`, 460, y, { width: 85, align: "right" });
      y += 16;
      doc.text("MVA totalt:", 340, y, { width: 120, align: "right" });
      doc.text(`kr ${fmtNok(totalVat)}`, 460, y, { width: 85, align: "right" });
      y += 16;
      doc.fontSize(13);
      doc.text("Å BETALE:", 340, y, { width: 120, align: "right" });
      doc.text(`kr ${fmtNok(input.totalIncVat)}`, 460, y, { width: 85, align: "right" });
      // Task #895 — vis kundens visningsvaluta som referanse hvis satt.
      // Selve fakturasummen forblir i NOK (regnskapsvaluta).
      const displayParens = fmtDisplayParens(
        input.totalIncVat,
        input.invoice.currency || "NOK",
        input.displayCurrency,
        input.rates,
      );
      if (displayParens) {
        y += 14;
        doc.font("Helvetica-Oblique").fontSize(9).fillColor("#555555")
          .text(displayParens.trim(), 340, y, { width: 205, align: "right" });
        doc.fillColor("#000000").font("Helvetica");
      }

      // ===== SEKSJON 3: BETALING + FRITEKST =====
      const payTop = Math.max(y + 50, 660);
      doc.moveTo(50, payTop - 10).lineTo(545, payTop - 10).strokeColor("#cccccc").stroke();
      doc.font("Helvetica-Bold").fontSize(11).text("Betalingsinformasjon", 50, payTop);
      doc.font("Helvetica").fontSize(10);
      const payLines: string[] = [];
      if (input.company.bankAccount) payLines.push(`Konto: ${input.company.bankAccount}`);
      if (input.company.iban) payLines.push(`IBAN: ${input.company.iban}`);
      if (input.company.bic) payLines.push(`BIC: ${input.company.bic}`);
      payLines.push(`KID: ${input.kid}`);
      const payAmtParens = fmtDisplayParens(
        input.totalIncVat,
        input.invoice.currency || "NOK",
        input.displayCurrency,
        input.rates,
      );
      payLines.push(`Beløp: kr ${fmtNok(input.totalIncVat)}${payAmtParens}`);
      payLines.push(`Forfall: ${fmtDate(input.dueAt)}`);
      // Task #1601 — kurs-arkivlinje: én linje med eksakt rate, kilde
      // og effective_date som ble brukt for konverteringen. Lar revisor
      // krysspeile fakturaen tilbake til kursraden i Valuta og språk →
      // Kurser uten å gjette.
      if (input.displayRate) {
        const r = input.displayRate;
        const rateNum = Number(r.rate);
        const rateFmt = Number.isFinite(rateNum) ? rateNum.toFixed(4) : r.rate;
        const note = r.isExactDate
          ? `${r.effectiveDate} · ${r.source}`
          : `nærmeste tidligere ${r.effectiveDate} · ${r.source} (ingen kurs registrert ${r.orderDate})`;
        payLines.push(`Kurs: 1 ${r.base} = ${rateFmt} ${r.quote} — ${note}`);
      }
      doc.text(payLines.join("\n"), 50, payTop + 16);

      if (input.freeTextNote && input.freeTextNote.trim().length > 0) {
        doc.font("Helvetica-Oblique").fontSize(9).fillColor("#444444")
          .text(input.freeTextNote, 50, payTop + 110, { width: 495 });
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
