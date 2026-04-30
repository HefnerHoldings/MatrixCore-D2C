// Pull innbetalinger fra eksternt regnskaps-system (Tripletex/Fiken/etc)
// inn i vår `unmatched_payments`-tabell, og kjør auto-match.
// Task #455.
//
// Hver pull:
//   1) Oppretter en syntetisk `bank_imports`-rad med format='connector_pull'
//      slik at unmatched_payments-radene har en bank_import_id å peke på
//      (samme audit-flyt som OCR/CAMT.054-importer).
//   2) For hver `RemotePayment` fra konnektoren:
//        - Skip hvis `externalId` allerede er importert tidligere (dedupe
//          via `reference`-kolonnen i unmatched_payments — nøkkel inkluderer
//          connectorRowId for å unngå falske kollisjoner mellom flere
//          aktive konnektor-rader av samme type på ulike fronter).
//        - Insert ny rad.
//   3) Kjører `runMatchingForImport` for å auto-matche mot åpne fakturaer.
//   4) Logger til `connector_payment_pulls` for sporbarhet.

import { db } from "../../db";
import { eq, and, sql, inArray } from "drizzle-orm";
import {
  accountingConnectors,
  bankImports,
  unmatchedPayments,
  connectorPaymentPulls,
} from "@shared/schema";
import { getConnector } from "./connectors/registry";
import { resolveAccountingConnectorConfig } from "./resolve-config";
import { runMatchingForImport } from "../billing/payment-matching";
import { logger } from "../../logger";

const TAG = "PaymentPull";

export interface PaymentPullSummary {
  pullId: string;
  bankImportId: string;
  fetched: number;
  inserted: number;
  skipped: number;
  matched: number;
  flagged: number;
  noKid: number;
}

export async function pullPaymentsFromConnector(args: {
  connectorRowId: string;
  since?: string;
  triggeredBy?: string | null;
}): Promise<PaymentPullSummary> {
  const [row] = await db.select().from(accountingConnectors).where(eq(accountingConnectors.id, args.connectorRowId));
  if (!row) throw new Error(`Konnektor ikke funnet: ${args.connectorRowId}`);
  const conn = getConnector(row.connectorId);
  if (!conn) throw new Error(`Konnektor-impl mangler: ${row.connectorId}`);
  if (!conn.fetchPayments) {
    throw new Error(`Konnektor ${row.connectorId} støtter ikke betalings-pull`);
  }

  const ctx = {
    // SecretStore-rehydrert config (Task #488) — etter migreringen
    // ligger tokens kun i hvelven, ikke i `accounting_connectors.config`.
    config: await resolveAccountingConnectorConfig(row),
    connectorRowId: row.id,
    createdBy: args.triggeredBy ?? null,
  };

  // Default cursor = forrige vellykkete pull, ellers 30 dager bakover
  const since = args.since ?? (await resolveSinceCursor(row.id));
  const today = new Date().toISOString().slice(0, 10);

  const [pull] = await db
    .insert(connectorPaymentPulls)
    .values({
      connectorRowId: row.id,
      since,
      until: today,
      status: "running",
      triggeredBy: args.triggeredBy ?? "system",
    })
    .returning();

  try {
    const fetched = await conn.fetchPayments({ since, until: today }, ctx);
    if (!fetched.ok) {
      await db
        .update(connectorPaymentPulls)
        .set({ status: "failed", errorMessage: fetched.errorMessage ?? "fetchPayments feilet", completedAt: new Date() })
        .where(eq(connectorPaymentPulls.id, pull.id));
      throw new Error(fetched.errorMessage ?? "fetchPayments feilet");
    }

    // Lag syntetisk bank-import for sporbarhet
    const [bankImport] = await db
      .insert(bankImports)
      .values({
        filename: `${row.connectorId}-pull-${pull.id}.json`,
        format: "connector_pull",
        uploadedBy: args.triggeredBy ?? "system",
        rawSize: JSON.stringify(fetched.payments).length,
        status: "parsed",
        lineCount: fetched.payments.length,
        totalAmount: fetched.payments.reduce((s, p) => s + p.amountOre, 0),
        parsedAt: new Date(),
      })
      .returning();

    // Dedup: hent referanser allerede importert tidligere fra denne konnektoren
    // Dedup-nøkkel inkluderer connectorRowId (ikke bare connectorId-typen)
    // slik at to aktive konnektor-rader av samme type (f.eks. én Tripletex
    // per front) ikke får falske kollisjoner på samme externalId.
    const externalRefs = fetched.payments.map((p) => `${row.connectorId}:${row.id}:${p.externalId}`);
    let alreadySeen = new Set<string>();
    if (externalRefs.length > 0) {
      const existing = await db
        .select({ reference: unmatchedPayments.reference })
        .from(unmatchedPayments)
        .where(inArray(unmatchedPayments.reference, externalRefs));
      alreadySeen = new Set(existing.map((r) => r.reference ?? "").filter(Boolean));
    }

    let inserted = 0;
    let skipped = 0;
    for (const p of fetched.payments) {
      const reference = `${row.connectorId}:${p.externalId}`;
      if (alreadySeen.has(reference)) {
        skipped++;
        continue;
      }
      await db.insert(unmatchedPayments).values({
        bankImportId: bankImport.id,
        valueDate: p.valueDate,
        amount: p.amountOre,
        currency: p.currency ?? "NOK",
        kid: p.kid ?? null,
        payerName: p.payerName ?? null,
        payerAccount: p.payerAccount ?? null,
        reference,
        raw: { source: row.connectorId, payment: p },
      });
      inserted++;
    }

    const matchSummary = inserted > 0
      ? await runMatchingForImport(bankImport.id)
      : { total: 0, matched: 0, flagged: 0, noKid: 0 };

    await db
      .update(bankImports)
      .set({ status: "matched", unmatchedCount: matchSummary.total - matchSummary.matched })
      .where(eq(bankImports.id, bankImport.id));

    await db
      .update(connectorPaymentPulls)
      .set({
        bankImportId: bankImport.id,
        fetchedCount: fetched.payments.length,
        matchedCount: matchSummary.matched,
        status: "success",
        completedAt: new Date(),
      })
      .where(eq(connectorPaymentPulls.id, pull.id));

    logger.info(TAG, `Pull ${pull.id} ferdig: ${fetched.payments.length} hentet, ${inserted} importert (${skipped} duplikat), ${matchSummary.matched} matchet`);
    return {
      pullId: pull.id,
      bankImportId: bankImport.id,
      fetched: fetched.payments.length,
      inserted,
      skipped,
      matched: matchSummary.matched,
      flagged: matchSummary.flagged,
      noKid: matchSummary.noKid,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await db
      .update(connectorPaymentPulls)
      .set({ status: "failed", errorMessage: message, completedAt: new Date() })
      .where(eq(connectorPaymentPulls.id, pull.id));
    logger.error(TAG, `Pull ${pull.id} feilet: ${message}`);
    throw err;
  }
}

async function resolveSinceCursor(connectorRowId: string): Promise<string> {
  const [last] = await db
    .select()
    .from(connectorPaymentPulls)
    .where(and(eq(connectorPaymentPulls.connectorRowId, connectorRowId), eq(connectorPaymentPulls.status, "success")))
    .orderBy(sql`completed_at DESC`)
    .limit(1);
  if (last?.until) return last.until as unknown as string;
  // Default: 30 dager bakover
  return new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
}

