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

const VALID_STATUSES = new Set([
  "active",
  "used",
  "expired",
  "all",
  // Task #1108 — egen filter for "brukt, men ingen ordre koblet". Brukes
  // av support for å rapportere eldre invitasjoner der backfill-
  // heuristikken ikke fant et 1:1-treff.
  "used_without_order",
]);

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
          ? (statusRaw as "active" | "used" | "expired" | "all" | "used_without_order")
          : "all";
        const search = typeof req.query.search === "string" ? req.query.search : undefined;
        const result = await listAdminInvitations({ status, search });
        res.json(result);
      } catch (err) {
        logger.error(TAG, "Kunne ikke hente invitasjoner", { error: String(err) });
        res.status(500).json({ error: "list_failed" });
      }
    },
  );

  // Task #1108 — CSV-eksport av "brukte uten ordre" slik at support kan
  // levere konkrete saker til rapportering. Bruker samme listAdmin-API
  // og samme søk/filter som UI-en, men returnerer alltid CSV.
  app.get(
    "/api/admin/reorder-invitations/used-without-order.csv",
    requireAdmin,
    requireSection("salg"),
    requireAdminFeature("page:rebestillings-invitasjoner"),
    async (req, res) => {
      try {
        const search = typeof req.query.search === "string" ? req.query.search : undefined;
        const result = await listAdminInvitations({ status: "used_without_order", search });
        const escape = (v: string | number | null | undefined) => {
          if (v == null) return "";
          let s = String(v);
          // Hindre formel-injeksjon når CSV åpnes i Excel/Sheets: prefiks
          // celler som starter med =, +, -, @, TAB eller CR med en
          // apostrof. Disse tegnene tolkes ellers som formler.
          if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
          return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        };
        const header = [
          "invitation_id",
          "customer_id",
          "customer_name",
          "customer_email",
          "customer_phone",
          "product_id",
          "product_name",
          "product_slug",
          "interval_days",
          "created_at",
          "expires_at",
          "used_at",
        ].join(",");
        const lines = result.rows.map((r) => [
          r.id,
          r.customerId,
          r.customerName,
          r.customerEmail,
          r.customerPhone,
          r.productId,
          r.productName,
          r.productSlug,
          r.intervalDays,
          r.createdAt,
          r.expiresAt,
          r.usedAt,
        ].map(escape).join(","));
        const csv = [header, ...lines].join("\n");
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="reorder-invitations-used-without-order-${new Date().toISOString().slice(0, 10)}.csv"`,
        );
        res.send(csv);
      } catch (err) {
        logger.error(TAG, "CSV-eksport feilet", { error: String(err) });
        res.status(500).json({ error: "export_failed" });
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
