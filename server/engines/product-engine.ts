import { db } from "../db";
import { products, productProfiles, productEconomics } from "@shared/schema";
import { eq } from "drizzle-orm";
import type { InsertProduct, InsertProductProfile, ProductProfile, Product } from "@shared/schema";
import { invalidateStorefrontProductsCache } from "../storage/storefront";

type DbContext = typeof db;

export async function getAllProducts(): Promise<Product[]> {
  return db.select().from(products);
}

export async function getProductById(id: string): Promise<Product | undefined> {
  const [product] = await db.select().from(products).where(eq(products.id, id));
  return product;
}

export async function createProduct(data: InsertProduct): Promise<Product> {
  const [product] = await db.insert(products).values(data).returning();
  // Task #1061 — nytt produkt kan dukke opp i storefront-listen.
  invalidateStorefrontProductsCache();
  return product;
}

export async function updateProduct(id: string, data: Partial<InsertProduct>): Promise<Product | undefined> {
  const [product] = await db.update(products)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(products.id, id))
    .returning();
  // Task #1061 — navn/slug/beskrivelse/status endring må reflekteres i listen.
  if (product) invalidateStorefrontProductsCache();
  return product;
}

export async function getProfileByProductId(productId: string): Promise<ProductProfile | undefined> {
  const [profile] = await db.select().from(productProfiles).where(eq(productProfiles.productId, productId));
  return profile;
}

export async function getAllProfiles(): Promise<ProductProfile[]> {
  return db.select().from(productProfiles);
}

export async function createProfile(data: InsertProductProfile): Promise<ProductProfile> {
  const [profile] = await db.insert(productProfiles).values(data as any).returning();
  return profile;
}

export async function updateProfile(id: string, data: Partial<InsertProductProfile>): Promise<ProductProfile | undefined> {
  const [profile] = await db.update(productProfiles)
    .set({ ...data, updatedAt: new Date() } as any)
    .where(eq(productProfiles.id, id))
    .returning();
  return profile;
}

export function buildProductProfile(productConfig: Record<string, unknown>): Partial<InsertProductProfile> {
  const config = productConfig as {
    brandName?: string;
    productName?: string;
    tagline?: string;
    price?: number;
    currency?: string;
    activeIngredients?: Array<{ name: string; amount: string }>;
    features?: Array<{ title: string; description: string }>;
    compliance?: { cantPromise?: string[] };
    faq?: Array<{ question: string; answer: string }>;
  };

  const usps = (config.features || []).map(f => f.title);
  const forbiddenClaims = config.compliance?.cantPromise || [];
  const allowedClaims = [
    "Bidrar til normal hud",
    "Bidrar til beskyttelse av celler mot oksidativt stress",
    "Naturlig glød innenfra",
    "Hudens naturlige farge",
  ];
  const audiences = [
    "Norske kvinner 25-55 år interessert i hudpleie og solbrunhet",
    "Kvinner som ønsker naturlig brunfarge uten sol/solarium",
    "Kvinner som bruker kosttilskudd for hud, hår og negler",
  ];
  const objections = inferObjections(config);
  const purchaseDrivers = inferPurchaseDrivers(config);

  return {
    summary: `${config.productName || config.brandName} — ${config.tagline || "Premium betakarotentilskudd"}`,
    usps,
    allowedClaims,
    forbiddenClaims,
    audiences,
    objections,
    purchaseDrivers,
    visualPriorityRule: "product-hero",
    ingredients: config.activeIngredients || [],
    // Task #1882 — `priceInfo` er fjernet fra `product_profiles`. Pris er
    // nå utelukkende `products.base_price_ore` + `products.currency`.
    // Konsumenter (anbefalings-blokk i ordre-mail) leser direkte derfra.
  };
}

export function inferUSPs(config: Record<string, unknown>): string[] {
  const c = config as { features?: Array<{ title: string; description: string }> };
  return (c.features || []).map(f => `${f.title}: ${f.description}`);
}

export function inferClaims(config: Record<string, unknown>): { allowed: string[]; forbidden: string[] } {
  const c = config as { compliance?: { cantPromise?: string[] } };
  return {
    allowed: [
      "Bidrar til normal hud",
      "Bidrar til beskyttelse av celler mot oksidativt stress",
      "Bidrar til naturlig pigmentering",
    ],
    forbidden: c.compliance?.cantPromise || [],
  };
}

export function inferObjections(config: Record<string, unknown>): string[] {
  const c = config as { faq?: Array<{ question: string }> };
  return (c.faq || []).map(f => f.question).slice(0, 5);
}

function inferPurchaseDrivers(config: Record<string, unknown>): string[] {
  return [
    "Naturlig brunfarge uten sol",
    "Premium ingredienser",
    "Multifunksjonell (hud, hår, negler)",
    "EFSA-godkjente påstander",
    "Fornøydgaranti",
  ];
}

export async function seedRoyalTanProfile(txCtx?: DbContext): Promise<{ product: Product; profile: ProductProfile }> {
  // cache-invalidation-lint: caller-wraps — kalles fra
  // POST /api/creative-intelligence/seed-royal-tan inne i en
  // db.transaction(...) der ruten kaller invalidateStorefrontProductsCache()
  // etter commit. Invalidering kan ikke skje her inne fordi mutasjonene
  // ligger i kaller-ens transaksjon (ville fyrt før commit).
  const ctx = txCtx || db;
  const { productConfig } = await import("../../client/src/lib/productConfig");

  const existing = await ctx.select().from(products).where(eq(products.slug, "royal-tan"));
  let product: Product;

  if (existing.length > 0) {
    product = existing[0];
  } else {
    const economics = await ctx.select().from(productEconomics).where(eq(productEconomics.productSlug, "royal-tan"));
    [product] = await ctx.insert(products).values({
      name: productConfig.brandName,
      slug: "royal-tan",
      description: productConfig.tagline,
      economicsId: economics.length > 0 ? economics[0].id : null,
    }).returning();
  }

  const [existingProfile] = await ctx.select().from(productProfiles).where(eq(productProfiles.productId, product.id));
  if (existingProfile) {
    return { product, profile: existingProfile };
  }

  const profileData = buildProductProfile(productConfig as Record<string, unknown>);
  const [profile] = await ctx.insert(productProfiles).values({
    productId: product.id,
    ...profileData,
  } as any).returning();

  return { product, profile };
}
