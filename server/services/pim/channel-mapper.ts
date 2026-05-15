// Task #2296 — Channel field-mapping + required-field-validator.
//
// For hver kanal (google_shopping, meta_catalog, ...) har tenant en sett
// regler: hvilke kanal-felt som er required + hvor verdien hentes fra.
// `resolveProductForChannel()` bygger { field → value } ved å konsultere
// `product_channel_overrides` først, deretter `product_translations`,
// deretter master-feltet.
import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import {
  channelFieldMappings,
  productChannelOverrides,
  productTranslations,
  products,
  type ChannelFieldRule,
} from "@shared/schema";

export interface ResolvedProductForChannel {
  values: Record<string, string>;
  missingRequired: string[];
}

export const DEFAULT_GOOGLE_SHOPPING_RULES: ChannelFieldRule[] = [
  { field: "id", source: "master.id", required: true },
  { field: "title", source: "translation.{locale}.name", required: true, fallback: "master.name" },
  { field: "description", source: "translation.{locale}.description", required: true, fallback: "master.description" },
  { field: "link", source: "computed.product_url", required: true },
  { field: "image_link", source: "computed.primary_image_url", required: true },
  { field: "availability", source: "computed.availability", required: true },
  { field: "price", source: "computed.price", required: true },
  { field: "brand", source: "computed.brand_name", required: true },
  { field: "gtin", source: "master.attributes.gtin", required: false },
  { field: "mpn", source: "master.slug", required: false },
  { field: "google_product_category", source: "master.category", required: false },
];

export const DEFAULT_META_CATALOG_RULES: ChannelFieldRule[] = [
  { field: "id", source: "master.id", required: true },
  { field: "title", source: "translation.{locale}.name", required: true, fallback: "master.name" },
  { field: "description", source: "translation.{locale}.description", required: true, fallback: "master.description" },
  { field: "availability", source: "computed.availability", required: true },
  { field: "condition", source: "literal.new", required: true },
  { field: "price", source: "computed.price", required: true },
  { field: "link", source: "computed.product_url", required: true },
  { field: "image_link", source: "computed.primary_image_url", required: true },
  { field: "brand", source: "computed.brand_name", required: true },
];

export async function getChannelRules(args: {
  tenantId: string; channelKey: string; category?: string | null;
}): Promise<ChannelFieldRule[]> {
  const cat = args.category ?? "*";
  const candidates = await db.select().from(channelFieldMappings)
    .where(and(eq(channelFieldMappings.tenantId, args.tenantId), eq(channelFieldMappings.channelKey, args.channelKey)));
  const exact = candidates.find((c) => c.category === cat);
  const fallback = candidates.find((c) => c.category === "*");
  if (exact) return exact.rules as ChannelFieldRule[];
  if (fallback) return fallback.rules as ChannelFieldRule[];
  if (args.channelKey === "google_shopping") return DEFAULT_GOOGLE_SHOPPING_RULES;
  if (args.channelKey === "meta_catalog") return DEFAULT_META_CATALOG_RULES;
  return [];
}

export async function resolveProductForChannel(args: {
  productId: string;
  channelKey: string;
  locale: string;
  computed: Record<string, string>;
  /**
   * Reglene som gjelder for produktet. Hvis utelatt, slår vi opp regler
   * basert på produktets `category` slik at kategorispesifikke mappinger
   * faktisk får effekt (review #2: feed/preview brukte tidligere alltid
   * default-reglene fordi category ikke ble sendt inn).
   */
  rules?: ChannelFieldRule[];
  tenantId?: string;
}): Promise<ResolvedProductForChannel> {
  const [p] = await db.select().from(products).where(eq(products.id, args.productId)).limit(1);
  if (!p) return { values: {}, missingRequired: ["product_not_found"] };

  let rules = args.rules;
  if (!rules) {
    const tenantId = args.tenantId ?? (p as { tenantId?: string }).tenantId;
    if (!tenantId) return { values: {}, missingRequired: ["tenant_unknown"] };
    rules = await getChannelRules({
      tenantId,
      channelKey: args.channelKey,
      category: (p as { category?: string | null }).category ?? null,
    });
  }

  const [overrides, translations] = await Promise.all([
    db.select().from(productChannelOverrides)
      .where(and(eq(productChannelOverrides.productId, args.productId), eq(productChannelOverrides.channelKey, args.channelKey))),
    db.select().from(productTranslations).where(eq(productTranslations.productId, args.productId)),
  ]);

  const overrideMap = new Map(overrides.map((o) => [o.field, o.value]));
  const translationMap = new Map<string, string>();
  for (const t of translations) translationMap.set(`${t.locale}.${t.field}`, t.value);

  const values: Record<string, string> = {};
  const missing: string[] = [];

  const masterAttrs = ((p as { attributes?: Record<string, unknown> }).attributes ?? {}) as Record<string, unknown>;

  function readSource(src: string): string | null {
    const sourceWithLocale = src.replace("{locale}", args.locale);
    if (sourceWithLocale.startsWith("translation.")) {
      const key = sourceWithLocale.slice("translation.".length); // "<locale>.<field>"
      return translationMap.get(key) ?? null;
    }
    if (sourceWithLocale.startsWith("master.attributes.")) {
      const key = sourceWithLocale.slice("master.attributes.".length);
      const v = masterAttrs[key];
      return v == null ? null : String(v);
    }
    if (sourceWithLocale.startsWith("master.")) {
      const key = sourceWithLocale.slice("master.".length);
      const v = (p as Record<string, unknown>)[snakeToCamel(key)];
      return v == null ? null : String(v);
    }
    if (sourceWithLocale.startsWith("computed.")) {
      const key = sourceWithLocale.slice("computed.".length);
      return args.computed[key] ?? null;
    }
    if (sourceWithLocale.startsWith("literal.")) {
      return sourceWithLocale.slice("literal.".length);
    }
    return null;
  }

  for (const rule of rules) {
    if (overrideMap.has(rule.field)) {
      values[rule.field] = overrideMap.get(rule.field)!;
      continue;
    }
    let value = readSource(rule.source);
    if (!value && rule.fallback) value = readSource(rule.fallback);
    if (value) values[rule.field] = value;
    else if (rule.required) missing.push(rule.field);
  }
  return { values, missingRequired: missing };
}

function snakeToCamel(s: string): string {
  return s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
}

export async function setChannelOverride(args: {
  productId: string; channelKey: string; field: string; value: string;
}) {
  const existing = await db.select().from(productChannelOverrides).where(and(
    eq(productChannelOverrides.productId, args.productId),
    eq(productChannelOverrides.channelKey, args.channelKey),
    eq(productChannelOverrides.field, args.field),
  )).limit(1);
  if (existing[0]) {
    await db.update(productChannelOverrides).set({ value: args.value, updatedAt: new Date() })
      .where(eq(productChannelOverrides.id, existing[0].id));
    return existing[0].id;
  }
  const [row] = await db.insert(productChannelOverrides).values(args).returning();
  return row.id;
}

export async function deleteChannelOverride(productId: string, channelKey: string, field: string) {
  await db.delete(productChannelOverrides).where(and(
    eq(productChannelOverrides.productId, productId),
    eq(productChannelOverrides.channelKey, channelKey),
    eq(productChannelOverrides.field, field),
  ));
}
