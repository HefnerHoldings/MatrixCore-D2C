// Task #2445 — Helpdesk inbound webhooks. MVP-1 ships email (Resend).
// SMS / Instagram / TikTok-DM are out of scope for MVP-1.
import type { Express, Request, Response } from "express";
import express from "express";
import { logger } from "../logger";
import { ingestEmail, verifySvixSignature, type ResendInboundPayload } from "../services/helpdesk/email-adapter";
import { logAuditSystem } from "../audit";

const TAG = "HelpdeskWebhook";

export function registerHelpdeskWebhookRoutes(app: Express): void {
  app.post(
    "/api/webhooks/helpdesk/email/:tenantId",
    express.raw({ type: "*/*", limit: "5mb" }),
    async (req: Request, res: Response) => {
      const tenantId = req.params.tenantId;
      const raw = req.body as Buffer;
      const secret = process.env.RESEND_INBOUND_WEBHOOK_SECRET ?? process.env.RESEND_WEBHOOK_SECRET ?? "";
      if (secret) {
        const ok = verifySvixSignature(raw, {
          svixId: String(req.header("svix-id") ?? ""),
          svixTimestamp: String(req.header("svix-timestamp") ?? ""),
          svixSignature: String(req.header("svix-signature") ?? ""),
        }, secret);
        if (!ok) {
          logger.warn(TAG, "Signature mismatch", { tenantId });
          return res.status(401).json({ ok: false, error: "invalid_signature" });
        }
      } else if (process.env.NODE_ENV === "production") {
        return res.status(503).json({ ok: false, error: "webhook_secret_not_configured" });
      }
      let payload: ResendInboundPayload;
      try { payload = JSON.parse(raw.toString("utf8")); }
      catch { return res.status(400).json({ ok: false, error: "invalid_json" }); }
      try {
        const result = await ingestEmail({ tenantId, payload });
        if (result.ticketCreated && result.ticketId) {
          await logAuditSystem({
            actor: "system:helpdesk-inbound", action: "helpdesk_ticket_created",
            entityType: "helpdesk_ticket", entityId: result.ticketId,
            details: { channel: "email", tenantId },
          });
        }
        return res.status(200).json(result);
      } catch (err) {
        logger.error(TAG, "ingest failed", { tenantId, error: err instanceof Error ? err.message : String(err) });
        return res.status(500).json({ ok: false, error: "ingest_failed" });
      }
    },
  );
}
