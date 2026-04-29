// Periode-låsing — produserer aggregert journalrapport, CSV/SIE/SAF-T
// eksport, og setter perioden til 'closed' så ingen nye entries kan
// legges til (sjekk i entries.ts via assertPeriodOpen).

import { db } from "../../db";
import { eq, and } from "drizzle-orm";
import { accountingPeriods } from "@shared/schema";
import { aggregateJournal } from "./periods";
import { aggregateToCsv, aggregateToSie, aggregateToSafT } from "./exports";
import { objectStorageClient } from "../../replit_integrations/object_storage";
import { logger } from "../../logger";

const TAG = "AccountingClose";

function privateDir(): string {
  const dir = process.env.PRIVATE_OBJECT_DIR;
  if (!dir) throw new Error("PRIVATE_OBJECT_DIR not configured");
  return dir.replace(/\/+$/, "");
}

function parseObjectPath(fullPath: string): { bucketName: string; objectName: string } {
  const parts = fullPath.replace(/^\/+/, "").split("/");
  return { bucketName: parts[0], objectName: parts.slice(1).join("/") };
}

async function uploadText(path: string, content: string, contentType: string): Promise<void> {
  const { bucketName, objectName } = parseObjectPath(path);
  const file = objectStorageClient.bucket(bucketName).file(objectName);
  await file.save(content, { contentType, resumable: false });
}

export async function closePeriod(year: number, month: number, closedBy: string): Promise<{
  periodId: string;
  csvPath: string;
  siePath: string;
  safTPath: string;
  controlSum: number;
}> {
  const [period] = await db.select().from(accountingPeriods)
    .where(and(eq(accountingPeriods.year, year), eq(accountingPeriods.month, month)));
  if (!period) throw new Error(`Period ${year}-${month} not found`);
  if (period.status === "closed") throw new Error(`Period ${year}-${month} already closed`);

  const journal = await aggregateJournal(period.id);
  const sumDebit = journal.reduce((s, r) => s + r.totalDebit, 0);
  const sumCredit = journal.reduce((s, r) => s + r.totalCredit, 0);
  if (sumDebit !== sumCredit) {
    throw new Error(`Period ${year}-${month} unbalanced: debet=${sumDebit} credit=${sumCredit}`);
  }

  const dir = `${privateDir()}/accounting/${year}-${String(month).padStart(2, "0")}`;
  const csvPath = `${dir}/journal.csv`;
  const siePath = `${dir}/journal.sie`;
  const safTPath = `${dir}/journal.saft.xml`;

  const csv = aggregateToCsv(journal);
  const sie = await aggregateToSie(period.id, year, month, journal);
  const saft = await aggregateToSafT(year, month, journal);

  await uploadText(csvPath, csv, "text/csv; charset=utf-8");
  await uploadText(siePath, sie, "text/plain; charset=utf-8");
  await uploadText(safTPath, saft, "application/xml; charset=utf-8");

  await db.update(accountingPeriods).set({
    status: "closed",
    closedAt: new Date(),
    closedBy,
    journalReportPath: csvPath,
    csvPath,
    siePath,
    safTPath,
    controlSum: sumDebit,
    updatedAt: new Date(),
  }).where(eq(accountingPeriods.id, period.id));

  logger.info(TAG, `Closed period ${year}-${month} (control sum ${sumDebit / 100} NOK)`);
  return { periodId: period.id, csvPath, siePath, safTPath, controlSum: sumDebit };
}
