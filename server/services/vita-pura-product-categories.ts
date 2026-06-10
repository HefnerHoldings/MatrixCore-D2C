import { db } from "../db";
import { eq, inArray } from "drizzle-orm";
import { fronts } from "@shared/schema";

export const VITA_PURA_CATEGORIES = [
  "royal_tan",
  "alpha_man",
  "royal_burner",
  "vita_woman",
  "virena",
  "jerngryter",
] as const;

export type VitaPuraCategory = typeof VITA_PURA_CATEGORIES[number];

export const VITA_PURA_CATEGORY_LABELS: Record<VitaPuraCategory, string> = {
  royal_tan: "Ditt Produkt / Betakaroten",
  alpha_man: "Alpha Man",
  royal_burner: "Royal Burner",
  vita_woman: "Vita Woman",
  virena: "Virena ansiktskremer",
  jerngryter: "Jerngryter (støpejern)",
};

export const VITA_PURA_FRONT_SLUGS = ["vitapura", "virena", "jerngryter"] as const;
export type VitaPuraFrontSlug = typeof VITA_PURA_FRONT_SLUGS[number];

const SLUG_MAP: Record<string, VitaPuraCategory> = {
  "royal-tan": "royal_tan",
  "royal-tan-30": "royal_tan",
  "royal-tan-60": "royal_tan",
  "royal-tan-90": "royal_tan",
  "betakaroten": "royal_tan",
  "alpha-man": "alpha_man",
  "alpha-man-30": "alpha_man",
  "alpha-man-90": "alpha_man",
  "royal-burner": "royal_burner",
  "royal-burner-30": "royal_burner",
  "royal-burner-90": "royal_burner",
  "vita-woman": "vita_woman",
  "vita-woman-30": "vita_woman",
  "vita-woman-90": "vita_woman",
  "virena-day-cream": "virena",
  "virena-night-cream": "virena",
  "virena-eye-cream": "virena",
  "virena-serum": "virena",
  "virena-hydrate-revive": "virena",
  "hydrate-revive": "virena",
  "virena-matte-poreless": "virena",
  "matte-poreless": "virena",
  "virena-luxe-facial-kit": "virena",
  "luxe-facial-kit": "virena",
  "jerngryte-24": "jerngryter",
  "jerngryte-28": "jerngryter",
  "jerngryte-30": "jerngryter",
  "jernpanne-24": "jerngryter",
  "jernpanne-28": "jerngryter",
  "roros-jerngryte-24": "jerngryter",
  "roros-jerngryte-28": "jerngryter",
  "roros-jernpanne-24": "jerngryter",
  "roros-jernpanne-28": "jerngryter",
  "roros-stoypjern-sett": "jerngryter",
};

const SKU_PREFIX_MAP: Array<{ prefix: string; category: VitaPuraCategory }> = [
  { prefix: "RT-", category: "royal_tan" },
  { prefix: "BK-", category: "royal_tan" },
  { prefix: "AM-", category: "alpha_man" },
  { prefix: "RB-", category: "royal_burner" },
  { prefix: "VW-", category: "vita_woman" },
  { prefix: "VIR-", category: "virena" },
  { prefix: "VRN-", category: "virena" },
  { prefix: "VIR-HR-", category: "virena" },
  { prefix: "VIR-MP-", category: "virena" },
  { prefix: "VIR-LUX-", category: "virena" },
  { prefix: "JG-", category: "jerngryter" },
  { prefix: "JP-", category: "jerngryter" },
  { prefix: "ROR-", category: "jerngryter" },
  { prefix: "RRS-", category: "jerngryter" },
];

const FRONT_SLUG_TO_CATEGORIES: Record<VitaPuraFrontSlug, VitaPuraCategory[]> = {
  vitapura: ["royal_tan", "alpha_man", "royal_burner", "vita_woman"],
  virena: ["virena"],
  jerngryter: ["jerngryter"],
};

export function categoriesForFrontSlug(slug: string | null | undefined): VitaPuraCategory[] {
  if (!slug) return [];
  const k = slug.toLowerCase().trim() as VitaPuraFrontSlug;
  return FRONT_SLUG_TO_CATEGORIES[k] ?? [];
}

export function categoryForProduct(
  slug: string | null | undefined,
  sku: string | null | undefined,
): VitaPuraCategory | null {
  if (slug) {
    const key = slug.toLowerCase().trim();
    if (key in SLUG_MAP) return SLUG_MAP[key];
  }
  if (sku) {
    const upper = sku.toUpperCase().trim();
    for (const { prefix, category } of SKU_PREFIX_MAP) {
      if (upper.startsWith(prefix)) return category;
    }
  }
  return null;
}

export function categoriesForOrderItems(
  items: ReadonlyArray<{ productSlug?: string | null; sku?: string | null }>,
): VitaPuraCategory[] {
  const out = new Set<VitaPuraCategory>();
  for (const item of items) {
    const cat = categoryForProduct(item.productSlug ?? null, item.sku ?? null);
    if (cat) out.add(cat);
  }
  return Array.from(out);
}

export async function loadVitaPuraFronts(): Promise<Array<{ id: string; slug: string }>> {
  const rows = await db
    .select({ id: fronts.id, slug: fronts.slug })
    .from(fronts)
    .where(inArray(fronts.slug, [...VITA_PURA_FRONT_SLUGS]));
  return rows;
}

export async function frontSlugById(frontId: string): Promise<string | null> {
  const [row] = await db.select({ slug: fronts.slug }).from(fronts).where(eq(fronts.id, frontId)).limit(1);
  return row?.slug ?? null;
}
