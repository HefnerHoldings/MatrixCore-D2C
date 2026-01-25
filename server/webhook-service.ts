import { storage } from "./storage";
import { createHmac } from "crypto";

export type WebhookEvent = 
  | 'order.created'
  | 'order.updated'
  | 'order.completed'
  | 'article.created'
  | 'article.updated'
  | 'article.published'
  | 'article.deleted'
  | 'subscriber.created'
  | 'subscriber.unsubscribed';

export const WEBHOOK_EVENTS: { value: WebhookEvent; label: string }[] = [
  { value: 'order.created', label: 'Ny ordre opprettet' },
  { value: 'order.updated', label: 'Ordre oppdatert' },
  { value: 'order.completed', label: 'Ordre fullført' },
  { value: 'article.created', label: 'Artikkel opprettet' },
  { value: 'article.updated', label: 'Artikkel oppdatert' },
  { value: 'article.published', label: 'Artikkel publisert' },
  { value: 'article.deleted', label: 'Artikkel slettet' },
  { value: 'subscriber.created', label: 'Ny abonnent' },
  { value: 'subscriber.unsubscribed', label: 'Abonnent avmeldt' },
];

function signPayload(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('hex');
}

export async function triggerWebhook(event: WebhookEvent, data: unknown): Promise<void> {
  try {
    const webhooks = await storage.getActiveWebhooksForEvent(event);
    
    if (webhooks.length === 0) {
      return;
    }

    const payload = JSON.stringify({
      event,
      timestamp: new Date().toISOString(),
      data,
    });

    for (const webhook of webhooks) {
      deliverWebhook(webhook.id, webhook.url, webhook.secret, event, payload);
    }
  } catch (error) {
    console.error('Error triggering webhooks:', error);
  }
}

async function deliverWebhook(
  webhookId: string,
  url: string,
  secret: string,
  event: string,
  payload: string
): Promise<void> {
  const signature = signPayload(payload, secret);
  
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Signature': `sha256=${signature}`,
        'X-Webhook-Event': event,
        'X-Webhook-Timestamp': new Date().toISOString(),
      },
      body: payload,
    });

    const responseBody = await response.text();
    const success = response.ok;

    await storage.createWebhookDelivery({
      webhookId,
      event,
      payload,
      responseStatus: response.status,
      responseBody: responseBody.substring(0, 1000),
      success,
      attemptCount: 1,
    });

    await storage.updateWebhookStatus(webhookId, success);

    if (!success) {
      console.error(`Webhook delivery failed: ${url} - ${response.status}`);
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    
    await storage.createWebhookDelivery({
      webhookId,
      event,
      payload,
      responseStatus: 0,
      responseBody: errorMessage,
      success: false,
      attemptCount: 1,
    });

    await storage.updateWebhookStatus(webhookId, false);
    console.error(`Webhook delivery error: ${url} - ${errorMessage}`);
  }
}
