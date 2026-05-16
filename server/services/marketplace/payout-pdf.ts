// Task #2492 — Marketplace MVP-1: månedlig PDF-rapport pr vendor.
//
// `generatePayoutReport` lager en enkel pdfkit-basert rapport for én
// vendor-payout (gross/fee/net + linje-detaljer), laster den opp til
// privat object-storage og setter `report_pdf_key` på payout-raden.
// `getPayoutReportUrl` signerer en kortlevd nedlastings-URL.

import PDFDocument from "pdfkit";
import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import { vendors, vendorPayouts, vendorPayoutLines, type VendorPayout } from "@shared/schema";
import { logger } from "../../logger";

const TAG = "marketplace/payout-pdf";
const SIGNED_URL_TTL_SEC = 5 * 60;

function getPrivateStorageConfig(): { bucketName: string; prefix: string } {
  const dir = process.env.PRIVATE_OBJECT_DIR || "";
  if (!dir) throw new Error("PRIVATE_OBJECT_DIR ikke satt");
  const trimmed = dir.replace(/^\//, "").replace(/\/$/, "");
  const parts = trimmed.split("/");
  return { bucketName: parts[0], prefix: parts.slice(1).join("/") };
}

function formatOre(ore: number, currency: string): string {
  return `${(ore / 100).toFixed(2)} ${currency.toUpperCase()}`;
}

async function renderPdfBuffer(opts: {
  vendorName: string;
  payout: VendorPayout;
  lines: Array<{ orderId: string; productName: string; quantity: number; vendorAmountOre: number; platformCommissionOre: number }>;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 40, size: "A4" });
    const chunks: Buffer[] = [];
    doc.on("data", (c) => chunks.push(c as Buffer));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.fontSize(18).text("Vendor payout-rapport", { align: "left" });
    doc.moveDown(0.5);
    doc.fontSize(10).fillColor("#555")
      .text(`Vendor: ${opts.vendorName}`)
      .text(`Periode: ${opts.payout.periodStart.toISOString().slice(0, 10)} – ${opts.payout.periodEnd.toISOString().slice(0, 10)}`)
      .text(`Status: ${opts.payout.status}`)
      .text(`Payout-ID: ${opts.payout.id}`);
    doc.moveDown();

    doc.fontSize(12).fillColor("#000").text("Sammendrag", { underline: true });
    doc.moveDown(0.3);
    doc.fontSize(10)
      .text(`Brutto (fakturert kunde):       ${formatOre(opts.payout.grossOre, opts.payout.currency)}`)
      .text(`Plattform-kommisjon:            ${formatOre(opts.payout.feeOre, opts.payout.currency)}`)
      .text(`Netto utbetales til vendor:     ${formatOre(opts.payout.netOre, opts.payout.currency)}`)
      .text(`Antall linjer:                  ${opts.payout.lineCount}`);
    doc.moveDown();

    doc.fontSize(12).text("Linjedetaljer", { underline: true });
    doc.moveDown(0.3);
    doc.fontSize(9);
    for (const l of opts.lines) {
      doc.text(`• ${l.productName} (x${l.quantity})  net=${formatOre(l.vendorAmountOre, opts.payout.currency)}  fee=${formatOre(l.platformCommissionOre, opts.payout.currency)}  order=${l.orderId.slice(0, 8)}`);
    }

    doc.moveDown(2);
    doc.fontSize(8).fillColor("#888")
      .text(`Generert ${new Date().toISOString()} av MatrixCORE Marketplace.`);

    doc.end();
  });
}

async function uploadPrivate(buffer: Buffer, key: string): Promise<string> {
  const { objectStorageClient } = await import("../../replit_integrations/object_storage/objectStorage");
  const { bucketName, prefix } = getPrivateStorageConfig();
  const objectName = prefix ? `${prefix}/${key}` : key;
  const file = objectStorageClient.bucket(bucketName).file(objectName);
  await file.save(buffer, {
    contentType: "application/pdf",
    metadata: { cacheControl: "private, max-age=0" },
  });
  return objectName;
}

/**
 * Genererer (eller regenererer) PDF-rapport for én payout og lagrer
 * `report_pdf_key` på raden. Idempotent: kall flere ganger gir ny fil
 * med samme key.
 */
export async function generatePayoutReport(payoutId: string, tenantId: string): Promise<{ pdfKey: string; payout: VendorPayout }> {
  const rows = await db.select().from(vendorPayouts).where(and(
    eq(vendorPayouts.id, payoutId),
    eq(vendorPayouts.tenantId, tenantId),
  )).limit(1);
  const payout = rows[0];
  if (!payout) throw new Error("Payout ikke funnet");

  const vRows = await db.select().from(vendors).where(eq(vendors.id, payout.vendorId)).limit(1);
  const vendor = vRows[0];
  if (!vendor) throw new Error("Vendor ikke funnet");

  const lines = await db.select().from(vendorPayoutLines).where(eq(vendorPayoutLines.payoutId, payoutId));
  const buf = await renderPdfBuffer({
    vendorName: vendor.name,
    payout,
    lines: lines.map((l) => ({
      orderId: l.orderId,
      productName: l.productName ?? "(uten navn)",
      quantity: l.quantity ?? 1,
      vendorAmountOre: l.vendorAmountOre,
      platformCommissionOre: l.platformCommissionOre,
    })),
  });

  const key = `marketplace/payouts/${tenantId}/${payout.id}.pdf`;
  const pdfKey = await uploadPrivate(buf, key);

  const [updated] = await db.update(vendorPayouts).set({
    reportPdfKey: pdfKey, updatedAt: new Date(),
  }).where(eq(vendorPayouts.id, payoutId)).returning();

  logger.info(TAG, `report generated payout=${payoutId} key=${pdfKey} bytes=${buf.length}`);
  return { pdfKey, payout: updated };
}

/** Kortlevd signert URL for admin/vendor å laste ned rapporten. */
export async function getPayoutReportUrl(payoutId: string, tenantId: string): Promise<string | null> {
  const rows = await db.select().from(vendorPayouts).where(and(
    eq(vendorPayouts.id, payoutId),
    eq(vendorPayouts.tenantId, tenantId),
  )).limit(1);
  const payout = rows[0];
  if (!payout || !payout.reportPdfKey) return null;
  const { objectStorageClient } = await import("../../replit_integrations/object_storage/objectStorage");
  const { bucketName } = getPrivateStorageConfig();
  const file = objectStorageClient.bucket(bucketName).file(payout.reportPdfKey);
  const [url] = await file.getSignedUrl({
    action: "read",
    expires: Date.now() + SIGNED_URL_TTL_SEC * 1000,
  });
  return url;
}

/**
 * Månedlig batch-trigger: aggregerer (om ikke gjort) for forrige måned
 * og genererer PDF for hver payout som mangler `report_pdf_key`.
 */
export async function generateMonthlyReports(tenantId: string, periodStart: Date, periodEnd: Date): Promise<{ generated: number }> {
  const { aggregateVendorPayouts } = await import("./payouts");
  await aggregateVendorPayouts({ tenantId, periodStart, periodEnd, triggeredBy: "monthly-report" });
  const list = await db.select().from(vendorPayouts).where(and(
    eq(vendorPayouts.tenantId, tenantId),
    eq(vendorPayouts.periodStart, periodStart),
    eq(vendorPayouts.periodEnd, periodEnd),
  ));
  let generated = 0;
  for (const p of list) {
    if (p.reportPdfKey) continue;
    try {
      await generatePayoutReport(p.id, tenantId);
      generated += 1;
    } catch (err) {
      logger.warn(TAG, `report failed payout=${p.id}: ${(err as Error).message}`);
    }
  }
  return { generated };
}
