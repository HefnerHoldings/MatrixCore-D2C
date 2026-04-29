// Bank-fil import. Parser OCR/BBS-giro (flat-fil) og CAMT.054 (XML) og
// skriver linjer til unmatched_payments. Faktisk matching mot KID kommer
// i T6.

import { db } from "../../db";
import { eq } from "drizzle-orm";
import { bankImports, unmatchedPayments, type InsertUnmatchedPayment } from "@shared/schema";
import { XMLParser } from "fast-xml-parser";
import { objectStorageClient } from "../../replit_integrations/object_storage";

function privateDir(): string {
  const dir = process.env.PRIVATE_OBJECT_DIR;
  if (!dir) throw new Error("PRIVATE_OBJECT_DIR not configured");
  return dir.replace(/\/+$/, "");
}

function parseObjectPath(p: string): { bucketName: string; objectName: string } {
  const parts = p.replace(/^\/+/, "").split("/");
  return { bucketName: parts[0], objectName: parts.slice(1).join("/") };
}

export type BankFormat = "ocr" | "bbs_giro" | "camt054" | "other";

export function detectFormat(filename: string, head: string): BankFormat {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".xml") || /<\?xml/i.test(head) || /<Document/i.test(head)) return "camt054";
  if (lower.endsWith(".ocr") || lower.endsWith(".rec")) return "ocr";
  return "ocr";
}

interface ParsedLine {
  amount: number; // i øre
  kid?: string;
  payerName?: string;
  payerAccount?: string;
  reference?: string;
  valueDate?: string; // YYYY-MM-DD
  raw?: unknown;
}

/**
 * BBS OCR-flat-fil parser. Hver linje er 80 tegn, posisjons-styrt.
 *  Posisjon 1-2 = post-type. Type 30 = transaksjon. Posisjon 13-37 = KID,
 *  posisjon 38-49 = beløp i øre, posisjon 50-55 = oppgjørsdato (DDMMYY).
 *
 * Implementasjonen er forenklet — vi leser KID, beløp og dato per linje,
 * og hopper over kontroll-poster (type 09, 89, 99). Det er nok for å fylle
 * unmatched_payments-tabellen og demo-flyten.
 */
export function parseOcr(content: string): ParsedLine[] {
  const out: ParsedLine[] = [];
  const lines = content.split(/\r?\n/);
  for (const ln of lines) {
    if (ln.length < 80) continue;
    const postType = ln.substring(0, 2);
    if (postType !== "30" && postType !== "31" && postType !== "32") continue;
    const kidRaw = ln.substring(12, 37).trim();
    const amountStr = ln.substring(37, 49).replace(/\D/g, "");
    const dateStr = ln.substring(49, 55);
    const amount = amountStr ? parseInt(amountStr, 10) : 0;
    let valueDate: string | undefined;
    if (/^\d{6}$/.test(dateStr)) {
      const dd = dateStr.slice(0, 2);
      const mm = dateStr.slice(2, 4);
      const yy = dateStr.slice(4, 6);
      const yyyy = parseInt(yy, 10) > 70 ? `19${yy}` : `20${yy}`;
      valueDate = `${yyyy}-${mm}-${dd}`;
    }
    out.push({ amount, kid: kidRaw || undefined, valueDate, raw: ln });
  }
  return out;
}

/**
 * CAMT.054 (D-04) XML parser. Henter ut hver Ntry (entry) med beløp, KID
 * fra CdtrRefInf eller RmtInf/Strd/CdtrRefInf, og dato fra ValDt.
 */
export function parseCamt054(xml: string): ParsedLine[] {
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_" });
  const obj = parser.parse(xml) as Record<string, unknown>;
  // Forsøk å finne Document/BkToCstmrDbtCdtNtfctn/Ntfctn/Ntry — ulike feed-
  // varianter eksisterer, men dette er hoved-stien.
  const doc = (obj?.Document ?? obj) as Record<string, unknown> | undefined;
  if (!doc) return [];
  const ntfctn = (doc as Record<string, unknown>).BkToCstmrDbtCdtNtfctn as Record<string, unknown> | undefined;
  const ntfctnInner = ntfctn?.Ntfctn as Record<string, unknown> | undefined;
  const entriesRaw = ntfctnInner?.Ntry;
  const entries: Record<string, unknown>[] = Array.isArray(entriesRaw) ? entriesRaw as Record<string, unknown>[] : entriesRaw ? [entriesRaw as Record<string, unknown>] : [];
  const out: ParsedLine[] = [];
  for (const e of entries) {
    const amtNode = e.Amt as { "#text"?: string; "@_Ccy"?: string } | string | undefined;
    const amount = typeof amtNode === "object" && amtNode?.["#text"]
      ? Math.round(parseFloat(amtNode["#text"]) * 100)
      : typeof amtNode === "string" ? Math.round(parseFloat(amtNode) * 100) : 0;
    const valDt = (e.ValDt as { Dt?: string } | undefined)?.Dt;
    let kid: string | undefined;
    const ntryDtls = e.NtryDtls as Record<string, unknown> | undefined;
    const txDtls = (ntryDtls?.TxDtls as Record<string, unknown> | Record<string, unknown>[] | undefined);
    const tx = Array.isArray(txDtls) ? txDtls[0] : txDtls;
    if (tx) {
      const refs = tx.Refs as Record<string, unknown> | undefined;
      kid = (refs?.EndToEndId as string | undefined)
        || (refs?.InstrId as string | undefined);
      if (!kid) {
        const rmtInf = tx.RmtInf as Record<string, unknown> | undefined;
        const strd = rmtInf?.Strd as Record<string, unknown> | undefined;
        const cdtrRef = strd?.CdtrRefInf as Record<string, unknown> | undefined;
        kid = cdtrRef?.Ref as string | undefined;
      }
    }
    out.push({ amount, kid, valueDate: valDt, raw: e });
  }
  return out;
}

export async function ingestBankFile(args: {
  filename: string;
  buffer: Buffer;
  uploadedBy?: string;
}): Promise<{ importId: string; lineCount: number; format: BankFormat }> {
  const { filename, buffer, uploadedBy } = args;
  const head = buffer.subarray(0, 256).toString("utf-8");
  const format = detectFormat(filename, head);

  // Persistere rå-fil
  const importId = crypto.randomUUID();
  const ext = filename.split(".").pop() || "bin";
  const rawPath = `${privateDir()}/accounting/bank/${importId}.${ext}`;
  const { bucketName, objectName } = parseObjectPath(rawPath);
  await objectStorageClient.bucket(bucketName).file(objectName).save(buffer, {
    contentType: format === "camt054" ? "application/xml" : "text/plain",
    resumable: false,
  });

  await db.insert(bankImports).values({
    id: importId,
    filename,
    format,
    uploadedBy: uploadedBy ?? null,
    rawPath,
    rawSize: buffer.byteLength,
    status: "uploaded",
  });

  // Parse
  let lines: ParsedLine[] = [];
  let totalAmount = 0;
  try {
    if (format === "camt054") {
      lines = parseCamt054(buffer.toString("utf-8"));
    } else {
      lines = parseOcr(buffer.toString("utf-8"));
    }
    for (const ln of lines) totalAmount += ln.amount;
  } catch (err: unknown) {
    await db.update(bankImports).set({
      status: "error",
      error: String(err),
    }).where(eq(bankImports.id, importId));
    throw err;
  }

  if (lines.length > 0) {
    const inserts: InsertUnmatchedPayment[] = lines.map((ln) => ({
      bankImportId: importId,
      valueDate: ln.valueDate ?? null,
      amount: ln.amount,
      kid: ln.kid ?? null,
      payerName: ln.payerName ?? null,
      payerAccount: ln.payerAccount ?? null,
      reference: ln.reference ?? null,
      raw: (ln.raw as object | null) ?? null,
    } as InsertUnmatchedPayment));
    await db.insert(unmatchedPayments).values(inserts);
  }

  await db.update(bankImports).set({
    parsedAt: new Date(),
    lineCount: lines.length,
    unmatchedCount: lines.length,
    totalAmount,
    status: "parsed",
  }).where(eq(bankImports.id, importId));

  return { importId, lineCount: lines.length, format };
}
