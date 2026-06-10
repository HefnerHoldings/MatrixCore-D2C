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

export const WOOCOMMERCE_PROVIDER_ID = "woocommerce";

export const woocommerceConnector: BaseConnector = {
  kind: "data",
  provider: WOOCOMMERCE_PROVIDER_ID,
  displayName: "WooCommerce",
  description: "Dyp integrasjon med WooCommerce. Synkroniserer ordrer og lar MatrixCore AI skrive produkttekster og SEO-data direkte til kundens butikk.",
  category: "Commerce",
  supportsWebhooks: true,
  supportsTest: true,
  requiredConfigFields: [
    {
      key: "shop_url",
      label: "WordPress URL",
      type: "text",
      required: true,
      placeholder: "https://min-butikk.no",
      helpText: "Full URL til WordPress-siden.",
    },
    {
      key: "consumer_key",
      label: "WooCommerce Consumer Key",
      type: "secret",
      required: true,
      isSecret: true,
      helpText: "ck_...",
    },
    {
      key: "consumer_secret",
      label: "WooCommerce Consumer Secret",
      type: "secret",
      required: true,
      isSecret: true,
      helpText: "cs_...",
    },
    {
      key: "webhook_secret",
      label: "Webhook shared secret",
      type: "secret",
      required: true,
      isSecret: true,
      helpText: "Hemmelighet for å validere innkommende webhooks fra pluginen.",
    },
  ],
  async testConnection(ctx: ConnectorContext): Promise<ConnectorTestResult> {
    const shop = String(ctx.config.shop_url ?? "").trim().replace(/\/$/, "");
    const key = ctx.secrets.consumer_key;
    const secret = ctx.secrets.consumer_secret;
    if (!shop || !key || !secret) return { ok: false, message: "Mangler shop_url, consumer_key eller consumer_secret." };
    
    try {
      const auth = Buffer.from(`${key}:${secret}`).toString("base64");
      const res = await fetch(`${shop}/wp-json/wc/v3/system_status`, {
        headers: { "Authorization": `Basic ${auth}`, "Accept": "application/json" },
      });
      if (!res.ok) return { ok: false, message: `WooCommerce svarte ${res.status}` };
      const body = await res.json() as any;
      return {
        ok: true,
        message: `Tilkoblet WooCommerce (Miljø: ${body.environment?.site_url})`,
        details: { url: body.environment?.site_url, version: body.environment?.version },
      };
    } catch (err: unknown) {
      return { ok: false, message: `Nettverksfeil: ${err instanceof Error ? err.message : String(err)}` };
    }
  },
  verifyWebhookSignature(ctx: VerifyContext): boolean {
    const sig = String(ctx.headers["x-wc-webhook-signature"] ?? "");
    const secret = ctx.secrets.webhook_secret;
    if (!sig || !secret) return false;
    const expected = createHmac("sha256", secret).update(ctx.rawBody).digest("base64");
    return constantTimeEqualBase64(sig, expected);
  },
  parseWebhookEvent(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): ParsedWebhookEvent {
    const topic = String(headers["x-wc-webhook-topic"] ?? "unknown");
    const eventId = String(headers["x-wc-webhook-id"] ?? "");
    let data: unknown;
    try { data = JSON.parse(rawBody.toString("utf8")); } catch { data = null; }
    return {
      eventId: eventId || `woo:${topic}:${rawBody.byteLength}`,
      eventType: `woocommerce.${topic}`,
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

export async function pushProductUpdate(
  ctx: ConnectorContext,
  args: { productId: number; name?: string; description?: string; short_description?: string; fetchImpl?: typeof fetch },
): Promise<{ ok: boolean; errorMessage?: string }> {
  const shop = String(ctx.config.shop_url ?? "").trim().replace(/\/$/, "");
  const key = ctx.secrets.consumer_key;
  const secret = ctx.secrets.consumer_secret;
  if (!shop || !key || !secret) return { ok: false, errorMessage: "Mangler shop_url, consumer_key eller consumer_secret." };
  const fetchFn = args.fetchImpl ?? fetch;
  const url = `${shop}/wp-json/wc/v3/products/${args.productId}`;
  
  const body: Record<string, unknown> = {};
  if (args.name) body.name = args.name;
  if (args.description) body.description = args.description;
  if (args.short_description) body.short_description = args.short_description;

  try {
    const auth = Buffer.from(`${key}:${secret}`).toString("base64");
    const res = await fetchFn(url, {
      method: "PUT",
      headers: { "Authorization": `Basic ${auth}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const errorBody = await res.text();
      return { ok: false, errorMessage: `HTTP ${res.status}: ${errorBody}` };
    }
    return { ok: true };
  } catch (err: unknown) {
    return { ok: false, errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

export async function pushSeoUpdate(
  ctx: ConnectorContext,
  args: { productId: number; seoTitle?: string; seoMetaDescription?: string; fetchImpl?: typeof fetch },
): Promise<{ ok: boolean; errorMessage?: string }> {
  const shop = String(ctx.config.shop_url ?? "").trim().replace(/\/$/, "");
  const key = ctx.secrets.consumer_key;
  const secret = ctx.secrets.consumer_secret;
  if (!shop || !key || !secret) return { ok: false, errorMessage: "Mangler shop_url/keys." };
  const fetchFn = args.fetchImpl ?? fetch;
  const url = `${shop}/wp-json/matrixcore/v1/seo/product/${args.productId}`;
  
  const body = {
    seo_title: args.seoTitle,
    seo_meta_description: args.seoMetaDescription
  };

  try {
    const auth = Buffer.from(`${key}:${secret}`).toString("base64");
    const res = await fetchFn(url, {
      method: "POST",
      headers: { "Authorization": `Basic ${auth}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) return { ok: false, errorMessage: `HTTP ${res.status}` };
    return { ok: true };
  } catch (err: unknown) {
    return { ok: false, errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

export const woocommerceActions: ConnectorAction[] = [
  {
    id: "woocommerce.push_product_update",
    connectorKind: "data",
    connectorProvider: WOOCOMMERCE_PROVIDER_ID,
    displayName: "AI: Oppdater WooCommerce Produkt",
    description: "La MatrixCore AI oppdatere produktnavn og beskrivelse direkte i WooCommerce.",
    category: "AI Gateway",
    kind: "step",
    inputs: [
      { key: "productId", label: "WooCommerce Produkt ID", type: "number", required: true },
      { key: "name", label: "Produktnavn (Tittel)", type: "text", required: false },
      { key: "description", label: "Beskrivelse (HTML/Tekst)", type: "text", required: false },
      { key: "short_description", label: "Kort beskrivelse", type: "text", required: false },
    ],
  },
  {
    id: "woocommerce.push_seo_update",
    connectorKind: "data",
    connectorProvider: WOOCOMMERCE_PROVIDER_ID,
    displayName: "AI: Oppdater WooCommerce SEO",
    description: "Krever MatrixCore WooCommerce Plugin. Oppdaterer Yoast/RankMath metadata for et produkt.",
    category: "AI Gateway",
    kind: "step",
    inputs: [
      { key: "productId", label: "WooCommerce Produkt ID", type: "number", required: true },
      { key: "seoTitle", label: "SEO Tittel", type: "text", required: false },
      { key: "seoMetaDescription", label: "SEO Meta Description", type: "text", required: false },
    ],
  },
];

export const woocommerceHandlers: Record<string, ActionHandler> = {
  "woocommerce.push_product_update": async (ctx, inputs) => {
    const r = await pushProductUpdate(ctx, {
      productId: Number(inputs.productId),
      name: inputs.name as string | undefined,
      description: inputs.description as string | undefined,
      short_description: inputs.short_description as string | undefined,
    });
    return r.ok ? { ok: true, output: {} } : { ok: false, errorMessage: r.errorMessage };
  },
  "woocommerce.push_seo_update": async (ctx, inputs) => {
    const r = await pushSeoUpdate(ctx, {
      productId: Number(inputs.productId),
      seoTitle: inputs.seoTitle as string | undefined,
      seoMetaDescription: inputs.seoMetaDescription as string | undefined,
    });
    return r.ok ? { ok: true, output: {} } : { ok: false, errorMessage: r.errorMessage };
  },
};
