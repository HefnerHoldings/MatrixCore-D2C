declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
  }
}

const GOOGLE_ADS_ID = 'AW-6753106037';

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
  return cachedConversionLabel;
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

export function trackGoogleAdsBeginCheckout(value: number) {
  trackGoogleAdsEvent('begin_checkout', {
    value,
    currency: 'NOK',
    items: [{ id: 'royal-tan-betakaroten', name: 'Royal Tan Betakaroten+', price: value, quantity: 1 }],
  });
}
