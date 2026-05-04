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
import { and, eq, asc, desc, isNull, or, lte, gt, sql, inArray } from "drizzle-orm";
import {
  products,
  productImages,
  productInventory,
  productEconomics,
  productReviews,
  orderItems,
  subscriptionCampaigns,
  campaignLandingPages,
  campaignLandingBlocks,
} from "@shared/schema";
import { ensureCampaignLandingBlocksTable } from "../services/landing-blocks-ensure";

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
  inStock: boolean;
  imageUrl: string | null;
  imageAlt: string | null;
  // Task #899 — hele billed-galleriet i samme rekkefølge som
  // admin-vyen viser dem (primær først, så sortOrder, så createdAt).
  // `imageUrl`/`imageAlt` peker på `gallery[0]` når listen er ikke-tom.
  gallery: ProductImageMeta[];
  // Task #622 — `rating` rapporteres når det finnes minst én godkjent
  // anmeldelse som kan attributeres til produktet (via
  // `product_reviews.product_slug` eller via `order_items` for gamle
  // rader uten slug). Når ingen anmeldelser finnes er feltet null —
  // kontrakten lar storefront-fronten skille mellom "ingen data" og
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
}

interface ProductImageMeta {
  url: string;
  alt: string | null;
}

// Henter alle produkt-bilder gruppert per produkt-id, sortert med
// primær-flagget først og deretter (sortOrder, createdAt). Det gir oss
// både "primær-bildet" (= første element) og hele galleriet (Task #899)
// i én spørring uten å duplisere round-trips. Tidligere var dette en
// `fetchPrimaryImages` som kun beholdt første treff per produkt; nå
// returnerer vi listen så routen kan eksponere `gallery: [...]`.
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
        createdAt: productImages.createdAt,
      })
      .from(productImages)
      .where(inArray(productImages.productId, productIds))
      .orderBy(
        productImages.productId,
        desc(productImages.isPrimary),
        productImages.sortOrder,
        productImages.createdAt,
      );
    for (const row of rows) {
      const list = result.get(row.productId);
      const meta: ProductImageMeta = { url: row.url, alt: row.alt };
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

// Task #622 — Per-produkt stjerne-aggregat.
//
// Vi vil ha `{ average, count }` per produkt-slug for kun *godkjente*
// anmeldelser. Anmeldelses-tabellen har ikke historisk hatt en
// productId/slug-kolonne, så vi bruker to kilder samtidig og COALESCE-er:
//
//   1) `product_reviews.product_slug` — settes for nye anmeldelser
//      som kommer inn med en eksplisitt produkt-tilknytning.
//   2) `order_items.product_slug` — for eldre anmeldelser uten slug-
//      kolonne hentes slugen fra ordren anmeldelsen viser til. Når
//      ordren har flere linjer attribueres anmeldelsen til hver av
//      dem (samme effektive vekt som om kunden anmeldte hver linje
//      separat). Dette er den samme bro-tabellen som diskutert i
//      task-beskrivelsen.
//
// Vi bruker SQL-aggregat så vi unngår å pull ned hele review-tabellen
// per request. Resultatet caches per request via `getRatingAggregates`
// i samme call-kjede; eventuelle eksterne caching-lag (CDN, redis)
// håndteres allerede av router-laget via `Cache-Control`-headerne.
async function getRatingAggregates(slugs: string[]): Promise<Map<string, StorefrontProductRating>> {
  const out = new Map<string, StorefrontProductRating>();
  if (slugs.length === 0) return out;
  // Effektiv slug = COALESCE(productReviews.productSlug, orderItems.productSlug).
  // LEFT JOIN på orderItems via orderId så vi ikke mister anmeldelser
  // som har productSlug satt direkte (orderId kan være NULL).
  const effectiveSlug = sql<string>`COALESCE(${productReviews.productSlug}, ${orderItems.productSlug})`;
  const rows = await db
    .select({
      slug: effectiveSlug,
      avg: sql<string>`AVG(${productReviews.rating})::text`,
      cnt: sql<string>`COUNT(*)::text`,
    })
    .from(productReviews)
    .leftJoin(orderItems, eq(orderItems.orderId, productReviews.orderId))
    .where(and(
      eq(productReviews.status, "approved"),
      inArray(effectiveSlug, slugs),
    ))
    .groupBy(effectiveSlug);
  for (const r of rows) {
    if (!r.slug) continue;
    const count = Number(r.cnt);
    if (!Number.isFinite(count) || count <= 0) continue;
    const average = Math.round(Number(r.avg) * 100) / 100;
    out.set(r.slug, { average, count });
  }
  return out;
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
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    status: row.status,
    priceMinor,
    comparePriceMinor,
    inStock,
    imageUrl: primary?.url ?? null,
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
};

export async function getStorefrontProducts(opts?: { limit?: number }): Promise<StorefrontProduct[]> {
  const limit = Math.max(1, Math.min(200, opts?.limit ?? 100));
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
    .where(eq(products.status, "active"))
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
  return deduped.map((r) => mapRow(r, images.get(r.id) ?? [], aggregates.get(r.slug) ?? null));
}

export async function getStorefrontProductBySlug(slug: string): Promise<StorefrontProduct | undefined> {
  const rows = (await db
    .select(productSelectFields)
    .from(products)
    .leftJoin(productInventory, eq(productInventory.productId, products.id))
    .leftJoin(productEconomics, eq(productEconomics.productSlug, products.slug))
    .where(and(eq(products.slug, slug), eq(products.status, "active")))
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
  createdAt: string;
}

function mapImageRecord(row: typeof productImages.$inferSelect): ProductImageRecord {
  return {
    id: row.id,
    productId: row.productId,
    url: row.url,
    alt: row.alt,
    isPrimary: row.isPrimary,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listProductImages(productId: string): Promise<ProductImageRecord[]> {
  const rows = await db
    .select()
    .from(productImages)
    .where(eq(productImages.productId, productId))
    .orderBy(desc(productImages.isPrimary), productImages.sortOrder, productImages.createdAt);
  return rows.map(mapImageRecord);
}

export async function listProductImagesBySlug(slug: string): Promise<ProductImageRecord[]> {
  const [product] = await db.select({ id: products.id }).from(products).where(eq(products.slug, slug)).limit(1);
  if (!product) return [];
  return listProductImages(product.id);
}

export async function addProductImage(input: {
  productId: string;
  url: string;
  alt?: string | null;
  isPrimary?: boolean;
  sortOrder?: number;
}): Promise<ProductImageRecord> {
  const wantsPrimary = !!input.isPrimary;
  return db.transaction(async (tx) => {
    // Eksplisitt primær-flagg degraderer alle eksisterende bilder først.
    if (wantsPrimary) {
      await tx.update(productImages)
        .set({ isPrimary: false })
        .where(eq(productImages.productId, input.productId));
    }
    const [inserted] = await tx
      .insert(productImages)
      .values({
        productId: input.productId,
        url: input.url,
        alt: input.alt ?? null,
        isPrimary: wantsPrimary,
        sortOrder: input.sortOrder ?? 0,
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
}

export async function setPrimaryProductImage(productId: string, imageId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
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
  return db.transaction(async (tx) => {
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
}

export async function deleteProductImage(productId: string, imageId: string): Promise<boolean> {
  const result = await db
    .delete(productImages)
    .where(and(eq(productImages.id, imageId), eq(productImages.productId, productId)))
    .returning({ id: productImages.id, wasPrimary: productImages.isPrimary });
  if (result.length === 0) return false;
  // Hvis vi slettet primær-bildet, forfremm neste i sortert rekkefølge.
  if (result[0].wasPrimary) {
    const [next] = await db
      .select({ id: productImages.id })
      .from(productImages)
      .where(eq(productImages.productId, productId))
      .orderBy(productImages.sortOrder, productImages.createdAt)
      .limit(1);
    if (next) {
      await db.update(productImages).set({ isPrimary: true }).where(eq(productImages.id, next.id));
    }
  }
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

