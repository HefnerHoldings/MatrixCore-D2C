// Task #2117 — Public postback-mottaker for affiliate-konverteringer.
//
// Affiliates POSTer en signert konverterings-rapport server-til-server.
// Vi validerer HMAC-SHA256 mot partnerens lagrede `postbackSecret`,
// idempotenser på `(partnerId, externalId)` og kjører fraud-evaluering.
//
// Globalt express.json()-middleware (server/index.ts) capturer rå-bytene
// via `verify`-hooken til `req.rawBody`, så vi kan re-kjøre HMAC over
// nøyaktig samme bytes som signaturen ble laget over — uten å bytte
// body-parser for denne ruten.

import type { Express, Request, Response } from "express";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { affiliatePartnerConfigs } from "@shared/schema";
import {
  processPostback,
  verifyPostbackSignature,
  PostbackError,
} from "../services/affiliate-postback-service";
import { logger } from "../logger";
import { logAuditSystem } from "../audit";

const postbackBodySchema = z.object({
  partnerId: z.string().min(1),
  externalId: z.string().min(1).max(160),
  baseAmountOre: z.number().int().positive(),
  orderId: z.string().min(1).max(160).optional().nullable(),
  utmSource: z.string().max(120).optional().nullable(),
  occurredAt: z.string().datetime({ offset: true }).optional(),
});

function clientIp(req: Request): string | null {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length > 0) return fwd.split(",")[0]?.trim() ?? null;
  return req.socket?.remoteAddress ?? null;
}

function rawBodyAsString(req: Request): string {
  // express.json sin `verify`-hook lagrer Buffer på req.rawBody.
  const raw = (req as Request & { rawBody?: unknown }).rawBody;
  if (Buffer.isBuffer(raw)) return raw.toString("utf8");
  if (typeof raw === "string") return raw;
  // Fallback: re-stringify den parsede bodyen. Mindre robust mot
  // whitespace-forskjeller, men hindrer at signering blir umulig hvis
  // rawBody av en eller annen grunn ikke ble fanget (f.eks. tom body).
  if (req.body && typeof req.body === "object") {
    try { return JSON.stringify(req.body); } catch { return ""; }
  }
  return "";
}

export function registerAffiliatePostbackRoutes(app: Express): void {
  app.post("/api/affiliate/postback", async (req: Request, res: Response) => {
    const ip = clientIp(req);
    const raw = rawBodyAsString(req);
    const result = postbackBodySchema.safeParse(req.body ?? {});
    if (!result.success) {
      return res.status(400).json({ error: "bad_request", details: result.error.issues });
    }
    const parsed = result.data;

    // Hent partner-konfig og verifiser at postback er aktivert + secret satt.
    const [config] = await db
      .select()
      .from(affiliatePartnerConfigs)
      .where(eq(affiliatePartnerConfigs.partnerId, parsed.partnerId))
      .limit(1);
    if (!config || !config.postbackEnabled || !config.postbackSecret) {
      await logAuditSystem({
        actor: `partner:${parsed.partnerId}`,
        action: "affiliate.postback.rejected",
        entityType: "affiliate_partner",
        entityId: parsed.partnerId,
        details: { reason: "postback_disabled", externalId: parsed.externalId },
        ipAddress: ip,
      });
      return res.status(403).json({ error: "postback_disabled" });
    }

    const sigHeader = req.header("x-postback-signature") ?? undefined;
    const verified = verifyPostbackSignature(raw, sigHeader, config.postbackSecret);
    if (!verified.ok) {
      await logAuditSystem({
        actor: `partner:${parsed.partnerId}`,
        action: "affiliate.postback.rejected",
        entityType: "affiliate_partner",
        entityId: parsed.partnerId,
        details: { reason: verified.reason, externalId: parsed.externalId },
        ipAddress: ip,
      });
      return res.status(401).json({ error: "invalid_signature", reason: verified.reason });
    }

    try {
      const out = await processPostback({
        partnerId: parsed.partnerId,
        externalId: parsed.externalId,
        baseAmountOre: parsed.baseAmountOre,
        orderId: parsed.orderId ?? null,
        utmSource: parsed.utmSource ?? null,
        occurredAt: parsed.occurredAt ? new Date(parsed.occurredAt) : undefined,
        ip,
      });
      return res.status(out.duplicate ? 200 : 201).json(out);
    } catch (err) {
      if (err instanceof PostbackError) {
        return res.status(err.statusCode).json({ error: err.code, message: err.message });
      }
      logger.error("AffiliatePostback", "processPostback failed", { err: String(err) });
      return res.status(500).json({ error: "internal_error" });
    }
  });
}
