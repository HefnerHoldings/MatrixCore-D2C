// Task #1599 — kvittering for gavekort-bruk.
//
// Genererer CSV/PDF-eksport av transaksjonshistorikken for ett
// gavekort, slik at kunder selv kan arkivere dokumentasjon for
// regnskap eller dele med en gave-mottaker. PDF-en bruker samme
// pdfkit-baserte oppsett som faktura-PDF-ene
// (`server/services/billing/pdf.ts`) slik at kvitteringene har et
// konsistent visuelt språk.

import PDFDocument from "pdfkit";
import type { GiftCardTransaction, CompanyProfile } from "@shared/schema";
import { maskCode, normalizeGiftCardCode } from "./gift-card-balance-service";

// Filename-safe token avledet fra gavekort-koden — bare prefiksen før
// maskeringen brukes (GC-XXXX) slik at filnavnet ikke avslører hele
// koden hvis kunden lagrer eller deler PDF-en.
export function maskFilenameToken(code: string): string {
  const n = normalizeGiftCardCode(code);
  if (n.length <= 7) return "GC";
  return n.slice(0, 7).replace(/[^A-Z0-9-]/g, "");
}

export type GiftCardReceiptKind = GiftCardTransaction["kind"];

const KIND_LABEL: Record<GiftCardReceiptKind, string> = {
  issue: "Utstedt",
  redeem: "Brukt",
  refund: "Refundert",
  adjust: "Justert",
  void: "Annullert",
  expire: "Utløpt",
};

export interface ReceiptTransaction {
  id: string;
  kind: GiftCardReceiptKind;
  amountOre: number;
  balanceAfterOre: number;
  orderRef: string | null;
  note: string | null;
  createdAt: Date | string;
}

export interface ReceiptCard {
  id: string;
  code: string;
  initialBalanceOre: number;
  currentBalanceOre: number;
  status: string;
  issuedAt: Date | string | null;
  expiresAt: Date | string | null;
}

export interface ReceiptCustomer {
  name: string | null;
  email: string | null;
}

function fmtNok(ore: number): string {
  const kr = ore / 100;
  return kr.toLocaleString("nb-NO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fmtSignedNok(ore: number): string {
  const sign = ore < 0 ? "-" : ore > 0 ? "+" : "";
  return `${sign}${fmtNok(Math.abs(ore))}`;
}

function toDate(v: Date | string | null | undefined): Date | null {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

function fmtDate(d: Date): string {
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}.${mm}.${d.getFullYear()}`;
}

function fmtDateTime(d: Date): string {
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${fmtDate(d)} ${hh}:${mi}`;
}

// CSV-escape: dobbeltsiterer alltid og dobler interne anførselstegn
// slik at kommaer/linjeskift/sitat-tegn i felt ikke ødelegger raden
// for Excel/Numbers/LibreOffice.
function csvCell(v: string | number | null | undefined): string {
  const s = v == null ? "" : String(v);
  return `"${s.replace(/"/g, '""')}"`;
}

export function buildGiftCardReceiptCsv(
  card: ReceiptCard,
  txs: ReceiptTransaction[],
): string {
  // Sortér eldste først i CSV slik at saldo-kolonnen leses kronologisk
  // og lar regnskapsbruk avstemme uten å snu rekkefølgen.
  const sorted = [...txs].sort((a, b) => {
    const ad = toDate(a.createdAt)?.getTime() ?? 0;
    const bd = toDate(b.createdAt)?.getTime() ?? 0;
    return ad - bd;
  });
  const header = [
    "Dato",
    "Type",
    "Beløp (kr)",
    "Saldo etter (kr)",
    "Ordre-ref",
    "Notat",
  ];
  const lines: string[] = [];
  lines.push(`# Gavekort: ${maskCode(card.code)}`);
  const issuedAt = toDate(card.issuedAt);
  const expiresAt = toDate(card.expiresAt);
  if (issuedAt) lines.push(`# Utstedt: ${fmtDate(issuedAt)}`);
  if (expiresAt) lines.push(`# Gyldig til: ${fmtDate(expiresAt)}`);
  lines.push(`# Opprinnelig saldo: ${fmtNok(card.initialBalanceOre)} kr`);
  lines.push(`# Nåværende saldo: ${fmtNok(card.currentBalanceOre)} kr`);
  lines.push("");
  lines.push(header.map(csvCell).join(","));
  for (const t of sorted) {
    const dt = toDate(t.createdAt);
    lines.push([
      csvCell(dt ? fmtDateTime(dt) : ""),
      csvCell(KIND_LABEL[t.kind] ?? t.kind),
      csvCell(fmtSignedNok(t.amountOre)),
      csvCell(fmtNok(t.balanceAfterOre)),
      csvCell(t.orderRef ?? ""),
      csvCell(t.note ?? ""),
    ].join(","));
  }
  // Trailing newline gjør at noen verktøy (gnu sort, awk) ikke kutter
  // siste rad.
  return lines.join("\n") + "\n";
}

export interface BuildPdfInput {
  card: ReceiptCard;
  txs: ReceiptTransaction[];
  company: Pick<CompanyProfile, "name" | "legalName" | "address" | "postalCode" | "city" | "country" | "orgNumber" | "email" | "phone" | "vatRegistered"> | null;
  customer: ReceiptCustomer;
}

export async function buildGiftCardReceiptPdf(input: BuildPdfInput): Promise<Buffer> {
  const { card, customer, company } = input;
  // Eldste først — samme rekkefølge som CSV slik at kvitteringen
  // leses som en kontoutskrift.
  const txs = [...input.txs].sort((a, b) => {
    const ad = toDate(a.createdAt)?.getTime() ?? 0;
    const bd = toDate(b.createdAt)?.getTime() ?? 0;
    return ad - bd;
  });

  return await new Promise<Buffer>((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: "A4", margin: 50 });
      const chunks: Buffer[] = [];
      doc.on("data", (c) => chunks.push(c as Buffer));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);

      // ===== Avsender =====
      if (company?.name) {
        doc.fontSize(18).font("Helvetica-Bold").text(company.name, { align: "left" });
        doc.fontSize(9).font("Helvetica");
        const lines: string[] = [];
        if (company.legalName && company.legalName !== company.name) lines.push(company.legalName);
        if (company.address) lines.push(company.address);
        const cityLine = [company.postalCode, company.city].filter(Boolean).join(" ");
        if (cityLine) lines.push(cityLine);
        if (company.country && company.country !== "NO") lines.push(company.country);
        if (company.orgNumber) {
          const vatTag = company.vatRegistered ? " MVA" : "";
          lines.push(`Org.nr: ${company.orgNumber}${vatTag}`);
        }
        if (company.email) lines.push(`E-post: ${company.email}`);
        if (company.phone) lines.push(`Telefon: ${company.phone}`);
        doc.text(lines.join("\n"));
      }

      doc.font("Helvetica-Bold").fontSize(22)
        .text("KVITTERING", 400, 50, { align: "right", width: 145 });
      doc.font("Helvetica").fontSize(10)
        .text("Gavekort-bruk", 400, 80, { align: "right", width: 145 })
        .text(`Utskrift: ${fmtDate(new Date())}`, 400, 95, { align: "right", width: 145 });

      doc.moveTo(50, 180).lineTo(545, 180).strokeColor("#cccccc").stroke();

      // ===== Kunde + kort-detaljer =====
      doc.fontSize(10).font("Helvetica-Bold").fillColor("#000000").text("Kunde", 50, 195);
      doc.font("Helvetica").fontSize(10);
      const custLines = [customer.name, customer.email].filter(Boolean) as string[];
      doc.text(custLines.length > 0 ? custLines.join("\n") : "—", 50, 210);

      doc.font("Helvetica-Bold").fontSize(10).text("Gavekort", 320, 195);
      doc.font("Helvetica").fontSize(10);
      const issuedAt = toDate(card.issuedAt);
      const expiresAt = toDate(card.expiresAt);
      const cardLines = [
        `Kode: ${maskCode(card.code)}`,
        `Opprinnelig saldo: kr ${fmtNok(card.initialBalanceOre)}`,
        `Nåværende saldo: kr ${fmtNok(card.currentBalanceOre)}`,
        issuedAt ? `Utstedt: ${fmtDate(issuedAt)}` : null,
        expiresAt ? `Gyldig til: ${fmtDate(expiresAt)}` : null,
      ].filter(Boolean) as string[];
      doc.text(cardLines.join("\n"), 320, 210, { width: 225 });

      // ===== Transaksjons-tabell =====
      const tableTop = 320;
      doc.font("Helvetica-Bold").fontSize(9);
      doc.text("Dato", 50, tableTop, { width: 95 });
      doc.text("Type", 150, tableTop, { width: 80 });
      doc.text("Ordre-ref", 235, tableTop, { width: 120 });
      doc.text("Beløp", 360, tableTop, { width: 85, align: "right" });
      doc.text("Saldo etter", 450, tableTop, { width: 95, align: "right" });
      doc.moveTo(50, tableTop + 14).lineTo(545, tableTop + 14).stroke();

      doc.font("Helvetica").fontSize(9);
      let y = tableTop + 22;
      const pageBottom = doc.page.height - 60;
      if (txs.length === 0) {
        doc.fillColor("#666666").text("Ingen transaksjoner registrert.", 50, y, { width: 495 });
        doc.fillColor("#000000");
        y += 16;
      }
      for (const t of txs) {
        if (y > pageBottom - 20) {
          doc.addPage();
          y = 50;
        }
        const dt = toDate(t.createdAt);
        const isMinus = t.amountOre < 0;
        doc.fillColor("#000000");
        doc.text(dt ? fmtDateTime(dt) : "—", 50, y, { width: 95 });
        doc.text(KIND_LABEL[t.kind] ?? t.kind, 150, y, { width: 80 });
        doc.text(t.orderRef ? `#${t.orderRef}` : "—", 235, y, { width: 120 });
        doc.fillColor(isMinus ? "#b91c1c" : "#15803d");
        doc.text(`kr ${fmtSignedNok(t.amountOre)}`, 360, y, { width: 85, align: "right" });
        doc.fillColor("#000000");
        doc.text(`kr ${fmtNok(t.balanceAfterOre)}`, 450, y, { width: 95, align: "right" });
        y += 16;
      }

      doc.moveTo(50, y + 4).lineTo(545, y + 4).strokeColor("#cccccc").stroke();
      doc.font("Helvetica-Bold").fontSize(10).fillColor("#000000")
        .text(`Saldo: kr ${fmtNok(card.currentBalanceOre)}`, 360, y + 12, {
          width: 185, align: "right",
        });

      doc.font("Helvetica-Oblique").fontSize(8).fillColor("#555555")
        .text(
          "Dette er en kvittering for bruk av gavekort. Ingen betaling er gjennomført på dette dokumentet — beløpene er trekk og påfyll på selve gavekortet.",
          50, y + 36, { width: 495 },
        );

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
