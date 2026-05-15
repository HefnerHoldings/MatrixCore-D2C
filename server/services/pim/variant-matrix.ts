// Task #2296 — Variant-matrise.
//
// Definer akser ([{name:"Størrelse", values:["S","M","L"]}, {name:"Farge", values:["Rød","Blå"]}])
// → genererer kartesisk produkt av kombinasjoner. Hver kombinasjon blir en
// `product_variants`-rad med deterministisk SKU (slug-suffiks) og lagret
// `axis_values` jsonb. Eksisterende varianter beholdes (idempotent på SKU).
import { eq, and } from "drizzle-orm";
import { db } from "../../db";
import { productVariants, products, type ProductVariant } from "@shared/schema";

export interface VariantAxis {
  name: string;
  values: string[];
}

export interface GeneratedCombo {
  axisValues: Record<string, string>;
  suggestedSku: string;
  suggestedName: string;
}

export function generateCombinations(axes: VariantAxis[], baseSku: string): GeneratedCombo[] {
  if (axes.length === 0) return [];
  const cleaned = axes.filter((a) => a.values.length > 0);
  if (cleaned.length === 0) return [];

  let combos: Array<Record<string, string>> = [{}];
  for (const axis of cleaned) {
    const next: Array<Record<string, string>> = [];
    for (const c of combos) {
      for (const v of axis.values) {
        next.push({ ...c, [axis.name]: v });
      }
    }
    combos = next;
  }

  return combos.map((axisValues) => {
    const suffix = Object.values(axisValues).map((v) => slugifyToken(v)).join("-");
    return {
      axisValues,
      suggestedSku: `${baseSku}-${suffix}`,
      suggestedName: Object.values(axisValues).join(" / "),
    };
  });
}

function slugifyToken(s: string): string {
  return s.toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 12) || "x";
}

// =====================================================================
// Task #2439 — Helpers for variant-matrise: expand/collapse + SKU.
//
// Disse er de "rene" funksjonene som UI-en og applyMatrixToProduct()
// kan dele. expandMatrix() er kartesisk produkt over akser, collapseMatrix()
// utleder akser fra eksisterende variant-rader (brukes når UI-en åpner
// matrisen for et produkt med eksisterende SKUer), og generateSku() gir
// deterministisk SKU fra base + akse-verdier (eller fra et mønster).
// =====================================================================
export interface MatrixAxis {
  key: string;
  label?: string;
  values: string[];
}

export interface MatrixCombination {
  axisValues: Record<string, string>;
  sku: string;
}

/**
 * Bygger kartesisk produkt av akser. Tomme akser eller tom values-liste
 * gir tom array (ingen "stum" enkelt-rad — det er ikke en matrise).
 * `pattern` kan være "{base}-{size}-{color}" der {key} byttes mot
 * slugified verdi. Default mønster: base + alle verdier i akse-rekkefølge.
 */
export function expandMatrix(args: {
  axes: MatrixAxis[];
  baseSku: string;
  pattern?: string | null;
  excluded?: string[]; // JSON-stringified axisValues
}): MatrixCombination[] {
  const cleaned = args.axes.filter((a) => a.values.length > 0);
  if (cleaned.length === 0) return [];
  let combos: Array<Record<string, string>> = [{}];
  for (const axis of cleaned) {
    const next: Array<Record<string, string>> = [];
    for (const c of combos) {
      for (const v of axis.values) next.push({ ...c, [axis.key]: v });
    }
    combos = next;
  }
  const exclude = new Set(args.excluded ?? []);
  return combos
    .filter((axisValues) => !exclude.has(JSON.stringify(axisValues)))
    .map((axisValues) => ({
      axisValues,
      sku: generateSku({ baseSku: args.baseSku, axisValues, pattern: args.pattern ?? null, axisOrder: cleaned.map((a) => a.key) }),
    }));
}

/**
 * Reverserer en variant-liste til akse-spec. Brukes når matrise-editoren
 * åpnes for et produkt som allerede har varianter — vi vil vise de
 * eksisterende verdiene som forhåndsvalgte sjekkbokser. Bevarer rekkefølgen
 * verdiene først forekommer i input.
 */
export function collapseMatrix(variants: Array<{ axisValues?: Record<string, string> | null; attributes?: Record<string, unknown> | null }>): MatrixAxis[] {
  const order: string[] = [];
  const seen = new Map<string, string[]>();
  for (const v of variants) {
    const av = (v.axisValues ?? v.attributes ?? {}) as Record<string, unknown>;
    for (const [k, val] of Object.entries(av)) {
      if (typeof val !== "string") continue;
      if (!seen.has(k)) { seen.set(k, []); order.push(k); }
      const list = seen.get(k)!;
      if (!list.includes(val)) list.push(val);
    }
  }
  return order.map((k) => ({ key: k, values: seen.get(k) ?? [] }));
}

/**
 * Deterministisk SKU. Mønster-tokens:
 *   {base}, {sku}        → baseSku
 *   {<axisKey>}          → slugified axisValues[axisKey]
 * Ukjente tokens beholdes literalt. Default mønster bygger
 * `{base}-{val1}-{val2}-...` i `axisOrder`-rekkefølge.
 */
export function generateSku(args: {
  baseSku: string;
  axisValues: Record<string, string>;
  pattern?: string | null;
  axisOrder?: string[];
}): string {
  const base = args.baseSku.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 20) || "PROD";
  if (args.pattern) {
    return args.pattern.replace(/\{([a-zA-Z0-9_]+)\}/g, (_m, key) => {
      if (key === "base" || key === "sku") return base;
      const val = args.axisValues[key];
      return val ? slugifyToken(val).toUpperCase() : `{${key}}`;
    });
  }
  const order = args.axisOrder ?? Object.keys(args.axisValues);
  const parts = order.map((k) => slugifyToken(args.axisValues[k] ?? "").toUpperCase()).filter(Boolean);
  return parts.length === 0 ? base : `${base}-${parts.join("-")}`;
}

export async function applyMatrixToProduct(args: {
  productId: string;
  axes: VariantAxis[];
  defaultPriceOre?: number;
  defaultInventoryQty?: number;
}): Promise<{ created: number; existing: number; combos: GeneratedCombo[] }> {
  const [p] = await db.select().from(products).where(eq(products.id, args.productId)).limit(1);
  if (!p) throw new Error("Product not found");
  const baseSku = p.slug.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10) || "PROD";
  const combos = generateCombinations(args.axes, baseSku);
  if (combos.length === 0) return { created: 0, existing: 0, combos: [] };

  const existing = await db.select({ sku: productVariants.sku })
    .from(productVariants).where(eq(productVariants.productId, args.productId));
  const existingSkus = new Set(existing.map((r) => r.sku));
  let created = 0;
  let alreadyThere = 0;

  for (let i = 0; i < combos.length; i++) {
    const c = combos[i];
    if (existingSkus.has(c.suggestedSku)) {
      alreadyThere++;
      continue;
    }
    try {
      await db.insert(productVariants).values({
        productId: args.productId,
        sku: c.suggestedSku,
        name: c.suggestedName,
        priceOre: args.defaultPriceOre ?? p.basePriceOre ?? null,
        currency: p.currency,
        attributes: c.axisValues,
        sortOrder: i,
      } as typeof productVariants.$inferInsert);
      // axis_values + inventory_qty kolonner finnes via ensure-script.
      await db.execute(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (await import("drizzle-orm")).sql`
          UPDATE product_variants
          SET axis_values = ${JSON.stringify(c.axisValues)}::jsonb,
              inventory_qty = ${args.defaultInventoryQty ?? 0}
          WHERE product_id = ${args.productId} AND sku = ${c.suggestedSku}
        `,
      );
      created++;
    } catch (err) {
      // Unique-conflict fra SKU på tvers av produkter — hopp.
      if (!String(err).includes("unique")) throw err;
      alreadyThere++;
    }
  }
  return { created, existing: alreadyThere, combos };
}

export async function bulkUpdateVariants(args: {
  productId: string;
  filter: Record<string, string>; // f.eks. {"Størrelse":"L"}
  patch: Partial<{ priceOre: number; inventoryQty: number; status: string }>;
}): Promise<number> {
  const all: ProductVariant[] = await db.select().from(productVariants)
    .where(eq(productVariants.productId, args.productId));
  let updated = 0;
  for (const v of all) {
    const attrs = (v.attributes ?? {}) as Record<string, string>;
    const matches = Object.entries(args.filter).every(([k, val]) => attrs[k] === val);
    if (!matches) continue;
    const patch: Partial<typeof productVariants.$inferInsert> = {};
    if (args.patch.priceOre !== undefined) patch.priceOre = args.patch.priceOre;
    if (Object.keys(patch).length > 0) {
      await db.update(productVariants).set({ ...patch, updatedAt: new Date() })
        .where(and(eq(productVariants.id, v.id)));
    }
    if (args.patch.inventoryQty !== undefined || args.patch.status !== undefined) {
      const sql = (await import("drizzle-orm")).sql;
      await db.execute(sql`
        UPDATE product_variants SET
          ${args.patch.inventoryQty !== undefined ? sql`inventory_qty = ${args.patch.inventoryQty},` : sql``}
          ${args.patch.status !== undefined ? sql`status = ${args.patch.status},` : sql``}
          updated_at = now()
        WHERE id = ${v.id}
      `);
    }
    updated++;
  }
  return updated;
}
