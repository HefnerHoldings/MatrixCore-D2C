// Task #2873 — Marketplace payout: CSV-rapport-generator.
// Parallell til payout-pdf.ts, men leverer maskinlesbar CSV som
// vendor/utvikler kan importere i regnskap. Lastet opp til samme
// private object-storage, signert URL via egen endpoint.

import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import { vendors, vendorPayouts, vendorPayoutLines, type VendorPayout } from "@shared/schema";
import { logger } from "../../logger";

const TAG = "marketplace/payout-csv";
const SIGNED_URL_TTL_SEC = 5 * 60;

function getPrivateStorageConfig(): { bucketName: string; prefix: string } {
  const dir = process.env.PRIVATE_OBJECT_DIR || "";
  if (!dir) throw new Error("PRIVATE_OBJECT_DIR ikke satt");
  const trimmed = dir.replace(/^\//, "").replace(/\/$/, "");
  const parts = trimmed.split("/");
  return { bucketName: parts[0], prefix: parts.slice(1).join("/") };
}

function csvEscape(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const s = String(value);
  if (/[",\n\r;]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function buildCsv(opts: {
  vendorName: string;
  payout: VendorPayout;
  lines: Array<{ orderId: string; productName: string; quantity: number; vendorAmountOre: number; platformCommissionOre: number }>;
}): Buffer {
  const rows: string[] = [];
  rows.push(["#vendor", csvEscape(opts.vendorName)].join(","));
  rows.push(["#payout_id", csvEscape(opts.payout.id)].join(","));
  rows.push(["#period_start", csvEscape(opts.payout.periodStart.toISOString())].join(","));
  rows.push(["#period_end", csvEscape(opts.payout.periodEnd.toISOString())].join(","));
  rows.push(["#status", csvEscape(opts.payout.status)].join(","));
  rows.push(["#currency", csvEscape(opts.payout.currency)].join(","));
  rows.push(["#gross_ore", opts.payout.grossOre].join(","));
  rows.push(["#fee_ore", opts.payout.feeOre].join(","));
  rows.push(["#net_ore", opts.payout.netOre].join(","));
  rows.push("");
  rows.push(["order_id", "product_name", "quantity", "vendor_amount_ore", "platform_commission_ore"].join(","));
  for (const l of opts.lines) {
    rows.push([
      csvEscape(l.orderId),
      csvEscape(l.productName),
      l.quantity,
      l.vendorAmountOre,
      l.platformCommissionOre,
    ].join(","));
  }
  return Buffer.from(rows.join("\n") + "\n", "utf8");
}

async function uploadPrivate(buffer: Buffer, key: string): Promise<string> {
  const { objectStorageClient } = await import("../../replit_integrations/object_storage/objectStorage");
  const { bucketName, prefix } = getPrivateStorageConfig();
  const objectName = prefix ? `${prefix}/${key}` : key;
  const file = objectStorageClient.bucket(bucketName).file(objectName);
  await file.save(buffer, {
    contentType: "text/csv; charset=utf-8",
    metadata: { cacheControl: "private, max-age=0" },
  });
  return objectName;
}

export async function generatePayoutCsv(payoutId: string, tenantId: string): Promise<{ csvKey: string; payout: VendorPayout }> {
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
  const buf = buildCsv({
    vendorName: vendor.name,
    payout,
    lines: lines.map((l) => ({
      orderId: l.orderId,
      productName: l.productName ?? "",
      quantity: l.quantity ?? 1,
      vendorAmountOre: l.vendorAmountOre,
      platformCommissionOre: l.platformCommissionOre,
    })),
  });

  const key = `marketplace/payouts/${tenantId}/${payout.id}.csv`;
  const csvKey = await uploadPrivate(buf, key);
  logger.info(TAG, `csv generated payout=${payoutId} key=${csvKey} bytes=${buf.length}`);
  return { csvKey, payout };
}

export async function getPayoutCsvUrl(payoutId: string, tenantId: string): Promise<string | null> {
  const rows = await db.select().from(vendorPayouts).where(and(
    eq(vendorPayouts.id, payoutId),
    eq(vendorPayouts.tenantId, tenantId),
  )).limit(1);
  const payout = rows[0];
  if (!payout) return null;
  const key = `marketplace/payouts/${tenantId}/${payout.id}.csv`;
  const { objectStorageClient } = await import("../../replit_integrations/object_storage/objectStorage");
  const { bucketName, prefix } = getPrivateStorageConfig();
  const objectName = prefix ? `${prefix}/${key}` : key;
  const file = objectStorageClient.bucket(bucketName).file(objectName);
  const [exists] = await file.exists();
  if (!exists) return null;
  const [url] = await file.getSignedUrl({
    action: "read",
    expires: Date.now() + SIGNED_URL_TTL_SEC * 1000,
  });
  return url;
}

/** Returnerer CSV-buffer direkte (for inline streaming uten object-storage). */
export async function buildPayoutCsvBuffer(payoutId: string, tenantId: string): Promise<Buffer | null> {
  const rows = await db.select().from(vendorPayouts).where(and(
    eq(vendorPayouts.id, payoutId),
    eq(vendorPayouts.tenantId, tenantId),
  )).limit(1);
  const payout = rows[0];
  if (!payout) return null;
  const vRows = await db.select().from(vendors).where(eq(vendors.id, payout.vendorId)).limit(1);
  const vendor = vRows[0];
  if (!vendor) return null;
  const lines = await db.select().from(vendorPayoutLines).where(eq(vendorPayoutLines.payoutId, payoutId));
  return buildCsv({
    vendorName: vendor.name,
    payout,
    lines: lines.map((l) => ({
      orderId: l.orderId,
      productName: l.productName ?? "",
      quantity: l.quantity ?? 1,
      vendorAmountOre: l.vendorAmountOre,
      platformCommissionOre: l.platformCommissionOre,
    })),
  });
}
