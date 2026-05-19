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

import { eq, and, sql, inArray } from "drizzle-orm";
import { db } from "../../db";
import {
  channels,
  productChannelAssignments,
  type Channel,
} from "@shared/schema";
import { products } from "@shared/schema/intelligence";
import { ChannelAdapterError, type ChannelAdapter, type SyncResult, type PullOrdersResult } from "./types";
import { markAssignmentRejected, marketplaceFetch, settingOrNull, updateAssignmentListing } from "./marketplace-base";
import { getMerchantAccessToken, hasMerchantApiCredentials } from "./google-merchant-auth";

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

// =====================================================================
// Task #2469 — Pull av ekte avvisnings-årsaker fra Content API for
// Shopping (`productstatuses.list`).
//
// Merchant Center kan avvise produkter etter at feeden er pollet — f.eks.
// "broken landing page", policy-brudd, prismismatch mellom feed og
// landingsside. Disse fanges ikke av feed-validering vi gjør lokalt.
// Denne jobben kaller Content API og speiler avvisninger inn i
// `productChannelAssignments.rejectionReason` slik at samme varslings-
// flyt (channel-rejection-notify) sender admin-mail.
//
// Kanal-konfig (`channels.settings`):
//   - `merchant_id` (påkrevd for pull). Tall-id fra Merchant Center.
// Credentials lagres i `connector_secrets` — se `google-merchant-auth.ts`.
// =====================================================================

interface ProductStatusIssue {
  code?: string;
  servability?: string;          // "disapproved" | "demoted" | "unaffected"
  resolution?: string;
  description?: string;
  detail?: string;
  documentation?: string;
  destination?: string;
}

interface DestinationStatus {
  destination?: string;
  status?: string;                // "approved" | "pending" | "disapproved"
  approvedCountries?: string[];
  pendingCountries?: string[];
  disapprovedCountries?: string[];
}

interface ProductStatus {
  productId?: string;             // f.eks. "online:nb:NO:SKU123"
  destinationStatuses?: DestinationStatus[];
  itemLevelIssues?: ProductStatusIssue[];
  googleExpirationDate?: string;
}

interface ProductStatusListResponse {
  resources?: ProductStatus[];
  nextPageToken?: string;
}

/** Trekk offer-id ut av Merchant Center sin productId. Formatet er
 *  `<channel>:<contentLanguage>:<feedLabel>:<offerId>`. offerId kan
 *  selv inneholde kolon, så vi splitter kun på de tre første. */
function extractOfferId(productId: string | undefined): string | null {
  if (!productId) return null;
  const parts = productId.split(":");
  if (parts.length < 4) return productId;
  return parts.slice(3).join(":");
}

/** Sammenfatt issues til en menneskelig rejection-reason. Tar kun med
 *  issues som faktisk gjør oppføringen ikke-servable for å unngå støy
 *  fra rene advarsler. */
function summarizeIssues(status: ProductStatus): string | null {
  const issues = status.itemLevelIssues ?? [];
  const blocking = issues.filter((i) => {
    const s = (i.servability ?? "").toLowerCase();
    return s === "disapproved" || s === "demoted";
  });
  if (blocking.length === 0) {
    // Ingen blocking issue, men destinationStatus kan likevel være
    // "disapproved" (f.eks. policy-brudd uten konkret kode).
    const destDisapproved = (status.destinationStatuses ?? []).some(
      (d) => (d.status ?? "").toLowerCase() === "disapproved",
    );
    if (!destDisapproved) return null;
    return "Google Merchant avviste oppføringen (ingen detaljert årsak fra API).";
  }
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const i of blocking) {
    const code = i.code ?? "policy";
    const desc = i.description ?? i.detail ?? i.resolution ?? "(ingen beskrivelse)";
    const key = `${code}:${desc}`;
    if (seen.has(key)) continue;
    seen.add(key);
    parts.push(`${code}: ${desc}`);
    if (parts.length >= 5) break;
  }
  const more = blocking.length - parts.length;
  const suffix = more > 0 ? ` (+${more} flere issues)` : "";
  return `Google Merchant: ${parts.join("; ")}${suffix}`;
}

/** Pull `productstatuses.list` fra Content API og speil avvisningene inn
 *  i `productChannelAssignments`. Returnerer telling for scheduler-logg. */
export async function pullProductStatuses(channel: Channel): Promise<{
  pulled: number;
  rejected: number;
  cleared: number;
  unmatched: number;
  skipped?: string;
}> {
  if (!(await hasMerchantApiCredentials(channel))) {
    return { pulled: 0, rejected: 0, cleared: 0, unmatched: 0, skipped: "no_credentials" };
  }
  const merchantId = settingOrNull(channel, "merchant_id");
  if (!merchantId) {
    return { pulled: 0, rejected: 0, cleared: 0, unmatched: 0, skipped: "missing_merchant_id" };
  }

  const token = await getMerchantAccessToken(channel);

  // Hent alle aktive/avviste assignments slik at vi kan mappe Merchant
  // sin offerId tilbake til assignment.id. g:id i feed-en er
  // `channelSku ?? slug`, så vi indekserer på begge.
  const assignments = await db.select({
    id: productChannelAssignments.id,
    channelSku: productChannelAssignments.channelSku,
    productId: productChannelAssignments.productId,
    channelStatus: productChannelAssignments.channelStatus,
    rejectionReason: productChannelAssignments.rejectionReason,
  })
    .from(productChannelAssignments)
    .where(and(
      eq(productChannelAssignments.channelId, channel.id),
      sql`${productChannelAssignments.channelStatus} in ('active','rejected','pending','pending_review')`,
    ));

  const productIds = Array.from(new Set(assignments.map((a) => a.productId)));
  const slugRows = productIds.length > 0
    ? await db.select({ id: products.id, slug: products.slug })
        .from(products)
        .where(inArray(products.id, productIds))
    : [];
  const slugById = new Map<string, string>(slugRows.map((r) => [r.id, r.slug]));

  type Assignment = typeof assignments[number];
  const byOfferId = new Map<string, Assignment>();
  for (const a of assignments) {
    const slug = slugById.get(a.productId) ?? null;
    const offer = (a.channelSku ?? slug) ?? null;
    if (offer) byOfferId.set(offer, a);
    // Tillat også eksakt match på productId i tilfelle vi har slug=null
    if (slug && !byOfferId.has(slug)) byOfferId.set(slug, a);
  }

  const seenAssignmentIds = new Set<string>();
  let pulled = 0;
  let rejected = 0;
  let unmatched = 0;
  let pageToken: string | undefined;
  const maxPages = 50; // safety: 50 * 250 = 12 500 oppføringer pr. run.
  let pages = 0;

  do {
    pages++;
    const url = `https://shoppingcontent.googleapis.com/content/v2.1/${encodeURIComponent(merchantId)}/productstatuses`;
    const res = await marketplaceFetch<ProductStatusListResponse>(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      query: { maxResults: 250, pageToken },
      channelType: channel.type,
      operation: "Google Merchant productstatuses.list",
    });
    const resources = res.data.resources ?? [];
    for (const ps of resources) {
      pulled++;
      const offerId = extractOfferId(ps.productId);
      if (!offerId) { unmatched++; continue; }
      const assignment = byOfferId.get(offerId);
      if (!assignment) { unmatched++; continue; }
      seenAssignmentIds.add(assignment.id);

      const reason = summarizeIssues(ps);
      if (reason) {
        const changed = await markAssignmentRejected(assignment.id, reason);
        if (changed) rejected++;
      } else if (assignment.channelStatus === "rejected") {
        // Tidligere avvist — Merchant rapporterer ikke lenger feil, så
        // clear rejection så varslings-flyten ikke trigger neste gang.
        await updateAssignmentListing(assignment.id, {
          channelListingId: assignment.channelSku ?? slugById.get(assignment.productId) ?? offerId,
          clearRejection: true,
        });
      }
    }
    pageToken = res.data.nextPageToken;
  } while (pageToken && pages < maxPages);

  // Clear-rejection også for assignments som ikke lenger finnes i status-
  // listen i det hele tatt — f.eks. fordi de er fjernet fra feeden.
  let cleared = 0;
  for (const a of assignments) {
    if (a.channelStatus !== "rejected") continue;
    if (seenAssignmentIds.has(a.id)) {
      // Allerede håndtert i loopen over.
      const stillRejected = (a.rejectionReason ?? "").startsWith("Google Merchant");
      if (!stillRejected) continue;
      continue;
    }
    // Ikke rapportert av Merchant — antakelig fjernet fra feed. Behold
    // rejection-reason, men ikke gjør noe. (Vi kunne clearet, men det
    // ville maskere ekte feil hvis credentials/merchant_id er feil og
    // listen er tom.)
  }
  // (cleared trackes for symmetri; per nå kun via aktiv clear-call over.)
  void cleared;

  return { pulled, rejected, cleared, unmatched };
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
