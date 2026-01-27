import { useEffect, useCallback } from 'react';

export interface UtmData {
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmTerm: string | null;
  utmContent: string | null;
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
  
  return {
    utmSource: params.get('utm_source'),
    utmMedium: params.get('utm_medium'),
    utmCampaign: params.get('utm_campaign'),
    utmTerm: params.get('utm_term'),
    utmContent: params.get('utm_content'),
    referrer: document.referrer || null,
    landingPage: window.location.pathname + window.location.search,
    gclid: params.get('gclid'),
    fbclid: params.get('fbclid'),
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
