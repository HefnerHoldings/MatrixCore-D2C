import { apiRequest } from "./queryClient";

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
  }
}

function getCookie(name: string): string | undefined {
  const match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'));
  return match ? match[2] : undefined;
}

export function generateEventId(): string {
  return `${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

interface UserData {
  email?: string;
  phone?: string;
  firstName?: string;
  lastName?: string;
  city?: string;
  zipCode?: string;
  gender?: string;
}

interface TrackOptions extends UserData {
  eventId?: string;
  value?: number;
  orderId?: string;
  subscriptionId?: string;
  contentName?: string;
}

async function trackFacebookEvent(eventName: string, options: TrackOptions = {}) {
  try {
    const fbc = getCookie('_fbc');
    const fbp = getCookie('_fbp');
    const eventId = options.eventId || generateEventId();

    const response = await apiRequest('POST', '/api/fb/track', {
      eventName,
      eventId,
      url: window.location.href,
      fbc,
      fbp,
      ...options,
    });

    const result = await response.json();
    
    if (result.success) {
      console.log(`[FB] ${eventName} tracked successfully`, eventId);
    }
    
    return { ...result, eventId };
  } catch (error) {
    console.error(`[FB] Failed to track ${eventName}:`, error);
    return { success: false, eventId: options.eventId };
  }
}

export async function fbTrackViewContent(contentName?: string, userData?: UserData) {
  return trackFacebookEvent('ViewContent', { contentName, ...userData });
}

export async function fbTrackInitiateCheckout(value?: number, userData?: UserData) {
  const eventId = generateEventId();
  
  // Also fire client-side pixel for deduplication
  if (window.fbq) {
    window.fbq('track', 'InitiateCheckout', {
      value,
      currency: 'NOK',
      content_type: 'product',
      content_ids: ['royal-tan-betakaroten'],
      num_items: 1,
    }, { eventID: eventId });
  }
  
  return trackFacebookEvent('InitiateCheckout', { eventId, value, ...userData });
}

export async function fbTrackAddPaymentInfo(userData?: UserData) {
  return trackFacebookEvent('AddPaymentInfo', { ...userData });
}

export async function fbTrackSubscribe(value: number, subscriptionId?: string, userData?: UserData) {
  const eventId = generateEventId();
  
  // Also fire client-side pixel for deduplication
  if (window.fbq) {
    window.fbq('track', 'Subscribe', {
      value,
      currency: 'NOK',
      predicted_ltv: value * 12,
    }, { eventID: eventId });
  }
  
  return trackFacebookEvent('Subscribe', { eventId, value, subscriptionId, ...userData });
}

export async function fbTrackPurchase(value: number, orderId: string, userData?: UserData) {
  const eventId = generateEventId();
  
  // Also fire client-side pixel for deduplication
  if (window.fbq) {
    window.fbq('track', 'Purchase', {
      value,
      currency: 'NOK',
      content_type: 'product',
      content_ids: ['royal-tan-betakaroten'],
      order_id: orderId,
    }, { eventID: eventId });
  }
  
  return trackFacebookEvent('Purchase', { eventId, value, orderId, ...userData });
}

export async function fbTrackLead(userData?: UserData) {
  return trackFacebookEvent('Lead', { ...userData });
}
