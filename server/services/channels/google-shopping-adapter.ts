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
import { markAssignmentRejected, updateAssignmentListing } from "./marketplace-base";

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

  // Task #2455 — Hent også avviste assignments slik at vi kan re-validere
  // og clear-rejection når feilen er rettet, ikke bare hoppe over dem.
  const assignments = await db.select({
    id: productChannelAssignments.id,
    productId: productChannelAssignments.productId,
    channelSku: productChannelAssignments.channelSku,
    priceOverrideOre: productChannelAssignments.priceOverrideOre,
    categoryMapping: productChannelAssignments.categoryMapping,
    channelStatus: productChannelAssignments.channelStatus,
  })
    .from(productChannelAssignments)
    .where(and(
      eq(productChannelAssignments.channelId, channel.id),
      sql`${productChannelAssignments.channelStatus} in ('active','rejected')`,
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

      // Task #2455 — Validér mot Google Merchant sine vanligste avvisnings-
      // grunner FØR vi tar produktet inn i feed-en. Merchant Center poller
      // feed-en og ville ellers avvist disse på sin side; ved å fange det
      // her får admin et tydelig varsel med konkret årsak istedenfor en
      // taus drop fra feeden.
      const issues: string[] = [];
      if (!slug) issues.push("Manglende slug (kan ikke bygge produkt-lenke)");
      if (!name) issues.push("Manglende tittel (g:title)");
      if (!desc.trim()) issues.push("Manglende beskrivelse (g:description)");
      if (!priceOre || priceOre <= 0) issues.push("Manglende eller null pris (g:price)");
      if (issues.length > 0) {
        await markAssignmentRejected(a.id, `Google Merchant feed-validering: ${issues.join("; ")}`);
        continue;
      }

      // Validering OK — hvis raden var avvist tidligere, fjern markeringen.
      if (a.channelStatus === "rejected") {
        await updateAssignmentListing(a.id, { channelListingId: a.channelSku ?? slug, clearRejection: true });
      }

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
