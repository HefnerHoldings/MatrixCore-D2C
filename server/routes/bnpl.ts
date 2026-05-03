// Task #822 — Admin- og puls-routes for BNPL-konfig.
//
//   GET  /api/admin/bnpl/configs?frontId=...     — full liste (4 metoder)
//   PUT  /api/admin/bnpl/configs/:method         — upsert én metode (krever ?frontId=)
//   GET  /api/admin/bnpl/audit?frontId=...       — siste audit-rader
//   GET  /api/admin/bnpl/puls?days=7             — KPI for EcomKommandoSentral

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { requireAdmin, userCanAccessFront } from "../auth";
import { asyncHandler } from "./shared";
import {
  listBnplConfigForFront,
  upsertBnplConfig,
  listBnplAudit,
  getBnplPuls,
  isBnplMethod,
  ensureBnplTables,
} from "../services/bnpl-config";

const upsertSchema = z.object({
  enabled: z.boolean(),
  minOrderMinor: z.number().int().nonnegative().default(0),
  maxOrderMinor: z.number().int().nonnegative().default(0),
  allowedSegments: z.array(z.string().min(1).max(60)).default([]),
  minOrderLines: z.number().int().nonnegative().default(0),
  installmentMonths: z.number().int().min(0).max(60).default(6),
});

export function registerBnplRoutes(app: Express): void {
  app.get(
    "/api/admin/bnpl/configs",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const frontId = (req.query.frontId as string) || req.front?.front?.id || null;
      if (!frontId) { res.status(400).json({ ok: false, error: "front_required" }); return; }
      if (!userCanAccessFront(req, frontId)) { res.status(403).json({ ok: false, error: "front_mismatch" }); return; }
      const configs = await listBnplConfigForFront(frontId);
      res.json({ ok: true, frontId, configs });
    }),
  );

  app.put(
    "/api/admin/bnpl/configs/:method",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const method = req.params.method;
      if (!isBnplMethod(method)) { res.status(400).json({ ok: false, error: "unknown_method" }); return; }
      const frontId = (req.query.frontId as string) || req.front?.front?.id || null;
      if (!frontId) { res.status(400).json({ ok: false, error: "front_required" }); return; }
      if (!userCanAccessFront(req, frontId)) { res.status(403).json({ ok: false, error: "front_mismatch" }); return; }
      const parsed = upsertSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ ok: false, error: "validation_failed", details: parsed.error.issues.slice(0, 3) });
        return;
      }
      const actorId = (req as Request & { user?: { id?: string } }).user?.id ?? null;
      const saved = await upsertBnplConfig({
        frontId,
        method,
        ...parsed.data,
        actorId,
      });
      res.json({ ok: true, config: saved });
    }),
  );

  app.get(
    "/api/admin/bnpl/audit",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const frontId = (req.query.frontId as string) || req.front?.front?.id || null;
      if (!frontId) { res.status(400).json({ ok: false, error: "front_required" }); return; }
      if (!userCanAccessFront(req, frontId)) { res.status(403).json({ ok: false, error: "front_mismatch" }); return; }
      const limit = req.query.limit ? Number(req.query.limit) : 20;
      const events = await listBnplAudit(frontId, limit);
      res.json({ ok: true, events });
    }),
  );

  app.get(
    "/api/admin/bnpl/puls",
    requireAdmin,
    asyncHandler(async (req: Request, res: Response) => {
      const days = req.query.days ? Number(req.query.days) : 7;
      const puls = await getBnplPuls(days);
      res.json({ ok: true, ...puls });
    }),
  );

  // Eager-init så første admin-load ikke krasjer.
  ensureBnplTables().catch(() => undefined);
}
