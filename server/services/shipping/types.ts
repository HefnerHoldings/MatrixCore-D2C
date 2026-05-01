// Felles typer for fraktintegrasjonen — Task #611. Adapterene
// (PostNord/Bring) returnerer LabelResponse med PDF-URL + tracking-nummer
// uavhengig av fraktselskap. Legg til nye carriere ved å implementere
// CarrierAdapter-interfacet i index.ts.

export type CarrierId = "postnord" | "bring";

export interface ShippingAddress {
  name: string;
  street: string;
  zip: string;
  city: string;
  country?: string;
  email?: string | null;
  phone?: string | null;
}

export interface Parcel {
  weightGrams: number;
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
  description?: string;
}

export interface LabelRequest {
  carrier: CarrierId;
  fromAddress: ShippingAddress;
  toAddress: ShippingAddress;
  parcel: Parcel;
  reference: string;
  serviceCode?: string;
  isReturn?: boolean;
}

export interface LabelResponse {
  carrier: CarrierId;
  trackingNumber: string;
  labelId: string;
  labelUrl: string;
  serviceCode: string;
  trackingUrl: string;
  isStub: boolean;
}

export interface TrackingResponse {
  carrier: CarrierId;
  trackingNumber: string;
  trackingUrl: string;
  status: string;
  events: TrackingEvent[];
  isStub: boolean;
}

export interface TrackingEvent {
  type: string;
  occurredAt: string;
  location?: string;
  description?: string;
  rawId?: string;
}

export type ShippingErrorCode =
  | "config_missing"
  | "auth_failed"
  | "validation_failed"
  | "rate_limited"
  | "carrier_unavailable"
  | "unknown";

export class ShippingError extends Error {
  readonly code: ShippingErrorCode;
  readonly retryable: boolean;
  readonly carrier: CarrierId;
  readonly httpStatus?: number;

  constructor(code: ShippingErrorCode, message: string, opts: { retryable?: boolean; carrier: CarrierId; httpStatus?: number } = { carrier: "postnord" }) {
    super(message);
    this.code = code;
    this.retryable = opts.retryable ?? (code === "rate_limited" || code === "carrier_unavailable");
    this.carrier = opts.carrier;
    this.httpStatus = opts.httpStatus;
  }
}

export interface CarrierAdapter {
  readonly id: CarrierId;
  isConfigured(): boolean;
  createLabel(req: LabelRequest): Promise<LabelResponse>;
  getTracking(trackingNumber: string): Promise<TrackingResponse>;
  buildTrackingUrl(trackingNumber: string): string;
}
