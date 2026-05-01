// Hjelper for å auto-laste opp faktura-PDF som vedlegg på den eksterne
// voucheren i regnskaps-systemet. Kalles best-effort fra `issueInvoice`
// rett etter at PDF-en er arkivert. Task #455.
//
// Lookup-rekkefølge for ekstern voucher-ref:
//   1) connector_invoice_vouchers (eksplisitt mapping per faktura — settes
//      enten av en per-faktura push eller manuelt fra admin).
//   2) Fallback: siste vellykkede `connector-push` accounting_exports for
//      perioden hvor fakturaen ble utstedt — brukes når regnskapssystemet
//      kun støtter periode-batcher (CSV/SIE/Conta).
//
// Aldri kast feil — vi skal ikke knekke faktura-flyten.

import { db } from "../../db";
import { eq, and, desc } from "drizzle-orm";
import {
  accountingConnectors,
  accountingExports,
  connectorInvoiceVouchers,
  invoices,
} from "@shared/schema";
import { getConnector } from "./connectors/registry";
import { resolveAccountingConnectorConfig } from "./resolve-config";
import { logger } from "../../logger";

const TAG = "ConnectorAttach";

export interface AttachAttempt {
  connectorRowId: string;
  connectorId: string;
  externalVoucherRef: string | null;
  ok: boolean;
  message?: string;
}

/**
 * Lagrer en eksplisitt mapping mellom lokal faktura og ekstern voucher.
 * Kalles av en per-faktura push eller manuelt fra admin.
 */
export async function recordInvoiceVoucherMapping(args: {
  connectorRowId: string;
  invoiceId: string;
  externalVoucherRef: string;
  source?: "push" | "manual" | "import";
  createdBy?: string | null;
}): Promise<void> {
  await db
    .insert(connectorInvoiceVouchers)
    .values({
      connectorRowId: args.connectorRowId,
      invoiceId: args.invoiceId,
      externalVoucherRef: args.externalVoucherRef,
      source: args.source ?? "push",
      createdBy: args.createdBy ?? null,
    })
    .onConflictDoUpdate({
      target: [connectorInvoiceVouchers.connectorRowId, connectorInvoiceVouchers.invoiceId],
      set: {
        externalVoucherRef: args.externalVoucherRef,
        source: args.source ?? "push",
        createdBy: args.createdBy ?? null,
      },
    });
}

async function resolveExternalVoucherRef(connectorRowId: string, invoiceId: string): Promise<string | null> {
  // Steg 1: eksplisitt invoice → voucher mapping.
  const [mapping] = await db
    .select()
    .from(connectorInvoiceVouchers)
    .where(and(
      eq(connectorInvoiceVouchers.connectorRowId, connectorRowId),
      eq(connectorInvoiceVouchers.invoiceId, invoiceId),
    ))
    .limit(1);
  if (mapping?.externalVoucherRef) return mapping.externalVoucherRef;

  // Steg 2: fallback til siste periode-push for fakturaens utstedelses-periode.
  const [inv] = await db.select().from(invoices).where(eq(invoices.id, invoiceId));
  if (!inv?.issuedAt) return null;
  const periodSpec = `${inv.issuedAt.getFullYear()}-${String(inv.issuedAt.getMonth() + 1).padStart(2, "0")}`;

  const [exportRow] = await db
    .select()
    .from(accountingExports)
    .where(and(
      eq(accountingExports.connectorRowId, connectorRowId),
      eq(accountingExports.kind, "connector-push"),
      eq(accountingExports.status, "success"),
      eq(accountingExports.periodSpec, periodSpec),
    ))
    .orderBy(desc(accountingExports.createdAt))
    .limit(1);

  return exportRow?.externalRef ?? null;
}

/**
 * Single-target attach — brukes av admin sin manuelle attach-knapp og av
 * `attachInvoicePdfToActiveConnectors` i loop. Tar én konkret konnektor-rad
 * og prøver å hekte PDF-en på riktig ekstern voucher.
 */
export async function attachInvoicePdfToConnector(args: {
  connectorRowId: string;
  invoiceId: string;
  invoiceNumber: string;
  pdf: Buffer;
}): Promise<AttachAttempt> {
  const [row] = await db
    .select()
    .from(accountingConnectors)
    .where(eq(accountingConnectors.id, args.connectorRowId));
  if (!row) {
    return { connectorRowId: args.connectorRowId, connectorId: "", externalVoucherRef: null, ok: false, message: "Konnektor-rad ikke funnet" };
  }
  const conn = getConnector(row.connectorId);
  if (!conn?.attachVoucherFile) {
    return { connectorRowId: row.id, connectorId: row.connectorId, externalVoucherRef: null, ok: false, message: `Konnektor ${row.connectorId} støtter ikke PDF-vedlegg` };
  }

  const externalVoucherRef = await resolveExternalVoucherRef(row.id, args.invoiceId);
  if (!externalVoucherRef) {
    return {
      connectorRowId: row.id,
      connectorId: row.connectorId,
      externalVoucherRef: null,
      ok: false,
      message: "Ingen ekstern voucher-ref funnet enda — venter på neste periode-push eller manuell mapping.",
    };
  }

  // SecretStore-rehydrert config (Task #488).
  const cfg = await resolveAccountingConnectorConfig(row);
  try {
    const result = await conn.attachVoucherFile(
      {
        externalVoucherRef,
        filename: `${args.invoiceNumber}.pdf`,
        contentType: "application/pdf",
        pdf: args.pdf,
        kind: "invoice",
        invoiceId: args.invoiceId,
      },
      { config: cfg, connectorRowId: row.id, createdBy: null },
    );
    return {
      connectorRowId: row.id,
      connectorId: row.connectorId,
      externalVoucherRef,
      ok: result.ok,
      message: result.errorMessage,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.warn(TAG, `attachVoucherFile feilet for ${row.connectorId}: ${message}`);
    return { connectorRowId: row.id, connectorId: row.connectorId, externalVoucherRef, ok: false, message };
  }
}

/**
 * Multi-target attach — kalles best-effort fra `issueInvoice` etter
 * PDF-arkivering. Looper gjennom alle aktive konnektorer som har
 * `autoAttachInvoicePdf=true` i config.
 */
export async function attachInvoicePdfToActiveConnectors(args: {
  invoiceId: string;
  invoiceNumber: string;
  pdf: Buffer;
}): Promise<AttachAttempt[]> {
  const attempts: AttachAttempt[] = [];
  try {
    const connectors = await db
      .select()
      .from(accountingConnectors)
      .where(eq(accountingConnectors.isActive, true));

    for (const c of connectors) {
      const cfg = (c.config as Record<string, unknown>) ?? {};
      if (cfg.autoAttachInvoicePdf !== true) continue;

      const attempt = await attachInvoicePdfToConnector({
        connectorRowId: c.id,
        invoiceId: args.invoiceId,
        invoiceNumber: args.invoiceNumber,
        pdf: args.pdf,
      });
      attempts.push(attempt);
    }
  } catch (err) {
    logger.warn(TAG, `attachInvoicePdfToActiveConnectors feilet: ${String(err)}`);
  }
  return attempts;
}
