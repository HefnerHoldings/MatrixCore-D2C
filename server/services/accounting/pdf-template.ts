// PDF-mal for regnskaps-rapporter. Bruker pdfkit (samme som
// faktura-PDF-ene). Hver rapport-type har sin egen `render`-funksjon
// som tar inn en JSON-rapport og returnerer en Buffer.

import PDFDocument from "pdfkit";
import type {
  RestkontrollReport, AgingReport, VatBasisReport,
  SalesJournalReport, CustomerLedgerExport, PeriodCloseReport,
} from "./report-service";

function fmtNok(ore: number): string {
  return (ore / 100).toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDate(d: Date | string | null): string {
  if (!d) return "";
  const date = typeof d === "string" ? new Date(d) : d;
  if (isNaN(date.getTime())) return typeof d === "string" ? d : "";
  return `${String(date.getDate()).padStart(2, "0")}.${String(date.getMonth() + 1).padStart(2, "0")}.${date.getFullYear()}`;
}

function statusLabel(s: string | null): string {
  switch (s) {
    case "issued":         return "Utstedt";
    case "paid":           return "Betalt";
    case "overdue":        return "Forfalt";
    case "reminder_sent":  return "Purret";
    case "inkasso":        return "Inkasso";
    case "cancelled":      return "Kreditert";
    default:               return s ?? "";
  }
}

function withDoc(build: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 40 });
    const chunks: Buffer[] = [];
    doc.on("data", (c) => chunks.push(c as Buffer));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    try {
      build(doc);
      doc.end();
    } catch (err) { reject(err); }
  });
}

function header(doc: PDFKit.PDFDocument, title: string, meta: { generatedAt: string; periodSpec?: string; asOf?: string; company: { name: string; orgNumber: string | null } }) {
  doc.fontSize(14).font("Helvetica-Bold").text(meta.company.name, { continued: false });
  if (meta.company.orgNumber) doc.fontSize(8).font("Helvetica").text(`Org.nr: ${meta.company.orgNumber}`);
  doc.moveDown(0.4);
  doc.fontSize(16).font("Helvetica-Bold").text(title);
  doc.fontSize(8).font("Helvetica").fillColor("#666");
  const subParts: string[] = [];
  if (meta.periodSpec) subParts.push(`Periode: ${meta.periodSpec}`);
  if (meta.asOf) subParts.push(`Per: ${meta.asOf}`);
  subParts.push(`Generert: ${new Date(meta.generatedAt).toLocaleString("nb-NO")}`);
  doc.text(subParts.join("   |   "));
  doc.fillColor("#000").moveDown(0.7);
  doc.strokeColor("#ccc").lineWidth(0.5).moveTo(doc.page.margins.left, doc.y).lineTo(doc.page.width - doc.page.margins.right, doc.y).stroke();
  doc.moveDown(0.5);
}

function footer(doc: PDFKit.PDFDocument) {
  const y = doc.page.height - 30;
  doc.fontSize(7).fillColor("#999").text(
    `MatrixCore — generert ${new Date().toLocaleString("nb-NO")}`,
    doc.page.margins.left, y, { width: doc.page.width - doc.page.margins.left - doc.page.margins.right, align: "center" },
  );
  doc.fillColor("#000");
}

function tableHeader(doc: PDFKit.PDFDocument, cols: Array<{ label: string; width: number; align?: "left" | "right" | "center" }>) {
  const startX = doc.page.margins.left;
  const y = doc.y;
  doc.fontSize(8).font("Helvetica-Bold").fillColor("#444");
  let x = startX;
  for (const c of cols) {
    doc.text(c.label, x, y, { width: c.width, align: c.align ?? "left" });
    x += c.width;
  }
  doc.moveDown(0.3);
  doc.strokeColor("#999").lineWidth(0.4).moveTo(startX, doc.y).lineTo(doc.page.width - doc.page.margins.right, doc.y).stroke();
  doc.moveDown(0.2);
  doc.fillColor("#000");
}

function tableRow(doc: PDFKit.PDFDocument, cols: Array<{ width: number; align?: "left" | "right" | "center" }>, values: string[]) {
  const startX = doc.page.margins.left;
  const y = doc.y;
  doc.fontSize(8).font("Helvetica");
  let x = startX;
  for (let i = 0; i < cols.length; i++) {
    doc.text(values[i] ?? "", x, y, { width: cols[i].width, align: cols[i].align ?? "left" });
    x += cols[i].width;
  }
  const heights = cols.map((c, i) => doc.heightOfString(values[i] ?? "", { width: c.width }));
  doc.y = y + Math.max(...heights, 10) + 1;
}

function ensureRoom(doc: PDFKit.PDFDocument, lines = 4) {
  if (doc.y + lines * 10 > doc.page.height - 50) {
    doc.addPage();
  }
}

// =====================================================================
// 1. Restkontroll
// =====================================================================
export async function renderRestkontrollPdf(report: RestkontrollReport): Promise<Buffer> {
  return withDoc((doc) => {
    header(doc, "Restkontroll", { ...report.meta, asOf: report.asOf });
    const cols = [
      { label: "Faktura",   width: 70 },
      { label: "Forfall",   width: 60 },
      { label: "Kunde",     width: 180 },
      { label: "Alder",     width: 50, align: "right" as const },
      { label: "Bucket",    width: 55 },
      { label: "Utestående",width: 100, align: "right" as const },
    ];
    tableHeader(doc, cols);
    for (const r of report.rows) {
      ensureRoom(doc);
      tableRow(doc, cols, [
        r.invoiceNumber ?? r.invoiceId.slice(0, 8),
        fmtDate(r.dueAt),
        r.customerName ?? "—",
        String(r.ageDays),
        r.bucket,
        fmtNok(r.outstanding),
      ]);
    }
    doc.moveDown(0.5);
    doc.strokeColor("#000").lineWidth(0.6).moveTo(doc.page.margins.left, doc.y).lineTo(doc.page.width - doc.page.margins.right, doc.y).stroke();
    doc.moveDown(0.3);
    doc.fontSize(9).font("Helvetica-Bold").text(`Sum utestående: kr ${fmtNok(report.totalOutstanding)}`, { align: "right" });
    footer(doc);
  });
}

// =====================================================================
// 2. Aldersfordeling
// =====================================================================
export async function renderAgingPdf(report: AgingReport): Promise<Buffer> {
  return withDoc((doc) => {
    header(doc, "Aldersfordeling kundefordringer", { ...report.meta, asOf: report.asOf });
    const cols = [
      { label: "Kunde",    width: 180 },
      { label: "0-30",     width: 70, align: "right" as const },
      { label: "31-60",    width: 70, align: "right" as const },
      { label: "61-90",    width: 70, align: "right" as const },
      { label: "91+",      width: 70, align: "right" as const },
      { label: "Total",    width: 75, align: "right" as const },
    ];
    tableHeader(doc, cols);
    for (const c of report.byCustomer) {
      ensureRoom(doc);
      tableRow(doc, cols, [
        c.customerName ?? "Ukjent",
        fmtNok(c.bucket0_30),
        fmtNok(c.bucket31_60),
        fmtNok(c.bucket61_90),
        fmtNok(c.bucket91plus),
        fmtNok(c.total),
      ]);
    }
    doc.moveDown(0.5);
    doc.strokeColor("#000").lineWidth(0.6).moveTo(doc.page.margins.left, doc.y).lineTo(doc.page.width - doc.page.margins.right, doc.y).stroke();
    doc.moveDown(0.3);
    doc.fontSize(9).font("Helvetica-Bold");
    tableRow(doc, cols, [
      "SUM",
      fmtNok(report.totals.bucket0_30),
      fmtNok(report.totals.bucket31_60),
      fmtNok(report.totals.bucket61_90),
      fmtNok(report.totals.bucket91plus),
      fmtNok(report.totals.grandTotal),
    ]);
    footer(doc);
  });
}

// =====================================================================
// 3. MVA-grunnlag
// =====================================================================
export async function renderVatBasisPdf(report: VatBasisReport): Promise<Buffer> {
  return withDoc((doc) => {
    header(doc, "MVA-grunnlag", { ...report.meta, periodSpec: report.period.label });
    const cols = [
      { label: "Sats",          width: 80 },
      { label: "Salgskonto",    width: 90 },
      { label: "MVA-konto",     width: 90 },
      { label: "Grunnlag",      width: 110, align: "right" as const },
      { label: "Utgående mva",  width: 110, align: "right" as const },
    ];
    tableHeader(doc, cols);
    for (const r of report.rows) {
      tableRow(doc, cols, [
        r.label,
        r.salesAccount,
        r.vatAccount ?? "—",
        fmtNok(r.base),
        fmtNok(r.vatAmount),
      ]);
    }
    doc.moveDown(0.5);
    doc.strokeColor("#000").lineWidth(0.6).moveTo(doc.page.margins.left, doc.y).lineTo(doc.page.width - doc.page.margins.right, doc.y).stroke();
    doc.moveDown(0.3);
    doc.fontSize(9).font("Helvetica-Bold");
    tableRow(doc, cols, ["SUM", "", "", fmtNok(report.totalBase), fmtNok(report.totalVat)]);
    doc.moveDown(0.6);
    doc.fontSize(7).fillColor("#666").text(
      "Beløpene tilsvarer postene 1-9 i MVA-meldingen. Levér terminoppgaven manuelt eller via regnskapsfører.",
      { width: 500 },
    );
    doc.fillColor("#000");
    footer(doc);
  });
}

// =====================================================================
// 4. Salgsjournal
// =====================================================================
export async function renderSalesJournalPdf(report: SalesJournalReport): Promise<Buffer> {
  return withDoc((doc) => {
    header(doc, "Salgsjournal", { ...report.meta, periodSpec: report.period.label });
    const cols = [
      { label: "Faktura", width: 70 },
      { label: "Dato",    width: 60 },
      { label: "Kunde",   width: 150 },
      { label: "Status",  width: 55 },
      { label: "Eks mva", width: 75, align: "right" as const },
      { label: "Mva",     width: 60, align: "right" as const },
      { label: "Total",   width: 75, align: "right" as const },
    ];
    tableHeader(doc, cols);
    for (const r of report.rows) {
      ensureRoom(doc);
      tableRow(doc, cols, [
        r.invoiceNumber ?? r.invoiceId.slice(0, 8),
        fmtDate(r.issuedAt),
        r.customerName ?? "—",
        statusLabel(r.status),
        fmtNok(r.amountExVat),
        fmtNok(r.vatAmount),
        fmtNok(r.amountIncVat),
      ]);
    }
    doc.moveDown(0.5);
    doc.strokeColor("#000").lineWidth(0.6).moveTo(doc.page.margins.left, doc.y).lineTo(doc.page.width - doc.page.margins.right, doc.y).stroke();
    doc.moveDown(0.3);
    doc.fontSize(9).font("Helvetica-Bold");
    tableRow(doc, cols, [
      `SUM (${report.totals.invoiceCount} fakturaer)`, "", "", "",
      fmtNok(report.totals.amountExVat),
      fmtNok(report.totals.vatAmount),
      fmtNok(report.totals.amountIncVat),
    ]);
    footer(doc);
  });
}

// =====================================================================
// 5. Kundespesifikasjon
// =====================================================================
export async function renderCustomerLedgerPdf(report: CustomerLedgerExport): Promise<Buffer> {
  return withDoc((doc) => {
    header(doc, `Kundespesifikasjon — ${report.customer.name}`, { ...report.meta, periodSpec: report.period.label });
    doc.fontSize(8).fillColor("#666");
    const ident: string[] = [];
    if (report.customer.email) ident.push(`E-post: ${report.customer.email}`);
    if (report.customer.phone) ident.push(`Tlf: ${report.customer.phone}`);
    if (ident.length) doc.text(ident.join("   |   "));
    doc.fillColor("#000").moveDown(0.5);
    doc.fontSize(9).font("Helvetica-Bold").text(`Inngående balanse: kr ${fmtNok(report.openingBalance)}`);
    doc.moveDown(0.4);
    const cols = [
      { label: "Dato",       width: 60 },
      { label: "Type",       width: 70 },
      { label: "Referanse",  width: 90 },
      { label: "Beskrivelse",width: 150 },
      { label: "Debet",      width: 70, align: "right" as const },
      { label: "Kredit",     width: 70, align: "right" as const },
      { label: "Saldo",      width: 70, align: "right" as const },
    ];
    tableHeader(doc, cols);
    for (const m of report.movements) {
      ensureRoom(doc);
      tableRow(doc, cols, [
        m.date, m.type, m.reference ?? "", m.description ?? "",
        m.debit ? fmtNok(m.debit) : "",
        m.credit ? fmtNok(m.credit) : "",
        fmtNok(m.runningBalance),
      ]);
    }
    doc.moveDown(0.5);
    doc.strokeColor("#000").lineWidth(0.6).moveTo(doc.page.margins.left, doc.y).lineTo(doc.page.width - doc.page.margins.right, doc.y).stroke();
    doc.moveDown(0.3);
    doc.fontSize(9).font("Helvetica-Bold").text(`Utgående balanse: kr ${fmtNok(report.closingBalance)}`, { align: "right" });
    footer(doc);
  });
}

// =====================================================================
// 6. Periodeavslutning (samle-bilag)
// =====================================================================
export async function renderPeriodClosePdf(report: PeriodCloseReport): Promise<Buffer> {
  return withDoc((doc) => {
    header(doc, "Periodeavslutning — samle-bilag", { ...report.meta, periodSpec: report.period });
    doc.fontSize(8).fillColor("#666").text(
      `Status: ${report.status ?? "ingen periode opprettet"}   |   Bilag: ${report.vouchers.length}   |   Aggregater: ${report.aggregates.length}`,
    );
    doc.fillColor("#000").moveDown(0.6);

    // Aggregert per konto
    doc.fontSize(11).font("Helvetica-Bold").text("Aggregert pr. konto");
    doc.moveDown(0.3);
    const aggCols = [
      { label: "Konto",       width: 70 },
      { label: "Front (dim)", width: 110 },
      { label: "Debet",       width: 100, align: "right" as const },
      { label: "Kredit",      width: 100, align: "right" as const },
      { label: "Antall rader",width: 80, align: "right" as const },
    ];
    tableHeader(doc, aggCols);
    for (const a of report.aggregates) {
      ensureRoom(doc);
      tableRow(doc, aggCols, [
        a.account, a.dimensionFront ?? "—",
        fmtNok(a.totalDebit), fmtNok(a.totalCredit), String(a.entryCount),
      ]);
    }
    doc.moveDown(0.5);
    doc.strokeColor("#000").lineWidth(0.6).moveTo(doc.page.margins.left, doc.y).lineTo(doc.page.width - doc.page.margins.right, doc.y).stroke();
    doc.moveDown(0.3);
    doc.fontSize(9).font("Helvetica-Bold").text(
      `Kontrollsum: debet ${fmtNok(report.controlSum.totalDebit)}  =  kredit ${fmtNok(report.controlSum.totalCredit)}  ${report.controlSum.balanced ? "✓ balansert" : "✗ ikke balansert"}`,
      { align: "right" },
    );
    doc.fillColor(report.controlSum.balanced ? "#0a7a2f" : "#b91c1c");
    doc.moveDown(0.5);
    doc.fillColor("#000");
    footer(doc);
  });
}

// =====================================================================
// CSV-formattere (én per rapport)
// =====================================================================
function csvEscape(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = String(v);
  if (s.includes(";") || s.includes('"') || s.includes("\n")) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function renderRestkontrollCsv(r: RestkontrollReport): string {
  const lines = ["faktura;forfall;kunde;alder_dager;bucket;utestaaende_nok"];
  for (const row of r.rows) {
    lines.push([
      csvEscape(row.invoiceNumber ?? row.invoiceId),
      csvEscape(row.dueAt ? new Date(row.dueAt).toISOString().slice(0, 10) : ""),
      csvEscape(row.customerName ?? ""),
      row.ageDays, row.bucket,
      (row.outstanding / 100).toFixed(2),
    ].join(";"));
  }
  lines.push(`SUM;;;;;${(r.totalOutstanding / 100).toFixed(2)}`);
  return lines.join("\n");
}

export function renderAgingCsv(r: AgingReport): string {
  const lines = ["kunde;0-30;31-60;61-90;91+;total"];
  for (const c of r.byCustomer) {
    lines.push([
      csvEscape(c.customerName ?? ""),
      (c.bucket0_30 / 100).toFixed(2),
      (c.bucket31_60 / 100).toFixed(2),
      (c.bucket61_90 / 100).toFixed(2),
      (c.bucket91plus / 100).toFixed(2),
      (c.total / 100).toFixed(2),
    ].join(";"));
  }
  lines.push([
    "SUM",
    (r.totals.bucket0_30 / 100).toFixed(2),
    (r.totals.bucket31_60 / 100).toFixed(2),
    (r.totals.bucket61_90 / 100).toFixed(2),
    (r.totals.bucket91plus / 100).toFixed(2),
    (r.totals.grandTotal / 100).toFixed(2),
  ].join(";"));
  return lines.join("\n");
}

export function renderVatBasisCsv(r: VatBasisReport): string {
  const lines = ["sats;salgskonto;mva_konto;grunnlag_nok;utgaende_mva_nok"];
  for (const row of r.rows) {
    lines.push([
      row.label, row.salesAccount, row.vatAccount ?? "",
      (row.base / 100).toFixed(2), (row.vatAmount / 100).toFixed(2),
    ].join(";"));
  }
  lines.push(["SUM", "", "", (r.totalBase / 100).toFixed(2), (r.totalVat / 100).toFixed(2)].join(";"));
  return lines.join("\n");
}

export function renderSalesJournalCsv(r: SalesJournalReport): string {
  const lines = ["faktura;dato;kunde;status;eks_mva;mva;total;betalt"];
  for (const row of r.rows) {
    lines.push([
      csvEscape(row.invoiceNumber ?? row.invoiceId),
      csvEscape(row.issuedAt ? new Date(row.issuedAt).toISOString().slice(0, 10) : ""),
      csvEscape(row.customerName ?? ""),
      csvEscape(row.status ?? ""),
      (row.amountExVat / 100).toFixed(2),
      (row.vatAmount / 100).toFixed(2),
      (row.amountIncVat / 100).toFixed(2),
      csvEscape(row.paidAt ? new Date(row.paidAt).toISOString().slice(0, 10) : ""),
    ].join(";"));
  }
  lines.push([
    `SUM (${r.totals.invoiceCount})`, "", "", "",
    (r.totals.amountExVat / 100).toFixed(2),
    (r.totals.vatAmount / 100).toFixed(2),
    (r.totals.amountIncVat / 100).toFixed(2),
    "",
  ].join(";"));
  return lines.join("\n");
}

export function renderCustomerLedgerCsv(r: CustomerLedgerExport): string {
  const lines = ["dato;type;referanse;beskrivelse;debet;kredit;saldo"];
  lines.push(["IB", "", "", "Inngående balanse", "", "", (r.openingBalance / 100).toFixed(2)].join(";"));
  for (const m of r.movements) {
    lines.push([
      m.date, m.type, csvEscape(m.reference ?? ""), csvEscape(m.description ?? ""),
      m.debit ? (m.debit / 100).toFixed(2) : "",
      m.credit ? (m.credit / 100).toFixed(2) : "",
      (m.runningBalance / 100).toFixed(2),
    ].join(";"));
  }
  lines.push(["UB", "", "", "Utgående balanse", "", "", (r.closingBalance / 100).toFixed(2)].join(";"));
  return lines.join("\n");
}

export function renderPeriodCloseCsv(r: PeriodCloseReport): string {
  const lines = ["voucher;dato;konto;debet;kredit;beskrivelse;dimensjon_front;faktura_id"];
  for (const v of r.vouchers) {
    for (const l of v.lines) {
      lines.push([
        csvEscape(v.voucherNumber), v.date, l.account,
        (l.debit / 100).toFixed(2), (l.credit / 100).toFixed(2),
        csvEscape(l.description ?? ""), csvEscape(l.dimensionFront ?? ""), csvEscape(l.invoiceId ?? ""),
      ].join(";"));
    }
  }
  lines.push([
    "SUM", "", "",
    (r.controlSum.totalDebit / 100).toFixed(2),
    (r.controlSum.totalCredit / 100).toFixed(2),
    r.controlSum.balanced ? "balansert" : "AVVIK", "", "",
  ].join(";"));
  return lines.join("\n");
}
