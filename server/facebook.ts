import crypto from 'crypto';
import { storage } from './storage';

const FB_PIXEL_ID = process.env.FB_PIXEL_ID;
const FB_ACCESS_TOKEN = process.env.FB_CONVERSIONS_API_TOKEN;
const FB_API_VERSION = 'v22.0';
const FB_API_URL = `https://graph.facebook.com/${FB_API_VERSION}/${FB_PIXEL_ID}/events`;

async function withRetry<T>(
  fn: () => Promise<T>,
  maxRetries: number = 2,
  baseDelayMs: number = 500,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt < maxRetries) {
        const delay = baseDelayMs * Math.pow(2, attempt);
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }
  }
  throw lastError;
}

function hashValue(value: string | undefined | null): string | undefined {
  if (!value) return undefined;
  return crypto.createHash('sha256').update(value.toLowerCase().trim()).digest('hex');
}

export interface UserData {
  email?: string;
  phone?: string;
  firstName?: string;
  lastName?: string;
  city?: string;
  state?: string;
  zipCode?: string;
  country?: string;
  externalId?: string;
  clientIpAddress?: string;
  clientUserAgent?: string;
  fbc?: string;
  fbp?: string;
  subscriptionId?: string;
  gender?: string;
}

export interface CustomData {
  value?: number;
  currency?: string;
  contentName?: string;
  contentCategory?: string;
  contentIds?: string[];
  contentType?: string;
  numItems?: number;
  orderId?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmTerm?: string;
  utmContent?: string;
}

type EventName = 'PageView' | 'ViewContent' | 'InitiateCheckout' | 'AddPaymentInfo' | 'Subscribe' | 'Purchase' | 'Lead' | 'CompleteRegistration';

export interface FacebookEvent {
  eventName: EventName;
  eventTime: number;
  eventId: string;
  eventSourceUrl: string;
  actionSource: 'website' | 'email' | 'app' | 'phone_call' | 'chat' | 'physical_store' | 'system_generated' | 'other';
  userData: UserData;
  customData?: CustomData;
}

function buildUserData(userData: UserData): Record<string, string | undefined> {
  return {
    em: hashValue(userData.email),
    ph: hashValue(userData.phone?.replace(/\D/g, '')),
    fn: hashValue(userData.firstName),
    ln: hashValue(userData.lastName),
    ct: hashValue(userData.city),
    st: hashValue(userData.state),
    zp: hashValue(userData.zipCode),
    country: hashValue(userData.country || 'no'),
    external_id: userData.externalId ? hashValue(userData.externalId) : undefined,
    ge: userData.gender ? hashValue(userData.gender === 'female' ? 'f' : userData.gender === 'male' ? 'm' : undefined) : undefined,
    client_ip_address: userData.clientIpAddress,
    client_user_agent: userData.clientUserAgent,
    fbc: userData.fbc,
    fbp: userData.fbp,
    subscription_id: userData.subscriptionId,
  };
}

function buildCustomData(customData?: CustomData): Record<string, unknown> | undefined {
  if (!customData) return undefined;
  
  const data: Record<string, unknown> = {
    value: customData.value,
    currency: customData.currency || 'NOK',
    content_name: customData.contentName,
    content_category: customData.contentCategory || 'betakaroten',
    content_ids: customData.contentIds || ['royal-tan-betakaroten'],
    content_type: customData.contentType || 'product',
    num_items: customData.numItems || 1,
    order_id: customData.orderId,
  };

  if (customData.utmSource) data.utm_source = customData.utmSource;
  if (customData.utmMedium) data.utm_medium = customData.utmMedium;
  if (customData.utmCampaign) data.utm_campaign = customData.utmCampaign;
  if (customData.utmTerm) data.utm_term = customData.utmTerm;
  if (customData.utmContent) data.utm_content = customData.utmContent;

  return data;
}

function countParams(userData: UserData): number {
  let count = 0;
  if (userData.email) count++;
  if (userData.phone) count++;
  if (userData.firstName) count++;
  if (userData.lastName) count++;
  if (userData.externalId) count++;
  if (userData.fbp) count++;
  if (userData.fbc) count++;
  if (userData.clientIpAddress) count++;
  if (userData.clientUserAgent) count++;
  if (userData.city) count++;
  if (userData.zipCode) count++;
  if (userData.country || true) count++; // always 'no'
  return count;
}

export async function sendFacebookEvent(event: FacebookEvent): Promise<{ success: boolean; error?: string; fbResponseId?: string }> {
  if (!FB_PIXEL_ID || !FB_ACCESS_TOKEN) {
    console.warn('[Facebook] Missing FB_PIXEL_ID or FB_CONVERSIONS_API_TOKEN');
    return { success: false, error: 'Missing configuration' };
  }

  const payload = {
    data: [
      {
        event_name: event.eventName,
        event_time: event.eventTime,
        event_id: event.eventId,
        event_source_url: event.eventSourceUrl,
        action_source: event.actionSource,
        user_data: buildUserData(event.userData),
        custom_data: buildCustomData(event.customData),
      },
    ],
  };

  try {
    const result = await withRetry(async () => {
      const response = await fetch(FB_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${FB_ACCESS_TOKEN}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await response.json();

      if (!response.ok) {
        console.error('[Facebook] API Error:', data);
        throw new Error(data.error?.message || 'API error');
      }

      return data;
    });

    console.log(`[Facebook] Event ${event.eventName} sent successfully:`, result);
    return { success: true, fbResponseId: result.fbtrace_id };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Network error';
    console.error(`[Facebook] Failed after retries for ${event.eventName}:`, message);
    return { success: false, error: message };
  }
}

export async function sendAndLogFacebookEvent(
  event: FacebookEvent,
  meta?: { orderId?: string; wooOrderId?: string; visitorId?: string; isDelayed?: boolean }
): Promise<{ success: boolean; eventId: string; error?: string }> {
  const result = await sendFacebookEvent(event);
  const paramCount = countParams(event.userData);
  const hasContents = !!(event.customData?.contentIds || event.customData?.contentName);

  try {
    await storage.createFbEventLog({
      eventName: event.eventName,
      eventId: event.eventId,
      eventTime: event.eventTime,
      eventSourceUrl: event.eventSourceUrl || null,
      hasEmail: !!event.userData.email,
      hasPhone: !!event.userData.phone,
      hasFirstName: !!event.userData.firstName,
      hasLastName: !!event.userData.lastName,
      hasExternalId: !!event.userData.externalId,
      hasFbp: !!event.userData.fbp,
      hasFbc: !!event.userData.fbc,
      hasIp: !!event.userData.clientIpAddress,
      hasUserAgent: !!event.userData.clientUserAgent,
      hasCity: !!event.userData.city,
      hasZip: !!event.userData.zipCode,
      hasCountry: true,
      hasContents: hasContents,
      paramCount,
      success: result.success,
      errorMessage: result.error || null,
      fbResponseId: result.fbResponseId || null,
      orderId: meta?.orderId || null,
      wooOrderId: meta?.wooOrderId || null,
      visitorId: meta?.visitorId || null,
      isDelayed: meta?.isDelayed || false,
    });
  } catch (err) {
    console.error('[Facebook] Failed to log event:', err);
  }

  return { success: result.success, eventId: event.eventId, error: result.error };
}

export function generateEventId(): string {
  return `${Date.now()}_${crypto.randomBytes(8).toString('hex')}`;
}

// Task #448 — deterministisk event_id for server-side CAPI-events. Brukes
// for å dedupe mot pixel + tåle nettverksforsøk uten å rapportere dobbelt.
// Inputen bør være et stabilt entitets-id (orderId/cartId/sessionId).
export function deterministicEventId(args: {
  eventName: string;
  entityId: string;
  // Tidsbøtte i sekunder for events som mangler entity-id (f.eks. PageView).
  // Standard 60s gir nok rom for nettverksforsøk.
  bucketSeconds?: number;
  // Valgfri "salt" — vi bruker pixel-ID hvis tilgjengelig så ulike pixler
  // ikke deler event_id.
  salt?: string;
}): string {
  const bucket = args.bucketSeconds ?? 60;
  const tsBucket = Math.floor(Date.now() / 1000 / bucket);
  const salt = args.salt ?? process.env.META_PIXEL_ID ?? "";
  const hash = crypto
    .createHash("sha256")
    .update(`${args.eventName}|${args.entityId}|${tsBucket}|${salt}`)
    .digest("hex")
    .slice(0, 24);
  return `${args.eventName.toLowerCase()}_${args.entityId}_${hash}`;
}

export async function trackViewContent(
  url: string,
  userData: UserData,
  contentName?: string,
  eventId?: string
): Promise<{ success: boolean; eventId: string }> {
  const id = eventId || generateEventId();
  const result = await sendAndLogFacebookEvent({
    eventName: 'ViewContent',
    eventTime: Math.floor(Date.now() / 1000),
    eventId: id,
    eventSourceUrl: url,
    actionSource: 'website',
    userData,
    customData: contentName ? { contentName } : undefined,
  }, { visitorId: userData.externalId });
  return { success: result.success, eventId: id };
}

export async function trackInitiateCheckout(
  url: string,
  userData: UserData,
  value?: number,
  eventId?: string,
  // Task #448 — Stabilt entitets-id (cartId/sessionId) gir deterministisk
  // event_id som dedupes mot pixel-side InitiateCheckout.
  entityId?: string
): Promise<{ success: boolean; eventId: string }> {
  const id = eventId || (entityId
    ? deterministicEventId({ eventName: "InitiateCheckout", entityId })
    : generateEventId());
  const result = await sendAndLogFacebookEvent({
    eventName: 'InitiateCheckout',
    eventTime: Math.floor(Date.now() / 1000),
    eventId: id,
    eventSourceUrl: url,
    actionSource: 'website',
    userData,
    customData: value ? { value, currency: 'NOK' } : undefined,
  }, { visitorId: userData.externalId });
  return { success: result.success, eventId: id };
}

export async function trackAddPaymentInfo(
  url: string,
  userData: UserData,
  eventId?: string
): Promise<{ success: boolean; eventId: string }> {
  const id = eventId || generateEventId();
  const result = await sendAndLogFacebookEvent({
    eventName: 'AddPaymentInfo',
    eventTime: Math.floor(Date.now() / 1000),
    eventId: id,
    eventSourceUrl: url,
    actionSource: 'website',
    userData,
  }, { visitorId: userData.externalId });
  return { success: result.success, eventId: id };
}

export async function trackSubscribe(
  url: string,
  userData: UserData,
  value: number,
  subscriptionId?: string,
  eventId?: string
): Promise<{ success: boolean; eventId: string }> {
  // Task #448 — bruk deterministisk event_id når subscriptionId finnes,
  // slik at retries og pixel-side Subscribe-event dedupes mot samme id.
  const id = eventId || (subscriptionId
    ? deterministicEventId({ eventName: "Subscribe", entityId: subscriptionId })
    : generateEventId());
  const result = await sendAndLogFacebookEvent({
    eventName: 'Subscribe',
    eventTime: Math.floor(Date.now() / 1000),
    eventId: id,
    eventSourceUrl: url,
    actionSource: 'website',
    userData: { ...userData, subscriptionId },
    customData: { value, currency: 'NOK' },
  }, { visitorId: userData.externalId });
  return { success: result.success, eventId: id };
}

export async function trackPurchase(
  url: string,
  userData: UserData,
  value: number,
  orderId: string,
  eventId?: string,
  utmData?: { utmSource?: string; utmMedium?: string; utmCampaign?: string; utmTerm?: string; utmContent?: string }
): Promise<{ success: boolean; eventId: string }> {
  // Task #448 — Purchase får deterministisk event_id basert på orderId.
  // Det sikrer at server-CAPI og pixel-side Purchase dedupes mot samme id,
  // og at retries (jobb-kø, manuell re-send) ikke rapporterer dobbelt.
  const id = eventId || deterministicEventId({ eventName: "Purchase", entityId: orderId });
  const result = await sendAndLogFacebookEvent({
    eventName: 'Purchase',
    eventTime: Math.floor(Date.now() / 1000),
    eventId: id,
    eventSourceUrl: url,
    actionSource: 'website',
    userData,
    customData: { 
      value, 
      currency: 'NOK', 
      orderId,
      contentName: 'Ditt Produkt Betakaroten',
      contentCategory: 'kosttilskudd',
      ...utmData,
    },
  }, { orderId, visitorId: userData.externalId });
  return { success: result.success, eventId: id };
}

export async function trackPageView(
  url: string,
  userData: UserData,
  eventId?: string
): Promise<{ success: boolean; eventId: string }> {
  const id = eventId || generateEventId();
  const result = await sendAndLogFacebookEvent({
    eventName: 'PageView',
    eventTime: Math.floor(Date.now() / 1000),
    eventId: id,
    eventSourceUrl: url,
    actionSource: 'website',
    userData,
  }, { visitorId: userData.externalId });
  return { success: result.success, eventId: id };
}

export async function trackLead(
  url: string,
  userData: UserData,
  eventId?: string
): Promise<{ success: boolean; eventId: string }> {
  const id = eventId || generateEventId();
  const result = await sendAndLogFacebookEvent({
    eventName: 'Lead',
    eventTime: Math.floor(Date.now() / 1000),
    eventId: id,
    eventSourceUrl: url,
    actionSource: 'website',
    userData,
  }, { visitorId: userData.externalId });
  return { success: result.success, eventId: id };
}
