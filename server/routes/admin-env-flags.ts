// Task #1742 — Eksponer trygge runtime-flagg til admin-UIet slik at
// shellet kan vise dev-modus-banner når BLOCK_OUTBOUND_COMMS er aktivt.
// Bare ufarlige boolean-flagg som er nyttig for admin å se — IKKE
// hemmeligheter eller verdier.
import type { Express, Request, Response } from "express";
import { requireAdmin } from "../auth";
import { isOutboundBlocked } from "../lib/outbound-guard";

export function registerAdminEnvFlagsRoutes(app: Express) {
  app.get("/api/admin/env-flags", requireAdmin, (_req: Request, res: Response) => {
    res.json({
      blockOutboundComms: isOutboundBlocked(),
    });
  });
}
