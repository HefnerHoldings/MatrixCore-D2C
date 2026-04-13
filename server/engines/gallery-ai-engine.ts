import { routeModelCall, parseJsonObject } from "./model-router";
import { db } from "../db";
import { brandGalleryAssets } from "@shared/schema";
import { eq, and } from "drizzle-orm";
import type { AiAnalysisResult } from "@shared/schema";

export async function analyzeAsset(assetId: string): Promise<AiAnalysisResult> {
  const [asset] = await db.select().from(brandGalleryAssets).where(eq(brandGalleryAssets.id, assetId));
  if (!asset) throw new Error("Asset not found");

  const isVideo = asset.mimeType?.startsWith("video/");

  const prompt = `Du er en ekspert bildanalytiker for et brand-galleri. Analyser dette ${isVideo ? "videoen" : "bildet"}.

Bilde-URL: ${asset.url}
Filnavn: ${asset.name}
MIME-type: ${asset.mimeType || "ukjent"}
Dimensjoner: ${asset.width || "?"}x${asset.height || "?"} piksler
Filstørrelse: ${asset.fileSize ? Math.round(asset.fileSize / 1024) + " KB" : "ukjent"}

Kategorier tilgjengelig:
- product (flaske-front, lokk, tablett, etikett, innpakning)
- studio (pack-shot, flatlay, beauty)
- lifestyle (in-use, morgen, sol, strand, trening)
- rendered (ai-generert, mockup)
- logo (primær, sekundær, ikon)
- graphic (social, banner, print)
- video (produkt, testimonial, how-to, stories)
- other

Returner BARE gyldig JSON:
{
  "suggestedCategory": "en av kategoriene over",
  "suggestedSubCategory": "en relevant underkategori",
  "suggestedTags": ["relevante", "tagger", "minimum 5"],
  "objectsDetected": ["objekter", "som", "er", "synlige"],
  "dominantColors": ["#hex1", "#hex2", "#hex3"],
  "qualityScore": 0-100,
  "qualityDetails": {
    "resolution": "god/middels/lav basert på dimensjoner",
    "sharpness": "skarp/middels/uskarp basert på filnavn og type",
    "composition": "vurdering av komposisjon"
  },
  "description": "Kort beskrivelse av bildeinnholdet"
}`;

  try {
    const response = await routeModelCall({
      tier: "default",
      systemPrompt: "Du er ekspert på bildeanalyse og brand asset-kategorisering. Analyser basert på tilgjengelig metadata og filnavn. Returner kun gyldig JSON.",
      userPrompt: prompt,
    });

    const parsed = parseJsonObject(response.text);

    const result: AiAnalysisResult = {
      suggestedCategory: (parsed.suggestedCategory as string) || undefined,
      suggestedSubCategory: (parsed.suggestedSubCategory as string) || undefined,
      suggestedTags: (parsed.suggestedTags as string[]) || [],
      objectsDetected: (parsed.objectsDetected as string[]) || [],
      dominantColors: (parsed.dominantColors as string[]) || [],
      qualityScore: typeof parsed.qualityScore === "number" ? parsed.qualityScore : undefined,
      qualityDetails: parsed.qualityDetails as AiAnalysisResult["qualityDetails"],
      description: (parsed.description as string) || undefined,
    };

    await db.update(brandGalleryAssets)
      .set({
        aiAnalysis: result,
        qualityScore: result.qualityScore ?? null,
        dominantColors: result.dominantColors || [],
      })
      .where(eq(brandGalleryAssets.id, assetId));

    return result;
  } catch (error) {
    console.error("AI analysis failed for asset:", assetId, error);
    throw error;
  }
}

export async function applyAiSuggestions(assetId: string): Promise<void> {
  const [asset] = await db.select().from(brandGalleryAssets).where(eq(brandGalleryAssets.id, assetId));
  if (!asset || !asset.aiAnalysis) throw new Error("Asset not found or not analyzed");

  const analysis = asset.aiAnalysis as AiAnalysisResult;
  const updates: Record<string, unknown> = {};

  if (analysis.suggestedCategory) updates.category = analysis.suggestedCategory;
  if (analysis.suggestedSubCategory) updates.subCategory = analysis.suggestedSubCategory;
  if (analysis.suggestedTags && analysis.suggestedTags.length > 0) {
    const existingTags = (asset.tags as string[]) || [];
    const merged = [...new Set([...existingTags, ...analysis.suggestedTags])];
    updates.tags = merged;
  }
  if (analysis.dominantColors) updates.dominantColors = analysis.dominantColors;
  if (analysis.qualityScore !== undefined) updates.qualityScore = analysis.qualityScore;

  if (Object.keys(updates).length > 0) {
    await db.update(brandGalleryAssets)
      .set(updates as any)
      .where(eq(brandGalleryAssets.id, assetId));
  }
}

export async function setCanonicalReference(
  assetId: string,
  productId: string,
  angle: string
): Promise<void> {
  const [asset] = await db.select()
    .from(brandGalleryAssets)
    .where(and(
      eq(brandGalleryAssets.id, assetId),
      eq(brandGalleryAssets.productId, productId)
    ))
    .limit(1);

  if (!asset) {
    throw new Error(`Asset ${assetId} does not belong to product ${productId}`);
  }

  await db.update(brandGalleryAssets)
    .set({ canonicalReference: false, canonicalAngle: null })
    .where(
      and(
        eq(brandGalleryAssets.productId, productId),
        eq(brandGalleryAssets.canonicalAngle, angle)
      )
    );

  await db.update(brandGalleryAssets)
    .set({ canonicalReference: true, canonicalAngle: angle })
    .where(eq(brandGalleryAssets.id, assetId));
}

export async function removeCanonicalReference(assetId: string): Promise<void> {
  await db.update(brandGalleryAssets)
    .set({ canonicalReference: false, canonicalAngle: null })
    .where(eq(brandGalleryAssets.id, assetId));
}

export async function getCanonicalAssets(productId: string) {
  return db.select().from(brandGalleryAssets)
    .where(
      and(
        eq(brandGalleryAssets.productId, productId),
        eq(brandGalleryAssets.canonicalReference, true)
      )
    );
}
