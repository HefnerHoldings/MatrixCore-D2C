// Task #485 — Shipmondo-connector. Alternativ frakt-aggregator (utover
// Bring/PostNord). Pris-sammenligning, etikett-bestilling og sporings-
// webhook. Auth: API-bruker + API-nøkkel (Basic Auth). Webhook-signatur:
// `X-Shipmondo-Signature` = HMAC-SHA256 (hex) av rå body med shared secret.

import { createHmac, timingSafeEqual } from "node:crypto";
import type {
  BaseConnector,
  ConnectorContext,
  ConnectorTestResult,
  ParsedWebhookEvent,
  VerifyContext,
} from "../base-connector";
import type { ActionHandler, ConnectorAction } from "../action-catalog";

export const SHIPMONDO_PROVIDER_ID = "shipmondo";

const SHIPMONDO_API_BASE = "https://app.shipmondo.com/api/public/v3";

export const shipmondoConnector: BaseConnector = {
  kind: "shipping",
  provider: SHIPMONDO_PROVIDER_ID,
  displayName: "Shipmondo",
  description:
    "Alternativ frakt-leverandør med pris-sammenligning mot Bring/PostNord, etikett-utstedelse og sporings-webhook.",
  category: "Frakt",
  supportsWebhooks: true,
  supportsTest: true,
  requiredConfigFields: [
    {
      key: "api_user",
      label: "API-bruker",
      type: "text",
      required: true,
      placeholder: "min-bruker",
      helpText: "Opprett i Shipmondo → Innstillinger → API-tilgang.",
    },
    {
      key: "default_sender_country",
      label: "Default avsenderland",
      type: "text",
      required: false,
      placeholder: "NO",
    },
    {
      key: "api_key",
      label: "API-nøkkel",
      type: "secret",
      required: true,
      isSecret: true,
    },
    {
      key: "webhook_secret",
      label: "Webhook signing secret",
      type: "secret",
      required: false,
      isSecret: true,
      helpText: "Påkrevd hvis du aktiverer Shipmondo-webhooks for sporing.",
    },
  ],
  async testConnection(ctx: ConnectorContext): Promise<ConnectorTestResult> {
    const user = String(ctx.config.api_user ?? "").trim();
    const key = ctx.secrets.api_key;
    if (!user || !key) return { ok: false, message: "Mangler api_user eller api_key." };
    try {
      const res = await fetch(`${SHIPMONDO_API_BASE}/account`, {
        headers: {
          Authorization: `Basic ${Buffer.from(`${user}:${key}`).toString("base64")}`,
          Accept: "application/json",
        },
      });
      if (res.status === 401) return { ok: false, message: "Ugyldig api_user/api_key." };
      if (!res.ok) return { ok: false, message: `Shipmondo svarte ${res.status}` };
      const body = await res.json() as { name?: string; company_name?: string; email?: string };
      return {
        ok: true,
        message: `Tilkoblet ${body.company_name ?? body.name ?? "konto"}`,
        details: { account: body.company_name ?? body.name, email: body.email },
      };
    } catch (err: unknown) {
      return { ok: false, message: `Nettverksfeil: ${err instanceof Error ? err.message : String(err)}` };
    }
  },
  verifyWebhookSignature(ctx: VerifyContext): boolean {
    const sig = String(ctx.headers["x-shipmondo-signature"] ?? "");
    const secret = ctx.secrets.webhook_secret;
    if (!sig || !secret) return false;
    const expected = createHmac("sha256", secret).update(ctx.rawBody).digest("hex");
    try {
      const a = Buffer.from(sig, "utf8");
      const b = Buffer.from(expected, "utf8");
      return a.length === b.length && timingSafeEqual(a, b);
    } catch { return false; }
  },
  parseWebhookEvent(rawBody: Buffer): ParsedWebhookEvent {
    let payload: unknown;
    try { payload = JSON.parse(rawBody.toString("utf8")); } catch { payload = null; }
    const obj = (payload ?? {}) as { id?: string | number; event?: string; status?: string; tracking_number?: string; updated_at?: string };
    return {
      eventId: obj.id ? `shipmondo:${String(obj.id)}` : `shipmondo:${rawBody.byteLength}`,
      eventType: `shipmondo.${obj.event ?? obj.status ?? "tracking_update"}`,
      occurredAt: obj.updated_at ? new Date(obj.updated_at) : new Date(),
      data: payload,
    };
  },
};

// ---------- Sync-funksjoner ----------

export interface ShipmondoQuote {
  carrierCode: string;
  productCode: string;
  productName: string;
  priceOre: number;
  currency: string;
  deliveryDays: number | null;
}

export async function quoteShipment(
  ctx: ConnectorContext,
  args: {
    fromCountry?: string;
    toCountry: string;
    toPostalCode: string;
    weightGrams: number;
    fetchImpl?: typeof fetch;
  },
): Promise<{ ok: boolean; quotes: ShipmondoQuote[]; errorMessage?: string }> {
  const user = String(ctx.config.api_user ?? "").trim();
  const key = ctx.secrets.api_key;
  if (!user) return { ok: false, quotes: [], errorMessage: "Mangler api_user i config." };
  if (!key) return { ok: false, quotes: [], errorMessage: "Mangler api_key i secrets." };
  const fetchFn = args.fetchImpl ?? fetch;
  const fromCountry = args.fromCountry ?? String(ctx.config.default_sender_country ?? "NO");
  try {
    const res = await fetchFn(`${SHIPMONDO_API_BASE}/quotes`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${user}:${key}`).toString("base64")}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sender: { country_code: fromCountry },
        receiver: { country_code: args.toCountry, postal_code: args.toPostalCode },
        parcels: [{ weight: args.weightGrams }],
      }),
    });
    if (!res.ok) return { ok: false, quotes: [], errorMessage: `HTTP ${res.status}` };
    const body = await res.json() as { quotes?: Array<{ carrier_code?: string; product_code?: string; product_name?: string; price?: number; price_currency?: string; delivery_days?: number }> };
    const quotes: ShipmondoQuote[] = (body.quotes ?? []).map((q) => ({
      carrierCode: String(q.carrier_code ?? ""),
      productCode: String(q.product_code ?? ""),
      productName: String(q.product_name ?? ""),
      priceOre: Math.round((q.price ?? 0) * 100),
      currency: String(q.price_currency ?? "NOK"),
      deliveryDays: typeof q.delivery_days === "number" ? q.delivery_days : null,
    }));
    return { ok: true, quotes };
  } catch (err: unknown) {
    return { ok: false, quotes: [], errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

export async function buyLabel(
  ctx: ConnectorContext,
  args: { productCode: string; orderId: string; receiver: { name: string; address: string; city: string; postalCode: string; country: string }; weightGrams: number; fetchImpl?: typeof fetch },
): Promise<{ ok: boolean; trackingNumber: string | null; labelUrl: string | null; errorMessage?: string }> {
  const user = String(ctx.config.api_user ?? "").trim();
  const key = ctx.secrets.api_key;
  if (!user || !key) return { ok: false, trackingNumber: null, labelUrl: null, errorMessage: "Mangler api_user/api_key." };
  const fetchFn = args.fetchImpl ?? fetch;
  try {
    const res = await fetchFn(`${SHIPMONDO_API_BASE}/shipments`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${user}:${key}`).toString("base64")}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        product_code: args.productCode,
        reference: args.orderId,
        receiver: {
          name: args.receiver.name,
          address1: args.receiver.address,
          city: args.receiver.city,
          postal_code: args.receiver.postalCode,
          country_code: args.receiver.country,
        },
        parcels: [{ weight: args.weightGrams }],
      }),
    });
    if (!res.ok) return { ok: false, trackingNumber: null, labelUrl: null, errorMessage: `HTTP ${res.status}` };
    const body = await res.json() as { tracking_number?: string; label_url?: string };
    return { ok: true, trackingNumber: body.tracking_number ?? null, labelUrl: body.label_url ?? null };
  } catch (err: unknown) {
    return { ok: false, trackingNumber: null, labelUrl: null, errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

// ---------- Action-katalog ----------

export const shipmondoActions: ConnectorAction[] = [
  {
    id: "shipmondo.quote_shipment",
    connectorKind: "shipping",
    connectorProvider: SHIPMONDO_PROVIDER_ID,
    displayName: "Hent fraktpriser (Shipmondo)",
    description:
      "Sammenlign frakt-priser fra alle bærere Shipmondo støtter. Brukes ved checkout og i admin.",
    category: "Sync",
    kind: "step",
    inputs: [
      { key: "fromCountry", label: "Avsenderland (ISO-2)", type: "text", required: false },
      { key: "toCountry", label: "Mottakerland (ISO-2)", type: "text", required: true },
      { key: "toPostalCode", label: "Mottaker-postnr", type: "text", required: true },
      { key: "weightGrams", label: "Vekt (gram)", type: "number", required: true },
    ],
    outputs: [{ key: "quotes", type: "json", description: "Array av { carrier, product, price, deliveryDays }." }],
  },
  {
    id: "shipmondo.buy_label",
    connectorKind: "shipping",
    connectorProvider: SHIPMONDO_PROVIDER_ID,
    displayName: "Kjøp fraktetikett (Shipmondo)",
    description: "Bestill etikett for valgt produkt og motta sporings-nummer + PDF-URL.",
    category: "Sync",
    kind: "step",
    inputs: [
      { key: "productCode", label: "Produktkode", type: "text", required: true },
      { key: "orderId", label: "Vår ordre-ID (referanse)", type: "text", required: true },
      { key: "receiver", label: "Mottaker (JSON)", type: "json", required: true, helpText: "{ name, address, city, postalCode, country }" },
      { key: "weightGrams", label: "Vekt (gram)", type: "number", required: true },
    ],
    outputs: [
      { key: "trackingNumber", type: "string", description: "Sporings-nummer." },
      { key: "labelUrl", type: "string", description: "URL til etikett-PDF." },
    ],
  },
];

export const shipmondoHandlers: Record<string, ActionHandler> = {
  "shipmondo.quote_shipment": async (ctx, inputs) => {
    const r = await quoteShipment(ctx, {
      fromCountry: inputs.fromCountry as string | undefined,
      toCountry: String(inputs.toCountry),
      toPostalCode: String(inputs.toPostalCode),
      weightGrams: Number(inputs.weightGrams),
    });
    return r.ok ? { ok: true, output: { quotes: r.quotes } } : { ok: false, errorMessage: r.errorMessage };
  },
  "shipmondo.buy_label": async (ctx, inputs) => {
    const r = await buyLabel(ctx, {
      productCode: String(inputs.productCode),
      orderId: String(inputs.orderId),
      receiver: inputs.receiver as { name: string; address: string; city: string; postalCode: string; country: string },
      weightGrams: Number(inputs.weightGrams),
    });
    return r.ok
      ? { ok: true, output: { trackingNumber: r.trackingNumber, labelUrl: r.labelUrl } }
      : { ok: false, errorMessage: r.errorMessage };
  },
};
