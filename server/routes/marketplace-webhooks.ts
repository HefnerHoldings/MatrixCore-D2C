// Task #2327 — Webhook-mottak for marketplace-ordre.
//
// Endepunkt: POST /api/webhooks/marketplace/:type/:channelId
//
// Vi mottar pushede ordre/event fra Meta (Graph), Amazon (SQS Notification
// Bridge), eBay (Account Deletion / Order Notifications), Etsy (v3
// webhooks), TikTok Shop (callback) og Pinterest. Hver platform har sin
// egen signaturhandshake; vi gjør best-effort verifisering der secret-en
// finnes i `connector_secrets`.
//
// Den globale `express.json({ verify })` i server/index.ts fanger rå body
// inn i `req.rawBody` — vi bruker den for HMAC-signering.

import type { Express, Request, Response } from "express";
import { createHmac, timingSafeEqual } from "crypto";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { channels, type Channel } from "@shared/schema";
import { logger } from "../logger";
import { getSecret } from "../services/connectors/secret-store";
import { channelConnectorId, persistChannelOrder } from "../services/channels/marketplace-base";

const TAG = "MarketplaceWebhook";

function safeEqual(a: string, b: string): boolean {
  try {
    const ab = Buffer.from(a);
    const bb = Buffer.from(b);
    if (ab.length !== bb.length) return false;
    return timingSafeEqual(ab, bb);
  } catch { return false; }
}

async function verifySignature(channel: Channel, raw: Buffer, headers: Record<string, string | string[] | undefined>): Promise<{ ok: boolean; reason?: string }> {
  const cid = channelConnectorId(channel.id);
  const headerVal = (k: string) => {
    const v = headers[k.toLowerCase()];
    return Array.isArray(v) ? v[0] : (v ?? "");
  };

  switch (channel.type) {
    case "meta_commerce": {
      const appSecret = await getSecret(cid, "app_secret");
      if (!appSecret) return { ok: true, reason: "ingen app_secret konfigurert (skipper signatur)" };
      const provided = String(headerVal("x-hub-signature-256") || "").replace(/^sha256=/, "");
      const expected = createHmac("sha256", appSecret).update(raw).digest("hex");
      return { ok: safeEqual(provided, expected), reason: "Meta x-hub-signature-256" };
    }
    case "etsy":
    case "tiktok_shop": {
      const sharedSecret = await getSecret(cid, "webhook_secret");
      if (!sharedSecret) return { ok: true, reason: "ingen webhook_secret konfigurert" };
      const provided = String(headerVal("x-signature") || headerVal("authorization") || "");
      const expected = createHmac("sha256", sharedSecret).update(raw).digest("hex");
      return { ok: safeEqual(provided.replace(/^sha256=/, ""), expected), reason: `${channel.type} x-signature` };
    }
    case "pinterest": {
      const sharedSecret = await getSecret(cid, "webhook_secret");
      if (!sharedSecret) return { ok: true, reason: "ingen webhook_secret konfigurert" };
      const provided = String(headerVal("pinterest-signature") || "");
      const expected = createHmac("sha256", sharedSecret).update(raw).digest("hex");
      return { ok: safeEqual(provided, expected), reason: "Pinterest signature" };
    }
    case "ebay": {
      // eBay bruker JWS (RS256) med roterende public keys — full
      // verifisering krever henting av notification-public-key. Vi
      // sjekker minst at en `x-ebay-signature` finnes.
      const sig = headerVal("x-ebay-signature");
      if (!sig) return { ok: false, reason: "mangler x-ebay-signature" };
      return { ok: true, reason: "eBay JWS-validering ikke fullt implementert (signatur-header funnet)" };
    }
    case "amazon": {
      // Amazon SQS Notification Bridge sender signed SNS-payloads. Full
      // verifisering krever å hente sertifikatet fra `SigningCertURL` og
      // verifisere mot SNS-public-key. Vi fail-open hvis ingen secret
      // er konfigurert, ellers HMAC-bridge.
      const shared = await getSecret(cid, "webhook_secret");
      if (!shared) return { ok: true, reason: "ingen Amazon webhook_secret konfigurert" };
      const provided = String(headerVal("x-amz-signature") || "");
      const expected = createHmac("sha256", shared).update(raw).digest("hex");
      return { ok: safeEqual(provided, expected), reason: "Amazon HMAC bridge" };
    }
    default:
      return { ok: false, reason: `ukjent kanaltype ${channel.type}` };
  }
}

interface ExtractedOrder {
  channelOrderId: string;
  amountOre?: number | null;
  currency?: string | null;
  customerEmail?: string | null;
}

function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") { const n = parseFloat(v); return Number.isFinite(n) ? n : null; }
  return null;
}

function extractOrders(channel: Channel, payload: unknown): ExtractedOrder[] {
  if (!payload || typeof payload !== "object") return [];
  const p = payload as Record<string, unknown>;

  // Meta sender entry[].changes[].value med commerce-events
  if (channel.type === "meta_commerce" && Array.isArray(p.entry)) {
    const out: ExtractedOrder[] = [];
    for (const e of p.entry as Array<Record<string, unknown>>) {
      const changes = (e.changes ?? []) as Array<Record<string, unknown>>;
      for (const c of changes) {
        const v = c.value as Record<string, unknown> | undefined;
        const orderId = String(v?.order_id ?? v?.id ?? "");
        if (!orderId) continue;
        const total = (v?.total_amount as Record<string, unknown> | undefined) ?? (v?.estimated_payment_details as Record<string, unknown> | undefined);
        const amt = num(total?.amount);
        out.push({
          channelOrderId: orderId,
          amountOre: amt !== null ? Math.round(amt * 100) : null,
          currency: total?.currency ? String(total.currency) : null,
          customerEmail: (v?.buyer_email as string | undefined) ?? null,
        });
      }
    }
    return out;
  }

  // eBay/Etsy/TikTok/Pinterest: ofte ett order-objekt eller {orders:[]}
  const single = (p.order ?? p.receipt ?? p) as Record<string, unknown>;
  const list = Array.isArray(p.orders) ? (p.orders as Array<Record<string, unknown>>) : (Array.isArray(p.notifications) ? (p.notifications as Array<Record<string, unknown>>) : [single]);
  const out: ExtractedOrder[] = [];
  for (const o of list) {
    const orderId = String(o.order_id ?? o.id ?? o.receipt_id ?? o.orderId ?? "");
    if (!orderId) continue;
    const total = (o.total ?? o.grandtotal ?? o.payment ?? {}) as Record<string, unknown>;
    const amt = num(total.amount ?? total.value ?? total.total_amount);
    const div = num((total as Record<string, unknown>).divisor);
    out.push({
      channelOrderId: orderId,
      amountOre: amt !== null ? Math.round((div && div > 0 ? amt / div : amt) * 100) : null,
      currency: total.currency || total.currency_code ? String(total.currency ?? total.currency_code) : null,
      customerEmail: (o.buyer_email as string | undefined) ?? null,
    });
  }
  return out;
}

export function registerMarketplaceWebhookRoutes(app: Express): void {
  // GET-handshake (Meta verification): platforms sender en hub.challenge
  // som vi må echo-e tilbake.
  app.get("/api/webhooks/marketplace/:type/:channelId", async (req: Request, res: Response) => {
    const challenge = req.query["hub.challenge"];
    if (typeof challenge === "string") return res.status(200).send(challenge);
    return res.status(200).json({ ok: true });
  });

  app.post("/api/webhooks/marketplace/:type/:channelId", async (req: Request, res: Response) => {
    const { type, channelId } = req.params;
    try {
      const [channel] = await db.select().from(channels).where(eq(channels.id, channelId)).limit(1);
      if (!channel || channel.type !== type) {
        return res.status(404).json({ ok: false, error: "Kanal ikke funnet eller type-mismatch" });
      }
      const captured = (req as unknown as { rawBody?: unknown }).rawBody;
      const raw: Buffer = Buffer.isBuffer(captured) ? captured : (typeof captured === "string" ? Buffer.from(captured, "utf8") : Buffer.alloc(0));

      const verify = await verifySignature(channel, raw, req.headers as Record<string, string | string[] | undefined>);
      if (!verify.ok) {
        logger.warn(TAG, "Signaturfeil", { type, channelId, reason: verify.reason });
        return res.status(401).json({ ok: false, error: `Ugyldig signatur: ${verify.reason ?? "mismatch"}` });
      }

      const orders = extractOrders(channel, req.body);
      let inserted = 0;
      for (const o of orders) {
        const r = await persistChannelOrder(channel, { ...o, raw: req.body });
        if (r.inserted) inserted++;
      }
      logger.info(TAG, "Webhook mottatt", { type, channelId, ordersExtracted: orders.length, inserted });
      return res.status(202).json({ ok: true, ordersExtracted: orders.length, inserted });
    } catch (err) {
      logger.error(TAG, "ingest feilet", { type, channelId, error: String(err) });
      return res.status(500).json({ ok: false, error: "intern feil" });
    }
  });
}
