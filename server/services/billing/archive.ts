// Immutabel arkivering av faktura-PDF. SHA-256-hash + 10-års retention.
// Bruker Replit object-storage for binær lagring; metadata i database.

import { createHash } from "crypto";
import { db } from "../../db";
import { invoiceArchive } from "@shared/schema";
import { objectStorageClient } from "../../replit_integrations/object_storage";

const RETENTION_YEARS = 10;

export interface ArchiveResult {
  pdfPath: string;
  pdfHash: string;
  byteLength: number;
  retentionUntil: Date;
}

function privateDir(): string {
  const dir = process.env.PRIVATE_OBJECT_DIR;
  if (!dir) throw new Error("PRIVATE_OBJECT_DIR not configured (object storage)");
  return dir.replace(/\/+$/, "");
}

function parseObjectPath(fullPath: string): { bucketName: string; objectName: string } {
  const path = fullPath.startsWith("/") ? fullPath : `/${fullPath}`;
  const parts = path.split("/").filter((p) => p.length > 0);
  if (parts.length < 2) throw new Error(`Invalid object path: ${fullPath}`);
  return { bucketName: parts[0], objectName: parts.slice(1).join("/") };
}

/**
 * Last opp PDF-buffer til /invoices/{year}/{nummer}.pdf, hash innholdet,
 * skriv arkiv-rad. Returnerer arkiv-data.
 */
export async function archiveInvoicePdf(args: {
  invoiceId: string;
  invoiceNumber: string;
  year: number;
  pdf: Buffer;
}): Promise<ArchiveResult> {
  const { invoiceId, invoiceNumber, year, pdf } = args;
  const hash = createHash("sha256").update(pdf).digest("hex");
  const objectPath = `${privateDir()}/invoices/${year}/${invoiceNumber}.pdf`;
  const { bucketName, objectName } = parseObjectPath(objectPath);

  const file = objectStorageClient.bucket(bucketName).file(objectName);
  await file.save(pdf, {
    contentType: "application/pdf",
    resumable: false,
    metadata: {
      contentType: "application/pdf",
      metadata: {
        invoiceId,
        invoiceNumber,
        sha256: hash,
        archivedAt: new Date().toISOString(),
      },
    },
  });

  const retentionUntil = new Date();
  retentionUntil.setFullYear(retentionUntil.getFullYear() + RETENTION_YEARS);

  await db.insert(invoiceArchive).values({
    invoiceId,
    invoiceNumber,
    pdfPath: objectPath,
    pdfHash: hash,
    byteLength: pdf.byteLength,
    retentionUntil,
  }).onConflictDoNothing();

  return { pdfPath: objectPath, pdfHash: hash, byteLength: pdf.byteLength, retentionUntil };
}

/**
 * Hent PDF-buffer tilbake fra arkivet. Verifiserer hash før retur — kaster
 * hvis bytes ikke matcher lagret hash (deteksjon for object-store-tampering).
 */
export async function fetchArchivedPdf(pdfPath: string, expectedHash: string): Promise<Buffer> {
  const { bucketName, objectName } = parseObjectPath(pdfPath);
  const file = objectStorageClient.bucket(bucketName).file(objectName);
  const [buf] = await file.download();
  const actual = createHash("sha256").update(buf).digest("hex");
  if (actual !== expectedHash) {
    throw new Error(`Archive integrity check failed for ${pdfPath}`);
  }
  return buf;
}

/**
 * Sign en kortlevd GET-URL for arkiverte PDF. Brukes av 3PL-endepunktet
 * og kunde-portalen for direkte nedlasting.
 */
export async function signedArchiveUrl(pdfPath: string, ttlSec = 900): Promise<string> {
  const REPLIT_SIDECAR_ENDPOINT = "http://127.0.0.1:1106";
  const { bucketName, objectName } = parseObjectPath(pdfPath);
  const response = await fetch(`${REPLIT_SIDECAR_ENDPOINT}/object-storage/signed-object-url`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      bucket_name: bucketName,
      object_name: objectName,
      method: "GET",
      expires_at: new Date(Date.now() + ttlSec * 1000).toISOString(),
    }),
  });
  if (!response.ok) throw new Error(`Failed to sign URL (${response.status})`);
  const json = await response.json();
  return json.signed_url as string;
}
