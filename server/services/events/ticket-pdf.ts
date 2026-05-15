// Task #2490 — PDF-billett-generering. Render én A4-side per billett
// med eventnavn, tid, sted, holder + QR-PNG. Brukes som vedlegg på
// bekreftelses-mailen + kan serves direkte som download fra
// /api/v1/tickets/:id/pdf.

import PDFDocument from "pdfkit";
import QRCode from "qrcode";

export interface PdfTicketInput {
  eventName: string;
  eventStartsAt: Date;
  venueName?: string | null;
  ticketTypeName: string;
  holderName: string;
  qrToken: string;
  ticketId: string;
}

function fmtDate(d: Date): string {
  return d.toLocaleString("nb-NO", { timeZone: "Europe/Oslo", dateStyle: "full", timeStyle: "short" });
}

export async function renderTicketsPdf(tickets: PdfTicketInput[]): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", margin: 48 });
  const chunks: Buffer[] = [];
  doc.on("data", (c) => chunks.push(c as Buffer));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));

  for (let i = 0; i < tickets.length; i++) {
    if (i > 0) doc.addPage();
    const t = tickets[i];
    doc.fontSize(22).text(t.eventName, { align: "center" });
    doc.moveDown(0.5);
    doc.fontSize(12).text(fmtDate(t.eventStartsAt), { align: "center" });
    if (t.venueName) doc.text(t.venueName, { align: "center" });
    doc.moveDown(1);
    doc.fontSize(14).text(t.ticketTypeName, { align: "center" });
    doc.fontSize(11).text(`Holder: ${t.holderName}`, { align: "center" });
    doc.moveDown(1);

    const qrPng = await QRCode.toBuffer(t.qrToken, { type: "png", width: 320, margin: 1 });
    const x = (doc.page.width - 280) / 2;
    doc.image(qrPng, x, doc.y, { width: 280, height: 280 });
    doc.moveDown(20);
    doc
      .fontSize(8)
      .fillColor("#666")
      .text(`Billett-id: ${t.ticketId}`, { align: "center" });
    doc.fillColor("black");
  }

  doc.end();
  return done;
}
