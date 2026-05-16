// Task #2296 — Variant-matrise.
//
// Definer akser ([{name:"Størrelse", values:["S","M","L"]}, {name:"Farge", values:["Rød","Blå"]}])
// → genererer kartesisk produkt av kombinasjoner. Hver kombinasjon blir en
// `product_variants`-rad med deterministisk SKU (slug-suffiks) og lagret
// `axis_values` jsonb. Eksisterende varianter beholdes (idempotent på SKU).
import { eq, and, inArray, ne, notInArray, sql } from "drizzle-orm";
import { db } from "../../db";
import { productVariants, products, type ProductVariant } from "@shared/schema";
import { logAuditSystem } from "../../audit";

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

// =====================================================================
// Task #2496 — SKU/EAN konflikt-validering på tvers av tenant.
// Kjøres FØR save i variant-matrise-editoren. Returnerer per-rad
// status så UI kan markere de spesifikke radene som kolliderer i stedet
// for kun å vise en generisk "kunne ikke lagre"-feil. Ekskluderer
// SKU-er på samme produkt så pre-existing rader ikke flagges som konflikt
// med seg selv.
// =====================================================================
export interface SkuValidationCandidate {
  sku: string;
  ean?: string | null;
  /** Brukes ikke for konflikt-sjekk; kun ekko til UI for radmatching. */
  rowKey?: string;
}

export interface SkuValidationResult {
  ok: boolean;
  conflicts: Array<{
    rowKey?: string;
    sku: string;
    ean?: string | null;
    /** Hvilket felt kolliderer: 'sku' (annet produkt) | 'sku_local' (duplikat
     *  i samme batch) | 'ean'. */
    kind: "sku" | "sku_local" | "ean";
    conflictWith: { productId: string | null; sku: string };
  }>;
}

export async function validateSkuConflicts(args: {
  tenantId: string;
  productId: string;
  candidates: SkuValidationCandidate[];
  /**
   * Variant-IDer som SKAL ekskluderes fra konflikt-sjekk (typisk: variantene
   * som selv er under bulk-edit). Når omitted ekskluderes INGEN — da fanger
   * vi også same-product cross-variant kollisjoner (f.eks. variant V1
   * prøver å sette SKU til V2's SKU på samme produkt).
   */
  excludeVariantIds?: string[];
}): Promise<SkuValidationResult> {
  const conflicts: SkuValidationResult["conflicts"] = [];
  if (args.candidates.length === 0) return { ok: true, conflicts };

  // 1) Lokale duplikater i selve batchen.
  const seenSku = new Map<string, SkuValidationCandidate>();
  const seenEan = new Map<string, SkuValidationCandidate>();
  for (const c of args.candidates) {
    if (!c.sku || !c.sku.trim()) continue;
    const sku = c.sku.trim();
    if (seenSku.has(sku)) {
      conflicts.push({ rowKey: c.rowKey, sku, ean: c.ean ?? null, kind: "sku_local", conflictWith: { productId: args.productId, sku } });
    } else {
      seenSku.set(sku, c);
    }
    if (c.ean && c.ean.trim()) {
      const ean = c.ean.trim();
      if (seenEan.has(ean)) {
        conflicts.push({ rowKey: c.rowKey, sku, ean, kind: "ean", conflictWith: { productId: args.productId, sku: seenEan.get(ean)!.sku } });
      } else {
        seenEan.set(ean, c);
      }
    }
  }

  // 2) SKU-/EAN-kollisjon innenfor samme tenant. Vi ekskluderer kun de
  // spesifikke variant-ID-ene som er under edit (egen rad) — IKKE hele
  // produktet — slik at en variant V1 som prøver å overta V2's SKU på
  // samme produkt fortsatt fanges opp før save.
  const skus = Array.from(seenSku.keys());
  const eans = Array.from(seenEan.keys());
  const excludeIds = args.excludeVariantIds ?? [];
  const notSelf = excludeIds.length > 0
    ? notInArray(productVariants.id, excludeIds)
    : sql`true`;
  if (skus.length > 0) {
    const skuClashes = await db.select({
      sku: productVariants.sku,
      productId: productVariants.productId,
      tenantId: products.tenantId,
    })
      .from(productVariants)
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(and(
        inArray(productVariants.sku, skus),
        eq(products.tenantId, args.tenantId),
        notSelf,
      ));
    for (const row of skuClashes) {
      const cand = seenSku.get(row.sku);
      conflicts.push({
        rowKey: cand?.rowKey,
        sku: row.sku,
        ean: cand?.ean ?? null,
        kind: "sku",
        conflictWith: { productId: row.productId, sku: row.sku },
      });
    }
  }
  if (eans.length > 0) {
    // EAN er et nullable text-felt på product_variants.
    const eanClashes = await db.select({
      ean: productVariants.ean,
      sku: productVariants.sku,
      productId: productVariants.productId,
    })
      .from(productVariants)
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(and(
        inArray(productVariants.ean, eans),
        eq(products.tenantId, args.tenantId),
        notSelf,
      ));
    for (const row of eanClashes) {
      if (!row.ean) continue;
      const cand = seenEan.get(row.ean);
      conflicts.push({
        rowKey: cand?.rowKey,
        sku: cand?.sku ?? "",
        ean: row.ean,
        kind: "ean",
        conflictWith: { productId: row.productId, sku: row.sku },
      });
    }
  }

  return { ok: conflicts.length === 0, conflicts };
}

// =====================================================================
// Task #2496 — Per-rad bulk-update for variant-matrise-editoren.
// `bulkUpdateVariants` (filter-basert) er fortsatt nyttig for "alle med
// Størrelse=L"-operasjoner. Denne tar en eksplisitt liste med
// (variantId, patch) — det matcher hvordan UI-en sender bulk-endringer
// fra Excel-paste / kolonne-edit. Skriver én audit-rad pr. variant
// (ikke pr. batch) så vi kan svare "hvem endret prisen på SKU X".
// =====================================================================
export interface BulkRowPatch {
  variantId: string;
  sku?: string;
  ean?: string | null;
  priceOre?: number | null;
  inventoryQty?: number | null;
  status?: string;
}

export async function bulkUpdateVariantsByIds(args: {
  tenantId: string;
  productId: string;
  rows: BulkRowPatch[];
  actorId: string | null;
}): Promise<{ updated: number; skipped: number; conflicts: SkuValidationResult["conflicts"] }> {
  if (args.rows.length === 0) return { updated: 0, skipped: 0, conflicts: [] };

  const ids = args.rows.map((r) => r.variantId);
  const existing = await db.select().from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(and(inArray(productVariants.id, ids), eq(products.tenantId, args.tenantId), eq(productVariants.productId, args.productId)));
  const byId = new Map(existing.map((r) => [r.product_variants.id, r.product_variants]));

  // Pre-validate SKU-/EAN-konflikter. Vi sender ALLE batch-rader inn i
  // candidates med deres FINAL intended SKU/EAN (uendrede felter beholder
  // current value). Slik fanger den lokale duplikat-sjekken (seenSku/
  // seenEan) også swap-mønstre der V1.sku←V2.sku og V2.sku←V1.sku ville
  // passert hver for seg, og excludeVariantIds=alle rader sørger for at
  // INGEN av dem treffer seg selv i DB-kollisjons-sjekken — kun ekte
  // søsken-/kryss-produkt-konflikter rapporteres.
  const candidates: SkuValidationCandidate[] = [];
  for (const r of args.rows) {
    const cur = byId.get(r.variantId);
    if (!cur) continue;
    candidates.push({
      rowKey: r.variantId,
      sku: r.sku ?? cur.sku,
      ean: r.ean !== undefined ? r.ean : cur.ean,
    });
  }
  if (candidates.length > 0) {
    const v = await validateSkuConflicts({
      tenantId: args.tenantId,
      productId: args.productId,
      candidates,
      excludeVariantIds: args.rows.map((r) => r.variantId),
    });
    if (!v.ok) return { updated: 0, skipped: args.rows.length, conflicts: v.conflicts };
  }

  // Atomisk: enten oppdaterer vi alle radene eller ingen. Hvis DB-en
  // likevel skulle finne en SKU-unique-konflikt (race vs. parallell
  // bulk-edit / direkte ALTER), rulles hele batchen tilbake og vi
  // returnerer 409 — aldri delvis-skrevet state.
  type AuditEntry = {
    variantId: string;
    before: Record<string, unknown>;
    after: Record<string, unknown>;
  };
  let auditEntries: AuditEntry[] = [];
  let updated = 0;
  let skipped = 0;
  try {
    await db.transaction(async (tx) => {
      auditEntries = [];
      updated = 0;
      skipped = 0;
      for (const r of args.rows) {
        const cur = byId.get(r.variantId);
        if (!cur) { skipped++; continue; }
        const before = {
          sku: cur.sku, ean: cur.ean, priceOre: cur.priceOre,
          inventoryQty: cur.inventoryQty, variantStatus: cur.variantStatus,
        };
        const patch: Partial<typeof productVariants.$inferInsert> = { updatedAt: new Date() };
        if (r.sku !== undefined) patch.sku = r.sku;
        if (r.ean !== undefined) patch.ean = r.ean;
        if (r.priceOre !== undefined) patch.priceOre = r.priceOre;
        if (r.inventoryQty !== undefined) patch.inventoryQty = r.inventoryQty;
        if (r.status !== undefined) patch.variantStatus = r.status;
        await tx.update(productVariants).set(patch).where(eq(productVariants.id, r.variantId));
        updated++;
        auditEntries.push({
          variantId: r.variantId,
          before,
          after: {
            sku: r.sku ?? cur.sku,
            ean: r.ean !== undefined ? r.ean : cur.ean,
            priceOre: r.priceOre !== undefined ? r.priceOre : cur.priceOre,
            inventoryQty: r.inventoryQty !== undefined ? r.inventoryQty : cur.inventoryQty,
            variantStatus: r.status ?? cur.variantStatus,
          },
        });
      }
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/unique|duplicate key/i.test(msg)) {
      return {
        updated: 0,
        skipped: args.rows.length,
        conflicts: [{
          sku: "", kind: "sku",
          conflictWith: { productId: null, sku: "" },
          rowKey: undefined,
        }],
      };
    }
    throw err;
  }

  // Audit-rader skrives ETTER commit slik at en rollback ikke etterlater
  // "spøkelse"-audit-rader om endringer som aldri ble persistert.
  for (const a of auditEntries) {
    await logAuditSystem({
      actor: args.actorId ? `admin:${args.actorId}` : "system",
      action: "pim_variant_bulk_update",
      entityType: "product_variant",
      entityId: a.variantId,
      details: { productId: args.productId, before: a.before, after: a.after },
    });
  }
  return { updated, skipped, conflicts: [] };
}

export async function bulkUpdateVariants(args: {
  productId: string;
  filter: Record<string, string>; // f.eks. {"Størrelse":"L"}
  patch: Partial<{ priceOre: number; inventoryQty: number; status: string }>;
  actorId?: string | null;
}): Promise<number> {
  const all: ProductVariant[] = await db.select().from(productVariants)
    .where(eq(productVariants.productId, args.productId));
  let updated = 0;
  const audited: Array<{ id: string; before: Record<string, unknown>; after: Record<string, unknown> }> = [];
  for (const v of all) {
    const attrs = (v.attributes ?? {}) as Record<string, string>;
    const matches = Object.entries(args.filter).every(([k, val]) => attrs[k] === val);
    if (!matches) continue;
    const before = { priceOre: v.priceOre, inventoryQty: v.inventoryQty, variantStatus: v.variantStatus };
    const patch: Partial<typeof productVariants.$inferInsert> = { updatedAt: new Date() };
    if (args.patch.priceOre !== undefined) patch.priceOre = args.patch.priceOre;
    if (args.patch.inventoryQty !== undefined) patch.inventoryQty = args.patch.inventoryQty;
    if (args.patch.status !== undefined) patch.variantStatus = args.patch.status;
    await db.update(productVariants).set(patch).where(eq(productVariants.id, v.id));
    updated++;
    audited.push({
      id: v.id, before,
      after: {
        priceOre: args.patch.priceOre ?? v.priceOre,
        inventoryQty: args.patch.inventoryQty ?? v.inventoryQty,
        variantStatus: args.patch.status ?? v.variantStatus,
      },
    });
  }
  for (const a of audited) {
    await logAuditSystem({
      actor: args.actorId ? `admin:${args.actorId}` : "system",
      action: "pim_variant_bulk_update",
      entityType: "product_variant",
      entityId: a.id,
      details: { productId: args.productId, filter: args.filter, before: a.before, after: a.after },
    });
  }
  return updated;
}
