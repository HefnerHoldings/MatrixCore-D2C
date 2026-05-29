import crypto from 'crypto';
import { storage } from './storage';
import { processWooStatusChange } from './delayed-conversion';
import { recordFraudSignal, computeAddressHash } from './fraud-engine';
import type { Request, Response } from 'express';
import { invalidateOrderCaches } from './cache';
import { syncOrderItemsFromWoo } from './woocommerce';
import { getActiveWooCredentials } from './services/woocommerce/credentials';
import { processWooInboundEvent } from './services/woocommerce/inbound-idempotency';
import type { OrderStatusValue } from '@shared/schema';

// Woo→Woo identitets-mapping for `orders.woo_status`-feltet (som ikke er
// CHECK-constrained og lagrer rå Woo-statuser som "on-hold").
// For lokal `orders.status` brukes `LOCAL_SYNC_STATUSES` nedenfor som
// returnerer kanoniske `OrderStatusValue` — det er den eneste lovlige
// veien inn til den constraintede kolonnen.
const WOO_STATUS_MAP: Record<string, string> = {
  'pending': 'pending',
  'processing': 'processing',
  'on-hold': 'on-hold',
  'completed': 'completed',
  'cancelled': 'cancelled',
  'refunded': 'refunded',
  'failed': 'failed',
  'trash': 'cancelled',
};

export async function verifyWooWebhookSignature(rawBody: Buffer, signature: string): Promise<boolean> {
  const creds = await getActiveWooCredentials();
  // Webhook-secret faller tilbake til consumer-secret hvis det ikke er satt
  // eksplisitt — det matcher hvordan WooCommerce' egen webhook-konfig fungerer.
  const secret = creds?.webhookSecret ?? creds?.consumerSecret ?? '';
  if (!secret) {
    console.error('[WooWebhook] CRITICAL: No webhook secret configured, rejecting request');
    return false;
  }

  const expectedSig = crypto.createHmac('sha256', secret)
    .update(rawBody)
    .digest('base64');

  try {
    return crypto.timingSafeEqual(
      Buffer.from(signature),
      Buffer.from(expectedSig)
    );
  } catch {
    return false;
  }
}

export async function handleWooWebhook(req: Request, res: Response): Promise<void> {
  const topic = req.headers['x-wc-webhook-topic'] as string;
  const signature = req.headers['x-wc-webhook-signature'] as string;
  const webhookId = req.headers['x-wc-webhook-id'] as string;
  const deliveryId = req.headers['x-wc-webhook-delivery-id'] as string;

  if (!topic) {
    res.status(400).json({ error: 'Missing webhook topic' });
    return;
  }

  if (!signature) {
    console.error(`[WooWebhook] Missing signature header for delivery ${deliveryId}`);
    res.status(401).json({ error: 'Missing signature' });
    return;
  }
  const rawBody = req.rawBody as Buffer | undefined;
  if (!rawBody || !(await verifyWooWebhookSignature(rawBody, signature))) {
    console.error(`[WooWebhook] Invalid HMAC signature for delivery ${deliveryId}`);
    res.status(401).json({ error: 'Invalid signature' });
    return;
  }

  const body = req.body;

  console.log(`[WooWebhook] Received topic=${topic}, orderId=${body?.id}, delivery=${deliveryId}`);

  // Task #2975 — dedupe via `wc_inbound_events` med "logikk først, dedupe
  // sist"-mønster. Hvis vi mangler delivery-id-header (gammel WC eller
  // manuell test) faller vi tilbake til en deterministisk nøkkel utledet
  // av topic + resource-id, slik at vi fortsatt får idempotens på
  // retries av samme event.
  const dedupeKey = deliveryId
    ? `dlv:${deliveryId}`
    : body?.id
      ? `syn:${topic}:${body.id}`
      : null;

  if (!dedupeKey) {
    res.status(400).json({ error: 'Missing delivery id and resource id' });
    return;
  }

  const result = await processWooInboundEvent(
    {
      deliveryId: dedupeKey,
      webhookId: webhookId ?? null,
      topic,
      resourceId: body?.id != null ? String(body.id) : null,
      rawPayload: typeof body === 'object' && body !== null ? body : { value: body },
    },
    async () => {
      if (topic === 'order.updated' || topic === 'order.created') {
        await handleOrderWebhook(body);
      } else if (topic === 'order.deleted') {
        await handleOrderDeleted(body);
      } else if (topic === 'subscription.updated' || topic === 'subscription.created') {
        await handleSubscriptionWebhook(body);
      }
    },
  );

  if (!result.ok) {
    console.error(`[WooWebhook] Error processing webhook (delivery=${deliveryId}):`, result.error);
    // 500 ⇒ WC vil retry-e. Ingen dedupe-rad er skrevet, så neste retry
    // får full kjede på nytt.
    res.status(500).json({ error: 'Internal processing error' });
    return;
  }

  if (result.deduped) {
    res.status(200).json({ received: true, deduped: true });
    return;
  }

  res.status(200).json({ received: true });
}

async function handleOrderWebhook(wooOrder: any): Promise<void> {
  if (!wooOrder?.id) return;

  const wooOrderId = wooOrder.id.toString();
  const rawWooStatus: string = wooOrder.status ?? '';
  if (rawWooStatus && !WOO_STATUS_MAP[rawWooStatus]) {
    console.warn(
      `[OrderStatus] Ukjent Woo-status ikke i WOO_STATUS_MAP: raw="${rawWooStatus}" wooOrderId="${wooOrderId}"`,
    );
  }
  const newStatus = WOO_STATUS_MAP[rawWooStatus] || rawWooStatus;

  const localOrder = await storage.getOrderByWooOrderId(wooOrderId);

  if (localOrder) {
    await storage.updateOrderWooStatus(localOrder.id, newStatus);
    console.log(`[WooWebhook] Updated order ${localOrder.id} wooStatus → ${newStatus}`);

    const LOCAL_SYNC_STATUSES: Record<string, OrderStatusValue> = {
      'completed': 'completed',
      'processing': 'processing',
      'cancelled': 'cancelled',
      'refunded': 'cancelled',
      'failed': 'failed',
    };
    const mappedLocalStatus = LOCAL_SYNC_STATUSES[newStatus];
    if (mappedLocalStatus && localOrder.status !== 'fraud_held' && localOrder.status !== mappedLocalStatus) {
      await storage.updateOrderStatus(localOrder.id, mappedLocalStatus);
      invalidateOrderCaches();
      console.log(`[WooWebhook] Synced local status ${localOrder.id}: ${localOrder.status} → ${mappedLocalStatus}`);
    }

    // Sync the real Woo line items into order_items so per-product analytics
    // (e.g. /api/analytics/top-products) reflect what was actually sold —
    // including variations and multi-SKU baskets that the local checkout flow
    // doesn't know about.
    if (Array.isArray(wooOrder.line_items) && wooOrder.line_items.length > 0) {
      try {
        const inserted = await syncOrderItemsFromWoo(localOrder.id, wooOrder.line_items);
        if (inserted > 0) {
          invalidateOrderCaches();
          console.log(`[WooWebhook] Synced ${inserted} line item(s) for order ${localOrder.id} (woo #${wooOrderId})`);
        }
      } catch (err) {
        console.error(`[WooWebhook] Failed to sync line items for order ${localOrder.id}:`, err);
      }
    }
  }

  const convResult = await processWooStatusChange(wooOrderId, newStatus);
  console.log(`[WooWebhook] Conversion processing: fired=${convResult.fired}, blocked=${convResult.blocked}, reason=${convResult.reason}`);

  // T2: shipments-side-effekt for Woo-completed → opprett/markér shipment.
  if (localOrder && newStatus === 'completed') {
    try {
      const { recordWooShipmentCompleted } = await import('./services/threepl/woo-hook');
      await recordWooShipmentCompleted(localOrder.id, {
        trackingNumber: wooOrder.shipping_tracking_number ?? wooOrder.meta_data?.find?.((m: { key?: string; value?: unknown }) => m.key === '_tracking_number')?.value as string | undefined,
        carrier: wooOrder.shipping_carrier ?? wooOrder.meta_data?.find?.((m: { key?: string; value?: unknown }) => m.key === '_tracking_provider')?.value as string | undefined,
      });
    } catch (err: unknown) {
      console.error(`[WooWebhook] Shipment hook failed:`, err);
    }
  }

  if (newStatus === 'cancelled' || newStatus === 'refunded') {
    const billing = wooOrder.billing;
    if (billing?.phone) {
      const cancelledOrders = await storage.getRecentOrdersByPhone(billing.phone.replace(/\D/g, ''), 720);
      const cancelCount = cancelledOrders.filter(o => o.status === 'cancelled' || o.wooStatus === 'cancelled').length;
      if (cancelCount >= 3) {
        const addressHash = billing.address_1 && billing.postcode && billing.city
          ? computeAddressHash(billing.address_1, billing.postcode, billing.city)
          : '';
        await recordFraudSignal(
          billing.phone.replace(/\D/g, ''),
          billing.email || '',
          undefined,
          addressHash,
          'repeated_cancellations',
          'high',
          'woo_webhook',
          wooOrderId,
          `${cancelCount} cancelled orders in 30 days`,
        );
      }
    }
  }

  await storage.createWooSyncLog({
    syncType: 'webhook',
    status: 'completed',
    recordsProcessed: 1,
    recordsUpdated: localOrder ? 1 : 0,
  });
}

async function handleSubscriptionWebhook(wooSub: any): Promise<void> {
  if (!wooSub?.id) return;

  try {
    const { syncSubscriptions } = await import('./woocommerce');
    await syncSubscriptions();
    console.log(`[WooWebhook] Subscription sync triggered for sub #${wooSub.id}`);
  } catch (err) {
    console.error(`[WooWebhook] Subscription sync error:`, err);
  }
}

async function handleOrderDeleted(wooOrder: any): Promise<void> {
  if (!wooOrder?.id) return;
  const wooOrderId = wooOrder.id.toString();

  const pending = await storage.getPendingConversionByWooOrderId(wooOrderId);
  if (pending && pending.status === 'pending') {
    await storage.updatePendingConversionStatus(pending.id, 'cancelled', { cancelReason: 'WooCommerce order deleted' });
    console.log(`[WooWebhook] Cancelled pending conversion for deleted order ${wooOrderId}`);
  }
}
