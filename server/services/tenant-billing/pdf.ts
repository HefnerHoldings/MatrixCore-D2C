// Task #486 — PDF-generator for plattform-fakturaer (vi → kunde-eier).
// Egen mal fra ordre-fakturaen (server/services/billing/pdf.ts) fordi
// inn-data er enklere (line-items er kvote-base + overstigning) og vi
// trenger ikke MVA-spesifikasjon per land/OSS-merking.

import PDFDocument from "pdfkit";
import type { CompanyProfile, TenantInvoice, TenantInvoiceLineItem, Front } from "@shared/schema";

export interface TenantInvoicePdfInput {
  invoice: TenantInvoice;
  invoiceNumber: string;
  // Vi (plattform-leverandøren).
  issuer: CompanyProfile;
  // Kunden (front-eier).
  recipient: {
    name: string;
    address?: string | null;
    zipCode?: string | null;
    city?: string | null;
    country?: string | null;
    email?: string | null;
    orgNumber?: string | null;
  };
  front: Pick<Front, "id" | "slug" | "name">;
  planLabel: string;
  period: string; // YYYY-MM
  lineItems: TenantInvoiceLineItem[];
  baseAmountOre: number;
  overageAmountOre: number;
  totalAmountOre: number;
  issuedAt: Date;
  dueAt: Date;
}

function fmtNok(ore: number): string {
  return new Intl.NumberFormat("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .format(ore / 100);
}

function fmtDate(d: Date): string {
  return new Intl.DateTimeFormat("nb-NO", { dateStyle: "long" }).format(d);
}

function periodLabel(period: string): string {
  // YYYY-MM → "Måned åååå"
  const [y, m] = period.split("-").map((s) => parseInt(s, 10));
  if (!y || !m) return period;
  const months = ["januar", "februar", "mars", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "desember"];
  return `${months[m - 1]} ${y}`;
}

export async function generateTenantInvoicePdf(input: TenantInvoicePdfInput): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: "A4", margin: 50 });
      const chunks: Buffer[] = [];
      doc.on("data", (c: Buffer) => chunks.push(c));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);

      // ===== HEADER — utsteder =====
      doc.font("Helvetica-Bold").fontSize(16).text(input.issuer.name, 50, 50);
      doc.font("Helvetica").fontSize(9).fillColor("#555555");
      const issuerLines = [
        input.issuer.legalName && input.issuer.legalName !== input.issuer.name ? input.issuer.legalName : null,
        input.issuer.orgNumber ? `Org.nr: ${input.issuer.orgNumber}` : null,
        input.issuer.vatNumber ? `MVA: ${input.issuer.vatNumber}` : null,
      ].filter(Boolean) as string[];
      doc.text(issuerLines.join("\n"), 50, 70);
      doc.fillColor("#000000");

      // ===== TOP-RIGHT: faktura-meta =====
      doc.font("Helvetica-Bold").fontSize(18).text("Plattform-faktura", 350, 50, { align: "right", width: 195 });
      doc.font("Helvetica").fontSize(10);
      doc.text(`Nummer: ${input.invoiceNumber}`, 350, 78, { align: "right", width: 195 });
      doc.text(`Periode: ${periodLabel(input.period)}`, 350, 92, { align: "right", width: 195 });
      doc.text(`Utstedt: ${fmtDate(input.issuedAt)}`, 350, 106, { align: "right", width: 195 });
      doc.text(`Forfall: ${fmtDate(input.dueAt)}`, 350, 120, { align: "right", width: 195 });

      doc.moveTo(50, 160).lineTo(545, 160).strokeColor("#cccccc").stroke();

      // ===== MOTTAKER =====
      doc.font("Helvetica-Bold").fontSize(10).text("Faktureres til:", 50, 180);
      doc.font("Helvetica").fontSize(10);
      const recLines: string[] = [
        input.recipient.name,
        input.recipient.address ?? null,
        [input.recipient.zipCode, input.recipient.city].filter(Boolean).join(" ") || null,
        input.recipient.country && input.recipient.country !== "NO" ? input.recipient.country : null,
        input.recipient.orgNumber ? `Org.nr: ${input.recipient.orgNumber}` : null,
        input.recipient.email,
      ].filter((s): s is string => Boolean(s && s.trim()));
      doc.text(recLines.join("\n"), 50, 195);

      // ===== FRONT-DETALJ =====
      doc.font("Helvetica-Bold").fontSize(10).text("Front:", 350, 180, { width: 195 });
      doc.font("Helvetica").fontSize(10);
      doc.text(`${input.front.name}\n(${input.front.slug})\nPlan: ${input.planLabel}`, 350, 195, { width: 195 });

      // ===== LINJE-TABELL =====
      const tableTop = 290;
      doc.font("Helvetica-Bold").fontSize(9);
      doc.text("Beskrivelse", 50, tableTop);
      doc.text("Antall", 320, tableTop, { width: 60, align: "right" });
      doc.text("Pris", 385, tableTop, { width: 70, align: "right" });
      doc.text("Sum", 460, tableTop, { width: 85, align: "right" });
      doc.moveTo(50, tableTop + 14).lineTo(545, tableTop + 14).stroke();

      doc.font("Helvetica").fontSize(9);
      let y = tableTop + 22;
      for (const line of input.lineItems) {
        doc.text(line.description, 50, y, { width: 260 });
        doc.text(line.quantity ? String(line.quantity) : "—", 320, y, { width: 60, align: "right" });
        doc.text(`kr ${fmtNok(line.unitPriceOre)}`, 385, y, { width: 70, align: "right" });
        doc.text(`kr ${fmtNok(line.amountOre)}`, 460, y, { width: 85, align: "right" });
        y += 18;
      }

      // ===== SUMS =====
      y += 10;
      doc.moveTo(50, y).lineTo(545, y).strokeColor("#cccccc").stroke();
      y += 10;
      doc.font("Helvetica").fontSize(10);
      doc.text("Plan-grunnpris:", 340, y, { width: 120, align: "right" });
      doc.text(`kr ${fmtNok(input.baseAmountOre)}`, 460, y, { width: 85, align: "right" });
      y += 14;
      doc.text("Overstigning:", 340, y, { width: 120, align: "right" });
      doc.text(`kr ${fmtNok(input.overageAmountOre)}`, 460, y, { width: 85, align: "right" });
      y += 18;
      doc.font("Helvetica-Bold").fontSize(13);
      doc.text("Å BETALE:", 340, y, { width: 120, align: "right" });
      doc.text(`kr ${fmtNok(input.totalAmountOre)}`, 460, y, { width: 85, align: "right" });

      // ===== BETALING =====
      const payTop = Math.max(y + 60, 650);
      doc.moveTo(50, payTop - 10).lineTo(545, payTop - 10).strokeColor("#cccccc").stroke();
      doc.font("Helvetica-Bold").fontSize(11).text("Betalingsinformasjon", 50, payTop);
      doc.font("Helvetica").fontSize(10);
      const payLines: string[] = [];
      if (input.issuer.bankAccount) payLines.push(`Konto: ${input.issuer.bankAccount}`);
      if (input.issuer.iban) payLines.push(`IBAN: ${input.issuer.iban}`);
      if (input.issuer.bic) payLines.push(`BIC: ${input.issuer.bic}`);
      payLines.push(`Beløp: kr ${fmtNok(input.totalAmountOre)}`);
      payLines.push(`Forfall: ${fmtDate(input.dueAt)}`);
      payLines.push(`Merknad: ${input.invoiceNumber} – ${periodLabel(input.period)}`);
      doc.text(payLines.join("\n"), 50, payTop + 16);

      doc.font("Helvetica-Oblique").fontSize(8).fillColor("#666666")
        .text(
          "Plattform-faktura for SaaS-tjenester. Spørsmål? Svar på denne e-posten.",
          50, payTop + 110, { width: 495 },
        );

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
