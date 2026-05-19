// Task #2518 — Felles e-post-anbefalingsblokk.
//
// Bygger en HTML-seksjon med 3–4 anbefalte produkter (personlig hvis
// customerId er kjent, trending ellers), logger en `impression`-rad
// pr produkt i `recommendation_events`, og bygger sporings-URLer
// som går via `/api/email/rec-click` slik at klikk kan tilskrives
// e-posten og lift kan måles.
//
// Admin kan slå blokken av/på pr e-post-mal via
// `email_templates.design_json.recommendationsEnabled` (default true).

import { eq, inArray } from "drizzle-orm";
import { db } from "../../db";
import { emailTemplates, products } from "@shared/schema";
import {
  getPersonalizedRecommendations,
  getTrendingProducts,
  logRecommendationEvent,
  type RecHit,
} from "../recommendations/personalized";
import {
  formatOrderEmailPrice as sharedFormatOrderEmailPrice,
} from "../order-currency-format";
import type { RatesTable } from "@shared/lib/money";
import { logger } from "../../logger";

const TAG = "EmailRecsBlock";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface EmailRecsOptions {
  /** Mal-kind (f.eks. `order_confirmation`, `subscription_winback`,
   * `winback_step1` …). Brukes både til admin-toggle-oppslaget og som
   * `utm_campaign`/event-metadata. */
  kind: string;
  customerId?: string | null;
  frontId?: string | null;
  baseUrl: string;
  limit?: number;
  /** Produkt-ID-er som ikke skal anbefales (f.eks. produkter kunden
   * akkurat har kjøpt). */
  excludeProductIds?: string[];
  /** Valuta-felter for pris-formattering — matcher
   * `sendOrderConfirmationEmail`. */
  displayCurrency?: string | null;
  displayLocale?: string | null;
  rates?: RatesTable;
}

export interface EmailRecsResult {
  /** Ferdig-rendret HTML, eller tom streng hvis vi ikke fant noen
   * anbefalinger eller blokken er deaktivert av admin. */
  html: string;
  /** Strukturert liste — kallere som vil rendre seg selv (f.eks. den
   * eksisterende tekst-lista i `order_confirmation`) kan bruke denne. */
  items: EmailRecsItem[];
  /** Hvorvidt blokken er aktivert for denne malen. */
  enabled: boolean;
  /** Antall anbefalinger som faktisk ble inkludert. */
  count: number;
}

export interface EmailRecsItem {
  productId: string;
  name: string;
  /** Pris i hele kroner (NOK). */
  priceKr: number;
  url: string;
  source: RecHit["source"];
  position: number;
}

const DEFAULT_LIMIT = 4;

/** Er anbefalings-blokken slått av for en mal-kind via admin?
 *  Default = aktivert (true). */
export async function isRecommendationsBlockEnabled(kind: string): Promise<boolean> {
  try {
    const [row] = await db
      .select({ designJson: emailTemplates.designJson })
      .from(emailTemplates)
      .where(eq(emailTemplates.type, kind))
      .limit(1);
    if (!row) return true;
    const design = row.designJson as { recommendationsEnabled?: boolean } | null;
    if (!design || typeof design.recommendationsEnabled !== "boolean") return true;
    return design.recommendationsEnabled;
  } catch (err) {
    logger.warn(TAG, "isRecommendationsBlockEnabled feilet", { err: String(err), kind });
    return true;
  }
}

function buildClickUrl(opts: {
  baseUrl: string;
  kind: string;
  productId: string;
  to: string;
  customerId?: string | null;
  frontId?: string | null;
  source: RecHit["source"];
  position: number;
}): string {
  const params = new URLSearchParams();
  params.set("k", opts.kind);
  params.set("p", opts.productId);
  params.set("to", opts.to);
  params.set("src", opts.source);
  params.set("pos", String(opts.position));
  if (opts.customerId) params.set("c", opts.customerId);
  if (opts.frontId) params.set("f", opts.frontId);
  return `${opts.baseUrl}/api/email/rec-click?${params.toString()}`;
}

function addUtm(url: string, kind: string, productId: string): string {
  try {
    const u = new URL(url);
    u.searchParams.set("utm_source", "email");
    u.searchParams.set("utm_medium", "email");
    u.searchParams.set("utm_campaign", kind);
    u.searchParams.set("utm_content", `rec_${productId}`);
    return u.toString();
  } catch {
    const sep = url.includes("?") ? "&" : "?";
    return `${url}${sep}utm_source=email&utm_medium=email&utm_campaign=${encodeURIComponent(kind)}&utm_content=${encodeURIComponent("rec_" + productId)}`;
  }
}

function sourceToBlockType(source: RecHit["source"]): "bought_together" | "similar" | "personalized" | "trending" | "bestseller" {
  if (source === "personalized") return "personalized";
  if (source === "similar") return "similar";
  if (source === "bought_together") return "bought_together";
  if (source === "trending") return "trending";
  return "bestseller";
}

/** Velg anbefalinger (personlig hvis customerId, ellers trending) og
 *  slå opp produkt-feltene fra `products`-tabellen. */
async function selectRecommendations(opts: EmailRecsOptions, limit: number): Promise<{
  hits: RecHit[];
  rows: Array<{ id: string; name: string; slug: string | null; basePriceOre: number | null }>;
}> {
  let hits: RecHit[] = [];
  if (opts.customerId) {
    try {
      hits = await getPersonalizedRecommendations({
        customerId: opts.customerId,
        frontId: opts.frontId ?? null,
        limit,
        excludeProductIds: opts.excludeProductIds,
      });
    } catch (err) {
      logger.warn(TAG, "getPersonalizedRecommendations feilet", { err: String(err) });
    }
  }
  if (hits.length === 0) {
    try {
      hits = await getTrendingProducts({ frontId: opts.frontId ?? null, days: 7, limit });
    } catch (err) {
      logger.warn(TAG, "getTrendingProducts feilet", { err: String(err) });
    }
  }
  if (hits.length === 0) return { hits: [], rows: [] };

  const exclude = new Set(opts.excludeProductIds ?? []);
  hits = hits.filter((h) => !exclude.has(h.productId)).slice(0, limit);
  if (hits.length === 0) return { hits: [], rows: [] };

  const ids = hits.map((h) => h.productId);
  let rows: Array<{ id: string; name: string; slug: string | null; basePriceOre: number | null }> = [];
  try {
    rows = await db
      .select({
        id: products.id,
        name: products.name,
        slug: products.slug,
        basePriceOre: products.basePriceOre,
      })
      .from(products)
      .where(inArray(products.id, ids));
  } catch (err) {
    logger.warn(TAG, "products lookup feilet", { err: String(err) });
    return { hits: [], rows: [] };
  }
  return { hits, rows };
}

/** Bygg HTML-blokk + logg impression-events. */
export async function buildEmailRecommendationsBlock(opts: EmailRecsOptions): Promise<EmailRecsResult> {
  const limit = Math.max(1, Math.min(10, opts.limit ?? DEFAULT_LIMIT));
  const enabled = await isRecommendationsBlockEnabled(opts.kind);
  if (!enabled) {
    return { html: "", items: [], enabled: false, count: 0 };
  }

  const { hits, rows } = await selectRecommendations(opts, limit);
  if (hits.length === 0 || rows.length === 0) {
    return { html: "", items: [], enabled: true, count: 0 };
  }

  const byId = new Map(rows.map((p) => [p.id, p]));
  const items: EmailRecsItem[] = [];
  hits.forEach((hit, idx) => {
    const p = byId.get(hit.productId);
    if (!p) return;
    const productUrl = p.slug ? `${opts.baseUrl}/produkter/${p.slug}` : opts.baseUrl;
    const utmUrl = addUtm(productUrl, opts.kind, p.id);
    const trackedUrl = buildClickUrl({
      baseUrl: opts.baseUrl,
      kind: opts.kind,
      productId: p.id,
      to: utmUrl,
      customerId: opts.customerId ?? null,
      frontId: opts.frontId ?? null,
      source: hit.source,
      position: idx + 1,
    });
    items.push({
      productId: p.id,
      name: p.name,
      priceKr: p.basePriceOre !== null ? Math.round(p.basePriceOre / 100) : 0,
      url: trackedUrl,
      source: hit.source,
      position: idx + 1,
    });
  });

  if (items.length === 0) {
    return { html: "", items: [], enabled: true, count: 0 };
  }

  // Logg impression for hver vist anbefaling. Best-effort — vi fortsetter
  // selv om DB-skriving feiler så e-posten alltid kan sendes.
  void Promise.all(
    items.map((item) =>
      logRecommendationEvent({
        frontId: opts.frontId ?? null,
        blockType: sourceToBlockType(item.source),
        sourceProductId: null,
        productId: item.productId,
        customerId: opts.customerId ?? null,
        visitorHash: null,
        eventName: "impression",
        position: item.position,
        variantKey: `email:${opts.kind}`,
      }),
    ),
  ).catch(() => {});

  // Pris-formatering matcher resten av kvitterings-mailene.
  const baseCurrency = "NOK";
  const baseLocale = "nb-NO";
  const displayCurrency = opts.displayCurrency ?? null;
  const displayLocale = opts.displayLocale ?? null;
  const rates = opts.rates ?? {};

  const lines = items.map((it) => {
    const priceLabel = sharedFormatOrderEmailPrice({
      amountKr: it.priceKr,
      baseCurrency,
      baseLocale,
      displayCurrency,
      displayLocale,
      rates,
    });
    const label = `${escapeHtml(it.name)} — ${escapeHtml(priceLabel)}`;
    return `<p style="margin:6px 0;color:#1C1C1C;font-size:13px"><a href="${escapeHtml(it.url)}" style="color:#C9A432;text-decoration:none">• ${label}</a></p>`;
  });

  const html = lines.join("");
  return { html, items, enabled: true, count: items.length };
}
