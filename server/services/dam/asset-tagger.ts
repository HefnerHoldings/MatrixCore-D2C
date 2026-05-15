// Task #2296 / #2439 — AI-tagging + alt-text via pluggbar adapter.
//
// Tynn fasade rundt dam-tagger-adapter.ts. Beholder samme signatur som
// før så eksisterende kallsteder (admin-dam-routes, asset-uploader's
// fire-and-forget) fortsatt fungerer mens den nye worker-pipelinen
// (asset-tag-worker.ts) overtar i bakgrunnen.
import { eq } from "drizzle-orm";
import { db } from "../../db";
import { assets, assetEmbeddings } from "@shared/schema";
import { sql } from "drizzle-orm";
import { logger } from "../../logger";
import { getTaggerAdapter } from "./dam-tagger-adapter";

const TAG = "DAM/AssetTagger";

export interface TagResult {
  tags: string[];
  altText: string;
}

export async function tagAsset(args: {
  assetId: string;
  imageUrl: string;
  locale?: string;
  productContext?: string;
  adapterName?: string;
}): Promise<TagResult | null> {
  const adapter = getTaggerAdapter(args.adapterName);
  if (!adapter.isAvailable() && adapter.name !== "clip-stub") {
    logger.info(TAG, "Ingen tagger-adapter tilgjengelig — hopper over");
    return null;
  }
  const locale = args.locale ?? "nb";
  try {
    const out = await adapter.tag({ imageUrl: args.imageUrl, locale, productContext: args.productContext });
    if (out.tags.length === 0 && !out.altText) return null;

    const [existing] = await db.select().from(assets).where(eq(assets.id, args.assetId)).limit(1);
    const altMap = (existing?.altTextTranslations ?? {}) as Record<string, string>;
    if (out.altText) altMap[locale] = out.altText;
    await db.update(assets).set({
      aiTags: out.tags,
      altTextTranslations: altMap,
      aiTaggedAt: new Date(),
      updatedAt: new Date(),
    } as Partial<typeof assets.$inferInsert>).where(eq(assets.id, args.assetId));

    if (existing && out.embedding.length > 0) {
      await db.execute(sql`
        INSERT INTO asset_embeddings (asset_id, tenant_id, brand_id, model, embedding, dim)
        VALUES (${existing.id}, ${existing.tenantId}, ${existing.brandId ?? null}, ${out.embeddingModel}, ${JSON.stringify(out.embedding)}::jsonb, ${out.embedding.length})
        ON CONFLICT (asset_id) DO UPDATE SET
          model = EXCLUDED.model, embedding = EXCLUDED.embedding, dim = EXCLUDED.dim, created_at = now()
      `);
    }

    return { tags: out.tags, altText: out.altText };
  } catch (err) {
    logger.warn(TAG, "tagAsset feilet", { err: String(err instanceof Error ? err.message : err).slice(0, 200) });
    return null;
  }
}

// Re-eksport for tester som vil registrere mock-adaptere.
export { registerTaggerAdapter, getTaggerAdapter } from "./dam-tagger-adapter";
// Fjern advarsel om ubrukt import i produksjons-build (assetEmbeddings
// brukes i raw SQL ovenfor; importen er der så Drizzle-treet inkluderer
// tabellen i typing-graphen).
void assetEmbeddings;
