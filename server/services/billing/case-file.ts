// Saksmappe-eksport (T6). Pakker bevisbyrden for en kunde eller én ordre
// som zip: dokumenter (PDF), fingerprint, vilkårs-snapshot, sporings-
// events, e-post-headers, identitetsgraf-snapshot. Aldri regenerert —
// alle PDFer hentes som-de-er fra arkivet.
//
// Se docs/architecture/09b-customer-360-and-review.md.

import archiver from "archiver";
import type { Writable } from "stream";
import { createHash } from "crypto";
import { db } from "../../db";
import {
  customerDocuments,
  customerConsents,
  termsVersions,
  orderFingerprints,
  shipments,
  invoices,
  orders,
  type CustomerDocument,
  type Shipment,
} from "@shared/schema";
import { eq, inArray } from "drizzle-orm";
import { objectStorageClient } from "../../replit_integrations/object_storage";
import { buildIdentityGraphForCustomer } from "./identity-graph";
import { logger } from "../../logger";

const TAG = "CaseFile";

interface ManifestEntry {
  path: string;
  bytes: number;
  sha256: string;
  source: string;
}

function parseObjectPath(fullPath: string): { bucketName: string; objectName: string } {
  const path = fullPath.startsWith("/") ? fullPath : `/${fullPath}`;
  const parts = path.split("/").filter((p) => p.length > 0);
  if (parts.length < 2) throw new Error(`Invalid object path: ${fullPath}`);
  return { bucketName: parts[0], objectName: parts.slice(1).join("/") };
}

async function downloadObject(objectPath: string): Promise<Buffer | null> {
  try {
    const { bucketName, objectName } = parseObjectPath(objectPath);
    const file = objectStorageClient.bucket(bucketName).file(objectName);
    const [exists] = await file.exists();
    if (!exists) return null;
    const [buf] = await file.download();
    return buf;
  } catch (error: unknown) {
    logger.warn(TAG, `Kunne ikke laste ned ${objectPath}: ${String(error)}`);
    return null;
  }
}

function safeFilename(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 80);
}

function sha256(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

interface CaseFileOptions {
  customerId?: string;
  orderId?: string;
}

/**
 * Stream en saksmappe som zip til en Writable (typisk HTTP-response).
 * Kalleren må sette Content-Type/Content-Disposition før denne kalles.
 */
export async function streamCaseFile(target: Writable, opts: CaseFileOptions): Promise<void> {
  if (!opts.customerId && !opts.orderId) {
    throw new Error("streamCaseFile krever customerId eller orderId");
  }

  const archive = archiver("zip", { zlib: { level: 6 } });
  archive.on("warning", (err) => logger.warn(TAG, String(err)));
  archive.on("error", (err) => {
    logger.error(TAG, "archiver error", { error: String(err) });
    target.emit("error", err);
  });
  archive.pipe(target);

  const manifest: ManifestEntry[] = [];

  // Resolve customer fra ordre om nødvendig.
  let customerId = opts.customerId ?? null;
  let orderIds: string[] = opts.orderId ? [opts.orderId] : [];

  if (opts.orderId && !customerId) {
    const [row] = await db
      .select({ customerId: orders.customerId })
      .from(orders)
      .where(eq(orders.id, opts.orderId))
      .limit(1);
    if (row?.customerId) customerId = row.customerId;
  }

  if (customerId && orderIds.length === 0) {
    const inv = await db
      .select({ orderId: invoices.orderId })
      .from(invoices)
      .where(eq(invoices.customerId, customerId));
    orderIds = inv.map((i) => i.orderId).filter((x): x is string => !!x);
  }

  // 1) Dokumenter — alle customer_documents-rader for kunden eller ordren.
  let docs: CustomerDocument[] = [];
  if (customerId) {
    docs = await db
      .select()
      .from(customerDocuments)
      .where(eq(customerDocuments.customerId, customerId));
  } else if (opts.orderId) {
    docs = await db
      .select()
      .from(customerDocuments)
      .where(eq(customerDocuments.relatedOrderId, opts.orderId));
  }

  for (const doc of docs) {
    const buf = await downloadObject(doc.pdfPath);
    if (!buf) continue;
    const filename = `dokumenter/${doc.kind}-${safeFilename(doc.id)}.pdf`;
    archive.append(buf, { name: filename });
    manifest.push({ path: filename, bytes: buf.byteLength, sha256: sha256(buf), source: doc.pdfPath });
  }

  // 2) Fingerprints per ordre.
  if (orderIds.length > 0) {
    const fps = await db
      .select()
      .from(orderFingerprints)
      .where(inArray(orderFingerprints.orderId, orderIds));
    for (const fp of fps) {
      const json = Buffer.from(JSON.stringify(fp, null, 2), "utf-8");
      const filename = `fingerprint/${fp.orderId}.json`;
      archive.append(json, { name: filename });
      manifest.push({ path: filename, bytes: json.byteLength, sha256: sha256(json), source: `order_fingerprints:${fp.id}` });
    }
  }

  // 3) Vilkår — alle samtykker + termsVersions kunden faktisk aksepterte.
  if (customerId) {
    const consents = await db
      .select()
      .from(customerConsents)
      .where(eq(customerConsents.customerId, customerId));

    const versionIds = Array.from(new Set(consents.map((c) => c.termsVersionId).filter((x): x is string => !!x)));
    const versions = versionIds.length > 0
      ? await db.select().from(termsVersions).where(inArray(termsVersions.id, versionIds))
      : [];
    const versionMap = new Map(versions.map((v) => [v.id, v]));

    for (const consent of consents) {
      const v = consent.termsVersionId ? versionMap.get(consent.termsVersionId) : undefined;
      if (!v) continue;
      const body = `# ${v.title}\n# Versjon: ${v.version}\n# Effektiv fra: ${v.effectiveAt?.toISOString() ?? "-"}\n# Akseptert: ${consent.createdAt?.toISOString() ?? "-"} (${consent.kind})\n# IP: ${consent.ipAddress ?? "-"}  UA: ${consent.userAgent ?? "-"}\n\n${v.body}`;
      const buf = Buffer.from(body, "utf-8");
      const filename = `vilkar/${v.kind}-${safeFilename(v.version)}.txt`;
      archive.append(buf, { name: filename });
      manifest.push({ path: filename, bytes: buf.byteLength, sha256: sha256(buf), source: `terms_versions:${v.id}` });
    }
  }

  // 4) Sporings-events per ordre.
  if (orderIds.length > 0) {
    const ships: Shipment[] = await db
      .select()
      .from(shipments)
      .where(inArray(shipments.orderId, orderIds));
    for (const s of ships) {
      const json = Buffer.from(JSON.stringify(s, null, 2), "utf-8");
      const filename = `sporing/${s.orderId}-${safeFilename(s.id)}.json`;
      archive.append(json, { name: filename });
      manifest.push({ path: filename, bytes: json.byteLength, sha256: sha256(json), source: `shipments:${s.id}` });
    }
  }

  // 5) Identitetsgraf-snapshot.
  if (customerId) {
    const graph = await buildIdentityGraphForCustomer(customerId);
    const buf = Buffer.from(JSON.stringify(graph, null, 2), "utf-8");
    archive.append(buf, { name: "graf-snapshot.json" });
    manifest.push({ path: "graf-snapshot.json", bytes: buf.byteLength, sha256: sha256(buf), source: "identity_graph" });
  }

  // 6) E-post-headers — referanse til alle emailMessageId vi har.
  const messageIds = Array.from(new Set(docs.map((d) => d.emailMessageId).filter((x): x is string => !!x)));
  if (messageIds.length > 0) {
    const headers = messageIds.map((id) => ({
      messageId: id,
      provider: "resend",
      note: "Headers (DKIM/SPF) hentes fra Resend Logs API ved behov.",
    }));
    const buf = Buffer.from(JSON.stringify(headers, null, 2), "utf-8");
    archive.append(buf, { name: "epost-headers/index.json" });
    manifest.push({ path: "epost-headers/index.json", bytes: buf.byteLength, sha256: sha256(buf), source: "email_outbox" });
  }

  // 7) Manifest til slutt.
  const manifestObj = {
    generatedAt: new Date().toISOString(),
    scope: opts.customerId ? "customer" : "order",
    customerId: customerId ?? null,
    orderIds,
    entries: manifest,
  };
  archive.append(Buffer.from(JSON.stringify(manifestObj, null, 2), "utf-8"), { name: "manifest.json" });

  await archive.finalize();
}

export function caseFileFilename(opts: CaseFileOptions): string {
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  if (opts.customerId) return `kunde-${safeFilename(opts.customerId)}-saksmappe-${date}.zip`;
  return `ordre-${safeFilename(opts.orderId ?? "ukjent")}-saksmappe-${date}.zip`;
}
