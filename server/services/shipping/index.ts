// Fraktintegrasjon — Task #611. Felles fasade over PostNord/Bring.
// Aktiveres via env-secrets (POSTNORD_API_KEY, BRING_API_KEY/UID).
// Faller tilbake til deterministiske stub-svar når en carrier mangler
// konfig — gjør at retur-flyten kan testes lokalt og at Replit-miljøet
// fortsatt fungerer før admin har lagt inn nøklene.

import { logger } from "../../logger";
import { postnordAdapter } from "./postnord-adapter";
import { bringAdapter } from "./bring-adapter";
import type {
  CarrierAdapter, CarrierId, LabelRequest, LabelResponse,
  ShippingAddress, TrackingResponse,
} from "./types";

export type { CarrierId, LabelRequest, LabelResponse, ShippingAddress, TrackingResponse } from "./types";
export { ShippingError } from "./types";

const TAG = "Shipping";

const ADAPTERS: Record<CarrierId, CarrierAdapter> = {
  postnord: postnordAdapter,
  bring: bringAdapter,
};

function getAdapter(carrier: CarrierId): CarrierAdapter {
  const a = ADAPTERS[carrier];
  if (!a) throw new Error(`Ukjent fraktselskap: ${carrier}`);
  return a;
}

// Standard avsenderadresse fra env. Brukes når caller ikke gir egen.
// Holdes "best-effort" — manglende felter erstattes med trygge defaults
// så stub-modus alltid lykkes i lokal/CI-miljø.
export function getDefaultFromAddress(): ShippingAddress {
  return {
    name: (process.env.SHIPPING_FROM_NAME ?? "Royal Tan AS").trim(),
    street: (process.env.SHIPPING_FROM_STREET ?? "Lager 1").trim(),
    zip: (process.env.SHIPPING_FROM_ZIP ?? "0150").trim(),
    city: (process.env.SHIPPING_FROM_CITY ?? "Oslo").trim(),
    country: (process.env.SHIPPING_FROM_COUNTRY ?? "NO").trim().toUpperCase(),
    email: (process.env.SHIPPING_FROM_EMAIL ?? "").trim() || null,
    phone: (process.env.SHIPPING_FROM_PHONE ?? "").trim() || null,
  };
}

export function getDefaultCarrier(): CarrierId {
  const v = (process.env.SHIPPING_DEFAULT_CARRIER ?? "postnord").trim().toLowerCase();
  return v === "bring" ? "bring" : "postnord";
}

// Standardvekt pr. pakke når produktdata mangler vekt. Holdes lavt så
// vi ikke bommer på Bring/PostNord-prising helt vilt; admin kan justere
// via env (SHIPPING_DEFAULT_WEIGHT_GRAMS).
export function getDefaultParcelWeightGrams(): number {
  const raw = Number.parseInt(process.env.SHIPPING_DEFAULT_WEIGHT_GRAMS ?? "", 10);
  return Number.isFinite(raw) && raw > 0 ? raw : 500;
}

export const shippingService = {
  isCarrierConfigured(carrier: CarrierId): boolean {
    return getAdapter(carrier).isConfigured();
  },

  carrierStatus(): Record<CarrierId, { configured: boolean }> {
    return {
      postnord: { configured: postnordAdapter.isConfigured() },
      bring: { configured: bringAdapter.isConfigured() },
    };
  },

  buildTrackingUrl(carrier: CarrierId, trackingNumber: string): string {
    return getAdapter(carrier).buildTrackingUrl(trackingNumber);
  },

  async createLabel(req: LabelRequest): Promise<LabelResponse> {
    const adapter = getAdapter(req.carrier);
    logger.info(TAG, "createLabel", {
      carrier: req.carrier,
      reference: req.reference,
      isReturn: req.isReturn === true,
      configured: adapter.isConfigured(),
    });
    return await adapter.createLabel(req);
  },

  async getTracking(carrier: CarrierId, trackingNumber: string): Promise<TrackingResponse> {
    const adapter = getAdapter(carrier);
    return await adapter.getTracking(trackingNumber);
  },
};

// Hjelper for retur-flyten: ordre/kunde-adresse → ShippingAddress.
export function orderAddressToShippingAddress(order: {
  firstName?: string | null; lastName?: string | null;
  email?: string | null; phone?: string | null;
  address?: string | null; zipCode?: string | null; city?: string | null;
}): ShippingAddress | null {
  if (!order.address || !order.zipCode || !order.city) return null;
  const name = [order.firstName, order.lastName].filter(Boolean).join(" ").trim() || "Kunde";
  return {
    name,
    street: order.address,
    zip: order.zipCode,
    city: order.city,
    country: "NO",
    email: order.email ?? null,
    phone: order.phone ?? null,
  };
}
