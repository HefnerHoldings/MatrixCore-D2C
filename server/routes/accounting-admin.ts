// Admin-API for regnskap. Perioder (åpen/lukket), entries-listing,
// bank-fil-upload (rå-lagring), eksport-nedlasting.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db } from "../db";
import { eq, desc, and, sql } from "drizzle-orm";
import multer from "multer";
import {
  accountingPeriods, accountingEntries, accountingAccounts, bankImports, unmatchedPayments,
} from "@shared/schema";
import { requireAdmin } from "../auth";
import { listPeriods, ensurePeriod, aggregateJournal } from "../services/accounting/periods";
import { closePeriod } from "../services/accounting/close-period";
import { ingestBankFile } from "../services/accounting/bank-import";
import { NS4102_SEED } from "../services/accounting/chart-of-accounts";
import { getAccountingStatus } from "../services/accounting/status";
import { logger } from "../logger";

const TAG = "AccountingAdmin";
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

export function registerAccountingAdminRoutes(app: Express): void {
  // GET /api/admin/accounting/status — Task #2241. Reell konnektor-status.
  app.get("/api/admin/accounting/status", requireAdmin, async (_req, res) => {
    try {
      const status = await getAccountingStatus();
      res.json(status);
    } catch (err: unknown) {
      logger.error(TAG, "status failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // POST /api/admin/accounting/seed — seed kontoplan (idempotent)
  app.post("/api/admin/accounting/seed", requireAdmin, async (_req, res) => {
    try {
      for (const a of NS4102_SEED) {
        await db.insert(accountingAccounts).values({
          code: a.code, name: a.name, kind: a.kind, vatRate: a.vatRate ?? null,
        }).onConflictDoNothing();
      }
      const all = await db.select().from(accountingAccounts);
      res.json({ accounts: all });
    } catch (err: unknown) {
      res.status(500).json({ error: String(err) });
    }
  });

  // GET /api/admin/accounting/accounts
  app.get("/api/admin/accounting/accounts", requireAdmin, async (_req, res) => {
    const rows = await db.select().from(accountingAccounts).orderBy(accountingAccounts.code);
    res.json({ accounts: rows });
  });

  // GET /api/admin/accounting/periods
  app.get("/api/admin/accounting/periods", requireAdmin, async (_req, res) => {
    const periods = await listPeriods(48);
    res.json({ periods });
  });

  // POST /api/admin/accounting/periods/ensure  { year, month }
  const ensureSchema = z.object({ year: z.number().int(), month: z.number().int().min(1).max(12) });
  app.post("/api/admin/accounting/periods/ensure", requireAdmin, async (req, res) => {
    try {
      const body = ensureSchema.parse(req.body);
      const p = await ensurePeriod(body.year, body.month);
      res.json({ period: p });
    } catch (err: unknown) { res.status(400).json({ error: String(err) }); }
  });

  // GET /api/admin/accounting/periods/:id/journal — aggregert
  app.get("/api/admin/accounting/periods/:id/journal", requireAdmin, async (req, res) => {
    try {
      const rows = await aggregateJournal(req.params.id);
      res.json({ rows });
    } catch (err: unknown) { res.status(500).json({ error: String(err) }); }
  });

  // GET /api/admin/accounting/periods/:id/entries — alle entries i perioden
  app.get("/api/admin/accounting/periods/:id/entries", requireAdmin, async (req, res) => {
    try {
      const rows = await db.select().from(accountingEntries)
        .where(eq(accountingEntries.periodId, req.params.id))
        .orderBy(desc(accountingEntries.entryDate), accountingEntries.voucherNumber);
      res.json({ entries: rows });
    } catch (err: unknown) { res.status(500).json({ error: String(err) }); }
  });

  // POST /api/admin/accounting/periods/:id/close
  app.post("/api/admin/accounting/periods/:id/close", requireAdmin, async (req, res) => {
    try {
      const [p] = await db.select().from(accountingPeriods).where(eq(accountingPeriods.id, req.params.id));
      if (!p) { res.status(404).json({ error: "period not found" }); return; }
      const closedBy = (req as { user?: { username?: string } }).user?.username ?? "admin";
      const result = await closePeriod(p.year, p.month, closedBy);
      res.json(result);
    } catch (err: unknown) {
      logger.error(TAG, "close failed", { error: String(err) });
      res.status(400).json({ error: String(err) });
    }
  });

  // POST /api/admin/accounting/bank-import — multipart upload
  app.post("/api/admin/accounting/bank-import", requireAdmin, upload.single("file"), async (req, res) => {
    try {
      const file = (req as Request & { file?: Express.Multer.File }).file;
      if (!file) { res.status(400).json({ error: "missing file" }); return; }
      const username = (req as { user?: { username?: string } }).user?.username ?? "admin";
      const result = await ingestBankFile({
        filename: file.originalname,
        buffer: file.buffer,
        uploadedBy: username,
      });
      // T6: Kjør auto-matching umiddelbart etter parsing.
      const { runMatchingForImport } = await import("../services/billing/payment-matching");
      const matched = await runMatchingForImport(result.importId).catch((err: unknown) => {
        logger.warn(TAG, "auto-match etter import feilet", { error: String(err) });
        return { total: 0, matched: 0, flagged: 0, noKid: 0 };
      });
      res.json({ ...result, autoMatch: matched });
    } catch (err: unknown) {
      logger.error(TAG, "bank-import failed", { error: String(err) });
      res.status(400).json({ error: String(err) });
    }
  });

  // GET /api/admin/accounting/bank-imports
  app.get("/api/admin/accounting/bank-imports", requireAdmin, async (_req, res) => {
    const rows = await db.select().from(bankImports).orderBy(desc(bankImports.uploadedAt)).limit(100);
    res.json({ imports: rows });
  });

  // GET /api/admin/accounting/unmatched
  app.get("/api/admin/accounting/unmatched", requireAdmin, async (req, res) => {
    const importId = req.query.importId as string | undefined;
    const where = importId ? eq(unmatchedPayments.bankImportId, importId) : sql`matched_invoice_id IS NULL`;
    const rows = await db.select().from(unmatchedPayments).where(where).orderBy(desc(unmatchedPayments.createdAt)).limit(500);
    res.json({ payments: rows });
  });
}
