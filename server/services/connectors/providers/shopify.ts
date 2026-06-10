// Task #485 — Shopify-connector. Alternativ commerce-kanal: trekker
// ordre/kunder/produkter inn i admin-DB-en og pusher status-oppdateringer
// tilbake. OAuth-flyt mot Shopify Partner-app, webhook-mottak via felles
// connector-ingestor (HMAC-SHA256 på rå body med shared secret).
//
// Vi implementerer signaturverifisering og parser her — selve sync-jobben
// kjører i en egen worker som leser `connectors_installed` ved boot
// (etableres når connector-fundamentet aktiverer scheduling). For nå
// eksponerer vi `pullOrders`/`pushOrderStatus` som rene funksjoner som
// kan kalles fra workflow-actions og admin-API-et.

import { createHmac, timingSafeEqual } from "node:crypto";
import type {
  BaseConnector,
  ConnectorContext,
  ConnectorTestResult,
  ParsedWebhookEvent,
  VerifyContext,
} from "../base-connector";
import { ConnectorError } from "../base-connector";
import type { ActionHandler, ConnectorAction } from "../action-catalog";

export const SHOPIFY_PROVIDER_ID = "shopify";

export const shopifyConnector: BaseConnector = {
  kind: "data",
  provider: SHOPIFY_PROVIDER_ID,
  displayName: "Shopify",
  description:
    "Alternativ commerce-kanal. Synker ordre, kunder og produkter; pusher status-oppdateringer (fulfilled / cancelled) tilbake.",
  category: "Commerce",
  supportsWebhooks: true,
  supportsTest: true,
  requiredConfigFields: [
    {
      key: "shop_domain",
      label: "Shop domain",
      type: "text",
      required: true,
      placeholder: "min-butikk.myshopify.com",
      helpText: "Uten https:// — bare *.myshopify.com.",
    },
    { key: "api_version", label: "API-versjon", type: "text", required: false, placeholder: "2024-10" },
    {
      key: "access_token",
      label: "Admin API access token",
      type: "secret",
      required: true,
      isSecret: true,
      helpText: "Hentes etter OAuth-flyt mot Shopify Partner-app (shpat_…).",
    },
    {
      key: "webhook_secret",
      label: "Webhook shared secret",
      type: "secret",
      required: true,
      isSecret: true,
      helpText: "Settes i Shopify Admin → Notifications → Webhooks.",
    },
  ],
  async testConnection(ctx: ConnectorContext): Promise<ConnectorTestResult> {
    const shop = String(ctx.config.shop_domain ?? "").trim();
    const token = ctx.secrets.access_token;
    if (!shop || !token) return { ok: false, message: "Mangler shop_domain eller access_token." };
    if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i.test(shop)) {
      return { ok: false, message: `Ugyldig shop-domene: ${shop}` };
    }
    const apiVer = String(ctx.config.api_version ?? "2024-10");
    try {
      const res = await fetch(`https://${shop}/admin/api/${apiVer}/shop.json`, {
        headers: { "X-Shopify-Access-Token": token, "Accept": "application/json" },
      });
      if (!res.ok) return { ok: false, message: `Shopify svarte ${res.status}` };
      const body = await res.json() as { shop?: { name?: string; myshopify_domain?: string } };
      return {
        ok: true,
        message: `Tilkoblet ${body.shop?.name ?? body.shop?.myshopify_domain ?? shop}`,
        details: { shop: body.shop?.name, domain: body.shop?.myshopify_domain },
      };
    } catch (err: unknown) {
      return { ok: false, message: `Nettverksfeil: ${err instanceof Error ? err.message : String(err)}` };
    }
  },
  verifyWebhookSignature(ctx: VerifyContext): boolean {
    const sig = String(ctx.headers["x-shopify-hmac-sha256"] ?? "");
    const secret = ctx.secrets.webhook_secret;
    if (!sig || !secret) return false;
    const expected = createHmac("sha256", secret).update(ctx.rawBody).digest("base64");
    return constantTimeEqualBase64(sig, expected);
  },
  parseWebhookEvent(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): ParsedWebhookEvent {
    const topic = String(headers["x-shopify-topic"] ?? "unknown");
    const eventId = String(headers["x-shopify-webhook-id"] ?? "");
    let data: unknown;
    try { data = JSON.parse(rawBody.toString("utf8")); } catch { data = null; }
    return {
      eventId: eventId || `shopify:${topic}:${rawBody.byteLength}`,
      eventType: `shopify.${topic.replace("/", ".")}`,
      occurredAt: new Date(),
      data,
    };
  },
};

function constantTimeEqualBase64(a: string, b: string): boolean {
  try {
    const ab = Buffer.from(a, "base64");
    const bb = Buffer.from(b, "base64");
    if (ab.length !== bb.length) return false;
    return timingSafeEqual(ab, bb);
  } catch { return false; }
}

// ---------- Sync-funksjoner (kalles fra workflow-actions) ----------

export interface ShopifyOrder {
  id: string;
  number: number | null;
  email: string | null;
  totalPrice: string;
  currency: string;
  financialStatus: string | null;
  fulfillmentStatus: string | null;
  createdAt: string;
}

export interface PullOrdersResult {
  ok: boolean;
  orders: ShopifyOrder[];
  errorMessage?: string;
}

export async function pullOrders(
  ctx: ConnectorContext,
  args: { since?: string; limit?: number; fetchImpl?: typeof fetch } = {},
): Promise<PullOrdersResult> {
  const shop = String(ctx.config.shop_domain ?? "").trim();
  const token = ctx.secrets.access_token;
  if (!shop || !token) return { ok: false, orders: [], errorMessage: "Mangler shop_domain/access_token." };
  const apiVer = String(ctx.config.api_version ?? "2024-10");
  const params = new URLSearchParams();
  if (args.since) params.set("updated_at_min", args.since);
  params.set("limit", String(Math.max(1, Math.min(args.limit ?? 50, 250))));
  const url = `https://${shop}/admin/api/${apiVer}/orders.json?${params.toString()}`;
  const fetchFn = args.fetchImpl ?? fetch;
  try {
    const res = await fetchFn(url, { headers: { "X-Shopify-Access-Token": token, "Accept": "application/json" } });
    if (!res.ok) return { ok: false, orders: [], errorMessage: `HTTP ${res.status}` };
    const body = await res.json() as { orders?: Array<Record<string, unknown>> };
    const orders: ShopifyOrder[] = (body.orders ?? []).map((o) => ({
      id: String(o.id),
      number: typeof o.order_number === "number" ? o.order_number : null,
      email: typeof o.email === "string" ? o.email : null,
      totalPrice: String(o.total_price ?? "0"),
      currency: String(o.currency ?? "NOK"),
      financialStatus: typeof o.financial_status === "string" ? o.financial_status : null,
      fulfillmentStatus: typeof o.fulfillment_status === "string" ? o.fulfillment_status : null,
      createdAt: String(o.created_at ?? new Date().toISOString()),
    }));
    return { ok: true, orders };
  } catch (err: unknown) {
    return { ok: false, orders: [], errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

export interface ShopifyCustomer {
  id: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  ordersCount: number;
  totalSpent: string;
  updatedAt: string;
}

export async function pullCustomers(
  ctx: ConnectorContext,
  args: { since?: string; limit?: number; fetchImpl?: typeof fetch } = {},
): Promise<{ ok: boolean; customers: ShopifyCustomer[]; errorMessage?: string }> {
  const shop = String(ctx.config.shop_domain ?? "").trim();
  const token = ctx.secrets.access_token;
  if (!shop || !token) return { ok: false, customers: [], errorMessage: "Mangler shop_domain/access_token." };
  const apiVer = String(ctx.config.api_version ?? "2024-10");
  const params = new URLSearchParams();
  if (args.since) params.set("updated_at_min", args.since);
  params.set("limit", String(Math.max(1, Math.min(args.limit ?? 50, 250))));
  const fetchFn = args.fetchImpl ?? fetch;
  try {
    const res = await fetchFn(
      `https://${shop}/admin/api/${apiVer}/customers.json?${params.toString()}`,
      { headers: { "X-Shopify-Access-Token": token, "Accept": "application/json" } },
    );
    if (!res.ok) return { ok: false, customers: [], errorMessage: `HTTP ${res.status}` };
    const body = await res.json() as { customers?: Array<Record<string, unknown>> };
    const customers: ShopifyCustomer[] = (body.customers ?? []).map((c) => ({
      id: String(c.id),
      email: typeof c.email === "string" ? c.email : null,
      firstName: typeof c.first_name === "string" ? c.first_name : null,
      lastName: typeof c.last_name === "string" ? c.last_name : null,
      phone: typeof c.phone === "string" ? c.phone : null,
      ordersCount: typeof c.orders_count === "number" ? c.orders_count : 0,
      totalSpent: String(c.total_spent ?? "0.00"),
      updatedAt: String(c.updated_at ?? new Date().toISOString()),
    }));
    return { ok: true, customers };
  } catch (err: unknown) {
    return { ok: false, customers: [], errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

export interface ShopifyProduct {
  id: string;
  title: string;
  vendor: string | null;
  productType: string | null;
  status: string | null;
  variantCount: number;
  updatedAt: string;
}

export async function pullProducts(
  ctx: ConnectorContext,
  args: { since?: string; limit?: number; fetchImpl?: typeof fetch } = {},
): Promise<{ ok: boolean; products: ShopifyProduct[]; errorMessage?: string }> {
  const shop = String(ctx.config.shop_domain ?? "").trim();
  const token = ctx.secrets.access_token;
  if (!shop || !token) return { ok: false, products: [], errorMessage: "Mangler shop_domain/access_token." };
  const apiVer = String(ctx.config.api_version ?? "2024-10");
  const params = new URLSearchParams();
  if (args.since) params.set("updated_at_min", args.since);
  params.set("limit", String(Math.max(1, Math.min(args.limit ?? 50, 250))));
  const fetchFn = args.fetchImpl ?? fetch;
  try {
    const res = await fetchFn(
      `https://${shop}/admin/api/${apiVer}/products.json?${params.toString()}`,
      { headers: { "X-Shopify-Access-Token": token, "Accept": "application/json" } },
    );
    if (!res.ok) return { ok: false, products: [], errorMessage: `HTTP ${res.status}` };
    const body = await res.json() as { products?: Array<Record<string, unknown>> };
    const products: ShopifyProduct[] = (body.products ?? []).map((p) => ({
      id: String(p.id),
      title: String(p.title ?? ""),
      vendor: typeof p.vendor === "string" ? p.vendor : null,
      productType: typeof p.product_type === "string" ? p.product_type : null,
      status: typeof p.status === "string" ? p.status : null,
      variantCount: Array.isArray(p.variants) ? p.variants.length : 0,
      updatedAt: String(p.updated_at ?? new Date().toISOString()),
    }));
    return { ok: true, products };
  } catch (err: unknown) {
    return { ok: false, products: [], errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

export async function pushOrderStatus(
  ctx: ConnectorContext,
  args: { orderId: string; status: "fulfilled" | "cancelled"; trackingNumber?: string; fetchImpl?: typeof fetch },
): Promise<{ ok: boolean; errorMessage?: string }> {
  const shop = String(ctx.config.shop_domain ?? "").trim();
  const token = ctx.secrets.access_token;
  if (!shop || !token) return { ok: false, errorMessage: "Mangler shop_domain/access_token." };
  const apiVer = String(ctx.config.api_version ?? "2024-10");
  const fetchFn = args.fetchImpl ?? fetch;
  const path = args.status === "cancelled" ? "cancel.json" : "fulfillments.json";
  const url = `https://${shop}/admin/api/${apiVer}/orders/${encodeURIComponent(args.orderId)}/${path}`;
  const body = args.status === "fulfilled" && args.trackingNumber
    ? { fulfillment: { tracking_number: args.trackingNumber, notify_customer: true } }
    : {};
  try {
    const res = await fetchFn(url, {
      method: "POST",
      headers: { "X-Shopify-Access-Token": token, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) return { ok: false, errorMessage: `HTTP ${res.status}` };
    return { ok: true };
  } catch (err: unknown) {
    return { ok: false, errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

export async function pushProductUpdate(
  ctx: ConnectorContext,
  args: { productId: string; title?: string; bodyHtml?: string; seoTitle?: string; seoDescription?: string; fetchImpl?: typeof fetch },
): Promise<{ ok: boolean; errorMessage?: string }> {
  const shop = String(ctx.config.shop_domain ?? "").trim();
  const token = ctx.secrets.access_token;
  if (!shop || !token) return { ok: false, errorMessage: "Mangler shop_domain/access_token." };
  const apiVer = String(ctx.config.api_version ?? "2024-10");
  const fetchFn = args.fetchImpl ?? fetch;
  
  // Shopify GraphQL API mutation for productUpdate
  const query = `
    mutation productUpdate($input: ProductInput!) {
      productUpdate(input: $input) {
        product { id title }
        userErrors { field message }
      }
    }
  `;
  
  const input: Record<string, unknown> = {
    id: `gid://shopify/Product/${args.productId}`
  };
  if (args.title) input.title = args.title;
  if (args.bodyHtml) input.bodyHtml = args.bodyHtml;
  if (args.seoTitle || args.seoDescription) {
    input.seo = {};
    if (args.seoTitle) (input.seo as any).title = args.seoTitle;
    if (args.seoDescription) (input.seo as any).description = args.seoDescription;
  }

  try {
    const res = await fetchFn(`https://${shop}/admin/api/${apiVer}/graphql.json`, {
      method: "POST",
      headers: { "X-Shopify-Access-Token": token, "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables: { input } }),
    });
    if (!res.ok) return { ok: false, errorMessage: `HTTP ${res.status}` };
    const json = await res.json() as any;
    if (json.data?.productUpdate?.userErrors?.length > 0) {
      return { ok: false, errorMessage: json.data.productUpdate.userErrors[0].message };
    }
    return { ok: true };
  } catch (err: unknown) {
    return { ok: false, errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

// ---------- Action-katalog ----------

export const shopifyActions: ConnectorAction[] = [
  {
    id: "shopify.pull_orders",
    connectorKind: "data",
    connectorProvider: SHOPIFY_PROVIDER_ID,
    displayName: "Hent ordre fra Shopify",
    description: "Trekker ordre fra Shopify-butikken inn i admin-databasen. Kan filtreres på sist oppdatert.",
    category: "Sync",
    kind: "step",
    inputs: [
      { key: "since", label: "Endret etter (ISO-dato)", type: "datetime", required: false },
      { key: "limit", label: "Maks antall", type: "number", required: false, placeholder: "50" },
    ],
    outputs: [
      { key: "orders", type: "json", description: "Array av Shopify-ordre." },
      { key: "count", type: "number", description: "Antall ordre returnert." },
    ],
  },
  {
    id: "shopify.pull_customers",
    connectorKind: "data",
    connectorProvider: SHOPIFY_PROVIDER_ID,
    displayName: "Hent kunder fra Shopify",
    description: "Trekker Shopify-kunder for å berikke vår kunde-database (e-post, navn, antall kjøp, totalsum).",
    category: "Sync",
    kind: "step",
    inputs: [
      { key: "since", label: "Endret etter (ISO-dato)", type: "datetime", required: false },
      { key: "limit", label: "Maks antall", type: "number", required: false, placeholder: "50" },
    ],
    outputs: [
      { key: "customers", type: "json", description: "Array av Shopify-kunder." },
      { key: "count", type: "number" , description: "Antall kunder returnert." },
    ],
  },
  {
    id: "shopify.pull_products",
    connectorKind: "data",
    connectorProvider: SHOPIFY_PROVIDER_ID,
    displayName: "Hent produkter fra Shopify",
    description: "Synker Shopify-produkter (tittel, vendor, type, status, antall varianter) for produkt-katalog-speiling.",
    category: "Sync",
    kind: "step",
    inputs: [
      { key: "since", label: "Endret etter (ISO-dato)", type: "datetime", required: false },
      { key: "limit", label: "Maks antall", type: "number", required: false, placeholder: "50" },
    ],
    outputs: [
      { key: "products", type: "json", description: "Array av Shopify-produkter." },
      { key: "count", type: "number", description: "Antall produkter returnert." },
    ],
  },
  {
    id: "shopify.push_order_status",
    connectorKind: "data",
    connectorProvider: SHOPIFY_PROVIDER_ID,
    displayName: "Push ordre-status til Shopify",
    description: "Marker en Shopify-ordre som fulfilled eller cancelled (med valgfritt sporings-nummer).",
    category: "Sync",
    kind: "step",
    inputs: [
      { key: "orderId", label: "Shopify ordre-ID", type: "text", required: true },
      { key: "status", label: "Status", type: "select", required: true, options: [
        { value: "fulfilled", label: "Fulfilled" },
        { value: "cancelled", label: "Cancelled" },
      ] },
      { key: "trackingNumber", label: "Sporings-nummer", type: "text", required: false },
    ],
  },
  {
    id: "shopify.push_product_update",
    connectorKind: "data",
    connectorProvider: SHOPIFY_PROVIDER_ID,
    displayName: "AI: Oppdater Shopify Produkt",
    description: "La MatrixCore AI skrive produkttekst og SEO-data tilbake til Shopify via GraphQL.",
    category: "AI Gateway",
    kind: "step",
    inputs: [
      { key: "productId", label: "Shopify Produkt ID", type: "text", required: true },
      { key: "title", label: "Tittel", type: "text", required: false },
      { key: "bodyHtml", label: "Beskrivelse (HTML)", type: "text", required: false },
      { key: "seoTitle", label: "SEO Tittel", type: "text", required: false },
      { key: "seoDescription", label: "SEO Beskrivelse", type: "text", required: false },
    ],
  },
];

/** Action.id → runtime-handler. Importeres av providers/index.ts og
 *  bindes via registerActionHandler ved boot. */
export const shopifyHandlers: Record<string, ActionHandler> = {
  "shopify.pull_orders": async (ctx, inputs) => {
    const r = await pullOrders(ctx, {
      since: inputs.since as string | undefined,
      limit: inputs.limit as number | undefined,
    });
    return r.ok
      ? { ok: true, output: { orders: r.orders, count: r.orders.length } }
      : { ok: false, errorMessage: r.errorMessage };
  },
  "shopify.pull_customers": async (ctx, inputs) => {
    const r = await pullCustomers(ctx, {
      since: inputs.since as string | undefined,
      limit: inputs.limit as number | undefined,
    });
    return r.ok
      ? { ok: true, output: { customers: r.customers, count: r.customers.length } }
      : { ok: false, errorMessage: r.errorMessage };
  },
  "shopify.pull_products": async (ctx, inputs) => {
    const r = await pullProducts(ctx, {
      since: inputs.since as string | undefined,
      limit: inputs.limit as number | undefined,
    });
    return r.ok
      ? { ok: true, output: { products: r.products, count: r.products.length } }
      : { ok: false, errorMessage: r.errorMessage };
  },
  "shopify.push_order_status": async (ctx, inputs) => {
    const r = await pushOrderStatus(ctx, {
      orderId: String(inputs.orderId),
      status: inputs.status as "fulfilled" | "cancelled",
      trackingNumber: inputs.trackingNumber as string | undefined,
    });
    return r.ok ? { ok: true, output: {} } : { ok: false, errorMessage: r.errorMessage };
  },
  "shopify.push_product_update": async (ctx, inputs) => {
    const r = await pushProductUpdate(ctx, {
      productId: String(inputs.productId),
      title: inputs.title as string | undefined,
      bodyHtml: inputs.bodyHtml as string | undefined,
      seoTitle: inputs.seoTitle as string | undefined,
      seoDescription: inputs.seoDescription as string | undefined,
    });
    return r.ok ? { ok: true, output: {} } : { ok: false, errorMessage: r.errorMessage };
  },
};

export function _shopifyError(msg: string): ConnectorError {
  return new ConnectorError(msg, "shopify_error");
}
