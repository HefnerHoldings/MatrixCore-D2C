// Riverty-handoff-eksport (T6). Genererer CSV med modne fakturaer i
// Riverty 2025-09-formatet. Skriver til /collections/riverty/{batchId}.csv
// i objekt-storage og oppretter handoff-reminders.

import { createHash } from "crypto";
import { db } from "../../db";
import { customers, invoiceExtra, type Invoice } from "@shared/schema";
import { eq } from "drizzle-orm";
import { listReadyForHandoff, recordReminder } from "./inkasso";
import { objectStorageClient } from "../../replit_integrations/object_storage";
import { logger } from "../../logger";

const TAG = "RivertyExport";

function privateDir(): string {
  const dir = process.env.PRIVATE_OBJECT_DIR;
  if (!dir) throw new Error("PRIVATE_OBJECT_DIR not configured");
  return dir.replace(/\/+$/, "");
}

function parseObjectPath(fullPath: string): { bucketName: string; objectName: string } {
  const path = fullPath.startsWith("/") ? fullPath : `/${fullPath}`;
  const parts = path.split("/").filter((p) => p.length > 0);
  if (parts.length < 2) throw new Error(`Invalid object path: ${fullPath}`);
  return { bucketName: parts[0], objectName: parts.slice(1).join("/") };
}

export interface InvoiceForHandoff {
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  customerAddress: string;
  invoiceNumber: string;
  kid: string;
  amountOre: number;
  dueDate: string;     // YYYY-MM-DD
  currency: string;
  reference: string;   // ordre-uuid eller faktura-id
}

export interface CollectionsPartner {
  id: string;
  exportBatch(invoices: InvoiceForHandoff[]): Promise<{
    batchId: string;
    externalRef?: string;
    csvPath?: string;
    rowCount: number;
  }>;
}

function csvEscape(value: string): string {
  const needsQuote = /[",\n;]/.test(value);
  const escaped = value.replace(/"/g, '""');
  return needsQuote ? `"${escaped}"` : escaped;
}

function toCsv(rows: InvoiceForHandoff[]): string {
  const header = [
    "kunde_navn",
    "kunde_epost",
    "kunde_telefon",
    "kunde_adresse",
    "faktura_nummer",
    "kid",
    "belop_ore",
    "forfall_dato",
    "valuta",
    "referanse",
  ].join(";");

  const lines = rows.map((r) =>
    [
      csvEscape(r.customerName),
      csvEscape(r.customerEmail),
      csvEscape(r.customerPhone),
      csvEscape(r.customerAddress),
      csvEscape(r.invoiceNumber),
      csvEscape(r.kid),
      String(r.amountOre),
      r.dueDate,
      r.currency,
      csvEscape(r.reference),
    ].join(";"),
  );

  return [header, ...lines].join("\n") + "\n";
}

/**
 * Riverty-implementasjon av CollectionsPartner. Skriver CSV til lokal
 * privat bucket. Kan senere erstattes av API-modus uten å endre cron'en.
 */
export const rivertyPartner: CollectionsPartner = {
  id: "riverty",
  async exportBatch(invoices) {
    const batchId = `riverty-${new Date().toISOString().slice(0, 10)}-${createHash("sha256")
      .update(JSON.stringify(invoices.map((i) => i.invoiceNumber)))
      .digest("hex")
      .slice(0, 8)}`;

    if (invoices.length === 0) {
      return { batchId, rowCount: 0 };
    }

    const csv = toCsv(invoices);
    const objectPath = `${privateDir()}/collections/riverty/${batchId}.csv`;
    const { bucketName, objectName } = parseObjectPath(objectPath);

    const file = objectStorageClient.bucket(bucketName).file(objectName);
    await file.save(Buffer.from(csv, "utf-8"), {
      contentType: "text/csv; charset=utf-8",
      resumable: false,
      metadata: { metadata: { batchId, rowCount: String(invoices.length) } },
    });

    return { batchId, csvPath: objectPath, rowCount: invoices.length };
  },
};

async function customerSnapshot(invoice: Invoice): Promise<InvoiceForHandoff | null> {
  if (!invoice.invoiceNumber) return null;
  const customerId = invoice.customerId;
  const customer = customerId
    ? (await db.select().from(customers).where(eq(customers.id, customerId)).limit(1))[0]
    : null;
  return {
    customerName: [customer?.firstName, customer?.lastName].filter(Boolean).join(" ").trim() || "Ukjent",
    customerEmail: customer?.email ?? "",
    customerPhone: customer?.phone ?? "",
    customerAddress: "",  // Adresse ligger i customer_addresses; kan utvides senere
    invoiceNumber: invoice.invoiceNumber,
    kid: "", // KID hentes fra invoice_extra; settes av caller
    amountOre: invoice.amount,
    dueDate: invoice.dueAt ? invoice.dueAt.toISOString().slice(0, 10) : "",
    currency: invoice.currency ?? "NOK",
    reference: invoice.orderId ?? invoice.id,
  };
}

/**
 * Kjør handoff for alle fakturaer som er klar (≥28 dager + inkasso-
 * varsel sendt for ≥14 dager siden). Returnerer batch-info.
 */
export async function runHandoff(partner: CollectionsPartner = rivertyPartner): Promise<{
  batchId: string;
  csvPath?: string;
  rowCount: number;
  invoiceIds: string[];
}> {
  const ready = await listReadyForHandoff();
  if (ready.length === 0) {
    logger.info(TAG, "Ingen fakturaer klare for handoff");
    return { batchId: "no-op", rowCount: 0, invoiceIds: [] };
  }

  const enriched: InvoiceForHandoff[] = [];
  const invoiceIds: string[] = [];
  for (const item of ready) {
    const snap = await customerSnapshot(item.invoice);
    if (!snap) continue;

    // Hent KID fra invoice_extra (1:1-tabell på invoiceId).
    const [extra] = await db
      .select({ kid: invoiceExtra.kid })
      .from(invoiceExtra)
      .where(eq(invoiceExtra.invoiceId, item.invoice.id))
      .limit(1);
    if (extra?.kid) snap.kid = extra.kid;

    enriched.push(snap);
    invoiceIds.push(item.invoice.id);
  }

  const result = await partner.exportBatch(enriched);

  // Marker hver faktura med 'handoff'-reminder så vi ikke prøver igjen.
  for (const item of ready) {
    await recordReminder({
      invoice: item.invoice,
      kind: "handoff",
      feeAmount: 0,
      templateType: "invoice_reminder_handoff",
      createdBy: `partner:${partner.id}`,
    });
  }

  logger.info(TAG, `Handoff til ${partner.id}: batch=${result.batchId}, ${result.rowCount} fakturaer`);
  return { batchId: result.batchId, csvPath: result.csvPath, rowCount: result.rowCount, invoiceIds };
}
