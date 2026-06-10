import OpenAI from "openai";
import { db } from "../db";
import { eq, desc, and } from "drizzle-orm";
import {
  imageLog,
  imageVariants,
  pipelineSettings,
  articles,
  products,
  productProfiles,
  IMAGE_MOTIF_CATEGORIES,
  IMAGE_COMPOSITIONS,
  IMAGE_LIGHTINGS,
  IMAGE_COLOR_TONES,
} from "@shared/schema";
import type {
  ImageLog,
  ImageVariant,
  ImageMotifCategory,
  ImageComposition,
  ImageLighting,
  ImageColorTone,
} from "@shared/schema";
import { callAI } from "../anthropic/client";
import { routeModelCall, parseJsonObject } from "./model-router";

const EMBEDDING_MODEL = "text-embedding-3-small";

export interface ArticleSection {
  index: number;
  heading: string;
  body: string;
  widgetMatch?: { fullMatch: string; query: string; alt: string; caption: string; position: number };
}

export interface VariantCandidate {
  prompt: string;
  description: string;
  imageBuffer: Buffer;
  contentType: string;
  embedding: number[] | null;
  similarityWarning: number | null;
  costNok: number;
}

export interface CriticScore {
  brandFit: number;
  authenticity: number;
  relevance: number;
  overall: number;
  reason: string;
}

export interface PlannedVariant {
  candidate: VariantCandidate;
  imageUrl: string;
  altText: string;
  score: CriticScore;
  isSelected: boolean;
}

export interface SectionPlan {
  index: number;
  heading: string;
  isHero: boolean;
  variants: PlannedVariant[];
  selectedIndex: number;
}

export interface ArticleImagePlan {
  articleId: string;
  sections: SectionPlan[];
  totalCostNok: number;
}

export function parseArticleSections(html: string): ArticleSection[] {
  const sections: ArticleSection[] = [];
  const h2Regex = /<h2[^>]*>([\s\S]*?)<\/h2>/gi;
  const matches: { idx: number; heading: string; pos: number }[] = [];
  let m: RegExpExecArray | null;
  let idx = 0;
  while ((m = h2Regex.exec(html)) !== null) {
    const heading = m[1].replace(/<[^>]*>/g, "").trim();
    matches.push({ idx, heading, pos: m.index });
    idx++;
  }
  if (matches.length === 0) return sections;

  for (let i = 0; i < matches.length; i++) {
    const start = matches[i].pos;
    const end = i + 1 < matches.length ? matches[i + 1].pos : html.length;
    const sectionHtml = html.slice(start, end);
    const widgetMatch = parseSectionWidget(sectionHtml, start);
    const body = sectionHtml.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    sections.push({
      index: matches[i].idx,
      heading: matches[i].heading,
      body,
      widgetMatch,
    });
  }
  return sections;
}

function parseSectionWidget(
  sectionHtml: string,
  basePos: number,
): ArticleSection["widgetMatch"] | undefined {
  const re = /<div\s+data-widget="contextual-image"\s+data-query="([^"]*)"\s+data-alt="([^"]*)"\s+data-caption="([^"]*)"[^>]*><\/div>/i;
  const r = re.exec(sectionHtml);
  if (!r) return undefined;
  return {
    fullMatch: r[0],
    query: r[1],
    alt: r[2],
    caption: r[3],
    position: basePos + r.index,
  };
}

export async function getEmbedding(text: string): Promise<number[] | null> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey || !text || text.length < 5) return null;
  try {
    const openai = new OpenAI({ apiKey });
    const res = await openai.embeddings.create({
      model: EMBEDDING_MODEL,
      input: text.slice(0, 8000),
    });
    return res.data?.[0]?.embedding || null;
  } catch (err) {
    console.warn("[VisualEngineV2] Embedding generation failed:", err);
    return null;
  }
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

export function maxSimilarity(
  embedding: number[],
  recent: Array<{ embedding: number[] | null }>,
): number {
  let max = 0;
  for (const r of recent) {
    if (!r.embedding) continue;
    const sim = cosineSimilarity(embedding, r.embedding);
    if (sim > max) max = sim;
  }
  return max;
}

export async function getRecentImageEmbeddings(limit: number = 50): Promise<ImageLog[]> {
  try {
    return await db
      .select()
      .from(imageLog)
      .orderBy(desc(imageLog.createdAt))
      .limit(limit);
  } catch (err) {
    console.warn("[VisualEngineV2] Failed to fetch recent embeddings:", err);
    return [];
  }
}

export interface BrandContext {
  brandName: string;
  productName: string;
  productSummary: string;
  styleDirective: string;
  visualPriorityRule: string | null;
  audiences: string[];
  usps: string[];
}

export async function buildBrandContext(): Promise<BrandContext> {
  let styleDirective = "";
  try {
    const [settings] = await db.select().from(pipelineSettings).limit(1);
    styleDirective = settings?.imageStyleDirective || "";
  } catch {}

  let productName = "Ditt Produkt";
  let productSummary = "Naturlig betakaroten-kosttilskudd for sunn hud og solbrunhet.";
  let visualPriorityRule: string | null = null;
  let audiences: string[] = ["Norske kvinner 25-55"];
  let usps: string[] = [];
  try {
    const [product] = await db.select().from(products).where(eq(products.status, "active")).limit(1);
    if (product) {
      productName = product.name;
      productSummary = product.description || productSummary;
      const [profile] = await db
        .select()
        .from(productProfiles)
        .where(eq(productProfiles.productId, product.id))
        .limit(1);
      if (profile) {
        productSummary = profile.summary || productSummary;
        visualPriorityRule = profile.visualPriorityRule || null;
        audiences = (profile.audiences as string[]) || audiences;
        usps = (profile.usps as string[]) || [];
      }
    }
  } catch {}

  return {
    brandName: productName,
    productName,
    productSummary,
    styleDirective,
    visualPriorityRule,
    audiences,
    usps,
  };
}

export async function buildSectionPrompt(
  articleTitle: string,
  section: ArticleSection,
  brand: BrandContext,
  motifHint: string,
  isHero: boolean,
  variantSeed: number,
): Promise<string> {
  const seedAngles = [
    "wide environmental shot",
    "intimate close-up detail",
    "lifestyle moment with people interacting",
    "overhead flatlay composition",
    "candid documentary-style portrait",
  ];
  const angle = seedAngles[variantSeed % seedAngles.length];
  try {
    const aiResult = await callAI({
      model: "claude-sonnet-4-20250514",
      maxTokens: 350,
      messages: [{
        role: "user",
        content: `Du er art director for "${brand.brandName}" — ${brand.productSummary}

Lag en UNIK fotobeskrivelse for et AI-bildeverktøy.

ARTIKKEL: "${articleTitle}"
${isHero ? "BILDETYPE: HOVEDBILDE (hero)" : `SEKSJON H2: "${section.heading}"`}
SEKSJONSINNHOLD: "${section.body.slice(0, 600)}"

BRAND-DNA:
${brand.styleDirective ? `Stil: ${brand.styleDirective}` : ""}
${brand.audiences.length ? `Målgruppe: ${brand.audiences.join(", ")}` : ""}
${brand.usps.length ? `USP-er: ${brand.usps.slice(0, 3).join(", ")}` : ""}

VARIANT-VINKEL (variant ${variantSeed + 1}): ${angle}
MOTIVFOKUS: ${motifHint}

Krav:
- Beskriv en SPESIFIKK, UNIK scene som passer seksjonens tema
- Bruk variant-vinkelen tydelig: ${angle}
- Inkluder sted, tidspunkt, lys, handling, objekter, farger
- Bruk engelsk, 2-4 setninger
- Aldri nevn tekst/logo/watermark
- Ikke gjenta standardkomposisjoner

Svar KUN med bildebeskrivelsen.`,
      }],
    });
    const text = aiResult.text.trim();
    if (text.length > 20) return text;
  } catch (err) {
    console.warn("[VisualEngineV2] Section prompt generation failed:", err);
  }
  const fallbackTopic = section.heading || articleTitle;
  return `Editorial photograph illustrating "${fallbackTopic}". ${angle}. Authentic atmosphere, warm natural lighting, premium lifestyle aesthetic. ${motifHint}`;
}

export async function describeImageForEmbedding(prompt: string, sectionHeading: string): Promise<string> {
  try {
    const aiResult = await callAI({
      model: "claude-sonnet-4-20250514",
      maxTokens: 200,
      messages: [{
        role: "user",
        content: `Skriv en kompakt visuell signatur (1-3 setninger på engelsk) som beskriver scene-elementer i dette bildet for visuell similarity-matching. Inkluder hovedmotiv, mennesker (ant/alder/kjønn), miljø, fargepalett, lys, komposisjon. Ikke poetisk språk.

Seksjon: ${sectionHeading}
Bildebeskrivelse: ${prompt.slice(0, 600)}

Svar KUN med signaturen.`,
      }],
    });
    return aiResult.text.trim();
  } catch {
    return prompt.slice(0, 300);
  }
}

export async function criticScoreVariant(
  articleTitle: string,
  section: ArticleSection,
  brand: BrandContext,
  prompt: string,
  description: string,
  similarityWarning: number | null,
): Promise<CriticScore> {
  try {
    const response = await routeModelCall({
      tier: "critic" as any,
      systemPrompt: "Du er kritisk visuell kvalitetskontroll for redaksjonelle artikler. Returner kun gyldig JSON.",
      userPrompt: `Vurder denne bildebeskrivelsen mot brand og artikkel.

ARTIKKEL: "${articleTitle}"
SEKSJON: "${section.heading}"
SEKSJONSINNHOLD: "${section.body.slice(0, 400)}"

BRAND: ${brand.brandName} — ${brand.productSummary}
STIL: ${brand.styleDirective.slice(0, 300)}
${brand.visualPriorityRule ? `VISUELL PRIORITET: ${brand.visualPriorityRule}` : ""}

BILDEBESKRIVELSE: "${prompt}"
VISUELL SIGNATUR: "${description}"
${similarityWarning !== null ? `\nADVARSEL: Cosine-similaritet ${similarityWarning.toFixed(2)} mot tidligere brukte bilder.` : ""}

Vurder på en skala 0-100:
- relevance: hvor godt passer bildet til seksjonsinnholdet?
- brandFit: matcher det brand/style?
- authenticity: virker scenen autentisk og ikke generisk?

Returner KUN JSON:
{"relevance": 0-100, "brandFit": 0-100, "authenticity": 0-100, "reason": "kort begrunnelse på norsk (1 setning)"}`,
    });
    const parsed = parseJsonObject(response.text);
    const relevance = clamp(parsed.relevance as number, 0, 100, 50);
    const brandFit = clamp(parsed.brandFit as number, 0, 100, 50);
    const authenticity = clamp(parsed.authenticity as number, 0, 100, 50);
    const simPenalty = similarityWarning !== null && similarityWarning > 0.85
      ? Math.round((similarityWarning - 0.85) * 200)
      : 0;
    const overall = Math.max(0, Math.round(relevance * 0.4 + brandFit * 0.3 + authenticity * 0.3) - simPenalty);
    return {
      relevance,
      brandFit,
      authenticity,
      overall,
      reason: (parsed.reason as string) || "Ingen begrunnelse tilgjengelig",
    };
  } catch (err) {
    console.warn("[VisualEngineV2] Critic scoring failed:", err);
    return {
      relevance: 50,
      brandFit: 50,
      authenticity: 50,
      overall: 50,
      reason: "Critic-pass feilet — standard score brukt",
    };
  }
}

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || Number.isNaN(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export async function generateAIImageBuffer(
  prompt: string,
  size: "1024x1024" | "1536x1024" | "1024x1536" = "1536x1024",
): Promise<{ buffer: Buffer; contentType: string; costNok: number } | null> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;
  try {
    const openai = new OpenAI({ apiKey });
    const response = await openai.images.generate({
      model: "gpt-image-1",
      prompt,
      n: 1,
      size,
      quality: "high",
    } as any);
    const b64 = response.data?.[0]?.b64_json;
    if (!b64) return null;
    const costNok = estimateImageCostNok(size);
    return {
      buffer: Buffer.from(b64, "base64"),
      contentType: "image/png",
      costNok,
    };
  } catch (err) {
    console.warn("[VisualEngineV2] AI image generation failed:", err);
    return null;
  }
}

function estimateImageCostNok(size: string): number {
  const usdMap: Record<string, number> = {
    "1024x1024": 0.167,
    "1536x1024": 0.25,
    "1024x1536": 0.25,
  };
  const usd = usdMap[size] || 0.25;
  return Math.ceil(usd * 11);
}

export interface VisualEngineV2Options {
  variantsPerSection?: number;
  similarityThreshold?: number;
  regenerateOnHighSimilarity?: boolean;
  maxRegenAttempts?: number;
}

export async function generateVariantsForSection(
  articleTitle: string,
  section: ArticleSection,
  brand: BrandContext,
  isHero: boolean,
  recentEmbeddings: Array<{ embedding: number[] | null }>,
  opts: VisualEngineV2Options,
): Promise<VariantCandidate[]> {
  const variantCount = Math.max(1, Math.min(5, opts.variantsPerSection ?? 3));
  const similarityThreshold = opts.similarityThreshold ?? 0.85;
  const maxRegen = opts.maxRegenAttempts ?? 1;
  const motifHint = pickMotifHint(section, isHero);

  const buildAndGenerate = async (seed: number): Promise<VariantCandidate | null> => {
    let attempts = 0;
    let lastSimilarity: number | null = null;
    while (attempts <= maxRegen) {
      const prompt = await buildSectionPrompt(articleTitle, section, brand, motifHint, isHero, seed + attempts);
      const generated = await generateAIImageBuffer(prompt, isHero ? "1536x1024" : "1536x1024");
      if (!generated) return null;
      const description = await describeImageForEmbedding(prompt, section.heading);
      const embedding = await getEmbedding(description);
      const sim = embedding ? maxSimilarity(embedding, recentEmbeddings) : 0;
      lastSimilarity = sim;
      if (sim > similarityThreshold && attempts < maxRegen && opts.regenerateOnHighSimilarity !== false) {
        attempts++;
        continue;
      }
      return {
        prompt,
        description,
        imageBuffer: generated.buffer,
        contentType: generated.contentType,
        embedding,
        similarityWarning: sim > similarityThreshold ? sim : null,
        costNok: generated.costNok,
      };
    }
    return null;
  };

  const seeds = Array.from({ length: variantCount }, (_, i) => i);
  const results = await Promise.all(seeds.map(s => buildAndGenerate(s)));
  return results.filter((r): r is VariantCandidate => r !== null);
}

function pickMotifHint(section: ArticleSection, isHero: boolean): string {
  const haystack = `${section.heading} ${section.body}`.toLowerCase();
  const map: Array<{ keys: string[]; hint: string }> = [
    { keys: ["sol", "tan", "brun", "uv", "melanin"], hint: "tanning_sol — aktiv soling, solkrem, balkongtanning" },
    { keys: ["mat", "kost", "ernæring", "gulrot", "mango", "vitamin"], hint: "mat_ingredienser — fargerike råvarer, kosttilskudd" },
    { keys: ["strand", "kyst", "hav", "bølg"], hint: "strand_kyst — sandstrand, kystlinje, bølger" },
    { keys: ["basseng", "spa", "resort"], hint: "basseng_spa — svømmebasseng, spa, resort" },
    { keys: ["trening", "yoga", "løp", "sport", "aktiv"], hint: "aktiv_utendors — sport, bevegelse" },
    { keys: ["hud", "ansikt", "skincare", "morgen", "rutine", "bad"], hint: "morgenrutine_bad — baderom, naturlig lys, hudpleie" },
    { keys: ["natur", "solnedgang", "landskap", "fjell"], hint: "natur_solnedgang — landskap, ingen mennesker" },
    { keys: ["venner", "ferie", "sosial", "fest"], hint: "livsstil_venner — vennegjenger, sosiale settinger" },
  ];
  for (const m of map) {
    if (m.keys.some(k => haystack.includes(k))) return m.hint;
  }
  return isHero
    ? "luksuriøs hero-scene som visuelt representerer artikkelens tema"
    : "varig livsstilsbilde som komplementerer seksjonens tema";
}

export function pickBestVariant(scores: CriticScore[]): number {
  if (scores.length === 0) return 0;
  let bestIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < scores.length; i++) {
    if (scores[i].overall > bestScore) {
      bestScore = scores[i].overall;
      bestIdx = i;
    }
  }
  return bestIdx;
}
