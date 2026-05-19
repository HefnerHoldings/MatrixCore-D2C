// Task #610 — Lese-helpers for `server/routes/storefront-v1.ts`.
//
// V1-rutene under /api/storefront/v1/* leverte tomme lister og 404 på
// produkt- og landings-side fordi det ikke fantes høy-nivå spørringer
// for "publisert front-data". Hver helper her samler data fra flere
// admin-tabeller og leverer en flat shape som routen bare mapper til
// kontrakten i `shared/contracts/storefront-v1`.
//
// Ingen av spørringene endrer skjema — de leser eksisterende kolonner
// (produkter, productInventory, productEconomics, subscriptionCampaigns,
// campaignLandingPages). Hvis fronten en gang får en dedikert
// "front-katalog"-tabell flytter vi bare implementasjonen hit; routen
// og kontrakten påvirkes ikke.

import { db } from "../db";
import { and, eq, asc, desc, isNull, isNotNull, or, lte, gt, sql, inArray } from "drizzle-orm";
import {
  products,
  productImages,
  productInventory,
  productEconomics,
  productReviews,
  subscriptionCampaigns,
  campaignLandingPages,
  campaignLandingBlocks,
  videoReviews,
} from "@shared/schema";
import { ensureCampaignLandingBlocksTable } from "../services/landing-blocks-ensure";
import { logger } from "../logger";
import { SharedCache } from "../cache/shared-cache";

// ---------------------------------------------------------------------
// Produkter
// ---------------------------------------------------------------------
//
// Storefront-produkter aggregerer:
//   - `products`           — kanonisk navn/slug/beskrivelse/status.
//   - `productInventory`   — pris (priceOre) og lagerstatus per SKU.
//                            Vi tar nyeste rad per produkt (siste sync).
//   - `productEconomics`   — fallback-pris (introPrice/monthlyPrice) når
//                            inventory mangler priceOre.
//
// Pris-prioritet: inventory.priceOre > economics.introPrice * 100 > 0.
// `inStock` defaulterer true hvis det ikke finnes en inventory-rad
// (catalog-only produkter). Hvis manageStock=false aksepterer vi
// produktet som tilgjengelig uavhengig av stockQuantity.
//
// `rating` rapporteres som null i listen — kontrakten tillater det og
// per-produkt rating-aggregater krever en order_items-bro vi ikke vil
// koste på read-stien per request. /reviews-endepunktet returnerer den
// globale snittet.

export interface StorefrontProductRating {
  average: number;
  count: number;
}

export interface StorefrontProduct {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  status: string;
  priceMinor: number;
  comparePriceMinor: number | null;
  // Task #1706 — Eksplisitt abonnement-rabatt satt av butikkeier per
  // produkt (i prosent). NULL = ikke satt; storefront-laget faller
  // tilbake på compare-pris-avledningen i `deriveSubscriptionVm`.
  subscriptionDiscountPercent: number | null;
  inStock: boolean;
  imageUrl: string | null;
  imageAlt: string | null;
  // Task #899 — hele billed-galleriet i samme rekkefølge som
  // admin-vyen viser dem (primær først, så sortOrder, så createdAt).
  // `imageUrl`/`imageAlt` peker på `gallery[0]` når listen er ikke-tom.
  gallery: ProductImageMeta[];
  // Task #622 — `rating` rapporteres når det finnes minst én godkjent
  // anmeldelse som kan attributeres til produktet via
  // `product_reviews.product_slug`. Eldre rader uten slug er backfilt
  // av Task #1050 (`backfillReviewProductSlugs`) der ordren entydig
  // peker på ett produkt. Når ingen anmeldelser finnes er feltet null
  // — kontrakten lar storefront-fronten skille mellom "ingen data" og
  // "0/5 stjerner".
  rating: StorefrontProductRating | null;
}

interface RawJoinRow {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  status: string;
  priceOre: number | null;
  stockQuantity: number | null;
  stockStatus: string | null;
  manageStock: boolean | null;
  introPrice: number | null;
  monthlyPrice: number | null;
  // Task #1706 — eksplisitt abonnement-rabatt fra `product_economics`.
  subscriptionDiscountPercent: number | null;
}

// Task #930 — galleriet eksponerer media-typen og en valgfri poster-URL
// (brukt for video-thumbnail / spin360-default-frame). `kind`-default er
// "image" så eldre rader uten `media_kind` oppfører seg som før.
export type ProductMediaKind = "image" | "video" | "spin360";

interface ProductImageMeta {
  url: string;
  alt: string | null;
  kind: ProductMediaKind;
  posterUrl: string | null;
  // Task #1651 — eksplisitt antall frames for spin360-sprite. `null`
  // betyr "utled fra bildet" (klientens fall-back).
  frameCount: number | null;
}

// Henter alle produkt-bilder gruppert per produkt-id, sortert med
// primær-flagget først og deretter (sortOrder, createdAt). Det gir oss
// både "primær-bildet" (= første element) og hele galleriet (Task #899)
// i én spørring uten å duplisere round-trips. Tidligere var dette en
// `fetchPrimaryImages` som kun beholdt første treff per produkt; nå
// returnerer vi listen så routen kan eksponere `gallery: [...]`.
//
// Bildelisten leses indirekte gjennom storefront-list-cachen (se
// `getStorefrontProducts` lenger ned i filen) — Task #1061. Det betyr
// at hot-stien for /products ikke spør `product_images` på hver
// request, så lenge ingen admin-skriving har invalidert cachen.
async function fetchProductImages(productIds: string[]): Promise<Map<string, ProductImageMeta[]>> {
  if (productIds.length === 0) return new Map();
  const result = new Map<string, ProductImageMeta[]>();
  try {
    const rows = await db
      .select({
        productId: productImages.productId,
        url: productImages.url,
        alt: productImages.alt,
        isPrimary: productImages.isPrimary,
        sortOrder: productImages.sortOrder,
        mediaKind: productImages.mediaKind,
        posterUrl: productImages.posterUrl,
        mediaFrameCount: productImages.mediaFrameCount,
        createdAt: productImages.createdAt,
      })
      .from(productImages)
      // Task #1884 — soft-delete: ekskluder rader markert som slettet.
      .where(and(inArray(productImages.productId, productIds), isNull(productImages.deletedAt)))
      .orderBy(
        productImages.productId,
        desc(productImages.isPrimary),
        productImages.sortOrder,
        productImages.createdAt,
      );
    for (const row of rows) {
      const list = result.get(row.productId);
      // Task #930 — propager media-type og poster-URL til galleriet.
      const kind: ProductMediaKind =
        row.mediaKind === "video" || row.mediaKind === "spin360" ? row.mediaKind : "image";
      // Task #1651 — eksponer frameCount når den finnes (kun spin360
      // bruker dette i fronten; image/video ignorerer feltet).
      const frameCount =
        kind === "spin360" && typeof row.mediaFrameCount === "number" && row.mediaFrameCount > 0
          ? row.mediaFrameCount
          : null;
      const meta: ProductImageMeta = {
        url: row.url,
        alt: row.alt,
        kind,
        posterUrl: row.posterUrl ?? null,
        frameCount,
      };
      if (list) {
        list.push(meta);
      } else {
        result.set(row.productId, [meta]);
      }
    }
  } catch {
    // Tabellen finnes kanskje ikke i en frisk DB før ensure har kjørt.
    // Vi svelger feilen — produktene returneres uten bilder.
  }
  return result;
}

// Task #622 / #1050 — Per-produkt stjerne-aggregat.
//
// Vi vil ha `{ average, count }` per produkt-slug for kun *godkjente*
// anmeldelser. `product_reviews.product_slug` settes nå direkte når
// nye anmeldelser kommer inn (med eksplisitt produkt-tilknytning), og
// gamle rader er backfilt av `backfillReviewProductSlugs` (Task #1050)
// der ordren entydig peker på ett produkt. Vi leser derfor direkte fra
// kolonnen — den tidligere COALESCE-grenen mot `order_items` er
// fjernet, både for å droppe en unødig join per request og fordi den
// dupliserte samme review på multi-linje-ordrer.
//
// Vi bruker SQL-aggregat så vi unngår å pull ned hele review-tabellen
// per request.
//
// Task #1052 — Per-slug TTL-cache.
//
// `getStorefrontProducts` kjørte denne GROUP BY-en mot `product_reviews`
// på *hver* /products-request. Med mange SKU-er og høy trafikk drar det
// ned p95. Vi cacher derfor `{average, count}` per slug i ~60s (matcher
// `Cache-Control: max-age=60` på /products), og inkluderer "ingen
// anmeldelser"-svaret (`null`) i cachen så vi ikke replays tomme
// spørringer. Cachen invalideres eksplisitt fra
// `server/routes/reviews.ts` når en admin godkjenner, avviser eller
// sletter en anmeldelse — det er disse handlingene som faktisk endrer
// hva som telles inn i aggregatet.
//
// Hit-rate logges periodisk (info-nivå) så vi kan bekrefte at cachen
// faktisk slår til i prod uten å spamme loggen per request.

const RATING_CACHE_TTL_MS = 60_000;

// Task #1070 — Cachen lever bak `SharedCache`-abstraksjonen så
// invaliderings-events propagerer til andre prosesser (Postgres
// LISTEN/NOTIFY når `CACHE_TRANSPORT=postgres-notify`, ellers in-memory
// med samme oppførsel som tidligere). TTL og hit-rate-logg er uendret.
const ratingCache = new SharedCache<StorefrontProductRating | null>({
  name: "Rating aggregate cache",
  channel: "storefront_rating_cache",
  ttlMs: RATING_CACHE_TTL_MS,
  logEvery: 50,
});

export function invalidateRatingAggregateCache(slug?: string | null): void {
  ratingCache.invalidate(slug);
}

export function getRatingAggregateCacheStats(): {
  hits: number;
  misses: number;
  size: number;
  hitRate: number;
} {
  return ratingCache.getStats();
}

export function _resetRatingAggregateCacheForTests(): void {
  ratingCache._resetForTests();
}

async function getRatingAggregates(slugs: string[]): Promise<Map<string, StorefrontProductRating>> {
  const out = new Map<string, StorefrontProductRating>();
  if (slugs.length === 0) return out;

  const missing: string[] = [];
  // Dedup input — caller (storefront-listen) sender alltid unike slugs,
  // men vi vil ikke dobbel-telle hits/misses hvis noen senere kaller
  // med duplikater.
  const requested = new Set<string>();
  for (const slug of slugs) {
    if (requested.has(slug)) continue;
    requested.add(slug);
    // SharedCache.get returnerer undefined både ved cache-miss OG ved
    // cachet "ingen anmeldelser"-svar (verdien er da `null` inni cachen).
    // Vi skiller med `has` ved miss vs. cached-null nedenfor — enklere
    // er å bruke en sentinel: undefined = miss, null = cached-null.
    // SharedCache lagrer vår V som `StorefrontProductRating | null`, så
    // `get()` returnerer `null | undefined`. undefined = miss; null =
    // cached "ingen rating".
    const cached = ratingCache.get(slug);
    if (cached === undefined) {
      missing.push(slug);
    } else if (cached !== null) {
      out.set(slug, cached);
    }
  }

  if (missing.length > 0) {
    // Task #1050 — leser direkte fra `product_reviews.product_slug`.
    // Den tidligere COALESCE/LEFT JOIN-grenen mot `order_items` er
    // fjernet siden gamle rader er backfilt og nye rader alltid setter
    // slug ved innsending.
    const rows = await db
      .select({
        slug: productReviews.productSlug,
        avg: sql<string>`AVG(${productReviews.rating})::text`,
        cnt: sql<string>`COUNT(*)::text`,
      })
      .from(productReviews)
      .where(and(
        eq(productReviews.status, "approved"),
        isNotNull(productReviews.productSlug),
        inArray(productReviews.productSlug, missing),
      ))
      .groupBy(productReviews.productSlug);
    const fetched = new Map<string, StorefrontProductRating>();
    for (const r of rows) {
      if (!r.slug) continue;
      const count = Number(r.cnt);
      if (!Number.isFinite(count) || count <= 0) continue;
      const average = Math.round(Number(r.avg) * 100) / 100;
      fetched.set(r.slug, { average, count });
    }
    // Cache både treff og "ingen anmeldelser" (null) — ellers ville hver
    // request for en uanmeldt produkt fortsatt slå mot DB selv om svaret
    // er stabilt.
    for (const slug of missing) {
      const value = fetched.get(slug) ?? null;
      ratingCache.set(slug, value);
      if (value) out.set(slug, value);
    }
  }

  // Hit-rate-loggen øker med antall slug-er denne batchen så telleren
  // matcher faktisk arbeidsmengde (ikke antall HTTP-requests).
  ratingCache.bumpLogCounter(requested.size);

  return out;
}

// ---------------------------------------------------------------------
// Task #1061 — Storefront-list-cache (joinen + bilder).
// ---------------------------------------------------------------------
//
// Etter at Task #1052 cachet rating-aggregatet på /products var
// `getStorefrontProducts` fortsatt tre tunge spørringer per request:
//   (i)   products LEFT JOIN productInventory LEFT JOIN productEconomics,
//   (ii)  fetchProductImages (product_images IN (...)),
//   (iii) getRatingAggregates (allerede cachet).
//
// (i)+(ii) skalerer dårlig med antall SKU-er — joinen henter `limit*5`
// rader for å ha buffer for dedup, og bilde-spørringen er IN-listet
// over alle viste produkter. Begge er stabile på sekund-nivå (de endres
// kun når admin oppdaterer produkter, lager, pris eller bilder), så de
// hører hjemme bak en kort TTL-cache på samme måte som rating-aggregatet.
//
// Cachen er global (storage-laget er ikke front-aware) og keyet på
// `limit` siden ulike limits kan gi ulikt antall rader. Verdien er hele
// `StorefrontProduct[]`-resultatet, ferdig flettet med bilder og rating.
// Når cachen treffer hopper vi over BÅDE joinen og bilde-spørringen.
//
// TTL matcher `Cache-Control: max-age=60` på /products (samme som
// rating-cachen) — det gir konsistent oppførsel mellom HTTP-caching og
// in-memory caching, og holder admin-edits-til-front-synlighet under
// ett minutt i verste fall.
//
// Invalidering: image-CRUD-funksjonene i denne filen kaller
// `invalidateStorefrontProductsCache()` selv. Eksterne skrivere
// (woocommerce-sync, bulk-pris-import, product-engine create/update,
// creative-intelligence delete, product-economics admin) gjør samme
// kall etter sin commit. Vi går for full clear (ikke per-id) fordi
// listen henter `limit*5` rader sortert på `updatedAt desc` — én ny rad
// kan endre hva som ligger i toppen og dermed hele resultatsettet.
//
// Hit-rate logges på samme intervall som rating-cachen (every 50
// requests, info-nivå) så vi kan bekrefte i prod at /products
// faktisk treffer cachen.

const STOREFRONT_LIST_CACHE_TTL_MS = 60_000;

// Task #1070 — Listen lever bak `SharedCache` på samme måte som
// rating-cachen. Nøkkelen er `String(limit)` siden ulike limits gir
// ulikt antall rader. Invalideringer fra én prosess (admin-edits,
// woocommerce-sync, bulk-pris-import, image-CRUD) propagerer til
// andre prosesser via pub/sub-kanalen.
const storefrontListCache = new SharedCache<StorefrontProduct[]>({
  name: "Storefront product list cache",
  channel: "storefront_list_cache",
  ttlMs: STOREFRONT_LIST_CACHE_TTL_MS,
  logEvery: 50,
});

export function invalidateStorefrontProductsCache(): void {
  storefrontListCache.invalidate();
}

export function getStorefrontProductsCacheStats(): {
  hits: number;
  misses: number;
  size: number;
  hitRate: number;
} {
  return storefrontListCache.getStats();
}

export function _resetStorefrontProductsCacheForTests(): void {
  storefrontListCache._resetForTests();
}

function normalizeSubscriptionDiscount(raw: number | null | undefined): number | null {
  if (raw == null) return null;
  if (!Number.isFinite(raw)) return null;
  if (raw <= 0 || raw > 100) return null;
  return Math.round(raw);
}

function mapRow(
  row: RawJoinRow,
  gallery: ProductImageMeta[] = [],
  rating: StorefrontProductRating | null = null,
): StorefrontProduct {
  // Pris-prioritet: inventory > economics > 0.
  const introMinor = row.introPrice != null ? Math.round(Number(row.introPrice) * 100) : 0;
  const monthlyMinor = row.monthlyPrice != null ? Math.round(Number(row.monthlyPrice) * 100) : 0;
  const priceMinor = row.priceOre != null && row.priceOre > 0 ? row.priceOre : introMinor;
  // Compare-pris (overstrøket pris) settes bare hvis månedsprisen er
  // høyere enn intro-prisen — det er det som er "rabatten" SDK-en kan
  // vise. Ellers null.
  const comparePriceMinor = monthlyMinor > priceMinor ? monthlyMinor : null;

  // Lager: hvis manageStock er av eller det ikke finnes inventory, anses
  // produktet som tilgjengelig. Ellers ser vi på stockStatus først
  // (instock/outofstock/onbackorder) og faller tilbake til antall.
  let inStock: boolean;
  if (row.stockStatus == null && row.stockQuantity == null) {
    inStock = true;
  } else if (row.manageStock === false) {
    inStock = (row.stockStatus ?? "instock") !== "outofstock";
  } else if (row.stockStatus) {
    inStock = row.stockStatus === "instock" || row.stockStatus === "onbackorder";
  } else {
    inStock = (row.stockQuantity ?? 0) > 0;
  }

  const primary = gallery[0] ?? null;
  // Task #930 — `imageUrl` peker på et statisk bilde for legacy-klienter
  // som ikke kjenner `gallery[].kind`. Hvis primær-mediumet er video
  // eller 360°-rigg, foretrekker vi `posterUrl` slik at fall-back-vyer
  // viser et meningsfullt thumbnail i stedet for å peke på en video-fil.
  const primaryImageUrl =
    primary == null
      ? null
      : primary.kind === "image"
        ? primary.url
        : (primary.posterUrl ?? null);
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    status: row.status,
    priceMinor,
    comparePriceMinor,
    // Task #1706 — eksplisitt abonnement-rabatt (overstyrer compare-pris-
    // avledningen i `deriveSubscriptionVm` når satt).
    subscriptionDiscountPercent: normalizeSubscriptionDiscount(row.subscriptionDiscountPercent),
    inStock,
    imageUrl: primaryImageUrl,
    imageAlt: primary?.alt ?? null,
    gallery,
    rating,
  };
}

const productSelectFields = {
  id: products.id,
  slug: products.slug,
  name: products.name,
  description: products.description,
  status: products.status,
  priceOre: productInventory.priceOre,
  stockQuantity: productInventory.stockQuantity,
  stockStatus: productInventory.stockStatus,
  manageStock: productInventory.manageStock,
  introPrice: productEconomics.introPrice,
  monthlyPrice: productEconomics.monthlyPrice,
  // Task #1706 — eksplisitt abonnement-rabatt fra `product_economics`.
  // Kolonnen er nullable; mapRow normaliserer ut-av-rekkevidde-verdier
  // til null så fronten faller tilbake på compare-pris-avledningen.
  subscriptionDiscountPercent: productEconomics.subscriptionDiscountPercent,
};

export async function getStorefrontProducts(opts?: { limit?: number }): Promise<StorefrontProduct[]> {
  const limit = Math.max(1, Math.min(200, opts?.limit ?? 100));
  // Task #1061 / #1070 — TTL-cache på selve listen (joinen + bilder +
  // rating), nå bak `SharedCache` så invalideringer fra andre prosesser
  // bobler inn via pub/sub. Cache-treff returnerer ferdig flettede
  // `StorefrontProduct[]` uten å røre DB.
  const cacheKey = String(limit);
  const cached = storefrontListCache.get(cacheKey);
  storefrontListCache.bumpLogCounter(1);
  if (cached !== undefined) {
    return cached;
  }

  // Et produkt kan ha flere inventory-rader (per SKU/run). For å gi
  // deterministisk pris/lager bestiller vi inventory desc på updatedAt
  // (sist synket først) — kombinert med dedup-pass under tar vi alltid
  // den nyeste raden per produkt-id. `.limit(limit * 5)` gir buffer for
  // dedup uten at vi henter hele tabellen.
  const rows = (await db
    .select(productSelectFields)
    .from(products)
    .leftJoin(productInventory, eq(productInventory.productId, products.id))
    .leftJoin(productEconomics, eq(productEconomics.productSlug, products.slug))
    // Task #2439 — Storefront eksponerer KUN published-produkter.
    // Legacy-rader (master_status='draft' uten currentVersionId) blir
    // engangs-backfillet til 'published' i ensurePimDamSchema().
    .where(and(
      eq(products.status, "active"),
      eq(products.masterStatus, "published"),
    ))
    .orderBy(desc(products.updatedAt), desc(productInventory.updatedAt))
    .limit(limit * 5)) as RawJoinRow[];
  const seen = new Set<string>();
  const deduped: RawJoinRow[] = [];
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    deduped.push(row);
    if (deduped.length >= limit) break;
  }
  // Task #622 — én aggregert spørring for alle slug-ene i denne batchen
  // (vs. N+1 spørringer per produkt). Resultatet er en liten Map som
  // mapRow leser direkte. Bilder hentes parallelt med samme strategi.
  const [images, aggregates] = await Promise.all([
    fetchProductImages(deduped.map((r) => r.id)),
    getRatingAggregates(deduped.map((r) => r.slug)),
  ]);
  const result = deduped.map((r) => mapRow(r, images.get(r.id) ?? [], aggregates.get(r.slug) ?? null));
  // Task #1061 — cache hele resultatet under denne `limit`-en. Vi bruker
  // én konstant TTL slik at admin-edits er synlige innen ~60s selv om
  // ingen invaliderings-hook skulle bli glemt på en framtidig skrivested.
  storefrontListCache.set(cacheKey, result);
  return result;
}

export async function getStorefrontProductBySlug(slug: string): Promise<StorefrontProduct | undefined> {
  const rows = (await db
    .select(productSelectFields)
    .from(products)
    .leftJoin(productInventory, eq(productInventory.productId, products.id))
    .leftJoin(productEconomics, eq(productEconomics.productSlug, products.slug))
    .where(and(
      eq(products.slug, slug),
      eq(products.status, "active"),
      eq(products.masterStatus, "published"),
    ))
    // Sist oppdaterte inventory-rad først → foretrekkes når det finnes
    // flere SKU-er per produkt. Faller deretter tilbake på den med
    // gyldig pris hvis nyeste rad mangler `priceOre`.
    .orderBy(desc(productInventory.updatedAt))
    .limit(5)) as RawJoinRow[];
  if (rows.length === 0) return undefined;
  const withPrice = rows.find((r) => r.priceOre != null && r.priceOre > 0);
  const chosen = withPrice ?? rows[0];
  // Task #622 — Samme aggregator som listen, kalt med kun denne ene
  // slugen. Ingen rader → rating=null (kontrakten skiller "ingen data"
  // fra "0/5"). Bilder hentes parallelt.
  const [images, aggregates] = await Promise.all([
    fetchProductImages([chosen.id]),
    getRatingAggregates([chosen.slug]),
  ]);
  return mapRow(chosen, images.get(chosen.id) ?? [], aggregates.get(chosen.slug) ?? null);
}

// ---------------------------------------------------------------------
// Produktbilder — admin-CRUD
// ---------------------------------------------------------------------
//
// Listen er hele bildebiblioteket per produkt sortert etter primær +
// sortOrder; brukes både av admin sin produkt-detaljvy og av storefront
// sin galleri-blokk når den blir tilkoblet.

export interface ProductImageRecord {
  id: string;
  productId: string;
  url: string;
  alt: string | null;
  isPrimary: boolean;
  sortOrder: number;
  // Task #930 — `kind` styrer rendering-modus i fronten (image/video/360°).
  kind: ProductMediaKind;
  posterUrl: string | null;
  // Task #1651 — admin-overstyrt antall frames for spin360. `null`
  // betyr "utled fra bildet" (klientens fall-back).
  frameCount: number | null;
  // Task #1884 — responsive Sharp-pipeline-varianter (kan være null
  // for legacy-rader importert før pipelinen ble innført).
  variants: import("@shared/schema").ProductImageVariantSet | null;
  createdAt: string;
}

function mapImageRecord(row: typeof productImages.$inferSelect): ProductImageRecord {
  // Task #930 — eksponer media-type og poster-URL til admin-CRUD-svaret.
  const kind: ProductMediaKind =
    row.mediaKind === "video" || row.mediaKind === "spin360" ? row.mediaKind : "image";
  // Task #1651 — eksponer admin-overstyrt frame-count (kun spin360
  // bruker dette; for image/video returneres `null` for å unngå
  // forvirring i admin-svaret).
  const frameCount =
    kind === "spin360" && typeof row.mediaFrameCount === "number" && row.mediaFrameCount > 0
      ? row.mediaFrameCount
      : null;
  return {
    id: row.id,
    productId: row.productId,
    url: row.url,
    alt: row.alt,
    isPrimary: row.isPrimary,
    sortOrder: row.sortOrder,
    kind,
    posterUrl: row.posterUrl ?? null,
    frameCount,
    variants: (row as { variants?: unknown }).variants
      ? ((row as { variants: import("@shared/schema").ProductImageVariantSet }).variants)
      : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listProductImages(productId: string): Promise<ProductImageRecord[]> {
  // Task #1884 — soft-deleted rader filtreres bort. Lister/galleri ser
  // dem aldri; cleanup-jobben fjerner dem permanent etter 30 dager.
  const rows = await db
    .select()
    .from(productImages)
    .where(and(eq(productImages.productId, productId), isNull(productImages.deletedAt)))
    .orderBy(desc(productImages.isPrimary), productImages.sortOrder, productImages.createdAt);
  return rows.map(mapImageRecord);
}

export async function listProductImagesBySlug(slug: string): Promise<ProductImageRecord[]> {
  const [product] = await db.select({ id: products.id }).from(products).where(eq(products.slug, slug)).limit(1);
  if (!product) return [];
  return listProductImages(product.id);
}

// Task #1589 — admin kan bulk-redigere alt-tekster for hele katalogen.
// Returnerer alle produktbilder på tvers av produkter med produkt-navn/slug
// pakket inn i samme rad, slik at oversiktssiden slipper N+1-kall. Filter:
// - `missingAltOnly`: kun rader hvor `alt` er NULL eller tom streng.
// - `search`: ILIKE-match mot produktnavn eller slug.
// Sortering: produktnavn, deretter primær først og sortOrder, så admin kan
// jobbe seg gjennom katalogen produkt-for-produkt.
export interface ProductImageWithProduct extends ProductImageRecord {
  productName: string;
  productSlug: string;
}
export async function listAllProductImagesWithProduct(opts?: {
  missingAltOnly?: boolean;
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<ProductImageWithProduct[]> {
  // Page-størrelse bestemmes av kalleren; ingen øvre grense her — bulk-
  // verktøy (CSV-eksport, AI-bulk-foreslag) må kunne hente alt. UI-siden
  // bruker pagination via `offset` for ikke å rendre 100k DOM-noder.
  const limit = Math.max(opts?.limit ?? 1000, 1);
  const offset = Math.max(opts?.offset ?? 0, 0);
  const conds = [] as ReturnType<typeof eq>[];
  if (opts?.missingAltOnly) {
    conds.push(or(isNull(productImages.alt), eq(productImages.alt, "")) as ReturnType<typeof eq>);
  }
  const search = opts?.search?.trim();
  if (search) {
    const pat = `%${search}%`;
    conds.push(or(
      sql`${products.name} ILIKE ${pat}`,
      sql`${products.slug} ILIKE ${pat}`,
    ) as ReturnType<typeof eq>);
  }
  const baseQuery = db.select({
    id: productImages.id,
    productId: productImages.productId,
    url: productImages.url,
    alt: productImages.alt,
    isPrimary: productImages.isPrimary,
    sortOrder: productImages.sortOrder,
    mediaKind: productImages.mediaKind,
    posterUrl: productImages.posterUrl,
    mediaFrameCount: productImages.mediaFrameCount,
    createdAt: productImages.createdAt,
    productName: products.name,
    productSlug: products.slug,
  })
    .from(productImages)
    .innerJoin(products, eq(products.id, productImages.productId));

  const rows = conds.length > 0
    ? await baseQuery
        .where(and(...conds))
        .orderBy(asc(products.name), desc(productImages.isPrimary), asc(productImages.sortOrder), asc(productImages.createdAt))
        .limit(limit)
        .offset(offset)
    : await baseQuery
        .orderBy(asc(products.name), desc(productImages.isPrimary), asc(productImages.sortOrder), asc(productImages.createdAt))
        .limit(limit)
        .offset(offset);

  return rows.map((r) => {
    const kind: ProductMediaKind =
      r.mediaKind === "video" || r.mediaKind === "spin360" ? r.mediaKind : "image";
    const frameCount =
      kind === "spin360" && typeof r.mediaFrameCount === "number" && r.mediaFrameCount > 0
        ? r.mediaFrameCount
        : null;
    return {
      id: r.id,
      productId: r.productId,
      url: r.url,
      alt: r.alt,
      isPrimary: r.isPrimary,
      sortOrder: r.sortOrder,
      kind,
      posterUrl: r.posterUrl ?? null,
      frameCount,
      createdAt: r.createdAt.toISOString(),
      productName: r.productName,
      productSlug: r.productSlug,
    };
  });
}

// Task #1589 (review-fix) — true SQL-aggregat for SEO-dekning. Brukes i
// stedet for å telle rader i listResultatet, slik at coverage-tallene er
// korrekte uavhengig av paginerings-grense og filter på listen.
// Returnerer (filtrert) total + antall med ikke-tom alt + total-rader
// matchende søk (for "X av Y bilder" når et søk er aktivt).
export async function getProductImageAltCoverage(opts?: { search?: string }): Promise<{
  total: number;
  withAlt: number;
  matching: number;
}> {
  const search = opts?.search?.trim();
  const where = search
    ? sql`WHERE ${products.name} ILIKE ${`%${search}%`} OR ${products.slug} ILIKE ${`%${search}%`}`
    : sql``;
  const result = await db.execute(sql`
    SELECT
      (SELECT COUNT(*)::int FROM ${productImages}) AS total_all,
      (SELECT COUNT(*)::int FROM ${productImages}
        WHERE ${productImages.alt} IS NOT NULL AND ${productImages.alt} <> '') AS with_alt_all,
      (SELECT COUNT(*)::int FROM ${productImages}
       INNER JOIN ${products} ON ${products.id} = ${productImages.productId}
       ${where}) AS matching
  `);
  const row = (result as any).rows?.[0] ?? {};
  return {
    total: Number(row.total_all ?? 0),
    withAlt: Number(row.with_alt_all ?? 0),
    matching: Number(row.matching ?? 0),
  };
}

export async function addProductImage(input: {
  productId: string;
  url: string;
  alt?: string | null;
  isPrimary?: boolean;
  sortOrder?: number;
  // Task #930 — media-type og valgfri poster-URL.
  kind?: ProductMediaKind;
  posterUrl?: string | null;
  // Task #1651 — admin kan overstyre antall frames for spin360-sprite.
  // `null`/`undefined`/0 betyr "utled fra bildet" (klientens fall-back).
  frameCount?: number | null;
  // Task #1884 — Sharp-pipeline-output (responsive varianter). NULL
  // for video/spin360 og legacy-rader.
  variants?: import("@shared/schema").ProductImageVariantSet | null;
  // Task #1884 — eksplisitt id (lar pipelinen velge en uuid før upload
  // slik at object-storage-keys og DB-radens id matcher).
  id?: string;
}): Promise<ProductImageRecord> {
  const wantsPrimary = !!input.isPrimary;
  const kind: ProductMediaKind =
    input.kind === "video" || input.kind === "spin360" ? input.kind : "image";
  // Task #1651 — frameCount lagres kun for spin360. Vi avviser ikke 0
  // eller negative tall i storage-laget, men normaliserer dem til NULL
  // (= klient-default). Routen Zod-validerer før vi når hit.
  const frameCount =
    kind === "spin360" && typeof input.frameCount === "number" && input.frameCount > 0
      ? Math.trunc(input.frameCount)
      : null;
  const record = await db.transaction(async (tx) => {
    // Eksplisitt primær-flagg degraderer alle eksisterende bilder først.
    if (wantsPrimary) {
      await tx.update(productImages)
        .set({ isPrimary: false })
        .where(eq(productImages.productId, input.productId));
    }
    const [inserted] = await tx
      .insert(productImages)
      .values({
        ...(input.id ? { id: input.id } : {}),
        productId: input.productId,
        url: input.url,
        alt: input.alt ?? null,
        isPrimary: wantsPrimary,
        sortOrder: input.sortOrder ?? 0,
        mediaKind: kind,
        posterUrl: input.posterUrl ?? null,
        mediaFrameCount: frameCount,
        variants: input.variants ?? null,
      })
      .returning();
    // Hvis ingen primær finnes etter innsetting (typisk: første bildet,
    // eller alle eksisterende ble lagt inn uten flagg), promoter denne
    // automatisk slik at storefront alltid har et bilde å vise.
    const [primary] = await tx
      .select({ id: productImages.id })
      .from(productImages)
      .where(and(eq(productImages.productId, input.productId), eq(productImages.isPrimary, true)))
      .limit(1);
    if (!primary) {
      await tx.update(productImages).set({ isPrimary: true }).where(eq(productImages.id, inserted.id));
      inserted.isPrimary = true;
    }
    return mapImageRecord(inserted);
  });
  // Task #1061 — storefront-listen cacher bilder; et nytt bilde kan
  // endre primær-thumbnail eller hele galleri-listen.
  invalidateStorefrontProductsCache();
  return record;
}

export async function setPrimaryProductImage(productId: string, imageId: string): Promise<boolean> {
  const ok = await db.transaction(async (tx) => {
    const [target] = await tx
      .select({ id: productImages.id })
      .from(productImages)
      .where(and(eq(productImages.id, imageId), eq(productImages.productId, productId)))
      .limit(1);
    if (!target) return false;
    await tx.update(productImages)
      .set({ isPrimary: false })
      .where(eq(productImages.productId, productId));
    await tx.update(productImages)
      .set({ isPrimary: true })
      .where(eq(productImages.id, imageId));
    return true;
  });
  // Task #1061 — primær-bildet er det fronten viser i listen.
  if (ok) invalidateStorefrontProductsCache();
  return ok;
}

// Task #898 — admin kan endre rekkefølgen på produktbilder via dra-og-slipp.
// Tar imot en array med image-IDer i ny rekkefølge og oppdaterer
// `sortOrder` i én transaksjon. Vi krever at klienten sender ALLE bilder
// for produktet (ikke en delvis liste) for å unngå hull eller utdaterte
// posisjoner. `isPrimary` røres ikke — primær-flagget styres separat
// via `setPrimaryProductImage`.
//
// Returnerer:
//   { ok: true, updated: N } ved suksess
//   { ok: false, reason: "missing" | "mismatch" } hvis input er ugyldig
//     - "missing": en eller flere image-IDer i input finnes ikke under
//       dette produktet (404 i routen)
//     - "mismatch": input mangler en eller flere eksisterende bilder
//       (klienten må refetche først).
export async function reorderProductImages(
  productId: string,
  orderedImageIds: string[],
): Promise<{ ok: true; updated: number } | { ok: false; reason: "missing" | "mismatch" }> {
  const result = await db.transaction(async (tx) => {
    // Hent alle bilder for produktet for å validere input. FOR UPDATE
    // serialiserer mot samtidige reorder/insert/delete-kall.
    const existing = await tx
      .select({ id: productImages.id })
      .from(productImages)
      .where(eq(productImages.productId, productId))
      .for("update");
    const existingIds = new Set(existing.map((r) => r.id));
    const inputIds = new Set(orderedImageIds);
    // Alle input-IDer må tilhøre produktet.
    for (const id of orderedImageIds) {
      if (!existingIds.has(id)) {
        return { ok: false as const, reason: "missing" as const };
      }
    }
    // Klienten må sende hele settet — hindrer at "manglende" bilder
    // beholder utdatert sortOrder i forhold til de oppdaterte.
    if (existing.length !== orderedImageIds.length || existing.some((r) => !inputIds.has(r.id))) {
      return { ok: false as const, reason: "mismatch" as const };
    }
    // Oppdater sortOrder i sekvens. CASE-uttrykk i én UPDATE hadde
    // vært mer kompakt, men en løkke holder transaksjonen lesbar og
    // antall bilder per produkt er lavt (typisk < 20).
    let updated = 0;
    for (let i = 0; i < orderedImageIds.length; i++) {
      await tx
        .update(productImages)
        .set({ sortOrder: i })
        .where(and(eq(productImages.id, orderedImageIds[i]), eq(productImages.productId, productId)));
      updated++;
    }
    return { ok: true as const, updated };
  });
  // Task #1061 — sortOrder bestemmer hvilket bilde som vises som
  // primær når ingen er flagget; storefront-listen må re-fetche.
  if (result.ok) invalidateStorefrontProductsCache();
  return result;
}

// Task #1448 — admin kan redigere alt-tekst på produktbilder for SEO og
// tilgjengelighet. Eneste felt vi tillater å endre via PATCH er `alt`;
// primær-flagg, sortOrder og url har egne dedikerte endepunkter.
// Task #960 — bruker også av AI-forslags-flyten: admin trykker
// "Foreslå", får et utkast tilbake, og lagrer via dette endepunktet.
export async function updateProductImage(
  productId: string,
  imageId: string,
  // Task #1651 — `frameCount` lagt til. `null`/0 nullstiller (klient
  // utleder fra bildet); positivt heltall lagres som overstyring. Vi
  // ignorerer feltet for ikke-spin360-rader (settes alltid til NULL der).
  patch: { alt?: string | null; frameCount?: number | null },
): Promise<ProductImageRecord | null> {
  const updates: { alt?: string | null; mediaFrameCount?: number | null } = {};
  if (Object.prototype.hasOwnProperty.call(patch, "alt")) {
    updates.alt = patch.alt ?? null;
  }
  if (Object.prototype.hasOwnProperty.call(patch, "frameCount")) {
    // Slå opp eksisterende rad så vi vet om denne raden er spin360.
    // Vi vil ikke skrive en frame-count på et statisk bilde.
    const [existing] = await db
      .select({ mediaKind: productImages.mediaKind })
      .from(productImages)
      .where(and(eq(productImages.id, imageId), eq(productImages.productId, productId)))
      .limit(1);
    if (existing && existing.mediaKind === "spin360") {
      const raw = patch.frameCount;
      updates.mediaFrameCount =
        typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? Math.trunc(raw) : null;
    }
  }
  if (Object.keys(updates).length === 0) {
    const [row] = await db
      .select()
      .from(productImages)
      .where(and(eq(productImages.id, imageId), eq(productImages.productId, productId)))
      .limit(1);
    return row ? mapImageRecord(row) : null;
  }
  const [row] = await db
    .update(productImages)
    .set(updates)
    .where(and(eq(productImages.id, imageId), eq(productImages.productId, productId)))
    .returning();
  if (!row) return null;
  // Task #1061 — alt-tekst er en del av storefront-listens bilde-meta og
  // brukes som `alt` på produkt-tiles; cachen må re-fetche.
  invalidateStorefrontProductsCache();
  return mapImageRecord(row);
}

export async function deleteProductImage(productId: string, imageId: string): Promise<boolean> {
  // Task #1884 — soft-delete: setter `deleted_at = NOW()` i stedet for
  // å slette raden. Cleanup-jobben fjerner radene permanent etter 30
  // dager. Object-storage-blobene ryddes i samme jobb (ikke her, fordi
  // varianter kan være referert av cachede sider i kort tid etter slett).
  const result = await db
    .update(productImages)
    .set({ deletedAt: new Date(), isPrimary: false })
    .where(and(
      eq(productImages.id, imageId),
      eq(productImages.productId, productId),
      isNull(productImages.deletedAt),
    ))
    .returning({ id: productImages.id, wasPrimary: productImages.isPrimary });
  if (result.length === 0) return false;
  // Hvis vi slettet primær-bildet, forfremm neste i sortert rekkefølge.
  if (result[0].wasPrimary) {
    const [next] = await db
      .select({ id: productImages.id })
      .from(productImages)
      .where(and(eq(productImages.productId, productId), isNull(productImages.deletedAt)))
      .orderBy(productImages.sortOrder, productImages.createdAt)
      .limit(1);
    if (next) {
      await db.update(productImages).set({ isPrimary: true }).where(eq(productImages.id, next.id));
    }
  }
  // Task #1061 — slettet bilde kan endre primær-thumbnail eller hele
  // galleriet i storefront-listen.
  invalidateStorefrontProductsCache();
  return true;
}

// ---------------------------------------------------------------------
// Landings-sider
// ---------------------------------------------------------------------
//
// `/landing/:slug` slår opp en `subscriptionCampaigns`-rad på slug.
// Vi bygger en hero-blokk fra kampanjens display-tekst (heroTitle,
// heroSubtitle, ctaLabel, displayPriceText, termsText). I tillegg
// inkluderer vi tilknyttede `campaignLandingPages`-URL-er som
// `additional_urls` i hero-props slik at fronten kan referere dem,
// uten å bryte den eksisterende blokk-strukturen.

export interface StorefrontLandingPage {
  slug: string;
  title: string;
  blocks: Array<{
    kind: string;
    props: Record<string, unknown>;
    styling?: Record<string, unknown>;
    // Task #765 — `props` er Standard-varianten (anonymous). Hvis blokken
    // har konfigurert egne tekster for returning/subscriber inkluderes
    // de her; ellers utelatt og fronten faller tilbake til `props`.
    propsBySegment?: {
      returning?: Record<string, unknown> | null;
      subscriber?: Record<string, unknown> | null;
    };
  }>;
  seo: {
    metaTitle: string | null;
    metaDescription: string | null;
    ogImage: string | null;
  };
}

export async function getStorefrontLandingPageBySlug(slug: string): Promise<StorefrontLandingPage | undefined> {
  // Vi viser bare aktive kampanjer i sitt gyldighets-vindu på fronten:
  //   status = "active"
  //   AND (validFrom IS NULL OR validFrom <= now())
  //   AND (validUntil IS NULL OR validUntil > now())
  // Dette hindrer at en utløpt eller pauset kampanje slipper gjennom
  // bare fordi noen kjenner slug-en.
  const now = sql`now()`;
  const [campaign] = await db
    .select()
    .from(subscriptionCampaigns)
    .where(and(
      eq(subscriptionCampaigns.slug, slug),
      eq(subscriptionCampaigns.status, "active"),
      or(isNull(subscriptionCampaigns.validFrom), lte(subscriptionCampaigns.validFrom, now)),
      or(isNull(subscriptionCampaigns.validUntil), gt(subscriptionCampaigns.validUntil, now)),
    ))
    .limit(1);
  if (!campaign) return undefined;
  // Hent tilknyttede landings-URL-er; hvis ingen er definert er det
  // greit — vi bygger fortsatt en hero-blokk fra kampanjedataene.
  const urls = await db
    .select()
    .from(campaignLandingPages)
    .where(eq(campaignLandingPages.campaignId, campaign.id))
    .orderBy(desc(campaignLandingPages.isDefault), desc(campaignLandingPages.createdAt));

  // Task #623 — Plukk persistente blokker først. Når admin har authored
  // en multi-blokk landings-side bruker vi den; ellers faller vi tilbake
  // på den auto-bygde hero-blokken slik at gamle kampanjer (som ble
  // opprettet før block-authoring fantes) fortsatt ser ut som før.
  await ensureCampaignLandingBlocksTable();
  const persistedRows = await db
    .select()
    .from(campaignLandingBlocks)
    .where(eq(campaignLandingBlocks.campaignId, campaign.id))
    .orderBy(asc(campaignLandingBlocks.position), asc(campaignLandingBlocks.createdAt));

  const blocks: StorefrontLandingPage["blocks"] = persistedRows.length > 0
    ? persistedRows.map((row) => ({
        kind: row.kind,
        props: (row.props ?? {}) as Record<string, unknown>,
        ...(row.styling ? { styling: row.styling as Record<string, unknown> } : {}),
        // Task #1119 — Per-segment overstyring lagres på blokk-raden;
        // returneres til storefront-template som velger riktig variant
        // via selectBlockProps().
        ...(row.propsBySegment
          ? { propsBySegment: row.propsBySegment as { returning?: Record<string, unknown> | null; subscriber?: Record<string, unknown> | null } }
          : {}),
      }))
    : [
        {
          kind: "hero",
          props: {
            title: campaign.heroTitle ?? campaign.name,
            subtitle: campaign.heroSubtitle ?? null,
            ctaLabel: campaign.ctaLabel ?? null,
            priceText: campaign.displayPriceText ?? null,
            cycleText: campaign.displayCycleText ?? null,
            terms: campaign.termsText ?? null,
            campaignSlug: campaign.slug,
            additionalUrls: urls.map((u) => ({ url: u.url, label: u.label, isDefault: u.isDefault })),
          },
        },
      ];

  return {
    slug: campaign.slug,
    title: campaign.heroTitle ?? campaign.name,
    blocks,
    seo: {
      // SEO-felter prioriterer dedikerte kampanje-kolonner (task #623),
      // og faller tilbake på heroTitle/heroSubtitle for kampanjer som
      // ble opprettet før SEO-kolonnene fantes.
      metaTitle: campaign.metaTitle ?? campaign.heroTitle ?? campaign.name,
      metaDescription: campaign.metaDescription ?? campaign.heroSubtitle ?? campaign.description ?? null,
      ogImage: campaign.ogImage ?? null,
    },
  };
}

// ---------------------------------------------------------------------
// Reviews — aggregert visningsdata
// ---------------------------------------------------------------------
//
// `/reviews`-routen kunne kalt `getProductReviews({ status: "approved" })`
// direkte, men vi pakker det i en helper for å returnere både listen
// og snittet i én ferdig form. Det gjør routen tynnere og lar tester
// stubbe én metode i stedet for to. Vi importerer fra system-modulen
// direkte (ikke via singleton-aggregatoren) for å unngå sirkulær
// import når `server/storage.ts` aggregerer denne filen.

import { getProductReviews } from "./system";

export interface StorefrontReviewsAggregate {
  reviews: Array<{
    id: string;
    customerName: string;
    rating: number;
    title: string | null;
    body: string;
    isVerifiedBuyer: boolean;
    publishedAt: string;
  }>;
  total: number;
  averageRating: number;
}

export async function getStorefrontReviews(opts?: { limit?: number }): Promise<StorefrontReviewsAggregate> {
  const limit = Math.max(1, Math.min(200, opts?.limit ?? 50));
  const rows = await getProductReviews({ status: "approved", limit });
  const reviews = rows.map((r) => ({
    id: r.id,
    customerName: r.customerName,
    rating: Number(r.rating ?? 0),
    // `title` er NOT NULL i schemaet men kan være tom streng — kontrakten
    // ønsker null for "ingen tittel". Tom streng → null.
    title: r.title && r.title.trim().length > 0 ? r.title : null,
    body: r.content,
    isVerifiedBuyer: Boolean(r.verifiedPurchase),
    publishedAt: (r.approvedAt ?? r.createdAt).toISOString(),
  }));
  const total = reviews.length;
  const averageRating = total === 0
    ? 0
    : Math.round((reviews.reduce((s, r) => s + r.rating, 0) / total) * 100) / 100;
  return { reviews, total, averageRating };
}

// Task #2204 — Aggregator for video-anmeldelser. Vi mapper kun de
// feltene som trygt kan vises offentlig (navn = fornavn + initial,
// ikke etternavn / e-post / telefon). Filtrerer ut rader uten gyldig
// `videoUrl` så fronten aldri får en død lenke.
export interface StorefrontVideoReviewsAggregate {
  reviews: Array<{
    id: string;
    customerName: string;
    videoUrl: string;
    thumbnailUrl: string | null;
    durationSec: number | null;
    publishedAt: string;
  }>;
  total: number;
}

export async function getStorefrontVideoReviews(opts?: { limit?: number }): Promise<StorefrontVideoReviewsAggregate> {
  const limit = Math.max(1, Math.min(50, opts?.limit ?? 12));
  // Task #2224 — Admin kan løfte enkelt-videoer (`featured=true`) først i
  // karusellen, styre rekkefølge via `sortOrder` (lavere = tidligere),
  // og skjule godkjente videoer fra storefronten uten å avvise/slette.
  // Sortering: fremhevede først, så stigende sortOrder, så nyeste godkjenning.
  const rows = await db.select().from(videoReviews)
    .where(and(
      eq(videoReviews.status, "approved"),
      eq(videoReviews.hiddenFromStorefront, false),
    ))
    .orderBy(desc(videoReviews.featured), asc(videoReviews.sortOrder), desc(videoReviews.approvedAt), desc(videoReviews.createdAt))
    .limit(limit);
  const reviews = rows
    .filter((r) => typeof r.videoUrl === "string" && r.videoUrl.length > 0)
    .map((r) => {
      // Public-visning: fornavn + første bokstav i etternavn (GDPR-vennlig).
      const last = (r.lastName ?? "").trim();
      const lastInitial = last.length > 0 ? `${last.charAt(0).toUpperCase()}.` : "";
      const customerName = [r.firstName?.trim() || "Anonym", lastInitial]
        .filter(Boolean)
        .join(" ");
      return {
        id: r.id,
        customerName,
        videoUrl: r.videoUrl,
        thumbnailUrl: r.thumbnailUrl ?? null,
        durationSec: typeof r.duration === "number" ? r.duration : null,
        publishedAt: (r.approvedAt ?? r.createdAt).toISOString(),
      };
    });
  return { reviews, total: reviews.length };
}
