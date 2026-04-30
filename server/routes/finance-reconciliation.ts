// Task #447 — Admin-API for finans-avstemming og tviste-innboks.
//
// Endpoints:
//   GET    /api/admin/finance/reconciliation/daily?from&to[&provider][&frontId]
//   GET    /api/admin/finance/payouts?from&to[&provider][&frontId]
//   GET    /api/admin/finance/payouts/:id
//   POST   /api/admin/finance/payouts/:id/bank-match  { bankTransactionId | null }
//   POST   /api/admin/finance/payouts/sync            { provider?, frontId?, lookbackDays? }
//
//   GET    /api/admin/finance/disputes[?provider&status&openOnly]
//   GET    /api/admin/finance/disputes/:id
//   PATCH  /api/admin/finance/disputes/:id/draft      { ...EvidenceDraft }
//   POST   /api/admin/finance/disputes/:id/files      { filename, path, hash, size }
//   DELETE /api/admin/finance/disputes/:id/files      { path }
//   POST   /api/admin/finance/disputes/:id/submit
//   POST   /api/admin/finance/disputes/:id/mark-submitted  { note }
//   POST   /api/admin/finance/disputes/sync           { frontId? }

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { requireAdmin, currentSessionFrontId, userCanAccessFront } from "../auth";
import { logger } from "../logger";

function currentSessionUserId(req: Request): string | null {
  return (req.session as { userId?: string | null } | undefined)?.userId ?? null;
}
import {
  syncStripePayouts,
  syncKlarnaSettlements,
  syncVippsPayouts,
  listPayouts,
  getPayoutWithLines,
  setPayoutBankMatch,
  getDailyReconciliation,
  processPayoutSync,
  toSyncResultUi,
  toDailyReconciliationUi,
  toPayoutLineUi,
} from "../services/payments/payouts-service";
import {
  listDisputes,
  getDispute,
  updateEvidenceDraft,
  attachEvidenceFile,
  removeEvidenceFile,
  submitToProvider,
  markSubmittedManually,
  syncStripeDisputes,
  syncKlarnaDisputes,
  syncVippsDisputes,
  type EvidenceDraft,
} from "../services/payments/disputes-service";

const TAG = "FinanceReconciliationRoutes";

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}

function effectiveFrontId(req: Request): string | null | undefined {
  const session = currentSessionFrontId(req);
  const queryFront = (req.query.frontId as string | undefined) || undefined;
  if (session) {
    if (queryFront && queryFront !== session) {
      return undefined; // signal "forbidden"
    }
    return session;
  }
  return queryFront ?? null;
}

const providerSchema = z.enum(["stripe", "vipps", "klarna"]);

export function registerFinanceReconciliationRoutes(app: Express): void {
  // -------------------------------------------------------------------------
  // Daglig avstemmings-aggregat
  // -------------------------------------------------------------------------
  app.get("/api/admin/finance/reconciliation/daily", requireAdmin, async (req, res) => {
    try {
      const fid = effectiveFrontId(req);
      if (fid === undefined) {
        res.status(403).json({ error: "front_mismatch" });
        return;
      }
      const fromDate = (req.query.from as string | undefined) ?? daysAgo(30);
      const toDate = (req.query.to as string | undefined) ?? todayIsoDate();
      const rows = await getDailyReconciliation({ frontId: fid, fromDate, toDate });
      res.json({ from: fromDate, to: toDate, rows: rows.map(toDailyReconciliationUi) });
    } catch (err: unknown) {
      logger.error(TAG, "daily reconciliation failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // -------------------------------------------------------------------------
  // Payouts: liste / detalj / bank-match / sync
  // -------------------------------------------------------------------------
  app.get("/api/admin/finance/payouts", requireAdmin, async (req, res) => {
    try {
      const fid = effectiveFrontId(req);
      if (fid === undefined) {
        res.status(403).json({ error: "front_mismatch" });
        return;
      }
      const provider = req.query.provider as string | undefined;
      const parsedProvider = provider ? providerSchema.safeParse(provider) : null;
      const fromDate = req.query.from as string | undefined;
      const toDate = req.query.to as string | undefined;
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : undefined;
      const rows = await listPayouts({
        frontId: fid,
        provider: parsedProvider?.success ? parsedProvider.data : null,
        fromDate: fromDate ?? null,
        toDate: toDate ?? null,
        limit,
      });
      res.json({ payouts: rows });
    } catch (err: unknown) {
      logger.error(TAG, "list payouts failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  app.get("/api/admin/finance/payouts/:id", requireAdmin, async (req, res) => {
    try {
      const result = await getPayoutWithLines(req.params.id);
      if (!result) {
        res.status(404).json({ error: "not found" });
        return;
      }
      if (!userCanAccessFront(req, result.payout.frontId ?? null)) {
        res.status(403).json({ error: "front_mismatch" });
        return;
      }
      res.json({
        payout: result.payout,
        lines: result.lines.map(toPayoutLineUi),
      });
    } catch (err: unknown) {
      logger.error(TAG, "get payout failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  const bankMatchSchema = z.object({
    bankTransactionId: z.string().nullable(),
  });
  app.post("/api/admin/finance/payouts/:id/bank-match", requireAdmin, async (req, res) => {
    try {
      const parsed = bankMatchSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "invalid body", issues: parsed.error.flatten() });
        return;
      }
      const result = await getPayoutWithLines(req.params.id);
      if (!result) {
        res.status(404).json({ error: "not found" });
        return;
      }
      if (!userCanAccessFront(req, result.payout.frontId ?? null)) {
        res.status(403).json({ error: "front_mismatch" });
        return;
      }
      await setPayoutBankMatch(req.params.id, parsed.data.bankTransactionId);
      res.json({ ok: true });
    } catch (err: unknown) {
      logger.error(TAG, "bank-match failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  const syncSchema = z.object({
    provider: providerSchema.optional(),
    frontId: z.string().nullable().optional(),
    lookbackDays: z.number().int().min(1).max(90).optional(),
  });
  app.post("/api/admin/finance/payouts/sync", requireAdmin, async (req, res) => {
    try {
      const parsed = syncSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: "invalid body", issues: parsed.error.flatten() });
        return;
      }
      const sessionFront = currentSessionFrontId(req);
      const fid = sessionFront ?? parsed.data.frontId ?? null;
      if (sessionFront && parsed.data.frontId && parsed.data.frontId !== sessionFront) {
        res.status(403).json({ error: "front_mismatch" });
        return;
      }
      const lookbackDays = parsed.data.lookbackDays ?? 14;
      const results = [];
      if (!parsed.data.provider || parsed.data.provider === "stripe") {
        results.push(await syncStripePayouts({ frontId: fid, lookbackDays }));
      }
      if (!parsed.data.provider || parsed.data.provider === "klarna") {
        results.push(await syncKlarnaSettlements({ frontId: fid, lookbackDays }));
      }
      if (!parsed.data.provider || parsed.data.provider === "vipps") {
        results.push(await syncVippsPayouts({ frontId: fid, lookbackDays }));
      }
      res.json({ results: results.map(toSyncResultUi) });
    } catch (err: unknown) {
      logger.error(TAG, "sync failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // -------------------------------------------------------------------------
  // Disputes
  // -------------------------------------------------------------------------
  app.get("/api/admin/finance/disputes", requireAdmin, async (req, res) => {
    try {
      const fid = effectiveFrontId(req);
      if (fid === undefined) {
        res.status(403).json({ error: "front_mismatch" });
        return;
      }
      const provider = req.query.provider as string | undefined;
      const parsedProvider = provider ? providerSchema.safeParse(provider) : null;
      const status = (req.query.status as string | undefined) ?? null;
      const openOnly = req.query.openOnly === "true";
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : undefined;
      const rows = await listDisputes({
        frontId: fid,
        provider: parsedProvider?.success ? parsedProvider.data : null,
        status,
        openOnly,
        limit,
      });
      res.json({ disputes: rows });
    } catch (err: unknown) {
      logger.error(TAG, "list disputes failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  app.get("/api/admin/finance/disputes/:id", requireAdmin, async (req, res) => {
    try {
      const dispute = await getDispute(req.params.id);
      if (!dispute) {
        res.status(404).json({ error: "not found" });
        return;
      }
      if (!userCanAccessFront(req, dispute.frontId ?? null)) {
        res.status(403).json({ error: "front_mismatch" });
        return;
      }
      res.json({ dispute });
    } catch (err: unknown) {
      logger.error(TAG, "get dispute failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  const draftSchema = z.object({
    customerCommunication: z.string().optional(),
    productDescription: z.string().optional(),
    shippingProof: z.string().optional(),
    refundPolicy: z.string().optional(),
    serviceDocumentation: z.string().optional(),
    freeText: z.string().optional(),
  });
  app.patch("/api/admin/finance/disputes/:id/draft", requireAdmin, async (req, res) => {
    try {
      const parsed = draftSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "invalid body", issues: parsed.error.flatten() });
        return;
      }
      const dispute = await getDispute(req.params.id);
      if (!dispute) {
        res.status(404).json({ error: "not found" });
        return;
      }
      if (!userCanAccessFront(req, dispute.frontId ?? null)) {
        res.status(403).json({ error: "front_mismatch" });
        return;
      }
      await updateEvidenceDraft(req.params.id, parsed.data as EvidenceDraft, currentSessionUserId(req));
      res.json({ ok: true });
    } catch (err: unknown) {
      logger.error(TAG, "update draft failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  const fileSchema = z.object({
    filename: z.string(),
    path: z.string(),
    hash: z.string(),
    size: z.number().int().min(0),
  });
  app.post("/api/admin/finance/disputes/:id/files", requireAdmin, async (req, res) => {
    try {
      const parsed = fileSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "invalid body", issues: parsed.error.flatten() });
        return;
      }
      const dispute = await getDispute(req.params.id);
      if (!dispute) {
        res.status(404).json({ error: "not found" });
        return;
      }
      if (!userCanAccessFront(req, dispute.frontId ?? null)) {
        res.status(403).json({ error: "front_mismatch" });
        return;
      }
      await attachEvidenceFile(req.params.id, {
        ...parsed.data,
        uploadedAt: new Date().toISOString(),
        uploadedBy: currentSessionUserId(req),
      });
      res.json({ ok: true });
    } catch (err: unknown) {
      logger.error(TAG, "attach file failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  const removeFileSchema = z.object({ path: z.string() });
  app.delete("/api/admin/finance/disputes/:id/files", requireAdmin, async (req, res) => {
    try {
      const parsed = removeFileSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "invalid body", issues: parsed.error.flatten() });
        return;
      }
      const dispute = await getDispute(req.params.id);
      if (!dispute) {
        res.status(404).json({ error: "not found" });
        return;
      }
      if (!userCanAccessFront(req, dispute.frontId ?? null)) {
        res.status(403).json({ error: "front_mismatch" });
        return;
      }
      await removeEvidenceFile(req.params.id, parsed.data.path);
      res.json({ ok: true });
    } catch (err: unknown) {
      logger.error(TAG, "remove file failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  app.post("/api/admin/finance/disputes/:id/submit", requireAdmin, async (req, res) => {
    try {
      const dispute = await getDispute(req.params.id);
      if (!dispute) {
        res.status(404).json({ error: "not found" });
        return;
      }
      if (!userCanAccessFront(req, dispute.frontId ?? null)) {
        res.status(403).json({ error: "front_mismatch" });
        return;
      }
      const result = await submitToProvider({
        disputeId: req.params.id,
        userId: currentSessionUserId(req),
      });
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      res.json(result);
    } catch (err: unknown) {
      logger.error(TAG, "submit failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  const markSubmittedSchema = z.object({ note: z.string().min(1).max(1000) });
  app.post("/api/admin/finance/disputes/:id/mark-submitted", requireAdmin, async (req, res) => {
    try {
      const parsed = markSubmittedSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "invalid body", issues: parsed.error.flatten() });
        return;
      }
      const dispute = await getDispute(req.params.id);
      if (!dispute) {
        res.status(404).json({ error: "not found" });
        return;
      }
      if (!userCanAccessFront(req, dispute.frontId ?? null)) {
        res.status(403).json({ error: "front_mismatch" });
        return;
      }
      await markSubmittedManually(req.params.id, currentSessionUserId(req), parsed.data.note);
      res.json({ ok: true });
    } catch (err: unknown) {
      logger.error(TAG, "mark-submitted failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  app.post("/api/admin/finance/disputes/sync", requireAdmin, async (req, res) => {
    try {
      const sessionFront = currentSessionFrontId(req);
      const queryFront = req.body?.frontId ?? null;
      if (sessionFront && queryFront && queryFront !== sessionFront) {
        res.status(403).json({ error: "front_mismatch" });
        return;
      }
      const fid = sessionFront ?? queryFront;
      const optionalProvider = req.body?.provider as string | undefined;
      const parsedProvider = optionalProvider
        ? providerSchema.safeParse(optionalProvider)
        : null;
      const wantStripe = !parsedProvider || (parsedProvider.success && parsedProvider.data === "stripe");
      const wantKlarna = !parsedProvider || (parsedProvider.success && parsedProvider.data === "klarna");
      const wantVipps = !parsedProvider || (parsedProvider.success && parsedProvider.data === "vipps");

      const results: Array<{ provider: string; fetched: number; written: number; errors: string[] }> = [];
      if (wantStripe) {
        const r = await syncStripeDisputes({ frontId: fid });
        results.push({ provider: "stripe", fetched: r.fetched, written: r.upserted, errors: r.errors });
      }
      if (wantKlarna) {
        const r = await syncKlarnaDisputes({ frontId: fid });
        results.push({ provider: "klarna", fetched: r.fetched, written: r.upserted, errors: r.errors });
      }
      if (wantVipps) {
        const r = await syncVippsDisputes({ frontId: fid });
        results.push({ provider: "vipps", fetched: r.fetched, written: r.upserted, errors: r.errors });
      }
      // UI Tvister.tsx forventer aggregert { fetched, written } — summer.
      const fetched = results.reduce((a, r) => a + r.fetched, 0);
      const written = results.reduce((a, r) => a + r.written, 0);
      res.json({ fetched, written, results });
    } catch (err: unknown) {
      logger.error(TAG, "sync disputes failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });
}

// Re-eksport for scheduler-bruk
export { processPayoutSync };
