// Task #2439 — Attribut-validering som gates publish.
//
// Kjøres FØR transitionVersion('review') og ('published') i product-master.
// Slår opp tenant-ens product_attribute_schemas pr. category for å sjekke
// `required`-felter, og kjører kanal-spesifikke regler (Amazon krever
// GTIN på minst én variant; Google Shopping krever brand + image).
//
// Resultatet skrives til `product_attribute_validations` (alle gamle rader
// for samme versjon slettes først så lista alltid speiler siste kjøring).
// Returnerer `{ ok, errors, warnings }` — `ok=false` betyr publish blokkeres.
import { eq, and } from "drizzle-orm";
import { db } from "../../db";
import {
  products,
  productVariants,
  productAttributeSchemas,
  productAttributeValidations,
  productAssets,
} from "@shared/schema";
import { logger } from "../../logger";

const TAG = "PIM/AttributeValidator";

export interface ValidationIssue {
  field: string;
  channelKey: string | null;
  severity: "error" | "warning";
  message: string;
}

export interface ValidationReport {
  ok: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

interface AttrField {
  key: string;
  label: string;
  type: string;
  required?: boolean;
  enumValues?: string[];
}

/**
 * Hovedinngang. Kjøres pr. produkt — en versjon kan publiseres til flere
 * kanaler men master-validering er felles. `targetChannels` lar caller
 * legge til Amazon/Google-spesifikke regler (default: bare master).
 */
export async function validateProductForPublish(args: {
  productId: string;
  versionId?: string | null;
  /**
   * Versjons-payload som faktisk skal publiseres. Når dette er satt
   * (alltid fra `transitionVersion`) valideres snapshotet i stedet for
   * dagens products-rad — slik fanger vi feil i selve versjonen og kan
   * ikke "publisere" en gammel valid versjon mens products-raden har
   * blitt edit-rusken siden.
   */
  payload?: Record<string, unknown> | null;
  targetChannels?: string[];
}): Promise<ValidationReport> {
  const issues: ValidationIssue[] = [];
  const [p] = await db.select().from(products).where(eq(products.id, args.productId)).limit(1);
  if (!p) {
    return { ok: false, errors: [{ field: "*", channelKey: null, severity: "error", message: "Produkt ikke funnet" }], warnings: [] };
  }

  // Sannhetskilde: payload (når oppgitt), ellers products-raden. Fall-back
  // pr. felt så vi får tenantId/brandId/category/slug fra products selv om
  // payload mangler dem (snapshot kan være eldre enn skjemaet).
  const pl = (args.payload ?? {}) as Record<string, unknown>;
  const pick = <T,>(k: string, fb: T): T => (pl[k] === undefined ? fb : (pl[k] as T));
  const name = pick<string | null>("name", p.name);
  const slug = p.slug; // slug ligger ikke i snapshot — alltid products
  const basePriceOre = pick<number | null>("basePriceOre", p.basePriceOre ?? null);
  const description = pick<string | null>("description", p.description ?? null);
  const category = pick<string | null>("category", (p as { category?: string | null }).category ?? null);
  const attrs = pick<Record<string, unknown>>("attributes", (p.attributes ?? {}) as Record<string, unknown>);
  const variantsFromPayload = Array.isArray(pl.variants) ? (pl.variants as Array<Record<string, unknown>>) : null;

  // 1) Master-felter som alltid må finnes for å publisere.
  if (!name || name.trim().length < 2) {
    issues.push({ field: "name", channelKey: null, severity: "error", message: "Navn må være minst 2 tegn" });
  }
  if (!slug || slug.trim().length < 2) {
    issues.push({ field: "slug", channelKey: null, severity: "error", message: "Slug må være satt" });
  }
  if (basePriceOre == null || basePriceOre <= 0) {
    issues.push({ field: "basePriceOre", channelKey: null, severity: "error", message: "Pris må være satt (i øre, > 0)" });
  }
  if (!description || description.trim().length < 10) {
    issues.push({ field: "description", channelKey: null, severity: "warning", message: "Beskrivelse er kort eller mangler — anbefales minst 10 tegn" });
  }

  // 2) Kategori-spesifikt attribut-skjema (tenant-eid).
  if (p.tenantId && category) {
    const [schema] = await db.select().from(productAttributeSchemas).where(and(
      eq(productAttributeSchemas.tenantId, p.tenantId),
      eq(productAttributeSchemas.category, category),
    )).limit(1);
    if (schema) {
      const fields = (schema.fields ?? []) as AttrField[];
      for (const f of fields) {
        if (!f.required) continue;
        const v = attrs[f.key];
        if (v === undefined || v === null || v === "") {
          issues.push({ field: `attributes.${f.key}`, channelKey: null, severity: "error", message: `Attributt "${f.label}" er påkrevd for kategori ${category}` });
        }
      }
    }
  }

  // 3) Minst én asset (gallery-rolle) for at publish skal være meningsfullt.
  const assetCount = Array.isArray(pl.assets)
    ? (pl.assets as unknown[]).length
    : (await db.select({ id: productAssets.id }).from(productAssets).where(eq(productAssets.productId, args.productId))).length;
  if (assetCount === 0) {
    issues.push({ field: "assets", channelKey: null, severity: "warning", message: "Ingen bilder koblet til produktet" });
  }

  // 4) Kanal-spesifikke regler — bruk variants fra payload når tilgjengelig.
  const channels = args.targetChannels ?? [];
  if (channels.includes("amazon")) {
    const variants = variantsFromPayload
      ?? (await db.select().from(productVariants).where(eq(productVariants.productId, args.productId)) as unknown as Array<Record<string, unknown>>);
    const hasGtin = variants.some((v) => {
      const gtin = (v.gtin as string | null | undefined) ?? (v.ean as string | null | undefined) ?? null;
      return typeof gtin === "string" && gtin.trim().length >= 8;
    });
    if (!hasGtin) {
      issues.push({ field: "variants.gtin", channelKey: "amazon", severity: "error", message: "Amazon krever GTIN/EAN på minst én variant" });
    }
  }
  if (channels.includes("google_shopping")) {
    if (!p.brandId) {
      issues.push({ field: "brandId", channelKey: "google_shopping", severity: "error", message: "Google Shopping krever at produktet er knyttet til et brand" });
    }
    if (assetCount === 0) {
      issues.push({ field: "assets", channelKey: "google_shopping", severity: "error", message: "Google Shopping krever minst ett bilde" });
    }
  }

  // 5) Persist — slett gamle rader for denne versjon+produkt og insert ny batch.
  try {
    await db.delete(productAttributeValidations).where(and(
      eq(productAttributeValidations.productId, args.productId),
      args.versionId ? eq(productAttributeValidations.versionId, args.versionId) : eq(productAttributeValidations.productId, args.productId),
    ));
    if (issues.length > 0) {
      await db.insert(productAttributeValidations).values(issues.map((i) => ({
        tenantId: p.tenantId ?? "unknown",
        brandId: p.brandId ?? null,
        productId: args.productId,
        versionId: args.versionId ?? null,
        channelKey: i.channelKey,
        field: i.field,
        severity: i.severity,
        message: i.message,
      })));
    }
  } catch (err) {
    logger.warn(TAG, "Kunne ikke persistere valideringsresultat", { err: String(err instanceof Error ? err.message : err).slice(0, 200) });
  }

  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");
  return { ok: errors.length === 0, errors, warnings };
}

export async function listValidationsForProduct(productId: string): Promise<typeof productAttributeValidations.$inferSelect[]> {
  return db.select().from(productAttributeValidations).where(eq(productAttributeValidations.productId, productId));
}
