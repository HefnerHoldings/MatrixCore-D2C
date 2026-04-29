// Felles helper for å lagre rapport-/eksport-artefakter (PDF, CSV, XML)
// i object storage og logge en `accounting_exports`-rad. Brukes av
// rapport-rutene og av konnektorene.

import crypto from "crypto";
import { db } from "../../db";
import { accountingExports, type InsertAccountingExport } from "@shared/schema";
import { objectStorageClient } from "../../replit_integrations/object_storage";

function privateDir(): string {
  const dir = process.env.PRIVATE_OBJECT_DIR;
  if (!dir) throw new Error("PRIVATE_OBJECT_DIR not configured");
  return dir.replace(/\/+$/, "");
}

function parseObjectPath(fullPath: string): { bucketName: string; objectName: string } {
  const parts = fullPath.replace(/^\/+/, "").split("/");
  return { bucketName: parts[0], objectName: parts.slice(1).join("/") };
}

function sha256(buf: Buffer | string): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

export interface StoreArtifactInput {
  kind: string;
  ext: "pdf" | "csv" | "xml" | "sie" | "json";
  contentType: string;
  content: string | Buffer;
  filenameHint?: string;
}

export interface StoredArtifact {
  path: string;        // full object-storage-sti
  hash: string;        // sha256-hex
  size: number;        // bytes
  filename: string;    // relativt filnavn (for nedlastings-header)
}

export async function storeExportArtifact(input: StoreArtifactInput): Promise<StoredArtifact> {
  const id = crypto.randomUUID();
  const filename = `${input.filenameHint ?? input.kind}-${id}.${input.ext}`;
  const path = `${privateDir()}/accounting/exports/${filename}`;
  const buf = Buffer.isBuffer(input.content) ? input.content : Buffer.from(input.content, "utf-8");
  const { bucketName, objectName } = parseObjectPath(path);
  const file = objectStorageClient.bucket(bucketName).file(objectName);
  await file.save(buf, { contentType: input.contentType, resumable: false });
  return {
    path,
    hash: sha256(buf),
    size: buf.byteLength,
    filename,
  };
}

export async function fetchArtifact(storagePath: string): Promise<{ buffer: Buffer; size: number }> {
  const { bucketName, objectName } = parseObjectPath(storagePath);
  const file = objectStorageClient.bucket(bucketName).file(objectName);
  const [buffer] = await file.download();
  return { buffer, size: buffer.byteLength };
}

export interface RecordExportInput {
  kind: string;
  format: "pdf" | "csv" | "xml" | "json" | "api" | "sie";
  periodSpec?: string;
  connectorId?: string;
  connectorRowId?: string;
  voucherCount?: number;
  payloadHash?: string;
  payloadSize?: number;
  storagePath?: string;
  externalRef?: string;
  status?: "success" | "failed" | "partial" | "pending";
  errorMessage?: string;
  createdBy?: string;
}

export async function recordExport(input: RecordExportInput): Promise<{ id: string }> {
  const row: InsertAccountingExport = {
    kind: input.kind,
    format: input.format,
    periodSpec: input.periodSpec ?? null,
    connectorId: input.connectorId ?? null,
    connectorRowId: input.connectorRowId ?? null,
    voucherCount: input.voucherCount ?? 0,
    payloadHash: input.payloadHash ?? null,
    payloadSize: input.payloadSize ?? null,
    storagePath: input.storagePath ?? null,
    externalRef: input.externalRef ?? null,
    status: input.status ?? "success",
    errorMessage: input.errorMessage ?? null,
    createdBy: input.createdBy ?? null,
  };
  const [inserted] = await db.insert(accountingExports).values(row).returning({ id: accountingExports.id });
  return { id: inserted.id };
}
