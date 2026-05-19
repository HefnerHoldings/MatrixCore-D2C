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
import { createBambuserOrderFromEvent, hasBambuserOrderBeenMaterialized } from "../services/channels/bambuser-order-service";
import { verifyEbayWebhook } from "../services/channels/ebay-signature";
import { validateSnsMessage, parseSnsEnvelope } from "../services/channels/amazon-sns-validator";

const TAG = "MarketplaceWebhook";

function safeEqual(a: string, b: string): boolean {
  try {
    const ab = Buffer.from(a);
    const bb = Buffer.from(b);
    if (ab.length !== bb.length) return false;
    return timingSafeEqual(ab, bb);
  } catch { return false; }
}

// Eksportert for tester (Task #2379-regresjon på fail-closed HMAC).
export async function verifySignature(channel: Channel, raw: Buffer, headers: Record<string, string | string[] | undefined>): Promise<{ ok: boolean; reason?: string }> {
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
      // Task #2351 — eBay Notification API signerer payloads med JWS
      // (Ed25519/RSA) og distribuerer offentlig nøkkel via egen
      // endpoint som roteres jevnlig. Vi parser headeren, henter
      // public key for kid-en og verifiserer rå body mot signaturen.
      // Fail-CLOSED: feil i parsing/key-fetch/verify ⇒ 401, slik at
      // en spoofet webhook ikke kan trigge ordre-import.
      const sig = headerVal("x-ebay-signature");
      if (!sig) return { ok: false, reason: "mangler x-ebay-signature" };
      return verifyEbayWebhook(channel, raw, sig);
    }
    case "bambuser": {
      // Task #2379 — Bambuser sender HMAC-SHA256 av rå body i
      // `x-bambuser-signature` (`sha256=...`). webhook_secret er det
      // som er konfigurert i Bambuser Workspace → Webhooks.
      // Fail-CLOSED: uten konfigurert secret kan en angriper opprette
      // ordre og dekrementere lager — vi avviser i stedet.
      const sharedSecret = await getSecret(cid, "webhook_secret");
      if (!sharedSecret) return { ok: false, reason: "Bambuser webhook_secret er ikke konfigurert (fail-closed)" };
      const provided = String(headerVal("x-bambuser-signature") || "").replace(/^sha256=/, "");
      if (!provided) return { ok: false, reason: "mangler x-bambuser-signature" };
      const expected = createHmac("sha256", sharedSecret).update(raw).digest("hex");
      return { ok: safeEqual(provided, expected), reason: "Bambuser x-bambuser-signature" };
    }
    case "amazon": {
      // Task #2352 — Amazon SP-API leverer notifikasjoner via SNS.
      // Vi parser SNS-konvolutten, validerer SigningCertURL mot
      // `sns.<region>.amazonaws.com`, henter sertifikatet (cached),
      // og verifiserer signaturen mot kanonisk meldingsstreng.
      // SubscriptionConfirmation håndteres automatisk i selve
      // validator-modulen (GET av SubscribeURL). Hvis envelope er
      // ugyldig faller vi tilbake til en eksplisitt HMAC-bro (kun
      // hvis `webhook_secret` er satt) for å støtte oppsett som
      // proxy-er via egen kø og signerer rå body i `x-amz-signature`.
      const envelope = parseSnsEnvelope(raw);
      if (envelope) {
        const result = await validateSnsMessage(raw);
        return { ok: result.ok, reason: `SNS ${envelope.Type}: ${result.reason ?? "OK"}` };
      }
      const shared = await getSecret(cid, "webhook_secret");
      if (!shared) return { ok: false, reason: "Amazon-payload er hverken gyldig SNS-konvolutt eller signert med konfigurert webhook_secret" };
      const provided = String(headerVal("x-amz-signature") || "");
      const expected = createHmac("sha256", shared).update(raw).digest("hex");
      return { ok: safeEqual(provided, expected), reason: "Amazon HMAC bridge (proxy)" };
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
  // Task #2379 — Bambuser-spesifikke felter for å bygge ekte ordre.
  customerFirstName?: string | null;
  customerLastName?: string | null;
  customerPhone?: string | null;
  bambuserShowId?: string | null;
  items?: Array<{ ref: string; quantity: number; unitPriceOre: number; title?: string | null }>;
}

function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") { const n = parseFloat(v); return Number.isFinite(n) ? n : null; }
  return null;
}

// Eksportert for tester (Task #2379 — bambuser purchase.completed → items med sku=ref).
export function extractOrders(channel: Channel, payload: unknown): ExtractedOrder[] {
  if (!payload || typeof payload !== "object") return [];
  const p = payload as Record<string, unknown>;

  // Task #2379 — Bambuser sender event-shape:
  //   { event: "purchase.completed",
  //     data: { order: { id, total, currency, show_id,
  //                      customer: { email, first_name, last_name, phone },
  //                      products: [{ ref, quantity, price, title }] } } }
  // `price` er enhetspris i hovedvaluta (NOK/USD/...).
  if (channel.type === "bambuser") {
    const data = (p.data ?? p) as Record<string, unknown>;
    const o = (data.order ?? data) as Record<string, unknown>;
    const orderId = String(o.id ?? o.order_id ?? "");
    if (!orderId) return [];
    const totalAmt = num(o.total ?? o.amount);
    const currency = (o.currency as string | undefined) ?? null;
    const cust = (o.customer ?? {}) as Record<string, unknown>;
    const productsRaw = Array.isArray(o.products) ? (o.products as Array<Record<string, unknown>>) : [];
    const items = productsRaw.map((it) => {
      const ref = String(it.ref ?? it.sku ?? it.id ?? "");
      const qty = Math.max(1, Math.round(num(it.quantity) ?? 1));
      const unitPrice = num(it.price ?? it.unit_price) ?? 0;
      return {
        ref,
        quantity: qty,
        unitPriceOre: Math.round(unitPrice * 100),
        title: (it.title as string | undefined) ?? null,
      };
    }).filter((it) => it.ref);
    return [{
      channelOrderId: orderId,
      amountOre: totalAmt !== null ? Math.round(totalAmt * 100) : null,
      currency,
      customerEmail: (cust.email as string | undefined) ?? null,
      customerFirstName: (cust.first_name as string | undefined) ?? null,
      customerLastName: (cust.last_name as string | undefined) ?? null,
      customerPhone: (cust.phone as string | undefined) ?? null,
      bambuserShowId: (o.show_id as string | undefined) ?? (data.show_id as string | undefined) ?? null,
      items,
    }];
  }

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

      // Task #2352 — For Amazon må vi pakke ut SNS-konvolutten før
      // ordre-ekstraksjon. SubscriptionConfirmation skal aldri tolkes
      // som en ordre — vi har allerede auto-bekreftet abonnementet i
      // validator-modulen og kan returnere 200 her.
      let payload: unknown = req.body;
      if (channel.type === "amazon") {
        const envelope = parseSnsEnvelope(raw);
        if (envelope) {
          if (envelope.Type !== "Notification") {
            logger.info(TAG, "SNS lifecycle-melding mottatt", { type, channelId, snsType: envelope.Type, topic: envelope.TopicArn });
            return res.status(200).json({ ok: true, snsType: envelope.Type });
          }
          try { payload = JSON.parse(envelope.Message); }
          catch { payload = envelope.Message; }
        }
      }

      const extracted = extractOrders(channel, payload);
      let inserted = 0;
      let realOrdersCreated = 0;
      for (const o of extracted) {
        const r = await persistChannelOrder(channel, {
          channelOrderId: o.channelOrderId,
          amountOre: o.amountOre,
          currency: o.currency,
          customerEmail: o.customerEmail,
          raw: req.body,
        });
        if (r.inserted) inserted++;

        // Task #2379 — Bambuser-salg: delegér til ordre-servicen som
        // inserter `orders` + `order_items` og dekrementerer lager. Vi
        // sjekker idempotens her i tillegg til onConflict på
        // channel_orders, slik at en webhook-replay ikke kan duplisere
        // ekte ordre selv om channel_orders-raden ble slettet.
        if (channel.type === "bambuser" && o.items && o.items.length > 0) {
          try {
            if (await hasBambuserOrderBeenMaterialized(o.channelOrderId)) {
              logger.info(TAG, "Bambuser ordre allerede materialisert (dedup)", { channelOrderId: o.channelOrderId });
            } else {
              const result = await createBambuserOrderFromEvent(channel, {
                channelOrderId: o.channelOrderId,
                amountOre: o.amountOre,
                currency: o.currency,
                customerEmail: o.customerEmail,
                customerFirstName: o.customerFirstName,
                customerLastName: o.customerLastName,
                customerPhone: o.customerPhone,
                bambuserShowId: o.bambuserShowId,
                items: o.items,
              });
              if (result.orderId) realOrdersCreated++;
            }
          } catch (innerErr) {
            logger.error(TAG, "Bambuser ordre-opprettelse feilet", { channelOrderId: o.channelOrderId, error: String(innerErr) });
          }
        }
      }
      logger.info(TAG, "Webhook mottatt", { type, channelId, ordersExtracted: extracted.length, inserted, realOrdersCreated });
      return res.status(202).json({ ok: true, ordersExtracted: extracted.length, inserted, realOrdersCreated });
    } catch (err) {
      logger.error(TAG, "ingest feilet", { type, channelId, error: String(err) });
      return res.status(500).json({ ok: false, error: "intern feil" });
    }
  });
}
