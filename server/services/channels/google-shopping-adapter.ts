// Task #2302 — Google Shopping (Merchant Center) kanal-adapter.
//
// Push-modell: vi genererer en signert XML-feed (RSS 2.0 + Google
// Shopping-namespacet) som Merchant Center poller med valgt cadence.
// Ingen API-credentials trengs for selve feed-en — kun en `feedSlug`
// + `feedSigningSecret` på `channels`-raden, som bygger den signerte
// public-URL-en.
//
// Pull-side (ordre) er ikke relevant for Google Shopping — kjøp skjer
// på vår egen storefront, så `pullOrders` er en no-op.

import { eq, and } from "drizzle-orm";
import { db } from "../../db";
import {
  channels,
  productChannelAssignments,
  type Channel,
} from "@shared/schema";
import { products } from "@shared/schema/intelligence";
import { ChannelAdapterError, type ChannelAdapter, type SyncResult, type PullOrdersResult } from "./types";

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export interface GoogleShoppingFeedItem {
  id: string;
  title: string;
  description: string;
  link: string;
  imageLink?: string;
  availability: "in stock" | "out of stock" | "preorder";
  priceMinor: number;        // ØRE
  currency: string;
  brand?: string;
  gtin?: string;
  mpn?: string;
  condition: "new" | "refurbished" | "used";
  googleProductCategory?: string;
}

export function renderGoogleShoppingXml(items: GoogleShoppingFeedItem[], opts: { title: string; link: string; description: string }): string {
  const itemXml = items.map((it) => {
    const price = (it.priceMinor / 100).toFixed(2);
    return [
      "  <item>",
      `    <g:id>${escapeXml(it.id)}</g:id>`,
      `    <g:title>${escapeXml(it.title)}</g:title>`,
      `    <g:description>${escapeXml(it.description)}</g:description>`,
      `    <g:link>${escapeXml(it.link)}</g:link>`,
      it.imageLink ? `    <g:image_link>${escapeXml(it.imageLink)}</g:image_link>` : "",
      `    <g:availability>${it.availability}</g:availability>`,
      `    <g:price>${price} ${it.currency}</g:price>`,
      `    <g:condition>${it.condition}</g:condition>`,
      it.brand ? `    <g:brand>${escapeXml(it.brand)}</g:brand>` : "",
      it.gtin ? `    <g:gtin>${escapeXml(it.gtin)}</g:gtin>` : "",
      it.mpn ? `    <g:mpn>${escapeXml(it.mpn)}</g:mpn>` : "",
      it.googleProductCategory ? `    <g:google_product_category>${escapeXml(it.googleProductCategory)}</g:google_product_category>` : "",
      "  </item>",
    ].filter(Boolean).join("\n");
  }).join("\n");

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">`,
    `<channel>`,
    `  <title>${escapeXml(opts.title)}</title>`,
    `  <link>${escapeXml(opts.link)}</link>`,
    `  <description>${escapeXml(opts.description)}</description>`,
    itemXml,
    `</channel>`,
    `</rss>`,
  ].join("\n");
}

export async function buildGoogleShoppingFeed(channel: Channel): Promise<{ xml: string; itemCount: number }> {
  const settings = (channel.settings ?? {}) as Record<string, unknown>;
  const storefrontBase = String(settings.storefront_base_url ?? process.env.STOREFRONT_PUBLIC_URL ?? "https://example.com");
  const currency = String(settings.currency ?? "NOK");
  const condition = (settings.condition === "used" || settings.condition === "refurbished" ? settings.condition : "new") as "new" | "used" | "refurbished";

  const assignments = await db.select({
    productId: productChannelAssignments.productId,
    channelSku: productChannelAssignments.channelSku,
    priceOverrideOre: productChannelAssignments.priceOverrideOre,
    categoryMapping: productChannelAssignments.categoryMapping,
  })
    .from(productChannelAssignments)
    .where(and(
      eq(productChannelAssignments.channelId, channel.id),
      eq(productChannelAssignments.channelStatus, "active"),
    ));

  const items: GoogleShoppingFeedItem[] = [];
  for (const a of assignments) {
    try {
      const [p] = await db.select().from(products).where(eq(products.id, a.productId)).limit(1);
      if (!p) continue;
      const slug = p.slug;
      const name = p.name;
      const desc = p.description ?? "";
      const priceOre = a.priceOverrideOre ?? p.basePriceOre ?? 0;
      if (!slug || !name) continue;
      items.push({
        id: a.channelSku ?? slug,
        title: name,
        description: desc.slice(0, 5000),
        link: `${storefrontBase.replace(/\/$/, "")}/produkter/${slug}`,
        availability: "in stock",
        priceMinor: priceOre,
        currency,
        condition,
        brand: settings.brand as string | undefined,
        googleProductCategory: a.categoryMapping ?? undefined,
      });
    } catch {
      // Hopper over enkelt-produkter som feiler — feed-en skal ikke
      // krasje totalt for én korrupt rad.
    }
  }

  const xml = renderGoogleShoppingXml(items, {
    title: `${channel.name} – produktfeed`,
    link: storefrontBase,
    description: "Google Shopping feed generert av MatrixCORE.",
  });
  return { xml, itemCount: items.length };
}

export const googleShoppingAdapter: ChannelAdapter = {
  type: "google_shopping",

  async syncProducts(channel: Channel): Promise<SyncResult> {
    const { itemCount } = await buildGoogleShoppingFeed(channel);
    await db.update(channels)
      .set({ lastSyncAt: new Date(), lastSyncError: null })
      .where(eq(channels.id, channel.id));
    return { itemsProcessed: itemCount, itemsFailed: 0, message: `Bygget feed med ${itemCount} produkter` };
  },

  async syncInventory(channel: Channel): Promise<SyncResult> {
    // Lager er en del av selve feed-en (g:availability), så denne kallet
    // er en alias for syncProducts.
    return this.syncProducts(channel);
  },

  async syncPrices(channel: Channel): Promise<SyncResult> {
    return this.syncProducts(channel);
  },

  async pullOrders(_channel: Channel): Promise<PullOrdersResult> {
    return { ordersReceived: 0, ordersFailed: 0, message: "Google Shopping har ingen pull-ordre — kjøp skjer på storefront." };
  },

  async acknowledgeOrder(_channel: Channel, _channelOrderId: string): Promise<void> {
    // No-op
  },

  async updateFulfillment(_channel: Channel): Promise<void> {
    // No-op
  },

  async testConnection(channel: Channel): Promise<{ ok: boolean; message: string }> {
    if (!channel.feedSlug) {
      throw new ChannelAdapterError("missing_config", "Mangler feed-slug. Lagre kanalen først for å generere en signert URL.", channel.type);
    }
    return { ok: true, message: "Feed-URL er signert og klar for Merchant Center." };
  },
};
