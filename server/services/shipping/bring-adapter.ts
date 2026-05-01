import { logger } from "../../logger";
import { withRetry, deterministicId, fetchWithTimeout, readJson, pick, stringOrEmpty } from "./util";
import type {
  CarrierAdapter, LabelRequest, LabelResponse, TrackingResponse,
} from "./types";
import { ShippingError } from "./types";

const TAG = "Shipping/Bring";

const DEFAULT_SANDBOX_BASE = "https://api.bring.com/booking-api/api";
const DEFAULT_PROD_BASE = "https://api.bring.com/booking/api";

interface BringConfig {
  apiUid: string;
  apiKey: string;
  customerNumber: string;
  baseUrl: string;
  productCode: string;
  sandbox: boolean;
}

function readConfig(): BringConfig | null {
  const apiUid = (process.env.BRING_API_UID ?? "").trim();
  const apiKey = (process.env.BRING_API_KEY ?? "").trim();
  if (!apiUid || !apiKey) return null;
  const sandbox = (process.env.BRING_SANDBOX ?? "1").trim() !== "0";
  const baseUrl = (process.env.BRING_API_BASE_URL ?? "").trim()
    || (sandbox ? DEFAULT_SANDBOX_BASE : DEFAULT_PROD_BASE);
  const customerNumber = (process.env.BRING_CUSTOMER_NUMBER ?? "").trim();
  const productCode = (process.env.BRING_PRODUCT_CODE ?? "SERVICEPAKKE").trim();
  return { apiUid, apiKey, customerNumber, baseUrl, productCode, sandbox };
}

export const bringAdapter: CarrierAdapter = {
  id: "bring",

  isConfigured(): boolean {
    return readConfig() !== null;
  },

  buildTrackingUrl(trackingNumber: string): string {
    return `https://tracking.bring.no/tracking/${encodeURIComponent(trackingNumber)}`;
  },

  async createLabel(req: LabelRequest): Promise<LabelResponse> {
    const cfg = readConfig();
    if (!cfg) return stubLabel(req);

    const productCode = req.serviceCode ?? cfg.productCode;
    const body = {
      testIndicator: cfg.sandbox,
      schemaVersion: 1,
      consignments: [{
        correlationId: req.reference,
        product: {
          id: productCode,
          customerNumber: cfg.customerNumber || undefined,
        },
        parties: {
          sender: addressToBring(req.fromAddress),
          recipient: addressToBring(req.toAddress),
        },
        packages: [{
          weightInKg: Math.max(0.01, req.parcel.weightGrams / 1000),
          goodsDescription: req.parcel.description ?? "Varer",
          dimensions: req.parcel.lengthCm && req.parcel.widthCm && req.parcel.heightCm ? {
            heightInCm: req.parcel.heightCm,
            widthInCm: req.parcel.widthCm,
            lengthInCm: req.parcel.lengthCm,
          } : undefined,
        }],
        returnService: req.isReturn === true,
      }],
    };

    return await withRetry(async () => {
      const url = `${cfg.baseUrl}/booking`;
      const res = await fetchWithTimeout(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json",
          "X-MyBring-API-Uid": cfg.apiUid,
          "X-MyBring-API-Key": cfg.apiKey,
          "X-Bring-Client-URL": "https://royaltan.no",
        },
        body: JSON.stringify(body),
        timeoutMs: 15_000,
      });

      if (!res.ok) {
        const text = await safeText(res);
        throw mapBringError(res.status, text);
      }

      const json = await readJson(res);
      const consignmentsArr = pick(json, "consignments");
      const consignment = (Array.isArray(consignmentsArr) ? consignmentsArr[0] : null) as Record<string, unknown> | null;
      const confirmation = (consignment ? pick(consignment, "confirmation") : null) as Record<string, unknown> | null;
      const errorsRaw = (consignment ? pick(consignment, "errors") : null)
        ?? (confirmation ? pick(confirmation, "errors") : null);
      const errors = Array.isArray(errorsRaw) ? errorsRaw : [];
      if (errors.length > 0) {
        const msg = errors.map((eRaw) => {
          const e = (eRaw && typeof eRaw === "object" ? eRaw : {}) as Record<string, unknown>;
          const messages = pick(e, "messages");
          const first = (Array.isArray(messages) && messages.length > 0 ? messages[0] : null) as Record<string, unknown> | null;
          const inner = first ? stringOrEmpty(pick(first, "message")) : "";
          return inner || stringOrEmpty(pick(e, "message")) || "ukjent";
        }).join("; ");
        throw new ShippingError("validation_failed", `Bring avviste forespørselen: ${msg}`, { carrier: "bring", retryable: false });
      }
      const packagesArr = consignment ? pick(consignment, "packages") : null;
      const firstPkg = (Array.isArray(packagesArr) ? packagesArr[0] : null) as Record<string, unknown> | null;
      const consignmentNumber = confirmation ? stringOrEmpty(pick(confirmation, "consignmentNumber")) : "";
      const trackingNumber = (firstPkg ? stringOrEmpty(pick(firstPkg, "trackingNumber")) : "") || consignmentNumber;
      const labelId = consignmentNumber || trackingNumber;
      const links = (confirmation ? pick(confirmation, "links") : null) as Record<string, unknown> | null;
      const labelUrl = stringOrEmpty(links ? (pick(links, "labels") ?? pick(links, "label")) : null);
      if (!trackingNumber || !labelUrl) {
        throw new ShippingError("carrier_unavailable", "Bring-respons mangler trackingNumber/labelUrl", { carrier: "bring", retryable: true });
      }
      return {
        carrier: "bring",
        trackingNumber,
        labelId,
        labelUrl,
        serviceCode: productCode,
        trackingUrl: bringAdapter.buildTrackingUrl(trackingNumber),
        isStub: false,
      };
    }, { tag: TAG, label: "createLabel" });
  },

  async getTracking(trackingNumber: string): Promise<TrackingResponse> {
    const cfg = readConfig();
    if (!cfg) return stubTracking(trackingNumber);

    return await withRetry(async () => {
      const url = `https://tracking.bring.com/api/v2/tracking.json?q=${encodeURIComponent(trackingNumber)}`;
      const res = await fetchWithTimeout(url, {
        method: "GET",
        headers: {
          "X-MyBring-API-Uid": cfg.apiUid,
          "X-MyBring-API-Key": cfg.apiKey,
          "Accept": "application/json",
        },
        timeoutMs: 15_000,
      });
      if (!res.ok) {
        const text = await safeText(res);
        throw mapBringError(res.status, text);
      }
      const json = await readJson(res);
      const consignmentSet = pick(json, "consignmentSet");
      const consignment = (Array.isArray(consignmentSet) ? consignmentSet[0] : null) as Record<string, unknown> | null;
      const packageSet = consignment ? pick(consignment, "packageSet") : null;
      const pkg = (Array.isArray(packageSet) ? packageSet[0] : null) as Record<string, unknown> | null;
      const eventSet = pkg ? pick(pkg, "eventSet") : null;
      const events = Array.isArray(eventSet) ? eventSet : [];
      const status = (pkg ? stringOrEmpty(pick(pkg, "statusDescription")) : "")
        || (consignment ? stringOrEmpty(pick(consignment, "statusDescription")) : "")
        || "unknown";
      return {
        carrier: "bring",
        trackingNumber,
        trackingUrl: bringAdapter.buildTrackingUrl(trackingNumber),
        status,
        events: events.map((eRaw) => {
          const e = (eRaw && typeof eRaw === "object" ? eRaw : {}) as Record<string, unknown>;
          const occurredAt = stringOrEmpty(pick(e, "dateIso") ?? pick(e, "dateTime")) || new Date().toISOString();
          const location = stringOrEmpty(pick(e, "city") ?? pick(e, "unitId")) || undefined;
          return {
            type: stringOrEmpty(pick(e, "status")) || "event",
            occurredAt,
            location,
            description: stringOrEmpty(pick(e, "description")) || undefined,
          };
        }),
        isStub: false,
      };
    }, { tag: TAG, label: "getTracking" });
  },
};

function addressToBring(a: { name: string; street: string; zip: string; city: string; country?: string; email?: string | null; phone?: string | null }) {
  return {
    name: a.name,
    addressLine: a.street,
    postalCode: a.zip,
    city: a.city,
    countryCode: (a.country ?? "NO").toUpperCase(),
    contact: {
      name: a.name,
      email: a.email ?? undefined,
      phoneNumber: a.phone ?? undefined,
    },
  };
}

function mapBringError(status: number, body: string): ShippingError {
  if (status === 401 || status === 403) return new ShippingError("auth_failed", `Bring auth feilet (${status})`, { carrier: "bring", retryable: false, httpStatus: status });
  if (status === 400 || status === 422) return new ShippingError("validation_failed", `Bring avviste forespørselen: ${body.slice(0, 200)}`, { carrier: "bring", retryable: false, httpStatus: status });
  if (status === 429) return new ShippingError("rate_limited", "Bring rate-limit", { carrier: "bring", retryable: true, httpStatus: status });
  if (status >= 500) return new ShippingError("carrier_unavailable", `Bring ${status}`, { carrier: "bring", retryable: true, httpStatus: status });
  return new ShippingError("unknown", `Bring uventet status ${status}: ${body.slice(0, 200)}`, { carrier: "bring", retryable: false, httpStatus: status });
}

async function safeText(res: Response): Promise<string> {
  try { return await res.text(); } catch { return ""; }
}

function stubLabel(req: LabelRequest): LabelResponse {
  const trackingNumber = "BRNG" + deterministicId(req.reference, 12).toUpperCase();
  const labelId = `stub-bring-${deterministicId(req.reference, 8)}`;
  logger.warn(TAG, "config missing — bruker stub-fraktlapp", { reference: req.reference });
  return {
    carrier: "bring",
    trackingNumber,
    labelId,
    labelUrl: `data:application/pdf;base64,${Buffer.from("STUB-LABEL " + req.reference).toString("base64")}`,
    serviceCode: req.serviceCode ?? "SERVICEPAKKE",
    trackingUrl: bringAdapter.buildTrackingUrl(trackingNumber),
    isStub: true,
  };
}

function stubTracking(trackingNumber: string): TrackingResponse {
  return {
    carrier: "bring",
    trackingNumber,
    trackingUrl: bringAdapter.buildTrackingUrl(trackingNumber),
    status: "label_issued",
    events: [],
    isStub: true,
  };
}
