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
import { and, eq, desc, isNull, or, lte, gt, sql } from "drizzle-orm";
import {
  products,
  productInventory,
  productEconomics,
  subscriptionCampaigns,
  campaignLandingPages,
} from "@shared/schema";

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

export interface StorefrontProduct {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  status: string;
  priceMinor: number;
  comparePriceMinor: number | null;
  inStock: boolean;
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

function mapRow(row: RawJoinRow): StorefrontProduct {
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

  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    status: row.status,
    priceMinor,
    comparePriceMinor,
    inStock,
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
  return deduped.map(mapRow);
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
  return mapRow(withPrice ?? rows[0]);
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

  const heroProps: Record<string, unknown> = {
    title: campaign.heroTitle ?? campaign.name,
    subtitle: campaign.heroSubtitle ?? null,
    ctaLabel: campaign.ctaLabel ?? null,
    priceText: campaign.displayPriceText ?? null,
    cycleText: campaign.displayCycleText ?? null,
    terms: campaign.termsText ?? null,
    campaignSlug: campaign.slug,
    additionalUrls: urls.map((u) => ({ url: u.url, label: u.label, isDefault: u.isDefault })),
  };

  return {
    slug: campaign.slug,
    title: campaign.heroTitle ?? campaign.name,
    blocks: [
      {
        kind: "hero",
        props: heroProps,
      },
    ],
    seo: {
      metaTitle: campaign.heroTitle ?? campaign.name,
      metaDescription: campaign.heroSubtitle ?? campaign.description ?? null,
      ogImage: null,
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

