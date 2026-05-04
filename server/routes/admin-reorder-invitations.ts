// Task #808 — Admin-API for re-bestillings-invitasjoner.
//
//   GET  /api/admin/reorder-invitations            → liste m/ filtre
//   POST /api/admin/reorder-invitations/send       → manuell utsending
//                                                   (kunde + produkt)

import type { Express } from "express";
import { z } from "zod";
import { requireAdmin, requireSection, requireEditPermission } from "../auth";
import { requireAdminFeature } from "../middleware/admin-feature";
import { logger } from "../logger";
import {
  listAdminInvitations,
  manuallySendInvitation,
} from "../services/reorder-service";

const TAG = "AdminReorderInvitations";

const VALID_STATUSES = new Set(["active", "used", "expired", "all"]);

const sendBody = z.object({
  customerId: z.string().min(1),
  productId: z.string().min(1),
});

export function registerAdminReorderInvitationsRoutes(app: Express) {
  app.get(
    "/api/admin/reorder-invitations",
    requireAdmin,
    requireSection("salg"),
    requireAdminFeature("page:rebestillings-invitasjoner"),
    async (req, res) => {
      try {
        const statusRaw = typeof req.query.status === "string" ? req.query.status : "all";
        const status = VALID_STATUSES.has(statusRaw)
          ? (statusRaw as "active" | "used" | "expired" | "all")
          : "all";
        const search = typeof req.query.search === "string" ? req.query.search : undefined;
        const rows = await listAdminInvitations({ status, search });
        res.json({ rows });
      } catch (err) {
        logger.error(TAG, "Kunne ikke hente invitasjoner", { error: String(err) });
        res.status(500).json({ error: "list_failed" });
      }
    },
  );

  app.post(
    "/api/admin/reorder-invitations/send",
    requireAdmin,
    requireSection("salg"),
    requireEditPermission,
    requireAdminFeature("page:rebestillings-invitasjoner"),
    async (req, res) => {
      const parsed = sendBody.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "invalid_body", detail: parsed.error.flatten() });
      }
      try {
        const r = await manuallySendInvitation(parsed.data);
        if (!r.ok) {
          if (r.error === "customer_missing" || r.error === "product_missing") {
            return res.status(404).json({ error: r.error });
          }
          return res.status(502).json({ error: r.error });
        }
        res.json({ ok: true, ...r.data });
      } catch (err) {
        logger.error(TAG, "Manuell utsending feilet", { error: String(err) });
        res.status(500).json({ error: "send_failed" });
      }
    },
  );
}
