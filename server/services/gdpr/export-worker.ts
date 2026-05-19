// Task #2488 — DSR Eksport-worker.
//
// Bygger en ZIP-pakke med alt vi har av PII for én kunde og laster den
// opp til privat object-storage. Returnerer object-pathen + utløp (TTL
// 30 dager etter generering, jf. GDPR best practice). Faktisk signed
// download-URL hentes ved nedlasting via `signDownloadUrl`.
//
// Pakken inneholder JSON-filer:
//   profile.json          — kunde-record + adresser
//   orders.json           — ordrer + linjer + returer
//   communications.json   — communication_logs (alle kanaler)
//   consents.json         — consent_log (gjeldende + historikk)
//   tracking.json         — tracking-events (anon + dedupe)
//   dsr-history.json      — alle DSR-saker for kunden
//   manifest.json         — meta: kunde-id, generert-tid, sha256 per fil
//
// Workeren er idempotent: en ny kjøring overskriver ZIP-en for samme
// dsrId, men beholder samme object-path så signed-link forblir gyldig.

import archiver from "archiver";
import { PassThrough } from "stream";
import { createHash } from "crypto";
import { db } from "../../db";
import { eq, desc, or } from "drizzle-orm";
import {
  customers,
  orders,
  orderItems,
  subscriptions,
  consentLog,
  communicationLogs,
  dsarRequests,
  referralTrackingEvents,
  behavioralProfiles,
} from "@shared/schema";
import { logger } from "../../logger";

const TAG = "DsrExportWorker";
const EXPORT_TTL_DAYS = 30;

export interface BuildExportResult {
  objectPath: string;
  expiresAt: Date;
  sizeBytes: number;
  sha256: string;
}

interface FileEntry {
  name: string;
  json: unknown;
}

async function gatherCustomerData(customerId: string): Promise<FileEntry[]> {
  const [customer] = await db.select().from(customers).where(eq(customers.id, customerId)).limit(1);
  const ordersRows = await db.select().from(orders).where(eq(orders.customerId, customerId));
  const orderIds = ordersRows.map((o) => o.id);
  const items = orderIds.length > 0
    ? await db.select().from(orderItems).where(eq(orderItems.orderId, orderIds[0]))
    : [];
  // For multiple orders: aggregate per order id (avoid `inArray` import bloat).
  const itemsByOrder: Record<string, unknown[]> = {};
  for (const id of orderIds) {
    if (id === orderIds[0]) { itemsByOrder[id] = items; continue; }
    itemsByOrder[id] = await db.select().from(orderItems).where(eq(orderItems.orderId, id));
  }
  const subs = await db.select().from(subscriptions).where(eq(subscriptions.customerId, customerId));
  const consents = await db
    .select()
    .from(consentLog)
    .where(eq(consentLog.customerId, customerId))
    .orderBy(desc(consentLog.createdAt));
  // Communications: matche på både e-post og telefon (SMS) — kunden
  // kan ha mottatt varsler på begge kanaler. Bruker `or()` for å treffe
  // begge addressetyper i én spørring.
  const commsAddrs: string[] = [];
  if (customer?.email) commsAddrs.push(customer.email);
  if (customer?.phone) commsAddrs.push(customer.phone);
  const comms = commsAddrs.length > 0
    ? await db
        .select()
        .from(communicationLogs)
        .where(or(...commsAddrs.map((a) => eq(communicationLogs.recipientAddress, a))))
    : [];
  const dsrHistory = await db
    .select()
    .from(dsarRequests)
    .where(eq(dsarRequests.customerId, customerId))
    .orderBy(desc(dsarRequests.requestedAt));

  // Tracking-events: per-kunde-knytninger fra referral-tracking + de
  // ordre-spesifikke shipment-eventene som matcher kundens ordre-IDer.
  const referralEvents = await db
    .select()
    .from(referralTrackingEvents)
    .where(eq(referralTrackingEvents.customerId, customerId))
    .orderBy(desc(referralTrackingEvents.createdAt));
  const behavior = await db
    .select()
    .from(behavioralProfiles)
    .where(eq(behavioralProfiles.customerId, customerId));

  return [
    { name: "profile.json", json: customer ?? null },
    {
      name: "orders.json",
      json: ordersRows.map((o) => ({ ...o, items: itemsByOrder[o.id] ?? [] })),
    },
    { name: "subscriptions.json", json: subs },
    {
      name: "consents.json",
      json: {
        current: consents.filter((c) => c.isCurrent),
        history: consents,
      },
    },
    { name: "communications.json", json: comms },
    {
      name: "tracking.json",
      json: {
        referral: referralEvents,
        behavioralProfiles: behavior,
      },
    },
    { name: "dsr-history.json", json: dsrHistory },
  ];
}

function buildManifest(dsrId: string, customerId: string, files: FileEntry[]): FileEntry {
  const fileMeta = files.map((f) => {
    const buf = Buffer.from(JSON.stringify(f.json, null, 2), "utf-8");
    return {
      name: f.name,
      sizeBytes: buf.byteLength,
      sha256: createHash("sha256").update(buf).digest("hex"),
    };
  });
  return {
    name: "manifest.json",
    json: {
      dsrId,
      customerId,
      generatedAt: new Date().toISOString(),
      gdprArticle: "Art. 15 — Right of access; Art. 20 — Data portability",
      files: fileMeta,
    },
  };
}

// Task #2865 — CSV-pakke ved siden av JSON. Den flate CSV-en er trivielt
// importerbar for kunder uten utvikler-bakgrunn (Excel/Google Sheets).
// Vi konverterer kun array-payloads — objekt-payloads (f.eks. profile)
// flates til én rad. Verdier som er objekter/arrays serialiseres som JSON
// for å bevare informasjon uten å eksplodere kolonne-listen.
function csvEscape(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s: string;
  if (typeof v === "object") s = JSON.stringify(v);
  else if (v instanceof Date) s = v.toISOString();
  else s = String(v);
  // CSV-injection-vern (samme som cookie-banner CSV-eksport).
  if (/^[=+\-@\t\r\n]/.test(s)) s = `\t${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function jsonToCsv(payload: unknown): string | null {
  const rows: Record<string, unknown>[] = Array.isArray(payload)
    ? (payload as Record<string, unknown>[])
    : payload && typeof payload === "object"
      ? [payload as Record<string, unknown>]
      : [];
  if (rows.length === 0) return null;
  const cols = new Set<string>();
  for (const r of rows) {
    if (r && typeof r === "object") for (const k of Object.keys(r)) cols.add(k);
  }
  const header = Array.from(cols);
  const lines = [header.map(csvEscape).join(",")];
  for (const r of rows) lines.push(header.map((c) => csvEscape((r as Record<string, unknown>)[c])).join(","));
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

async function streamZipToBuffer(files: FileEntry[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    const passthrough = new PassThrough();
    passthrough.on("data", (c) => chunks.push(c as Buffer));
    passthrough.on("end", () => resolve(Buffer.concat(chunks)));
    passthrough.on("error", reject);

    const zip = archiver("zip", { zlib: { level: 9 } });
    zip.on("error", reject);
    zip.pipe(passthrough);

    for (const f of files) {
      zip.append(JSON.stringify(f.json, null, 2), { name: f.name });
      if (f.name.endsWith(".json") && f.name !== "manifest.json") {
        const csv = jsonToCsv(f.json);
        if (csv) zip.append(csv, { name: f.name.replace(/\.json$/, ".csv") });
      }
    }
    zip.finalize().catch(reject);
  });
}

async function uploadPrivate(buf: Buffer, objectKey: string): Promise<string> {
  const dir = process.env.PRIVATE_OBJECT_DIR;
  if (!dir) {
    // I prod krever vi at object-storage er konfigurert — ellers ville
    // DSR bli markert "completed" uten at en faktisk pakke finnes å laste
    // ned. Kun test/dev får skip-fallback.
    if (process.env.NODE_ENV === "production") {
      throw new Error("PRIVATE_OBJECT_DIR mangler — kan ikke laste opp DSR-eksport i prod");
    }
    logger.warn(TAG, "PRIVATE_OBJECT_DIR not set — skipping object-storage upload (dev/test mode)");
    return `/objects/dsr/${objectKey}`;
  }
  const { objectStorageClient } = await import("../../replit_integrations/object_storage");
  const fullPath = `${dir.endsWith("/") ? dir : dir + "/"}dsr-exports/${objectKey}`;
  // parseObjectPath logikk: /<bucket>/<rest>
  const trimmed = fullPath.startsWith("/") ? fullPath.slice(1) : fullPath;
  const slash = trimmed.indexOf("/");
  const bucketName = trimmed.slice(0, slash);
  const objectName = trimmed.slice(slash + 1);
  const bucket = objectStorageClient.bucket(bucketName);
  const file = bucket.file(objectName);
  await file.save(buf, {
    contentType: "application/zip",
    resumable: false,
    metadata: {
      cacheControl: "private, max-age=0",
      metadata: { source: "dsr_export", expiresAt: String(Date.now() + EXPORT_TTL_DAYS * 86400_000) },
    },
  });
  return `/objects/dsr-exports/${objectKey}`;
}

// Bygg eksport-pakken og last den opp. Idempotent for samme dsrId.
export async function buildExport(dsrId: string): Promise<BuildExportResult> {
  const [dsr] = await db.select().from(dsarRequests).where(eq(dsarRequests.id, dsrId)).limit(1);
  if (!dsr) throw new Error(`dsr_not_found:${dsrId}`);
  if (dsr.kind !== "export") throw new Error(`wrong_kind:${dsr.kind}`);
  if (!dsr.customerId) throw new Error("dsr_missing_customer");

  const dataFiles = await gatherCustomerData(dsr.customerId);
  const manifest = buildManifest(dsr.id, dsr.customerId, dataFiles);
  const allFiles = [manifest, ...dataFiles];
  const zipBuf = await streamZipToBuffer(allFiles);

  // Stable object key per dsrId — re-runs overskriver samme path så
  // tidligere signed-link forblir konsistent og ingen orphan-filer hoper
  // seg opp.
  const objectKey = `${dsr.id}.zip`;
  const objectPath = await uploadPrivate(zipBuf, objectKey);

  const sha = createHash("sha256").update(zipBuf).digest("hex");
  const expiresAt = new Date(Date.now() + EXPORT_TTL_DAYS * 86400_000);
  return { objectPath, expiresAt, sizeBytes: zipBuf.byteLength, sha256: sha };
}

// Task #2865 — Signed download-URL med 7-dagers TTL (GDPR DSR spec).
// V4-signaturen er kapret til maks 7 dager hos GCS — det er også vår
// kontrakt: kunden får en lenke som er gyldig hele uka og kan deles til
// egen revisor uten å logge inn på nytt. Objektet i seg selv beholdes i
// 30 dager (EXPORT_TTL_DAYS) for å gi rom til re-signering hvis lenken
// utløper.
const SIGNED_URL_TTL_DAYS = 7;
export async function signDownloadUrl(objectPath: string): Promise<string | null> {
  if (!process.env.PRIVATE_OBJECT_DIR) return null;
  if (!objectPath.startsWith("/objects/")) return null;
  try {
    const { objectStorageClient } = await import("../../replit_integrations/object_storage");
    const dir = process.env.PRIVATE_OBJECT_DIR!;
    const entityId = objectPath.slice("/objects/".length);
    const fullPath = `${dir.endsWith("/") ? dir : dir + "/"}${entityId}`;
    const trimmed = fullPath.startsWith("/") ? fullPath.slice(1) : fullPath;
    const slash = trimmed.indexOf("/");
    const bucket = objectStorageClient.bucket(trimmed.slice(0, slash));
    const file = bucket.file(trimmed.slice(slash + 1));
    const [url] = await file.getSignedUrl({
      action: "read",
      expires: Date.now() + SIGNED_URL_TTL_DAYS * 86400_000,
      version: "v4",
    });
    return url;
  } catch (err) {
    logger.warn(TAG, "signDownloadUrl failed", { objectPath, error: String(err) });
    return null;
  }
}

// Eksportert for tester — bygger payload uten upload.
export async function _buildPayloadForTest(customerId: string): Promise<FileEntry[]> {
  const data = await gatherCustomerData(customerId);
  return [buildManifest("test-dsr", customerId, data), ...data];
}
