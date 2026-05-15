// Admin-API for regnskaps-rapporter, SAF-T, og konnektor-administrasjon.
// Task #228 (T7). Alle rutene er bak `requireAdmin`. Genererte filer
// lagres i object storage og logges i `accounting_exports`.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import crypto from "crypto";
import { db } from "../db";
import { eq, desc, and, sql } from "drizzle-orm";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { accountingConnectors, accountingExports } from "@shared/schema";
import {
  buildRestkontrollReport, buildAgingReport, buildVatBasisReport,
  buildSalesJournalReport, buildCustomerLedgerReport, buildPeriodCloseReport,
  loadCustomersForPeriod, parsePeriodSpec,
} from "../services/accounting/report-service";
import {
  renderRestkontrollPdf, renderAgingPdf, renderVatBasisPdf,
  renderSalesJournalPdf, renderCustomerLedgerPdf, renderPeriodClosePdf,
  renderRestkontrollCsv, renderAgingCsv, renderVatBasisCsv,
  renderSalesJournalCsv, renderCustomerLedgerCsv, renderPeriodCloseCsv,
} from "../services/accounting/pdf-template";
import { buildSaftXml } from "../services/accounting/saft";
import { storeExportArtifact, fetchArtifact, recordExport } from "../services/accounting/export-storage";
import { getConnector, listAvailableConnectors } from "../services/accounting/connectors/registry";
import { resolveAccountingConnectorConfig } from "../services/accounting/resolve-config";
import { pullPaymentsFromConnector } from "../services/accounting/payment-pull";
import {
  pushCustomersToConnector,
  pullCustomersFromConnector,
  getCustomerLinkStats,
  listUnlinkedCustomers,
} from "../services/accounting/customer-sync";
import { attachInvoicePdfToConnector, recordInvoiceVoucherMapping } from "../services/accounting/connector-attach";
import { connectorPeriodLocks, connectorPaymentPulls, invoices, invoiceExtra } from "@shared/schema";
import { fetchArchivedPdf } from "../services/billing/archive";

const TAG = "AccountingReports";

function sha256(buf: Buffer | string): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function adminUserId(req: Request): string | null {
  const u = (req as Request & { adminUser?: { id: string } | null }).adminUser;
  return u?.id ?? null;
}

const reportFormatSchema = z.enum(["pdf", "csv", "json"]);
const periodSpecSchema = z.string().regex(/^\d{4}(-(\d{2}|Q[1-4]))?$/);

// Task #2239 — Stub-konnektorer (Fiken/PowerOffice/Visma/Conta) er
// placeholder-implementasjoner som returnerer ok uten å snakke med ekte
// API. I prod blokkerer vi installering og aktivering så admin ikke får
// inntrykk av at regnskapet er synket. I dev kan de fortsatt brukes for
// data-modell-testing.
function isProductionEnv(): boolean {
  return process.env.NODE_ENV === "production";
}

const STUB_BLOCK_MESSAGE =
  "Denne konnektoren er ikke aktivert i prod ennå — kun tilgjengelig i dev for data-modell-testing.";

/**
 * Ved server-start i prod: deaktiver alle aktive stub-konnektor-rader
 * slik at en konfig som ble aktivert i dev og lagret i delt DB ikke
 * fortsetter å "synke" til /dev/null i prod.
 */
async function deactivateStubConnectorsOnBoot(): Promise<void> {
  if (!isProductionEnv()) return;
  try {
    const rows = await db.select().from(accountingConnectors).where(eq(accountingConnectors.isActive, true));
    const stubRows = rows.filter((r) => {
      const impl = getConnector(r.connectorId);
      return impl?.isStub === true;
    });
    if (stubRows.length === 0) return;
    for (const r of stubRows) {
      await db.update(accountingConnectors)
        .set({ isActive: false, isDefault: false, updatedAt: new Date() })
        .where(eq(accountingConnectors.id, r.id));
      logger.warn(TAG, "Stub-konnektor deaktivert ved boot (prod)", {
        id: r.id, connectorId: r.connectorId, displayName: r.displayName,
      });
    }
  } catch (err) {
    logger.error(TAG, "Boot-time stub-deactivation feilet", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export function registerAccountingReportsRoutes(app: Express): void {
  void deactivateStubConnectorsOnBoot();
  // ============================================================
  // GET /api/admin/accounting/reports/catalog
  // ============================================================
  app.get("/api/admin/accounting/reports/catalog", requireAdmin, async (_req, res) => {
    res.json({
      reports: [
        { slug: "restkontroll",       title: "Restkontroll",                 input: "asof",    formats: ["pdf", "csv", "json"] },
        { slug: "aldersfordeling",    title: "Aldersfordeling kundefordringer", input: "asof", formats: ["pdf", "csv", "json"] },
        { slug: "mva-grunnlag",       title: "MVA-grunnlag per termin",      input: "period", formats: ["pdf", "csv", "json"] },
        { slug: "salgsjournal",       title: "Salgsjournal",                 input: "period", formats: ["pdf", "csv", "json"] },
        { slug: "kundespesifikasjon", title: "Kundespesifikasjon",           input: "customer+period", formats: ["pdf", "csv", "json"] },
        { slug: "periodeavslutning",  title: "Periodeavslutning (samle-bilag)", input: "period-month", formats: ["pdf", "csv", "json"] },
        { slug: "saf-t",              title: "SAF-T full eksport (Skatteetaten v1.30)", input: "period-month", formats: ["xml"] },
      ],
    });
  });

  // ============================================================
  // POST /api/admin/accounting/reports/:slug
  // body: { period?: 'YYYY-MM', asOf?: 'YYYY-MM-DD', customerId?, format?: 'pdf'|'csv'|'json'|'xml' }
  // ============================================================
  app.post("/api/admin/accounting/reports/:slug", requireAdmin, async (req: Request, res: Response) => {
    const slug = req.params.slug;
    const body = req.body ?? {};
    const format = (body.format ?? "json") as string;

    try {
      switch (slug) {
        case "restkontroll": {
          const asOf = typeof body.asOf === "string" ? body.asOf : undefined;
          const data = await buildRestkontrollReport(asOf);
          if (format === "json") return sendJson(res, data);
          if (format === "csv")  return await sendAndStore(res, "restkontroll", "csv", `restkontroll-${data.asOf}.csv`, "text/csv; charset=utf-8", renderRestkontrollCsv(data), `asof:${data.asOf}`, data.rows.length, adminUserId(req));
          if (format === "pdf")  return await sendAndStore(res, "restkontroll", "pdf", `restkontroll-${data.asOf}.pdf`, "application/pdf", await renderRestkontrollPdf(data), `asof:${data.asOf}`, data.rows.length, adminUserId(req));
          return res.status(400).json({ error: `Ugyldig format: ${format}` });
        }
        case "aldersfordeling": {
          const asOf = typeof body.asOf === "string" ? body.asOf : undefined;
          const data = await buildAgingReport(asOf);
          if (format === "json") return sendJson(res, data);
          if (format === "csv")  return await sendAndStore(res, "aldersfordeling", "csv", `aldersfordeling-${data.asOf}.csv`, "text/csv; charset=utf-8", renderAgingCsv(data), `asof:${data.asOf}`, data.byCustomer.length, adminUserId(req));
          if (format === "pdf")  return await sendAndStore(res, "aldersfordeling", "pdf", `aldersfordeling-${data.asOf}.pdf`, "application/pdf", await renderAgingPdf(data), `asof:${data.asOf}`, data.byCustomer.length, adminUserId(req));
          return res.status(400).json({ error: `Ugyldig format: ${format}` });
        }
        case "mva-grunnlag": {
          const period = periodSpecSchema.parse(body.period);
          const data = await buildVatBasisReport(period);
          if (format === "json") return sendJson(res, data);
          if (format === "csv")  return await sendAndStore(res, "mva-grunnlag", "csv", `mva-grunnlag-${period}.csv`, "text/csv; charset=utf-8", renderVatBasisCsv(data), period, data.rows.length, adminUserId(req));
          if (format === "pdf")  return await sendAndStore(res, "mva-grunnlag", "pdf", `mva-grunnlag-${period}.pdf`, "application/pdf", await renderVatBasisPdf(data), period, data.rows.length, adminUserId(req));
          return res.status(400).json({ error: `Ugyldig format: ${format}` });
        }
        case "salgsjournal": {
          const period = periodSpecSchema.parse(body.period);
          const data = await buildSalesJournalReport(period);
          if (format === "json") return sendJson(res, data);
          if (format === "csv")  return await sendAndStore(res, "salgsjournal", "csv", `salgsjournal-${period}.csv`, "text/csv; charset=utf-8", renderSalesJournalCsv(data), period, data.rows.length, adminUserId(req));
          if (format === "pdf")  return await sendAndStore(res, "salgsjournal", "pdf", `salgsjournal-${period}.pdf`, "application/pdf", await renderSalesJournalPdf(data), period, data.rows.length, adminUserId(req));
          return res.status(400).json({ error: `Ugyldig format: ${format}` });
        }
        case "kundespesifikasjon": {
          const customerId = z.string().min(1).parse(body.customerId);
          const period = periodSpecSchema.parse(body.period);
          const data = await buildCustomerLedgerReport(customerId, period);
          if (format === "json") return sendJson(res, data);
          if (format === "csv")  return await sendAndStore(res, "kundespesifikasjon", "csv", `kundespesifikasjon-${customerId}-${period}.csv`, "text/csv; charset=utf-8", renderCustomerLedgerCsv(data), period, data.movements.length, adminUserId(req));
          if (format === "pdf")  return await sendAndStore(res, "kundespesifikasjon", "pdf", `kundespesifikasjon-${customerId}-${period}.pdf`, "application/pdf", await renderCustomerLedgerPdf(data), period, data.movements.length, adminUserId(req));
          return res.status(400).json({ error: `Ugyldig format: ${format}` });
        }
        case "periodeavslutning": {
          const period = periodSpecSchema.parse(body.period);
          const parsed = parsePeriodSpec(period);
          if (parsed.month == null) return res.status(400).json({ error: "Periodeavslutning krever måneds-spec (YYYY-MM)" });
          const data = await buildPeriodCloseReport(period);
          if (format === "json") return sendJson(res, data);
          if (format === "csv")  return await sendAndStore(res, "periodeavslutning", "csv", `periodeavslutning-${period}.csv`, "text/csv; charset=utf-8", renderPeriodCloseCsv(data), period, data.vouchers.length, adminUserId(req));
          if (format === "pdf")  return await sendAndStore(res, "periodeavslutning", "pdf", `periodeavslutning-${period}.pdf`, "application/pdf", await renderPeriodClosePdf(data), period, data.vouchers.length, adminUserId(req));
          return res.status(400).json({ error: `Ugyldig format: ${format}` });
        }
        case "saf-t": {
          const period = periodSpecSchema.parse(body.period);
          const built = await buildSaftXml(period);
          if (built.validationErrors.length > 0 && format !== "json") {
            // Logg som failed men returner XML hvis admin ber om det med ?force=1
            const force = body.force === true || req.query.force === "1";
            if (!force) {
              await recordExport({
                kind: "saf-t", format: "xml", periodSpec: period,
                voucherCount: built.voucherCount, payloadSize: built.bytes,
                payloadHash: sha256(built.xml), status: "failed",
                errorMessage: built.validationErrors.map((e) => `${e.path}: ${e.message}`).join("; "),
                createdBy: adminUserId(req) ?? undefined,
              });
              return res.status(422).json({
                error: "SAF-T validering feilet",
                validationErrors: built.validationErrors,
                hint: "Send body.force = true for å eksportere likevel.",
              });
            }
          }
          if (format === "json") return res.json({
            ok: built.ok, validationErrors: built.validationErrors,
            invoiceCount: built.invoiceCount, voucherCount: built.voucherCount,
            bytes: built.bytes,
          });
          // default xml
          return await sendAndStore(res, "saf-t", "xml", `SAF-T-${period}.xml`, "application/xml; charset=utf-8", built.xml, period, built.voucherCount, adminUserId(req));
        }
        default:
          return res.status(404).json({ error: `Ukjent rapport-slug: ${slug}` });
      }
    } catch (err) {
      logger.error(TAG, `Rapport ${slug} feilet`, { error: err instanceof Error ? err.message : String(err) });
      const message = err instanceof Error ? err.message : "ukjent feil";
      res.status(500).json({ error: message });
    }
  });

  // ============================================================
  // GET /api/admin/accounting/reports/customers/search?period=YYYY-MM
  //   — for kundespesifikasjon-velgeren
  // ============================================================
  app.get("/api/admin/accounting/reports/customers/search", requireAdmin, async (req, res) => {
    const period = (req.query.period as string) || `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`;
    try {
      const list = await loadCustomersForPeriod(period);
      res.json({ customers: list });
    } catch (err) {
      const message = err instanceof Error ? err.message : "ukjent feil";
      res.status(400).json({ error: message });
    }
  });

  // ============================================================
  // GET /api/admin/accounting/exports — audit-log
  // ============================================================
  app.get("/api/admin/accounting/exports", requireAdmin, async (req, res) => {
    const limit = Math.min(Number(req.query.limit ?? 50), 200);
    const rows = await db.select().from(accountingExports)
      .orderBy(desc(accountingExports.createdAt))
      .limit(limit);
    res.json({ exports: rows });
  });

  // ============================================================
  // GET /api/admin/accounting/exports/:id/download
  // ============================================================
  app.get("/api/admin/accounting/exports/:id/download", requireAdmin, async (req, res) => {
    const [row] = await db.select().from(accountingExports).where(eq(accountingExports.id, req.params.id));
    if (!row) return res.status(404).json({ error: "Eksport ikke funnet" });
    if (!row.storagePath) return res.status(404).json({ error: "Ingen lagret artefakt for denne eksporten" });
    try {
      const { buffer } = await fetchArtifact(row.storagePath);
      const ext = row.format === "pdf" ? "pdf" : row.format === "xml" ? "xml" : row.format === "csv" ? "csv" : "bin";
      res.setHeader("Content-Type", row.format === "pdf" ? "application/pdf" : row.format === "xml" ? "application/xml" : "text/csv");
      res.setHeader("Content-Disposition", `attachment; filename="${row.kind}-${row.id}.${ext}"`);
      res.send(buffer);
    } catch (err) {
      logger.error(TAG, "Download failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "Kunne ikke hente artefakt" });
    }
  });

  // ============================================================
  // KONNEKTORER
  // ============================================================

  // GET /api/admin/accounting/connectors/available — alle registrerte
  app.get("/api/admin/accounting/connectors/available", requireAdmin, async (_req, res) => {
    res.json({
      connectors: listAvailableConnectors(),
      // Task #2239 — UI bruker dette flagget for å gråne ut "Installer" og
      // aktiverings-toggles for stub-konnektorer i prod.
      isProduction: isProductionEnv(),
      stubBlockMessage: STUB_BLOCK_MESSAGE,
    });
  });

  // GET /api/admin/accounting/connectors — installerte
  app.get("/api/admin/accounting/connectors", requireAdmin, async (_req, res) => {
    const rows = await db.select().from(accountingConnectors).orderBy(desc(accountingConnectors.createdAt));
    // Maskér hemmeligheter før vi sender til frontend.
    const masked = rows.map((r) => ({
      ...r,
      config: maskSecrets(r.config as Record<string, unknown>, r.connectorId),
    }));
    res.json({ connectors: masked });
  });

  // GET /api/admin/accounting/connectors/:id/sync-summary — Task #2376.
  // Tilkoblings-status + siste vellykkede synk pr. type for én konnektor.
  // UI bruker dette til å vise "Tilkoblet"/"Ikke tilkoblet" + "Sist X-synk".
  app.get("/api/admin/accounting/connectors/:id/sync-summary", requireAdmin, async (req, res) => {
    try {
      const [row] = await db.select().from(accountingConnectors).where(eq(accountingConnectors.id, req.params.id));
      if (!row) return res.status(404).json({ error: "Konnektor ikke funnet" });
      const { loadTripletexSyncSummary } = await import("../services/accounting/connectors/tripletex");
      const summary = row.connectorId === "tripletex"
        ? await loadTripletexSyncSummary(row.id)
        : [];
      const connected = row.lastTestOk === true;
      res.json({
        connectorId: row.connectorId,
        connected,
        lastTestAt: row.lastTestAt,
        lastTestOk: row.lastTestOk,
        lastTestMessage: row.lastTestMessage,
        syncSummary: summary,
      });
    } catch (err) {
      logger.error(TAG, "sync-summary feilet", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  const upsertConnectorSchema = z.object({
    connectorId: z.string().min(1),
    displayName: z.string().min(1),
    config: z.record(z.unknown()).default({}),
    isActive: z.boolean().default(true),
    isDefault: z.boolean().default(false),
    autoExportOnClose: z.boolean().default(false),
  });

  // POST /api/admin/accounting/connectors — installer/oppdater
  app.post("/api/admin/accounting/connectors", requireAdmin, async (req, res) => {
    try {
      const input = upsertConnectorSchema.parse(req.body);
      const impl = getConnector(input.connectorId);
      if (!impl) {
        return res.status(400).json({ error: `Ukjent konnektor: ${input.connectorId}` });
      }
      // Task #2239 — Blokker installasjon/aktivering av stub-konnektorer i prod.
      if (impl.isStub && isProductionEnv() && input.isActive) {
        return res.status(400).json({ error: STUB_BLOCK_MESSAGE });
      }
      // Hvis isDefault settes — clear gamle defaults først
      if (input.isDefault) {
        await db.update(accountingConnectors).set({ isDefault: false, updatedAt: new Date() });
      }
      const [created] = await db.insert(accountingConnectors).values({
        connectorId: input.connectorId,
        displayName: input.displayName,
        config: input.config,
        isActive: input.isActive,
        isDefault: input.isDefault,
        autoExportOnClose: input.autoExportOnClose,
        createdBy: adminUserId(req),
      }).returning();
      res.json({ connector: { ...created, config: maskSecrets(created.config as Record<string, unknown>, created.connectorId) } });
    } catch (err) {
      logger.error(TAG, "Konnektor-opprettelse feilet", { error: err instanceof Error ? err.message : String(err) });
      const message = err instanceof Error ? err.message : "ukjent feil";
      res.status(400).json({ error: message });
    }
  });

  // PATCH /api/admin/accounting/connectors/:id
  app.patch("/api/admin/accounting/connectors/:id", requireAdmin, async (req, res) => {
    const [existing] = await db.select().from(accountingConnectors).where(eq(accountingConnectors.id, req.params.id));
    if (!existing) return res.status(404).json({ error: "Konnektor ikke funnet" });
    const partial = z.object({
      displayName: z.string().optional(),
      config: z.record(z.unknown()).optional(),
      isActive: z.boolean().optional(),
      isDefault: z.boolean().optional(),
      autoExportOnClose: z.boolean().optional(),
    }).parse(req.body);
    // Task #2239 — Blokker re-aktivering av stub-konnektor i prod via PATCH.
    if (partial.isActive === true && isProductionEnv()) {
      const impl = getConnector(existing.connectorId);
      if (impl?.isStub) {
        return res.status(400).json({ error: STUB_BLOCK_MESSAGE });
      }
    }
    if (partial.isDefault) {
      await db.update(accountingConnectors).set({ isDefault: false, updatedAt: new Date() });
    }
    // Behold eksisterende config-felter når frontend sender masked verdier
    let mergedConfig = existing.config as Record<string, unknown>;
    if (partial.config) {
      mergedConfig = { ...mergedConfig, ...stripMaskedValues(partial.config) };
    }
    const [updated] = await db.update(accountingConnectors).set({
      displayName: partial.displayName ?? existing.displayName,
      config: mergedConfig,
      isActive: partial.isActive ?? existing.isActive,
      isDefault: partial.isDefault ?? existing.isDefault,
      autoExportOnClose: partial.autoExportOnClose ?? existing.autoExportOnClose,
      updatedAt: new Date(),
    }).where(eq(accountingConnectors.id, req.params.id)).returning();
    res.json({ connector: { ...updated, config: maskSecrets(updated.config as Record<string, unknown>, updated.connectorId) } });
  });

  // DELETE /api/admin/accounting/connectors/:id
  app.delete("/api/admin/accounting/connectors/:id", requireAdmin, async (req, res) => {
    const result = await db.delete(accountingConnectors).where(eq(accountingConnectors.id, req.params.id)).returning({ id: accountingConnectors.id });
    if (result.length === 0) return res.status(404).json({ error: "Konnektor ikke funnet" });
    res.json({ ok: true });
  });

  // POST /api/admin/accounting/connectors/:id/test
  app.post("/api/admin/accounting/connectors/:id/test", requireAdmin, async (req, res) => {
    const [row] = await db.select().from(accountingConnectors).where(eq(accountingConnectors.id, req.params.id));
    if (!row) return res.status(404).json({ error: "Konnektor ikke funnet" });
    const conn = getConnector(row.connectorId);
    if (!conn) return res.status(400).json({ error: `Konnektor-impl mangler for ${row.connectorId}` });
    try {
      const resolvedConfig = await resolveAccountingConnectorConfig(row);
      const result = await conn.testConnection({ config: resolvedConfig, connectorRowId: row.id, createdBy: adminUserId(req) });
      await db.update(accountingConnectors).set({
        lastTestAt: new Date(),
        lastTestOk: result.ok,
        lastTestMessage: result.message,
        updatedAt: new Date(),
      }).where(eq(accountingConnectors.id, row.id));
      res.json({ result });
    } catch (err) {
      const message = err instanceof Error ? err.message : "test feilet";
      await db.update(accountingConnectors).set({
        lastTestAt: new Date(),
        lastTestOk: false,
        lastTestMessage: message,
        updatedAt: new Date(),
      }).where(eq(accountingConnectors.id, row.id));
      res.status(500).json({ error: message });
    }
  });

  // POST /api/admin/accounting/connectors/:id/push
  // body: { period: 'YYYY-MM', kind: 'journal' | 'customers' }
  app.post("/api/admin/accounting/connectors/:id/push", requireAdmin, async (req, res) => {
    const [row] = await db.select().from(accountingConnectors).where(eq(accountingConnectors.id, req.params.id));
    if (!row) return res.status(404).json({ error: "Konnektor ikke funnet" });
    const conn = getConnector(row.connectorId);
    if (!conn) return res.status(400).json({ error: `Konnektor-impl mangler for ${row.connectorId}` });
    const body = z.object({
      period: periodSpecSchema,
      kind: z.enum(["journal", "customers"]).default("journal"),
    }).parse(req.body ?? {});

    try {
      let pushResult;
      const resolvedConfig = await resolveAccountingConnectorConfig(row);
      if (body.kind === "journal") {
        const report = await buildPeriodCloseReport(body.period);
        pushResult = await conn.pushJournal(report, { config: resolvedConfig, connectorRowId: row.id, createdBy: adminUserId(req) });
      } else {
        const list = await loadCustomersForPeriod(body.period);
        pushResult = await conn.pushCustomers(list, { config: resolvedConfig, connectorRowId: row.id, createdBy: adminUserId(req) });
      }

      const exportRow = await recordExport({
        kind: "connector-push", format: "api",
        periodSpec: body.period, connectorId: row.connectorId, connectorRowId: row.id,
        voucherCount: pushResult.voucherCount,
        externalRef: pushResult.externalRef,
        status: pushResult.ok ? "success" : "failed",
        errorMessage: pushResult.errorMessage,
        createdBy: adminUserId(req) ?? undefined,
      });
      res.json({ ok: pushResult.ok, exportId: exportRow.id, externalRef: pushResult.externalRef, voucherCount: pushResult.voucherCount });
    } catch (err) {
      const message = err instanceof Error ? err.message : "push feilet";
      logger.error(TAG, `Konnektor-push for ${row.connectorId} feilet`, { error: err instanceof Error ? err.message : String(err) });
      await recordExport({
        kind: "connector-push", format: "api",
        periodSpec: body.period, connectorId: row.connectorId, connectorRowId: row.id,
        status: "failed", errorMessage: message,
        createdBy: adminUserId(req) ?? undefined,
      });
      res.status(500).json({ error: message });
    }
  });

  // ============================================================
  // TOVEIS-SYNC (Task #455)
  // ============================================================

  async function loadConnectorOr404(req: Request, res: Response) {
    const [row] = await db.select().from(accountingConnectors).where(eq(accountingConnectors.id, req.params.id));
    if (!row) {
      res.status(404).json({ error: "Konnektor ikke funnet" });
      return null;
    }
    const conn = getConnector(row.connectorId);
    if (!conn) {
      res.status(400).json({ error: `Konnektor-impl mangler for ${row.connectorId}` });
      return null;
    }
    return { row, conn };
  }

  // POST /api/admin/accounting/connectors/:id/attach-pdf  { invoiceId }
  app.post("/api/admin/accounting/connectors/:id/attach-pdf", requireAdmin, async (req, res) => {
    const loaded = await loadConnectorOr404(req, res);
    if (!loaded) return;
    const body = z.object({ invoiceId: z.string().min(1) }).parse(req.body ?? {});
    try {
      if (!loaded.conn.attachVoucherFile) {
        return res.status(400).json({ error: `Konnektor ${loaded.row.connectorId} støtter ikke PDF-vedlegg` });
      }
      const [inv] = await db.select().from(invoices).where(eq(invoices.id, body.invoiceId));
      if (!inv || !inv.pdfUrl) return res.status(404).json({ error: "Faktura/PDF ikke funnet" });
      const [extra] = await db.select().from(invoiceExtra).where(eq(invoiceExtra.invoiceId, inv.id));
      if (!extra?.pdfHash) return res.status(400).json({ error: "Faktura mangler PDF-hash" });
      const pdf = await fetchArchivedPdf(inv.pdfUrl, extra.pdfHash);
      // Single-target: kun denne konnektoren — ikke trigger andre auto-attach
      // konnektorer (det skjer i `attachInvoicePdfToActiveConnectors` fra
      // invoice-service).
      const attempt = await attachInvoicePdfToConnector({
        connectorRowId: loaded.row.id,
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber ?? inv.id,
        pdf,
      });
      res.json({ ok: attempt.ok, attempts: [attempt] });
    } catch (err) {
      const message = err instanceof Error ? err.message : "attach feilet";
      logger.error(TAG, `Manuell PDF-attach feilet`, { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: message });
    }
  });

  // POST /api/admin/accounting/connectors/:id/voucher-mapping  { invoiceId, externalVoucherRef }
  // Eksplisitt mapping mellom lokal faktura og ekstern voucher-/bilags-ID
  // i regnskaps-systemet. Brukes når attach-PDF feilet ("ingen voucher-ref")
  // og admin har funnet riktig bilag manuelt i Tripletex/Fiken/etc.
  app.post("/api/admin/accounting/connectors/:id/voucher-mapping", requireAdmin, async (req, res) => {
    const loaded = await loadConnectorOr404(req, res);
    if (!loaded) return;
    const body = z.object({
      invoiceId: z.string().min(1),
      externalVoucherRef: z.string().min(1),
    }).parse(req.body ?? {});
    try {
      const [inv] = await db.select({ id: invoices.id }).from(invoices).where(eq(invoices.id, body.invoiceId));
      if (!inv) return res.status(404).json({ error: "Faktura ikke funnet" });
      await recordInvoiceVoucherMapping({
        connectorRowId: loaded.row.id,
        invoiceId: body.invoiceId,
        externalVoucherRef: body.externalVoucherRef,
        source: "manual",
        createdBy: adminUserId(req) ?? "admin",
      });
      res.json({ ok: true });
    } catch (err) {
      logger.error(TAG, `voucher-mapping feilet`, { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: err instanceof Error ? err.message : "mapping feilet" });
    }
  });

  // POST /api/admin/accounting/connectors/:id/pull-payments  { since? }
  app.post("/api/admin/accounting/connectors/:id/pull-payments", requireAdmin, async (req, res) => {
    const loaded = await loadConnectorOr404(req, res);
    if (!loaded) return;
    const body = z.object({ since: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).parse(req.body ?? {});
    try {
      if (!loaded.conn.fetchPayments) {
        return res.status(400).json({ error: `Konnektor ${loaded.row.connectorId} støtter ikke betalings-pull` });
      }
      const summary = await pullPaymentsFromConnector({
        connectorRowId: loaded.row.id,
        since: body.since,
        triggeredBy: adminUserId(req) ?? "admin",
      });
      res.json({ ok: true, summary });
    } catch (err) {
      const message = err instanceof Error ? err.message : "pull feilet";
      logger.error(TAG, `pull-payments feilet`, { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: message });
    }
  });

  // POST /api/admin/accounting/connectors/:id/sync-customers  { direction, since? }
  app.post("/api/admin/accounting/connectors/:id/sync-customers", requireAdmin, async (req, res) => {
    const loaded = await loadConnectorOr404(req, res);
    if (!loaded) return;
    const body = z.object({
      direction: z.enum(["push", "pull", "both"]).default("both"),
      since: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      sinceDays: z.number().int().min(1).max(3650).optional(),
    }).parse(req.body ?? {});
    try {
      const triggeredBy = adminUserId(req) ?? "admin";
      const result: Record<string, unknown> = {};
      if (body.direction === "push" || body.direction === "both") {
        if (loaded.conn.syncCustomer) {
          result.push = await pushCustomersToConnector({ connectorRowId: loaded.row.id, sinceDays: body.sinceDays, triggeredBy });
        } else {
          result.push = { skipped: `Konnektor ${loaded.row.connectorId} støtter ikke kunde-push` };
        }
      }
      if (body.direction === "pull" || body.direction === "both") {
        if (loaded.conn.fetchCustomers) {
          result.pull = await pullCustomersFromConnector({ connectorRowId: loaded.row.id, since: body.since, triggeredBy });
        } else {
          result.pull = { skipped: `Konnektor ${loaded.row.connectorId} støtter ikke kunde-pull` };
        }
      }
      res.json({ ok: true, ...result });
    } catch (err) {
      const message = err instanceof Error ? err.message : "sync feilet";
      logger.error(TAG, `sync-customers feilet`, { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: message });
    }
  });

  // POST /api/admin/accounting/connectors/:id/close-period  { period, note? }
  app.post("/api/admin/accounting/connectors/:id/close-period", requireAdmin, async (req, res) => {
    const loaded = await loadConnectorOr404(req, res);
    if (!loaded) return;
    const body = z.object({
      period: z.string().regex(/^\d{4}-\d{2}$/),
      note: z.string().optional(),
    }).parse(req.body ?? {});
    try {
      if (!loaded.conn.closePeriod) {
        return res.status(400).json({ error: `Konnektor ${loaded.row.connectorId} støtter ikke periode-lukking` });
      }
      const [lock] = await db
        .insert(connectorPeriodLocks)
        .values({
          connectorRowId: loaded.row.id,
          period: body.period,
          status: "pending",
          requestedBy: adminUserId(req),
        })
        .onConflictDoUpdate({
          target: [connectorPeriodLocks.connectorRowId, connectorPeriodLocks.period],
          set: {
            status: "pending",
            requestedBy: adminUserId(req),
            requestedAt: new Date(),
            completedAt: null,
            errorMessage: null,
          },
        })
        .returning();

      try {
        const result = await loaded.conn.closePeriod(
          { period: body.period, note: body.note },
          { config: loaded.row.config as Record<string, unknown>, connectorRowId: loaded.row.id, createdBy: adminUserId(req) },
        );
        await db
          .update(connectorPeriodLocks)
          .set({
            status: result.status === "closed" ? "closed" : result.status === "already_closed" ? "already_closed" : result.ok ? "pending" : "failed",
            externalRef: result.externalRef ?? null,
            message: result.message ?? null,
            errorMessage: result.ok ? null : (result.message ?? "ukjent feil"),
            completedAt: new Date(),
          })
          .where(eq(connectorPeriodLocks.id, lock.id));
        res.json({ ok: result.ok, lockId: lock.id, result });
      } catch (err) {
        const message = err instanceof Error ? err.message : "close-period feilet";
        await db
          .update(connectorPeriodLocks)
          .set({ status: "failed", errorMessage: message, completedAt: new Date() })
          .where(eq(connectorPeriodLocks.id, lock.id));
        throw err;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "close-period feilet";
      logger.error(TAG, `close-period feilet`, { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: message });
    }
  });

  // GET /api/admin/accounting/connectors/:id/customer-links
  app.get("/api/admin/accounting/connectors/:id/customer-links", requireAdmin, async (req, res) => {
    const loaded = await loadConnectorOr404(req, res);
    if (!loaded) return;
    const [stats, unlinked] = await Promise.all([
      getCustomerLinkStats(loaded.row.id),
      listUnlinkedCustomers(loaded.row.id, 25),
    ]);
    res.json({ stats, unlinked });
  });

  // GET /api/admin/accounting/connectors/:id/period-locks
  app.get("/api/admin/accounting/connectors/:id/period-locks", requireAdmin, async (req, res) => {
    const loaded = await loadConnectorOr404(req, res);
    if (!loaded) return;
    const rows = await db
      .select()
      .from(connectorPeriodLocks)
      .where(eq(connectorPeriodLocks.connectorRowId, loaded.row.id))
      .orderBy(desc(connectorPeriodLocks.requestedAt))
      .limit(50);
    res.json({ locks: rows });
  });

  // GET /api/admin/accounting/connectors/:id/payment-pulls
  app.get("/api/admin/accounting/connectors/:id/payment-pulls", requireAdmin, async (req, res) => {
    const loaded = await loadConnectorOr404(req, res);
    if (!loaded) return;
    const rows = await db
      .select()
      .from(connectorPaymentPulls)
      .where(eq(connectorPaymentPulls.connectorRowId, loaded.row.id))
      .orderBy(desc(connectorPaymentPulls.startedAt))
      .limit(25);
    res.json({ pulls: rows });
  });
}

// ----------------------------------------------------------------
// helpers
// ----------------------------------------------------------------

function sendJson(res: Response, data: unknown) {
  res.json(data);
}

async function sendAndStore(
  res: Response,
  kind: string,
  format: "pdf" | "csv" | "xml",
  filename: string,
  contentType: string,
  content: string | Buffer,
  periodSpec: string,
  voucherCount: number,
  createdBy: string | null,
) {
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf-8");
  const stored = await storeExportArtifact({
    kind, ext: format, contentType, content: buf, filenameHint: kind,
  });
  await recordExport({
    kind, format,
    periodSpec, voucherCount,
    payloadHash: stored.hash, payloadSize: stored.size, storagePath: stored.path,
    status: "success", createdBy: createdBy ?? undefined,
  });
  res.setHeader("Content-Type", contentType);
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send(buf);
}

function maskSecrets(config: Record<string, unknown> | null, connectorId: string): Record<string, unknown> {
  if (!config) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(config)) {
    if (typeof v === "string" && /token|secret|key|password/i.test(k) && v.length > 0) {
      out[k] = `••••••••${v.slice(-4)}`;
    } else {
      out[k] = v;
    }
  }
  return out;
}

function stripMaskedValues(config: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(config)) {
    if (typeof v === "string" && v.startsWith("••••••••")) continue;
    out[k] = v;
  }
  return out;
}
