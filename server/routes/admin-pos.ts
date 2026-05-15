// Task #2302 — Admin-API for POS-terminaler, skift og transaksjoner.

import type { Express, Request, Response } from "express";
import crypto from "crypto";
import { z } from "zod";
import { and, eq, desc, isNull, sql } from "drizzle-orm";
import { db } from "../db";
import {
  posTerminals,
  posShifts,
  posTransactions,
  POS_TERMINAL_KINDS,
  POS_PAYMENT_METHODS,
} from "@shared/schema";
import { requireAdmin } from "../auth";
import { logger } from "../logger";

const TAG = "AdminPos";

function tenantOrFail(req: Request, res: Response): string | null {
  const ctx = req.tenantContext;
  if (!ctx) { res.status(403).json({ error: "Mangler tenant-kontekst" }); return null; }
  return ctx.tenantId;
}

function userIdFromReq(req: Request): string | null {
  const sess = (req.session ?? {}) as { user?: { id?: string } };
  return sess.user?.id ?? null;
}

async function listTerminals(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  const rows = await db.select().from(posTerminals)
    .where(eq(posTerminals.tenantId, tenantId))
    .orderBy(desc(posTerminals.updatedAt));
  // Maskér pairing-token (vises bare i create-respons).
  const items = rows.map((r) => ({ ...r, pairingToken: r.pairingToken ? "***" : null }));
  res.json({ terminals: items });
}

async function createTerminal(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  try {
    const schema = z.object({
      name: z.string().min(1).max(120),
      location: z.string().optional(),
      kind: z.enum(POS_TERMINAL_KINDS as unknown as [string, ...string[]]).default("pwa"),
      frontId: z.string().nullable().optional(),
      settings: z.record(z.unknown()).optional(),
    });
    const parsed = schema.parse(req.body);
    const pairingToken = crypto.randomBytes(16).toString("hex");
    const [row] = await db.insert(posTerminals).values({
      tenantId,
      frontId: parsed.frontId ?? null,
      name: parsed.name,
      location: parsed.location,
      kind: parsed.kind,
      settings: (parsed.settings ?? {}) as Record<string, unknown>,
      pairingToken,
    }).returning();
    res.json({ terminal: row });
  } catch (err) {
    if (String(err).includes("unique")) return res.status(409).json({ error: "Terminal med dette navnet finnes allerede" });
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function updateTerminal(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  try {
    const schema = z.object({
      name: z.string().min(1).optional(),
      location: z.string().optional(),
      status: z.enum(["pending_pairing", "active", "disabled"]).optional(),
      settings: z.record(z.unknown()).optional(),
    });
    const parsed = schema.parse(req.body);
    const result = await db.update(posTerminals).set({ ...parsed, updatedAt: new Date() })
      .where(and(eq(posTerminals.id, req.params.id), eq(posTerminals.tenantId, tenantId)))
      .returning({ id: posTerminals.id });
    if (!result.length) return res.status(404).json({ error: "Terminal ikke funnet" });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function deleteTerminal(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  await db.delete(posTerminals).where(and(eq(posTerminals.id, req.params.id), eq(posTerminals.tenantId, tenantId)));
  res.json({ ok: true });
}

async function pairTerminal(req: Request, res: Response) {
  // PWA-en kaller dette med pairing-token + ny PIN for å aktivere seg.
  // Adminless endpoint — token-en er secret nok i seg selv. Returnerer en
  // persistent `authToken` som PWA-en lagrer i localStorage og bruker som
  // Bearer mot `/api/pos/public/*`. PIN-en settes ved pairing og må
  // verifiseres for å låse opp PWA-en igjen etter idle.
  try {
    const schema = z.object({
      pairingToken: z.string().min(1),
      pin: z.string().regex(/^\d{4,8}$/, "PIN må være 4–8 sifre"),
    });
    const { pairingToken, pin } = schema.parse(req.body);
    const [row] = await db.select().from(posTerminals)
      .where(eq(posTerminals.pairingToken, pairingToken)).limit(1);
    if (!row) return res.status(404).json({ error: "Ugyldig pairing-token" });
    const authToken = crypto.randomBytes(24).toString("hex");
    const pinSalt = crypto.randomBytes(8).toString("hex");
    const pinHash = crypto.createHash("sha256").update(`${pin}:${pinSalt}`).digest("hex");
    await db.update(posTerminals).set({
      status: "active",
      pairedAt: new Date(),
      pairingToken: null,
      authToken,
      pinHash,
      pinSalt,
      lastSeenAt: new Date(),
      updatedAt: new Date(),
    }).where(eq(posTerminals.id, row.id));
    res.json({
      ok: true,
      terminalId: row.id,
      name: row.name,
      tenantId: row.tenantId,
      authToken,
    });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function openShift(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  const userId = userIdFromReq(req);
  if (!userId) return res.status(401).json({ error: "Ingen aktiv bruker" });
  try {
    const schema = z.object({
      terminalId: z.string().min(1),
      openingCashOre: z.number().int().nonnegative().default(0),
    });
    const parsed = schema.parse(req.body);
    const [terminal] = await db.select().from(posTerminals)
      .where(and(eq(posTerminals.id, parsed.terminalId), eq(posTerminals.tenantId, tenantId))).limit(1);
    if (!terminal) return res.status(404).json({ error: "Terminal ikke funnet" });
    // En åpen shift pr. terminal av gangen.
    const [openShift] = await db.select().from(posShifts)
      .where(and(eq(posShifts.terminalId, terminal.id), isNull(posShifts.closedAt))).limit(1);
    if (openShift) return res.status(409).json({ error: "Terminalen har allerede en åpen økt", shiftId: openShift.id });
    const [row] = await db.insert(posShifts).values({
      terminalId: terminal.id,
      openedByUserId: userId,
      openingCashOre: parsed.openingCashOre,
    }).returning();
    res.json({ shift: row });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function closeShift(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  const userId = userIdFromReq(req);
  if (!userId) return res.status(401).json({ error: "Ingen aktiv bruker" });
  try {
    const schema = z.object({
      closingCashOre: z.number().int().nonnegative(),
      notes: z.string().optional(),
    });
    const parsed = schema.parse(req.body);
    const [shift] = await db.select().from(posShifts).where(eq(posShifts.id, req.params.id)).limit(1);
    if (!shift) return res.status(404).json({ error: "Skift ikke funnet" });
    if (shift.closedAt) return res.status(409).json({ error: "Skiftet er allerede lukket" });
    const [terminal] = await db.select().from(posTerminals)
      .where(and(eq(posTerminals.id, shift.terminalId), eq(posTerminals.tenantId, tenantId))).limit(1);
    if (!terminal) return res.status(404).json({ error: "Terminal ikke funnet i denne tenanten" });

    // Beregn forventet kontant-saldo: åpningskasse + cash-salg − cash-retur.
    const [agg] = await db.select({
      sales: sql<number>`COALESCE(SUM(CASE WHEN payment_method = 'cash' AND amount_ore > 0 THEN amount_ore ELSE 0 END), 0)::int`,
      refunds: sql<number>`COALESCE(SUM(CASE WHEN payment_method = 'cash' AND amount_ore < 0 THEN amount_ore ELSE 0 END), 0)::int`,
      totalSales: sql<number>`COALESCE(SUM(CASE WHEN amount_ore > 0 THEN amount_ore ELSE 0 END), 0)::int`,
      totalRefunds: sql<number>`COALESCE(SUM(CASE WHEN amount_ore < 0 THEN amount_ore ELSE 0 END), 0)::int`,
      txCount: sql<number>`COUNT(*)::int`,
    }).from(posTransactions).where(eq(posTransactions.shiftId, shift.id));
    const expectedCash = (shift.openingCashOre ?? 0) + (agg?.sales ?? 0) + (agg?.refunds ?? 0);

    await db.update(posShifts).set({
      closedAt: new Date(),
      closedByUserId: userId,
      closingCashOre: parsed.closingCashOre,
      expectedCashOre: expectedCash,
      totalSalesOre: agg?.totalSales ?? 0,
      totalRefundsOre: Math.abs(agg?.totalRefunds ?? 0),
      transactionCount: agg?.txCount ?? 0,
      notes: parsed.notes,
    }).where(eq(posShifts.id, shift.id));
    res.json({ ok: true, expectedCashOre: expectedCash, varianceOre: parsed.closingCashOre - expectedCash });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function listShifts(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  // Join med terminals for å scope på tenant.
  const rows = await db.select({
    id: posShifts.id,
    terminalId: posShifts.terminalId,
    terminalName: posTerminals.name,
    openedAt: posShifts.openedAt,
    closedAt: posShifts.closedAt,
    openingCashOre: posShifts.openingCashOre,
    closingCashOre: posShifts.closingCashOre,
    expectedCashOre: posShifts.expectedCashOre,
    totalSalesOre: posShifts.totalSalesOre,
    transactionCount: posShifts.transactionCount,
  }).from(posShifts)
    .innerJoin(posTerminals, eq(posShifts.terminalId, posTerminals.id))
    .where(eq(posTerminals.tenantId, tenantId))
    .orderBy(desc(posShifts.openedAt))
    .limit(100);
  res.json({ shifts: rows });
}

async function recordTransaction(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  try {
    const schema = z.object({
      shiftId: z.string().min(1),
      paymentMethod: z.enum(POS_PAYMENT_METHODS as unknown as [string, ...string[]]),
      amountOre: z.number().int(),
      currency: z.string().default("NOK"),
      orderId: z.string().optional(),
      refundOfId: z.string().optional(),
      lines: z.array(z.record(z.unknown())).default([]),
      metadata: z.record(z.unknown()).optional(),
    });
    const parsed = schema.parse(req.body);
    const [shift] = await db.select().from(posShifts).where(eq(posShifts.id, parsed.shiftId)).limit(1);
    if (!shift) return res.status(404).json({ error: "Skift ikke funnet" });
    if (shift.closedAt) return res.status(409).json({ error: "Skiftet er lukket" });
    const [terminal] = await db.select().from(posTerminals)
      .where(and(eq(posTerminals.id, shift.terminalId), eq(posTerminals.tenantId, tenantId))).limit(1);
    if (!terminal) return res.status(404).json({ error: "Terminal ikke funnet" });

    const [row] = await db.insert(posTransactions).values({
      shiftId: shift.id,
      terminalId: shift.terminalId,
      orderId: parsed.orderId,
      refundOfId: parsed.refundOfId,
      paymentMethod: parsed.paymentMethod,
      amountOre: parsed.amountOre,
      currency: parsed.currency,
      lines: parsed.lines as unknown as Record<string, unknown>[],
      metadata: parsed.metadata as unknown as Record<string, unknown>,
    }).returning();
    res.json({ transaction: row });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function listShiftTransactions(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  const [shift] = await db.select().from(posShifts).where(eq(posShifts.id, req.params.id)).limit(1);
  if (!shift) return res.status(404).json({ error: "Skift ikke funnet" });
  const [terminal] = await db.select().from(posTerminals)
    .where(and(eq(posTerminals.id, shift.terminalId), eq(posTerminals.tenantId, tenantId))).limit(1);
  if (!terminal) return res.status(404).json({ error: "Terminal ikke funnet" });
  const rows = await db.select().from(posTransactions)
    .where(eq(posTransactions.shiftId, shift.id))
    .orderBy(desc(posTransactions.createdAt));
  res.json({ transactions: rows, shift });
}

export function registerAdminPosRoutes(app: Express) {
  app.get("/api/admin/pos/terminals", requireAdmin, listTerminals);
  app.post("/api/admin/pos/terminals", requireAdmin, createTerminal);
  app.patch("/api/admin/pos/terminals/:id", requireAdmin, updateTerminal);
  app.delete("/api/admin/pos/terminals/:id", requireAdmin, deleteTerminal);
  app.post("/api/admin/pos/terminals/pair", pairTerminal);
  app.post("/api/admin/pos/shifts", requireAdmin, openShift);
  app.post("/api/admin/pos/shifts/:id/close", requireAdmin, closeShift);
  app.get("/api/admin/pos/shifts", requireAdmin, listShifts);
  app.post("/api/admin/pos/transactions", requireAdmin, recordTransaction);
  app.get("/api/admin/pos/shifts/:id/transactions", requireAdmin, listShiftTransactions);
  logger.info(TAG, "POS routes registered");
}
