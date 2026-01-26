import { apiRequest } from "./queryClient";

function getCookie(name: string): string | undefined {
  const match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'));
  return match ? match[2] : undefined;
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

    const response = await apiRequest('POST', '/api/fb/track', {
      eventName,
      url: window.location.href,
      fbc,
      fbp,
      ...options,
    });

    const result = await response.json();
    
    if (result.success) {
      console.log(`[FB] ${eventName} tracked successfully`, result.eventId);
    }
    
    return result;
  } catch (error) {
    console.error(`[FB] Failed to track ${eventName}:`, error);
    return { success: false };
  }
}

export async function fbTrackViewContent(contentName?: string, userData?: UserData) {
  return trackFacebookEvent('ViewContent', { contentName, ...userData });
}

export async function fbTrackInitiateCheckout(value?: number, userData?: UserData) {
  return trackFacebookEvent('InitiateCheckout', { value, ...userData });
}

export async function fbTrackAddPaymentInfo(userData?: UserData) {
  return trackFacebookEvent('AddPaymentInfo', { ...userData });
}

export async function fbTrackSubscribe(value: number, subscriptionId?: string, userData?: UserData) {
  return trackFacebookEvent('Subscribe', { value, subscriptionId, ...userData });
}

export async function fbTrackPurchase(value: number, orderId: string, userData?: UserData) {
  return trackFacebookEvent('Purchase', { value, orderId, ...userData });
}

export async function fbTrackLead(userData?: UserData) {
  return trackFacebookEvent('Lead', { ...userData });
}
