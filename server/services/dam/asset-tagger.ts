// Task #2296 — AI-tagging + alt-text via GPT-4o vision.
//
// Best-effort: hvis OPENAI_API_KEY mangler eller kallet feiler returnerer
// vi `null`. Resultatet skrives til `assets.ai_tags`,
// `assets.alt_text_translations[locale]` og `assets.ai_tagged_at`.
import OpenAI from "openai";
import { eq } from "drizzle-orm";
import { db } from "../../db";
import { assets } from "@shared/schema";
import { logger } from "../../logger";

const TAG = "DAM/AssetTagger";

function clientOrNull(): OpenAI | null {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  return new OpenAI({ apiKey: key });
}

export interface TagResult {
  tags: string[];
  altText: string;
}

export async function tagAsset(args: {
  assetId: string;
  imageUrl: string; // absolutt URL eller /public-objects/...
  locale?: string;
  productContext?: string;
}): Promise<TagResult | null> {
  const client = clientOrNull();
  if (!client) {
    logger.info(TAG, "OPENAI_API_KEY mangler — hopper over AI-tagging");
    return null;
  }

  const locale = args.locale ?? "nb";
  const langName = locale === "nb" || locale === "no" ? "Norwegian (Bokmål)"
    : locale === "en" ? "English"
    : locale === "sv" ? "Swedish"
    : locale === "da" ? "Danish"
    : locale;

  const fullUrl = args.imageUrl.startsWith("/")
    ? `${process.env.STOREFRONT_PUBLIC_URL ?? "http://localhost:5000"}${args.imageUrl}`
    : args.imageUrl;

  try {
    const resp = await client.chat.completions.create({
      model: "gpt-4o",
      max_tokens: 400,
      temperature: 0.2,
      messages: [
        {
          role: "system",
          content: `You analyze product photography. Reply with strict JSON: {"tags": string[], "alt_text": string}. tags = up to 12 single-word lowercase descriptors (objects, colors, scene, mood). alt_text in ${langName}, max 140 chars, describes the image for screen readers and SEO.`,
        },
        {
          role: "user",
          content: [
            { type: "text", text: args.productContext ? `Product context: ${args.productContext}` : "Analyze this image." },
            { type: "image_url", image_url: { url: fullUrl } },
          ],
        },
      ],
      response_format: { type: "json_object" },
    });
    const raw = resp.choices[0]?.message?.content ?? "";
    const parsed = JSON.parse(raw) as { tags?: unknown; alt_text?: unknown };
    const tags = Array.isArray(parsed.tags) ? parsed.tags.filter((t) => typeof t === "string").slice(0, 12) : [];
    const altText = typeof parsed.alt_text === "string" ? parsed.alt_text.slice(0, 140) : "";

    // Persistere.
    const [existing] = await db.select().from(assets).where(eq(assets.id, args.assetId)).limit(1);
    const altMap = (existing?.altTextTranslations ?? {}) as Record<string, string>;
    altMap[locale] = altText;
    await db.update(assets).set({
      aiTags: tags,
      altTextTranslations: altMap,
      aiTaggedAt: new Date(),
      updatedAt: new Date(),
    } as Partial<typeof assets.$inferInsert>).where(eq(assets.id, args.assetId));

    return { tags, altText };
  } catch (err) {
    logger.warn(TAG, "tagAsset feilet", { err: String(err instanceof Error ? err.message : err).slice(0, 200) });
    return null;
  }
}
