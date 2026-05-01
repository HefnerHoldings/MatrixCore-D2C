import { logger } from "../../logger";
import { withRetry, deterministicId, fetchWithTimeout, readJson, pick, stringOrEmpty } from "./util";
import type {
  CarrierAdapter, LabelRequest, LabelResponse, TrackingResponse,
} from "./types";
import { ShippingError } from "./types";

const TAG = "Shipping/PostNord";

const DEFAULT_SANDBOX_BASE = "https://atapi2.postnord.com/rest";
const DEFAULT_PROD_BASE = "https://api2.postnord.com/rest";

interface PostNordConfig {
  apiKey: string;
  baseUrl: string;
  serviceCode: string;
  sandbox: boolean;
}

function readConfig(): PostNordConfig | null {
  const apiKey = (process.env.POSTNORD_API_KEY ?? "").trim();
  if (!apiKey) return null;
  const sandbox = (process.env.POSTNORD_SANDBOX ?? "1").trim() !== "0";
  const baseUrl = (process.env.POSTNORD_API_BASE_URL ?? "").trim()
    || (sandbox ? DEFAULT_SANDBOX_BASE : DEFAULT_PROD_BASE);
  const serviceCode = (process.env.POSTNORD_SERVICE_CODE ?? "19").trim();
  return { apiKey, baseUrl, serviceCode, sandbox };
}

export const postnordAdapter: CarrierAdapter = {
  id: "postnord",

  isConfigured(): boolean {
    return readConfig() !== null;
  },

  buildTrackingUrl(trackingNumber: string): string {
    return `https://sporing.posten.no/sporing?KOLLINUMMER=${encodeURIComponent(trackingNumber)}`;
  },

  async createLabel(req: LabelRequest): Promise<LabelResponse> {
    const cfg = readConfig();
    if (!cfg) return stubLabel(req);

    const serviceCode = req.serviceCode ?? cfg.serviceCode;
    const body = {
      apiKey: cfg.apiKey,
      reference: req.reference,
      service: { code: serviceCode },
      sender: addressToPostNord(req.fromAddress),
      recipient: addressToPostNord(req.toAddress),
      parcels: [{
        weightGrams: req.parcel.weightGrams,
        lengthCm: req.parcel.lengthCm ?? null,
        widthCm: req.parcel.widthCm ?? null,
        heightCm: req.parcel.heightCm ?? null,
        description: req.parcel.description ?? null,
      }],
      options: { return: req.isReturn === true },
    };

    return await withRetry(async () => {
      const url = `${cfg.baseUrl}/shippingguide/v4/createShipment`;
      const res = await fetchWithTimeout(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${cfg.apiKey}`,
          "X-Idempotency-Key": req.reference,
        },
        body: JSON.stringify(body),
        timeoutMs: 15_000,
      });

      if (!res.ok) {
        const text = await safeText(res);
        throw mapPostNordError(res.status, text);
      }

      const json = await readJson(res);
      const trackingNumber = stringOrEmpty(pick(json, "trackingNumber") ?? pick(json, "shipmentId"));
      const labelId = stringOrEmpty(pick(json, "labelId") ?? pick(json, "shipmentId") ?? trackingNumber);
      const labelInner = pick(json, "label");
      const labelUrl = stringOrEmpty(
        (labelInner && typeof labelInner === "object" ? pick(labelInner as Record<string, unknown>, "url") : null)
        ?? pick(json, "labelUrl"),
      );
      if (!trackingNumber || !labelUrl) {
        throw new ShippingError("carrier_unavailable", "PostNord-respons mangler trackingNumber/labelUrl", { carrier: "postnord", retryable: true });
      }
      return {
        carrier: "postnord",
        trackingNumber,
        labelId,
        labelUrl,
        serviceCode,
        trackingUrl: postnordAdapter.buildTrackingUrl(trackingNumber),
        isStub: false,
      };
    }, { tag: TAG, label: "createLabel" });
  },

  async getTracking(trackingNumber: string): Promise<TrackingResponse> {
    const cfg = readConfig();
    if (!cfg) return stubTracking(trackingNumber);

    return await withRetry(async () => {
      const url = `${cfg.baseUrl}/shipment/v5/trackandtrace/findByIdentifier.json?id=${encodeURIComponent(trackingNumber)}&apikey=${encodeURIComponent(cfg.apiKey)}&locale=no`;
      const res = await fetchWithTimeout(url, { method: "GET", timeoutMs: 15_000 });
      if (!res.ok) {
        const text = await safeText(res);
        throw mapPostNordError(res.status, text);
      }
      const json = await readJson(res);
      const tir = pick(json, "TrackingInformationResponse");
      const shipments = tir && typeof tir === "object" ? pick(tir as Record<string, unknown>, "shipments") : null;
      const shipment = Array.isArray(shipments) ? (shipments[0] as Record<string, unknown> | undefined) : undefined;
      const items = shipment ? pick(shipment, "items") : null;
      const firstItem = Array.isArray(items) ? (items[0] as Record<string, unknown> | undefined) : undefined;
      const eventsRaw = firstItem ? pick(firstItem, "events") : null;
      const events = Array.isArray(eventsRaw) ? eventsRaw : [];
      const statusText = shipment ? pick(shipment, "statusText") : null;
      const statusNo = statusText && typeof statusText === "object" ? pick(statusText as Record<string, unknown>, "no") : null;
      const status = stringOrEmpty(statusNo ?? (shipment ? pick(shipment, "status") : null)) || "unknown";
      return {
        carrier: "postnord",
        trackingNumber,
        trackingUrl: postnordAdapter.buildTrackingUrl(trackingNumber),
        status,
        events: events.map((eRaw) => {
          const e = (eRaw && typeof eRaw === "object" ? eRaw : {}) as Record<string, unknown>;
          const loc = pick(e, "location");
          const locName = loc && typeof loc === "object" ? pick(loc as Record<string, unknown>, "displayName") : null;
          const desc = pick(e, "eventDescription");
          const descNo = desc && typeof desc === "object" ? pick(desc as Record<string, unknown>, "no") : null;
          const evId = pick(e, "eventId");
          return {
            type: stringOrEmpty(pick(e, "eventCode")) || "event",
            occurredAt: stringOrEmpty(pick(e, "eventTime")) || new Date().toISOString(),
            location: stringOrEmpty(locName) || undefined,
            description: stringOrEmpty(descNo) || undefined,
            rawId: evId !== null && evId !== undefined ? String(evId) : undefined,
          };
        }),
        isStub: false,
      };
    }, { tag: TAG, label: "getTracking" });
  },
};

function addressToPostNord(a: { name: string; street: string; zip: string; city: string; country?: string; email?: string | null; phone?: string | null }) {
  return {
    name: a.name,
    address1: a.street,
    postalCode: a.zip,
    city: a.city,
    countryCode: (a.country ?? "NO").toUpperCase(),
    email: a.email ?? undefined,
    phone: a.phone ?? undefined,
  };
}

function mapPostNordError(status: number, body: string): ShippingError {
  if (status === 401 || status === 403) return new ShippingError("auth_failed", `PostNord auth feilet (${status})`, { carrier: "postnord", retryable: false, httpStatus: status });
  if (status === 400 || status === 422) return new ShippingError("validation_failed", `PostNord avviste forespørselen: ${body.slice(0, 200)}`, { carrier: "postnord", retryable: false, httpStatus: status });
  if (status === 429) return new ShippingError("rate_limited", "PostNord rate-limit", { carrier: "postnord", retryable: true, httpStatus: status });
  if (status >= 500) return new ShippingError("carrier_unavailable", `PostNord ${status}`, { carrier: "postnord", retryable: true, httpStatus: status });
  return new ShippingError("unknown", `PostNord uventet status ${status}: ${body.slice(0, 200)}`, { carrier: "postnord", retryable: false, httpStatus: status });
}

async function safeText(res: Response): Promise<string> {
  try { return await res.text(); } catch { return ""; }
}

// Stub-modus brukes når POSTNORD_API_KEY ikke er satt — dev/CI-vennlig så
// retur-flyten kan testes end-to-end. Trackingnummer er deterministisk
// basert på reference for idempotens.
function stubLabel(req: LabelRequest): LabelResponse {
  const trackingNumber = "POST" + deterministicId(req.reference, 12).toUpperCase();
  const labelId = `stub-postnord-${deterministicId(req.reference, 8)}`;
  logger.warn(TAG, "config missing — bruker stub-fraktlapp", { reference: req.reference });
  return {
    carrier: "postnord",
    trackingNumber,
    labelId,
    labelUrl: `data:application/pdf;base64,${Buffer.from("STUB-LABEL " + req.reference).toString("base64")}`,
    serviceCode: req.serviceCode ?? "19",
    trackingUrl: postnordAdapter.buildTrackingUrl(trackingNumber),
    isStub: true,
  };
}

function stubTracking(trackingNumber: string): TrackingResponse {
  return {
    carrier: "postnord",
    trackingNumber,
    trackingUrl: postnordAdapter.buildTrackingUrl(trackingNumber),
    status: "label_issued",
    events: [],
    isStub: true,
  };
}
