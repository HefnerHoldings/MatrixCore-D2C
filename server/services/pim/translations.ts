// Task #2296 — Multi-language felter med AI-oversettelse.
//
// `setTranslation()` upserter en (product, locale, field, value)-rad.
// `aiTranslate()` kaller GPT-4o-mini for hver target-locale og
// upserter med source='ai' så admin kan filtrere "trenger review".
import { eq, and } from "drizzle-orm";
import { db } from "../../db";
import {
  productTranslations,
  PRODUCT_TRANSLATABLE_FIELDS,
  type ProductTranslatableField,
  products,
} from "@shared/schema";
import { logger } from "../../logger";
import OpenAI from "openai";

const TAG = "PIM/Translations";
const MODEL = "gpt-4o-mini";

function clientOrNull(): OpenAI | null {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  return new OpenAI({ apiKey: key });
}

export async function setTranslation(args: {
  productId: string; locale: string; field: ProductTranslatableField; value: string; source?: "manual" | "ai";
}) {
  const existing = await db.select().from(productTranslations)
    .where(and(
      eq(productTranslations.productId, args.productId),
      eq(productTranslations.locale, args.locale),
      eq(productTranslations.field, args.field),
    )).limit(1);
  if (existing[0]) {
    await db.update(productTranslations).set({
      value: args.value,
      source: args.source ?? "manual",
      reviewedAt: args.source === "manual" ? new Date() : null,
      updatedAt: new Date(),
    }).where(eq(productTranslations.id, existing[0].id));
    return existing[0].id;
  }
  const [row] = await db.insert(productTranslations).values({
    productId: args.productId,
    locale: args.locale,
    field: args.field,
    value: args.value,
    source: args.source ?? "manual",
    reviewedAt: args.source === "manual" ? new Date() : null,
  }).returning();
  return row.id;
}

export async function listTranslations(productId: string) {
  return db.select().from(productTranslations).where(eq(productTranslations.productId, productId));
}

export async function aiTranslate(args: {
  productId: string;
  fromLocale: string;
  toLocales: string[];
  fields?: ProductTranslatableField[];
}): Promise<{ translated: number; skipped: number; errors: string[] }> {
  const client = clientOrNull();
  const errors: string[] = [];
  if (!client) {
    return { translated: 0, skipped: 0, errors: ["OPENAI_API_KEY mangler"] };
  }
  const [p] = await db.select().from(products).where(eq(products.id, args.productId)).limit(1);
  if (!p) return { translated: 0, skipped: 0, errors: ["Product not found"] };

  const fields = args.fields ?? (PRODUCT_TRANSLATABLE_FIELDS as readonly ProductTranslatableField[]).slice();
  // Hent kilde-verdier: fra master (nb-default) eller fra translations for fromLocale.
  const sourceRows = await db.select().from(productTranslations)
    .where(and(eq(productTranslations.productId, args.productId), eq(productTranslations.locale, args.fromLocale)));
  const sourceMap = new Map<string, string>();
  for (const r of sourceRows) sourceMap.set(r.field, r.value);
  if (!sourceMap.has("name")) sourceMap.set("name", p.name);
  if (!sourceMap.has("description") && p.description) sourceMap.set("description", p.description);

  let translated = 0;
  let skipped = 0;

  for (const targetLocale of args.toLocales) {
    if (targetLocale === args.fromLocale) { skipped++; continue; }
    for (const field of fields) {
      const sourceText = sourceMap.get(field);
      if (!sourceText) { skipped++; continue; }
      try {
        const resp = await client.chat.completions.create({
          model: MODEL,
          temperature: 0.2,
          max_tokens: 600,
          messages: [
            {
              role: "system",
              content: `You translate product copy. Source locale: ${args.fromLocale}. Target locale: ${targetLocale}. Keep tone, formatting, and HTML intact. Reply with ONLY the translated text — no quotes, no commentary.`,
            },
            { role: "user", content: sourceText },
          ],
        });
        const out = (resp.choices[0]?.message?.content ?? "").trim();
        if (!out) { errors.push(`empty for ${targetLocale}.${field}`); continue; }
        await setTranslation({ productId: args.productId, locale: targetLocale, field, value: out, source: "ai" });
        translated++;
      } catch (err) {
        const msg = String(err instanceof Error ? err.message : err).slice(0, 200);
        errors.push(`${targetLocale}.${field}: ${msg}`);
        logger.warn(TAG, "translation failed", { locale: targetLocale, field, err: msg });
      }
    }
  }
  return { translated, skipped, errors };
}
