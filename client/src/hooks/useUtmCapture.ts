import { useEffect, useCallback } from 'react';

export interface UtmData {
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmTerm: string | null;
  utmContent: string | null;
  utmId: string | null;
  referrer: string | null;
  landingPage: string | null;
  gclid: string | null;
  fbclid: string | null;
}

const UTM_STORAGE_KEY = 'royaltan_utm_data';

function getStoredUtmData(): UtmData | null {
  try {
    const stored = sessionStorage.getItem(UTM_STORAGE_KEY);
    if (stored) {
      return JSON.parse(stored);
    }
  } catch (e) {
    console.error('Failed to parse UTM data from storage:', e);
  }
  return null;
}

function storeUtmData(data: UtmData): void {
  try {
    sessionStorage.setItem(UTM_STORAGE_KEY, JSON.stringify(data));
  } catch (e) {
    console.error('Failed to store UTM data:', e);
  }
}

function captureUtmFromUrl(): UtmData {
  const params = new URLSearchParams(window.location.search);
  
  let utmSource = params.get('utm_source');
  let utmMedium = params.get('utm_medium');
  const fbclid = params.get('fbclid');
  const gclid = params.get('gclid');

  if (fbclid && !utmSource) {
    utmSource = 'facebook';
    utmMedium = utmMedium || 'paid';
  }
  if (gclid && !utmSource) {
    utmSource = 'google';
    utmMedium = utmMedium || 'cpc';
  }

  return {
    utmSource,
    utmMedium,
    utmCampaign: params.get('utm_campaign'),
    utmTerm: params.get('utm_term'),
    utmContent: params.get('utm_content'),
    utmId: params.get('utm_id'),
    referrer: document.referrer || null,
    landingPage: window.location.pathname + window.location.search,
    gclid,
    fbclid,
  };
}

function hasUtmParams(data: UtmData): boolean {
  return !!(data.utmSource || data.utmMedium || data.utmCampaign || data.gclid || data.fbclid);
}

export function useUtmCapture(): UtmData {
  useEffect(() => {
    const existingData = getStoredUtmData();
    const currentData = captureUtmFromUrl();
    
    if (hasUtmParams(currentData)) {
      storeUtmData(currentData);
    } else if (!existingData) {
      storeUtmData(currentData);
    }
  }, []);

  return getStoredUtmData() || captureUtmFromUrl();
}

export function getUtmData(): UtmData {
  return getStoredUtmData() || captureUtmFromUrl();
}

export function useGetUtmData() {
  return useCallback((): UtmData => {
    return getStoredUtmData() || captureUtmFromUrl();
  }, []);
}
