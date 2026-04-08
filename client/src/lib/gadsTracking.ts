declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
  }
}

const GOOGLE_ADS_ID = 'AW-798362272';
const GA4_ID = 'G-D0N8CSE2CC';

let cachedConversionLabel: string | null = null;

async function getConversionLabel(): Promise<string> {
  if (cachedConversionLabel !== null) return cachedConversionLabel;
  try {
    const res = await fetch('/api/config/tracking');
    if (res.ok) {
      const data = await res.json();
      cachedConversionLabel = data.conversionLabel || '';
    } else {
      cachedConversionLabel = '';
    }
  } catch {
    cachedConversionLabel = '';
  }
  return cachedConversionLabel!;
}

interface ConversionOptions {
  orderId: string;
  value: number;
  currency?: string;
}

export async function trackGoogleAdsConversion(options: ConversionOptions) {
  if (!window.gtag) {
    console.warn('[GAds] gtag not loaded');
    return;
  }

  const label = await getConversionLabel();
  const sendTo = label
    ? `${GOOGLE_ADS_ID}/${label}`
    : GOOGLE_ADS_ID;

  window.gtag('event', 'conversion', {
    send_to: sendTo,
    value: options.value,
    currency: options.currency || 'NOK',
    transaction_id: options.orderId,
  });

  console.log(`[GAds] Conversion tracked: order=${options.orderId}, value=${options.value}, label=${label || 'none'}`);
}

export function trackGoogleAdsEvent(eventName: string, params?: Record<string, unknown>) {
  if (!window.gtag) return;

  window.gtag('event', eventName, {
    send_to: GOOGLE_ADS_ID,
    ...params,
  });
}

function trackGA4Event(eventName: string, params?: Record<string, unknown>) {
  if (!window.gtag) return;

  window.gtag('event', eventName, {
    send_to: GA4_ID,
    ...params,
  });
}

export function trackGoogleAdsBeginCheckout(value: number) {
  trackGoogleAdsEvent('begin_checkout', {
    value,
    currency: 'NOK',
    items: [{ id: 'royal-tan-betakaroten', name: 'Royal Tan Betakaroten+', price: value, quantity: 1 }],
  });
}

export function gadsTrackViewItem() {
  trackGoogleAdsEvent('view_item', {
    value: 228,
    currency: 'NOK',
    items: [{ id: 'royal-tan-betakaroten', name: 'Royal Tan Betakaroten+', price: 228, quantity: 1 }],
  });
  console.log('[GAds] view_item tracked');
}

export function gadsTrackAddPaymentInfo() {
  trackGoogleAdsEvent('add_payment_info', {
    value: 228,
    currency: 'NOK',
    items: [{ id: 'royal-tan-betakaroten', name: 'Royal Tan Betakaroten+', price: 228, quantity: 1 }],
  });
  console.log('[GAds] add_payment_info tracked');
}

export function gadsTrackGenerateLead(email?: string) {
  if (email) {
    gadsSetUserData({ email });
  }
  trackGoogleAdsEvent('generate_lead', {
    value: 0,
    currency: 'NOK',
  });
  trackGA4Event('generate_lead', {
    value: 0,
    currency: 'NOK',
  });
  console.log('[GAds] generate_lead tracked');
}

export function gadsSetUserData(userData: {
  email?: string;
  phone?: string;
  firstName?: string;
  lastName?: string;
}) {
  if (!window.gtag) return;

  const data: Record<string, unknown> = {};
  if (userData.email) data.email = userData.email.trim().toLowerCase();
  if (userData.phone) {
    const digits = userData.phone.replace(/\D/g, '');
    data.phone_number = digits.startsWith('47') ? `+${digits}` : `+47${digits}`;
  }
  if (userData.firstName || userData.lastName) {
    data.address = {
      first_name: (userData.firstName || '').trim().toLowerCase(),
      last_name: (userData.lastName || '').trim().toLowerCase(),
    };
  }

  window.gtag('set', 'user_data', data);
  console.log('[GAds] user_data set for Enhanced Conversions');
}

export function gadsTrackEngagement(scrollDepth: number, timeOnPageMs: number, ctaName?: string) {
  if (scrollDepth > 25) {
    trackGA4Event('scroll', {
      percent_scrolled: scrollDepth,
    });
  }

  if (ctaName) {
    trackGA4Event('cta_click', {
      cta_name: ctaName,
    });
  }
}
