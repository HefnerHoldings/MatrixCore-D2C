import { storage } from "./storage";
import { db } from "./db";
import { objectStorageClient } from "./replit_integrations/object_storage/objectStorage";
import { articles, pipelineSettings, imageLog, adminNotifications, IMAGE_MOTIF_CATEGORIES, IMAGE_COMPOSITIONS, IMAGE_LIGHTINGS, IMAGE_COLOR_TONES } from "@shared/schema";
import type { ImageMotifCategory, ImageComposition, ImageLighting, ImageColorTone, ImageLog } from "@shared/schema";
import { eq, desc, and } from "drizzle-orm";
import OpenAI from "openai";
import { callAI } from "./anthropic/client";
import * as fs from "fs";
import * as path from "path";

const PEXELS_BASE = "https://api.pexels.com/v1";

const PRODUCT_IMAGE_FILENAME = "royal-tan-product-cta.png";
let productImageUrl: string | null = null;

export async function ensureProductImage(): Promise<string | null> {
  if (productImageUrl) return productImageUrl;

  const loc = getBucketAndPrefix();
  if (!loc) return null;

  const objectName = `${loc.prefix}/article-images/${PRODUCT_IMAGE_FILENAME}`;
  try {
    const bucket = objectStorageClient.bucket(loc.bucketName);
    const file = bucket.file(objectName);
    const [exists] = await file.exists();
    if (exists) {
      productImageUrl = `/public/article-images/${PRODUCT_IMAGE_FILENAME}`;
      return productImageUrl;
    }
  } catch {}

  const candidates = [
    path.join(process.cwd(), "attached_assets", "article-images", "influencer-royal-tan.png"),
    path.join(process.cwd(), "attached_assets", "_DSC4445_1768362468567.jpg"),
  ];

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        const buffer = fs.readFileSync(candidate);
        const ext = candidate.endsWith(".png") ? "png" : "jpg";
        const contentType = ext === "png" ? "image/png" : "image/jpeg";
        const url = await uploadBufferToStorage(buffer, PRODUCT_IMAGE_FILENAME, contentType);
        if (url) {
          productImageUrl = url;
          console.log(`[ImagePipeline] Product CTA image uploaded: ${url}`);
          return productImageUrl;
        }
      }
    } catch (err) {
      console.warn(`[ImagePipeline] Failed to upload product image from ${candidate}:`, err);
    }
  }

  console.warn("[ImagePipeline] No product image could be uploaded for CTA");
  return null;
}

const MOTIF_CATEGORY_DESCRIPTIONS: Record<ImageMotifCategory, string> = {
  strand_kyst: "Strand/kyst — sandstrand, bølger, kystlinje, solbading, havutsikt",
  basseng_spa: "Basseng/spa — svømmebasseng, spa, avslapning ved vannet, resort",
  aktiv_utendors: "Aktiv utendørs — løping, sykling, yoga, surfing, padling, fjelltur",
  mat_ingredienser: "Mat/ingredienser — gulrøtter, mango, smoothie, kosttilskudd, kjøkkenscene",
  livsstil_venner: "Livsstil/venner — vennegjeng, piknik, uteservering, ferie, feiring",
  morgenrutine_bad: "Morgenrutine/bad — baderomsscene, speil, morgenrutine, naturlig lys",
  natur_solnedgang: "Natur/solnedgang — solnedgang, gyllen time, naturlandskap uten mennesker",
  tanning_sol: "Tanning/sol — aktiv soling, solkrem, solseng, balkongtanning",
};

const COMPOSITION_DESCRIPTIONS: Record<ImageComposition, string> = {
  narbilde: "close-up shot, tight framing on the subject",
  vidvinkel: "wide-angle shot, expansive environment visible",
  ovenfra: "overhead / bird's-eye view, looking straight down",
  detalj_makro: "macro detail shot, extreme close-up on textures",
  portrett_miljo: "environmental portrait, subject in their surroundings",
};

const LIGHTING_DESCRIPTIONS: Record<ImageLighting, string> = {
  gyllen_morgen: "golden morning light, warm soft sunrise tones",
  hard_middag: "hard midday sun, bright direct light with strong shadows",
  myk_oversky: "soft overcast light, even diffused illumination",
  solnedgang_gyllen: "golden sunset light, warm orange-pink backlight",
  blatime: "blue hour twilight, cool ambient dusk light",
};

const COLOR_TONE_DESCRIPTIONS: Record<ImageColorTone, string> = {
  varm_gyllen: "warm golden tones, amber and honey hues",
  kjolig_blagronn: "cool blue-green tones, teal and aqua palette",
  jordfarger: "earthy tones, terracotta, olive, and warm brown palette",
  pastellmyk: "soft pastel tones, muted pink, lavender, and mint",
  kontrast_frisk: "vibrant high-contrast tones, bold saturated colors",
};

const DEFAULT_STYLE_DIRECTIVE = "Variert og autentisk: Bildene skal balansere mellom 8 distinkte motivkategorier med lik vekt: (1) Strand/kyst med sandstrand og bølger, (2) Basseng/spa med svømmebasseng og avslapning, (3) Aktiv utendørs med sport og bevegelse, (4) Mat/ingredienser med fargerike matretter og kosttilskudd, (5) Livsstil/venner med grupper og sosiale settinger, (6) Morgenrutine/bad med baderom og naturlig lys, (7) Natur/solnedgang med landskap uten mennesker, (8) Tanning/sol med aktiv soling og solkrem. Vis mennesker i forskjellige aldre (20-50+) der det passer, men sørg for at minst 30% av bildene er UTEN mennesker (mat, natur, produkter). Unngå å gjenta samme motivtype på rad. Prioriter varme, levende farger og autentisk atmosfære.";

let cachedStyleDirective: string | null = null;
let styleDirectiveCachedAt = 0;
const STYLE_CACHE_TTL = 5 * 60 * 1000;

async function getImageStyleDirective(): Promise<string> {
  if (cachedStyleDirective !== null && Date.now() - styleDirectiveCachedAt < STYLE_CACHE_TTL) {
    return cachedStyleDirective;
  }
  try {
    const rows = await db.select({ imageStyleDirective: pipelineSettings.imageStyleDirective }).from(pipelineSettings).limit(1);
    cachedStyleDirective = rows[0]?.imageStyleDirective || DEFAULT_STYLE_DIRECTIVE;
    styleDirectiveCachedAt = Date.now();
    return cachedStyleDirective;
  } catch {
    return cachedStyleDirective || DEFAULT_STYLE_DIRECTIVE;
  }
}

// Task #2383: når en bildevariant lagres med similaritetsscore over terskel,
// opprett én admin_notifications-rad så redaktør får varsel. Skiller mellom
// over/under terskel og logger feil men kaster aldri (skal aldri blokkere
// generering).
async function maybeNotifySimilarityWarning(
  articleId: string,
  sectionLabel: string,
  similarity: number | null,
  threshold: number,
): Promise<void> {
  if (similarity === null || similarity <= threshold) return;
  try {
    await db.insert(adminNotifications).values({
      type: "image_similarity_warning",
      title: "Bilde-AI: similaritet over terskel",
      message: `"${sectionLabel}" — cosine ${similarity.toFixed(2)} > ${threshold.toFixed(2)}. Godkjenn eller forkast i artikkelgjennomgangen.`,
      link: `/admin/innhold/review?articleId=${articleId}`,
    });
  } catch (err) {
    console.warn("[ImagePipeline] Failed to insert similarity-warning notification:", err);
  }
}

export async function getRecentImageLog(limit: number = 25): Promise<ImageLog[]> {
  try {
    return await db.select().from(imageLog).orderBy(desc(imageLog.createdAt)).limit(limit);
  } catch (err) {
    console.warn("[ImagePipeline] Failed to fetch recent image log:", err);
    return [];
  }
}

async function generateImageDescription(prompt: string, motifCategory: string): Promise<string> {
  try {
    const aiResult = await callAI({
      model: "claude-sonnet-4-20250514",
      maxTokens: 100,
      messages: [{
        role: "user",
        content: `Basert på denne bildeinstruksjonen, skriv en kort beskrivelse (1-2 setninger, maks 100 ord) av hva bildet viser. Kategori: ${motifCategory}. Prompt: "${prompt.slice(0, 300)}". Svar KUN med beskrivelsen på norsk.`,
      }],
    });
    const text = aiResult.text.trim();
    if (text.length > 10) return text;
  } catch (err) {
    console.warn("[ImagePipeline] AI description generation failed:", err);
  }
  return `${MOTIF_CATEGORY_DESCRIPTIONS[motifCategory as ImageMotifCategory] || motifCategory} — automatisk generert bilde`;
}


async function logGeneratedImage(
  articleId: string,
  motifCategory: string,
  prompt: string,
  method: string,
  imageUrl?: string | null,
  altText?: string | null,
  imageType: string = "contextual",
  composition?: string | null,
  lighting?: string | null,
  colorTone?: string | null,
  v2Meta?: {
    embedding?: number[] | null;
    embeddingDescription?: string | null;
    sectionIndex?: number | null;
    sectionHeading?: string | null;
    qualityScore?: number | null;
    costNok?: number | null;
  },
): Promise<void> {
  try {
    const aiDescription = await generateImageDescription(prompt, motifCategory);
    await db.insert(imageLog).values({
      articleId,
      motifCategory,
      prompt,
      method,
      imageUrl: imageUrl || undefined,
      aiDescription,
      imageType,
      composition: composition || undefined,
      lighting: lighting || undefined,
      colorTone: colorTone || undefined,
      embedding: (v2Meta?.embedding as any) || undefined,
      embeddingDescription: v2Meta?.embeddingDescription || undefined,
      sectionIndex: v2Meta?.sectionIndex ?? undefined,
      sectionHeading: v2Meta?.sectionHeading || undefined,
      qualityScore: v2Meta?.qualityScore ?? undefined,
      costNok: v2Meta?.costNok ?? undefined,
    });
  } catch (err) {
    console.warn("[ImagePipeline] Failed to log generated image:", err);
  }
}

interface MotifSelection {
  category: ImageMotifCategory;
  composition: ImageComposition;
  lighting: ImageLighting;
  colorTone: ImageColorTone;
  sceneInstruction: string;
}

function pickLeastUsed<T extends string>(recentValues: (string | null)[], allValues: readonly T[]): T {
  const counts = new Map<string, number>();
  allValues.forEach(v => counts.set(v, 0));
  recentValues.filter(Boolean).forEach(v => counts.set(v!, (counts.get(v!) || 0) + 1));

  let minCount = Infinity;
  let candidates: T[] = [];
  for (const [val, cnt] of counts) {
    if (cnt < minCount) {
      minCount = cnt;
      candidates = [val as T];
    } else if (cnt === minCount) {
      candidates.push(val as T);
    }
  }
  return candidates[Math.floor(Math.random() * candidates.length)];
}

async function selectImageMotif(
  articleTitle: string,
  articleContent: string,
  recentLog: ImageLog[],
): Promise<MotifSelection> {
  try {
    const recentCategories = recentLog.map(l => l.motifCategory).slice(0, 25);
    const recentSummary = recentCategories.length > 0
      ? recentCategories.map((c, i) => `${i + 1}. ${MOTIF_CATEGORY_DESCRIPTIONS[c as ImageMotifCategory] || c}`).join("\n")
      : "Ingen tidligere bilder logget.";

    const recentCompositions = recentLog.map(l => l.composition).filter(Boolean).slice(0, 5);
    const recentLightings = recentLog.map(l => l.lighting).filter(Boolean).slice(0, 5);
    const recentColorTones = recentLog.map(l => l.colorTone).filter(Boolean).slice(0, 5);

    const categoryList = IMAGE_MOTIF_CATEGORIES.map(c => `- ${c}: ${MOTIF_CATEGORY_DESCRIPTIONS[c]}`).join("\n");
    const compositionList = IMAGE_COMPOSITIONS.map(c => `- ${c}: ${COMPOSITION_DESCRIPTIONS[c]}`).join("\n");
    const lightingList = IMAGE_LIGHTINGS.map(c => `- ${c}: ${LIGHTING_DESCRIPTIONS[c]}`).join("\n");
    const colorToneList = IMAGE_COLOR_TONES.map(c => `- ${c}: ${COLOR_TONE_DESCRIPTIONS[c]}`).join("\n");

    const recentDimensionsSummary = `
SISTE 5 BRUKTE KOMPOSISJONER: ${recentCompositions.length > 0 ? recentCompositions.join(", ") : "ingen"}
SISTE 5 BRUKTE LYSSETTINGER: ${recentLightings.length > 0 ? recentLightings.join(", ") : "ingen"}
SISTE 5 BRUKTE FARGETONER: ${recentColorTones.length > 0 ? recentColorTones.join(", ") : "ingen"}`;

    const aiResult = await callAI({
      model: "claude-sonnet-4-20250514",
      maxTokens: 600,
      messages: [{
        role: "user",
        content: `Du er art director for en helse/skjønnhets-blogg om betakaroten og naturlig hudpleie.

ARTIKKEL TITTEL: "${articleTitle}"
ARTIKKELINNHOLD (forkortet): "${articleContent.slice(0, 800)}"

SISTE 25 PUBLISERTE ARTIKKELERS BILDEKATEGORIER (nyeste først):
${recentSummary}
${recentDimensionsSummary}

TILGJENGELIGE MOTIVKATEGORIER:
${categoryList}

TILGJENGELIGE KOMPOSISJONER:
${compositionList}

TILGJENGELIGE LYSSETTINGER:
${lightingList}

TILGJENGELIGE FARGETONER:
${colorToneList}

OPPGAVE:
1. Analyser artikkelens tema og tone
2. Se på de siste brukte kategoriene — UNNGÅ de som er brukt nylig
3. Du SKAL velge en annen komposisjon, lyssetting OG fargetone enn de 5 siste
4. Velg den kategorien som (a) passer BEST til artikkelen OG (b) er MINST nylig brukt
5. Sørg for variasjon: minst 30% av bilder bør være uten mennesker (mat_ingredienser, natur_solnedgang)
6. Returner en SPESIFIKK scene-instruksjon (2-3 setninger på engelsk) som inkluderer den valgte komposisjonen, lyssettingen og fargetonen

Returner KUN JSON (ingen markdown):
{
  "category": "kategori_id",
  "composition": "komposisjon_id",
  "lighting": "lyssetting_id",
  "colorTone": "fargetone_id",
  "sceneInstruction": "Detailed scene description in English incorporating the chosen composition, lighting and color tone"
}`
      }],
    });

    const text = aiResult.text.trim();
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      const validCategory = IMAGE_MOTIF_CATEGORIES.includes(parsed.category)
        ? parsed.category as ImageMotifCategory
        : pickLeastUsedCategory(recentCategories);
      const validComposition = IMAGE_COMPOSITIONS.includes(parsed.composition)
        ? parsed.composition as ImageComposition
        : pickLeastUsed(recentCompositions, IMAGE_COMPOSITIONS);
      const validLighting = IMAGE_LIGHTINGS.includes(parsed.lighting)
        ? parsed.lighting as ImageLighting
        : pickLeastUsed(recentLightings, IMAGE_LIGHTINGS);
      const validColorTone = IMAGE_COLOR_TONES.includes(parsed.colorTone)
        ? parsed.colorTone as ImageColorTone
        : pickLeastUsed(recentColorTones, IMAGE_COLOR_TONES);
      return {
        category: validCategory,
        composition: validComposition,
        lighting: validLighting,
        colorTone: validColorTone,
        sceneInstruction: parsed.sceneInstruction || getDefaultSceneInstruction(validCategory, validComposition, validLighting, validColorTone),
      };
    }
  } catch (err) {
    console.warn("[ImagePipeline] AI motif selection failed, using fallback:", err);
  }

  const recentCategories = recentLog.map(l => l.motifCategory);
  const recentCompositions = recentLog.map(l => l.composition).filter(Boolean);
  const recentLightings = recentLog.map(l => l.lighting).filter(Boolean);
  const recentColorTones = recentLog.map(l => l.colorTone).filter(Boolean);
  const fallbackCategory = pickLeastUsedCategory(recentCategories);
  const fallbackComposition = pickLeastUsed(recentCompositions, IMAGE_COMPOSITIONS);
  const fallbackLighting = pickLeastUsed(recentLightings, IMAGE_LIGHTINGS);
  const fallbackColorTone = pickLeastUsed(recentColorTones, IMAGE_COLOR_TONES);
  return {
    category: fallbackCategory,
    composition: fallbackComposition,
    lighting: fallbackLighting,
    colorTone: fallbackColorTone,
    sceneInstruction: getDefaultSceneInstruction(fallbackCategory, fallbackComposition, fallbackLighting, fallbackColorTone),
  };
}

function pickLeastUsedCategory(recentCategories: string[]): ImageMotifCategory {
  const counts = new Map<string, number>();
  IMAGE_MOTIF_CATEGORIES.forEach(c => counts.set(c, 0));
  recentCategories.forEach(c => counts.set(c, (counts.get(c) || 0) + 1));

  let minCount = Infinity;
  let candidates: ImageMotifCategory[] = [];
  for (const [cat, cnt] of counts) {
    if (cnt < minCount) {
      minCount = cnt;
      candidates = [cat as ImageMotifCategory];
    } else if (cnt === minCount) {
      candidates.push(cat as ImageMotifCategory);
    }
  }
  return candidates[Math.floor(Math.random() * candidates.length)];
}

function getDefaultSceneInstruction(
  category: ImageMotifCategory,
  composition?: ImageComposition,
  lighting?: ImageLighting,
  colorTone?: ImageColorTone,
): string {
  const defaults: Record<ImageMotifCategory, string> = {
    strand_kyst: "A sunlit sandy beach with gentle waves rolling in, warm golden light reflecting off the water, sea shells scattered on the shore",
    basseng_spa: "An inviting turquoise swimming pool at a luxury resort, palm trees casting shadows, crystal clear water with soft reflections",
    aktiv_utendors: "A person jogging along a scenic coastal trail at sunrise, athletic clothing, fresh morning light, lush green surroundings",
    mat_ingredienser: "A vibrant kitchen scene with fresh orange carrots, sliced mango, leafy greens, and natural supplement capsules in a ceramic bowl, warm inviting light",
    livsstil_venner: "A group of friends laughing together at an outdoor terrace, summer evening, warm string lights, colorful drinks on the table",
    morgenrutine_bad: "A serene bathroom scene with natural morning light streaming through a window, skincare products on a marble counter, fresh flowers",
    natur_solnedgang: "A breathtaking golden hour sunset over a calm ocean, silhouetted horizon, warm orange and pink sky, no people",
    tanning_sol: "A woman applying sunscreen on a sun lounger by the pool, tropical setting, bright midday sun, relaxed summer atmosphere",
  };
  let instruction = defaults[category];
  const extras: string[] = [];
  if (composition) extras.push(COMPOSITION_DESCRIPTIONS[composition]);
  if (lighting) extras.push(LIGHTING_DESCRIPTIONS[lighting]);
  if (colorTone) extras.push(COLOR_TONE_DESCRIPTIONS[colorTone]);
  if (extras.length > 0) {
    instruction += ". " + extras.join(", ");
  }
  return instruction;
}

async function injectProductImageOverCta(html: string): Promise<string> {
  if (html.includes('class="product-image-cta"')) {
    return html;
  }
  const imgUrl = await ensureProductImage();
  if (!imgUrl) {
    return html;
  }
  const ctaRegex = /(<div\s+data-widget="cta")/gi;
  const productImageHtml = `<figure class="product-image-cta" style="margin: 2rem auto; text-align: center; max-width: 400px;"><img src="${imgUrl}" alt="Ditt Produkt betakaroten kosttilskudd" loading="lazy" style="width: 100%; border-radius: 12px; box-shadow: 0 4px 20px rgba(0,0,0,0.1);" /></figure>`;
  return html.replace(ctaRegex, `${productImageHtml}$1`);
}

interface PexelsPhoto {
  id: number;
  width: number;
  height: number;
  url: string;
  photographer: string;
  photographer_url: string;
  alt: string;
  src: {
    original: string;
    large2x: string;
    large: string;
    medium: string;
  };
}

function getBucketAndPrefix(): { bucketName: string; prefix: string } | null {
  const publicPaths = process.env.PUBLIC_OBJECT_SEARCH_PATHS || "";
  const firstPath = publicPaths.split(",")[0]?.trim();
  if (!firstPath) return null;
  const parts = firstPath.replace(/^\//, "").split("/");
  const bucketName = parts[0];
  const prefix = parts.slice(1).join("/");
  return { bucketName, prefix };
}

async function uploadBufferToStorage(
  buffer: Buffer,
  filename: string,
  contentType: string
): Promise<string | null> {
  const loc = getBucketAndPrefix();
  if (!loc) {
    console.error("[ImagePipeline] PUBLIC_OBJECT_SEARCH_PATHS not configured");
    return null;
  }

  const objectName = `${loc.prefix}/article-images/${filename}`;
  const bucket = objectStorageClient.bucket(loc.bucketName);
  const file = bucket.file(objectName);

  await file.save(buffer, {
    contentType,
    metadata: { cacheControl: "public, max-age=31536000" },
  });

  return `/public/article-images/${filename}`;
}

async function searchPexels(query: string): Promise<PexelsPhoto | null> {
  const apiKey = process.env.PEXELS_API_KEY;
  if (!apiKey) return null;

  try {
    const params = new URLSearchParams({
      query,
      per_page: "5",
      orientation: "landscape",
      size: "large",
    });
    const res = await fetch(`${PEXELS_BASE}/search?${params}`, {
      headers: { Authorization: apiKey },
    });
    if (!res.ok) {
      console.error(`[ImagePipeline] Pexels API error: ${res.status}`);
      return null;
    }
    const data = await res.json();
    const photos: PexelsPhoto[] = data.photos || [];
    if (photos.length === 0) return null;
    return photos[Math.floor(Math.random() * Math.min(photos.length, 3))];
  } catch (err) {
    console.error("[ImagePipeline] Pexels search failed:", err);
    return null;
  }
}

async function downloadImage(url: string): Promise<{ buffer: Buffer; contentType: string } | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const contentType = res.headers.get("content-type") || "image/jpeg";
    const arrayBuffer = await res.arrayBuffer();
    return { buffer: Buffer.from(arrayBuffer), contentType };
  } catch (err) {
    console.error("[ImagePipeline] Image download failed:", err);
    return null;
  }
}

function buildSearchQuery(title: string, keywords?: string | null): string {
  const combined = `${title} ${keywords || ""}`.toLowerCase();

  const categories: Array<{ triggers: string[]; queries: string[] }> = [
    {
      triggers: ["sol", "brun", "tan", "solfarge", "solbeskyttelse", "uv", "melanin"],
      queries: [
        "friends sunbathing beach summer vacation golden hour",
        "woman golden tan skin sunshine beach swimming",
        "group friends pool party summer fun tanned skin",
        "woman sunbathing tropical pool resort golden glow",
        "couple walking beach sunset summer vacation tanned",
        "women beach towels sunglasses summer relaxing ocean",
        "woman diving ocean crystal clear water summer",
        "friends laughing beach bonfire sunset summer evening",
      ],
    },
    {
      triggers: ["hud", "skin", "hudpleie", "ansikt", "skjønnhet", "glow"],
      queries: [
        "woman radiant tanned skin summer portrait outdoors",
        "woman applying skincare morning routine sunlight window",
        "clear glowing golden skin natural beauty summer",
        "friends getting ready summer makeup mirror laughing",
        "woman beach wind hair glowing tanned skin portrait",
        "woman after swimming pool wet hair golden skin",
      ],
    },
    {
      triggers: ["kollagen", "collagen", "elastin", "rynker", "aldring", "anti-aging"],
      queries: [
        "woman youthful skin smiling natural light",
        "mature woman beautiful skin confidence portrait",
        "woman healthy aging skincare routine mirror",
        "collagen protein supplement beauty wellness",
      ],
    },
    {
      triggers: ["hår", "hair", "hårvekst", "hårkvalitet"],
      queries: [
        "woman beautiful healthy shiny hair portrait",
        "woman brushing long healthy hair sunlight",
        "woman thick lustrous hair natural beauty",
      ],
    },
    {
      triggers: ["negler", "nails", "negl"],
      queries: [
        "beautiful healthy natural nails woman hands",
        "woman manicure natural nails care",
      ],
    },
    {
      triggers: ["søvn", "sleep", "hvile", "restitusjon", "recovery", "melatonin"],
      queries: [
        "woman peaceful sleep comfortable bed morning",
        "person relaxing recovery wellness spa",
        "woman waking up refreshed morning sunlight",
      ],
    },
    {
      triggers: ["trening", "fitness", "aktiv", "exercise", "sport", "muskler"],
      queries: [
        "woman outdoor exercise fitness healthy lifestyle",
        "person jogging park morning active lifestyle",
        "woman yoga stretching healthy fitness outdoor",
      ],
    },
    {
      triggers: ["immunforsvar", "immun", "immune", "forkjølelse", "syk"],
      queries: [
        "woman healthy vibrant immune system wellness",
        "fresh citrus fruits vegetables healthy nutrition",
        "woman energetic healthy lifestyle outdoor nature",
      ],
    },
    {
      triggers: ["fordøyelse", "mage", "tarm", "digestion", "gut"],
      queries: [
        "healthy gut foods probiotics nutrition",
        "woman eating healthy salad nutrition wellness",
        "colorful fruits vegetables healthy digestion",
      ],
    },
    {
      triggers: ["mental", "stress", "angst", "humør", "mood", "psyk"],
      queries: [
        "woman meditation calm mindfulness wellness",
        "person relaxing nature mental health",
        "woman peaceful happy outdoor sunshine",
      ],
    },
    {
      triggers: ["gravid", "pregnancy", "baby", "foster", "ammende"],
      queries: [
        "pregnant woman healthy nutrition prenatal",
        "mother baby healthy lifestyle nutrition",
      ],
    },
    {
      triggers: ["barn", "child", "kids", "ungdom", "teen"],
      queries: [
        "children healthy food nutrition vegetables",
        "family healthy lifestyle outdoor activities",
      ],
    },
    {
      triggers: ["reise", "travel", "ferie", "sommerferie", "strand"],
      queries: [
        "woman tropical beach vacation summer",
        "person traveling summer sunshine vacation",
        "couple beach sunset holiday lifestyle",
      ],
    },
    {
      triggers: ["mat", "ernæring", "kost", "food", "nutrition", "diett", "gulrot", "mango", "søtpotet"],
      queries: [
        "colorful healthy food plate nutrition vegetables",
        "person cooking healthy meal kitchen fresh ingredients",
        "fresh orange carrots sweet potato mango nutrition",
        "woman eating healthy colorful salad restaurant",
      ],
    },
    {
      triggers: ["ingrediens", "forskn", "studie", "vitensk", "labora", "klinisk"],
      queries: [
        "scientist laboratory research nutrition supplements",
        "laboratory test tubes research science",
        "scientific research nutrition health study",
      ],
    },
    {
      triggers: ["resultat", "before", "after", "effekt", "virkning", "erfaring"],
      queries: [
        "woman confident happy transformation results",
        "woman looking mirror confident beautiful skin",
        "person celebrating health wellness achievement",
      ],
    },
    {
      triggers: ["sommer", "vår", "sesong"],
      queries: [
        "woman enjoying summer sunshine outdoors",
        "person spring outdoor healthy lifestyle nature",
        "summer beach lifestyle healthy active people",
      ],
    },
    {
      triggers: ["antioksidant", "vitamin", "kosttilskudd", "supplement", "betakaroten", "astaxanthin", "biotin", "sink"],
      queries: [
        "supplement capsules vitamins healthy lifestyle",
        "woman taking supplement pills wellness",
        "natural supplements vitamins colorful healthy food",
        "healthy lifestyle vitamins antioxidants wellness",
      ],
    },
  ];

  for (const cat of categories) {
    if (cat.triggers.some(t => combined.includes(t))) {
      return cat.queries[Math.floor(Math.random() * cat.queries.length)];
    }
  }

  const fallbacks = [
    "woman healthy lifestyle beauty wellness natural",
    "person healthy glow skincare beauty portrait",
    "woman confident beautiful natural skin sunlight",
    "healthy lifestyle wellness nutrition beauty woman",
  ];
  return fallbacks[Math.floor(Math.random() * fallbacks.length)];
}

function buildPhotorealisticPrompt(basePrompt: string): string {
  const hasPerson = /person|woman|man|people|face|skin|portrait|someone|relaxing|enjoying|smiling|chef|sailor/i.test(basePrompt);

  const pick = <T>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];

  const camera = pick([
    "50mm lens, f/1.8 aperture",
    "85mm lens, f/1.4 aperture",
    "35mm lens, f/2.0 aperture",
    "70mm lens, f/2.8 aperture",
  ]);

  const lighting = pick([
    "soft diffused natural daylight",
    "golden hour warm backlight with gentle lens flare",
    "overcast even lighting with soft shadows",
    "morning side-light from a large window",
    "bright coastal daylight with natural color temperature",
  ]);

  const composition = pick([
    "eye-level medium shot, rule of thirds",
    "slightly elevated angle, tight framing on subject",
    "eye-level close-up with shallow depth of field",
    "environmental portrait, subject placed off-center",
  ]);

  let subjectDetails = "";
  if (hasPerson) {
    subjectDetails = "Natural skin texture with visible pores and subtle imperfections. Candid unposed expression, relaxed and authentic body language. No retouching, no beauty filters, no airbrushing.";
  } else {
    subjectDetails = "Natural material textures — visible wood grain, fabric weave, surface imperfections. Organic and lived-in feel, nothing artificially arranged.";
  }

  return [
    `Scene: ${basePrompt}.`,
    `Photography: ${camera}, ${composition}. ${lighting}, shallow depth of field with soft bokeh.`,
    `Details: ${subjectDetails}`,
    `Style: Editorial lifestyle photography. Warm natural color grading, authentic atmosphere.`,
    `Constraints: No text, no logos, no watermarks, no overlays. No perfect symmetry. Photorealistic only.`,
  ].join("\n");
}

async function generateContextualPrompt(
  articleTitle: string,
  sectionContext: string,
  existingQuery: string,
  motifContext?: { category: ImageMotifCategory; sceneInstruction: string; recentCategories?: string[]; composition?: ImageComposition; lighting?: ImageLighting; colorTone?: ImageColorTone },
): Promise<string> {
  const styleDirective = await getImageStyleDirective();
  const motifInstruction = motifContext
    ? `\nVALGT MOTIVKATEGORI: ${MOTIF_CATEGORY_DESCRIPTIONS[motifContext.category]}\nSCENE-INSTRUKSJON: ${motifContext.sceneInstruction}`
    : "";
  const dimensionInstruction = motifContext
    ? `\nKOMPOSISJON: ${motifContext.composition ? COMPOSITION_DESCRIPTIONS[motifContext.composition] : "fri"}\nLYSSETTING: ${motifContext.lighting ? LIGHTING_DESCRIPTIONS[motifContext.lighting] : "fri"}\nFARGETONE: ${motifContext.colorTone ? COLOR_TONE_DESCRIPTIONS[motifContext.colorTone] : "fri"}`
    : "";
  const historyContext = motifContext?.recentCategories?.length
    ? `\nDE SISTE BILDENE VAR: ${motifContext.recentCategories.slice(0, 5).join(", ")} — velg noe HELT annerledes!`
    : "";
  try {
    const aiResult = await callAI({
      model: "claude-sonnet-4-20250514",
      maxTokens: 300,
      messages: [{
        role: "user",
        content: `Du er en art director for en helse/skjønnhets-blogg. Lag en UNIK fotobeskrivelse for et AI-bildeverktøy.

ARTIKKEL: "${articleTitle}"
SEKSJONSINNHOLD (nærliggende tekst): "${sectionContext.slice(0, 500)}"
OPPRINNELIG SØKEORD: "${existingQuery}"
${styleDirective ? `\nSTILDIREKTIV (VIKTIG — FØLG DETTE): ${styleDirective}` : ""}${motifInstruction}${dimensionInstruction}${historyContext}

Krav:
- Beskriv en SPESIFIKK, UNIK scene som er direkte relatert til seksjonens innhold
- FØLG den valgte motivkategorien og scene-instruksjonen nøye
- BRUK den spesifiserte komposisjonen, lyssettingen og fargetonen i beskrivelsen
- Ikke gjenta standardbilder (unngå: enkeltperson mot nøytral bakgrunn, generisk "woman smiling")
- VARIER mellom: vennegjenger, par, grupper, enkeltpersoner, ulike aldre, ulike situasjoner
- Sørg for at scenen matcher den valgte kategorien
- Inkluder spesifikke detaljer: sted, tidspunkt, lys, handling, objekter, farger
- Bruk engelsk, 2-4 setninger
- Aldri nevn tekst/logo/watermark i beskrivelsen

Svar KUN med bildebeskrivelsen, ingen annen tekst.`
      }],
    });
    const text = aiResult.text.trim();
    if (text.length > 20) return text;
  } catch (err) {
    console.warn("[ImagePipeline] AI prompt generation failed, using enhanced fallback:", err);
  }
  if (motifContext?.sceneInstruction) return motifContext.sceneInstruction;
  const timestamp = Date.now();
  const variation = timestamp % 7;
  const angles = ["close-up", "wide shot", "overhead view", "side angle", "environmental portrait", "detail shot", "candid moment"];
  return `${existingQuery}, ${angles[variation]}, unique composition, editorial style photography`;
}

async function generateFeaturedPrompt(
  title: string,
  excerpt: string | null | undefined,
  keywords: string | null | undefined,
  motifContext?: { category: ImageMotifCategory; sceneInstruction: string; recentCategories?: string[]; composition?: ImageComposition; lighting?: ImageLighting; colorTone?: ImageColorTone },
): Promise<string> {
  const styleDirective = await getImageStyleDirective();
  const motifInstruction = motifContext
    ? `\nVALGT MOTIVKATEGORI: ${MOTIF_CATEGORY_DESCRIPTIONS[motifContext.category]}\nSCENE-INSTRUKSJON: ${motifContext.sceneInstruction}`
    : "";
  const dimensionInstruction = motifContext
    ? `\nKOMPOSISJON: ${motifContext.composition ? COMPOSITION_DESCRIPTIONS[motifContext.composition] : "fri"}\nLYSSETTING: ${motifContext.lighting ? LIGHTING_DESCRIPTIONS[motifContext.lighting] : "fri"}\nFARGETONE: ${motifContext.colorTone ? COLOR_TONE_DESCRIPTIONS[motifContext.colorTone] : "fri"}`
    : "";
  const historyContext = motifContext?.recentCategories?.length
    ? `\nDE SISTE BILDENE VAR: ${motifContext.recentCategories.slice(0, 5).join(", ")} — velg noe HELT annerledes!`
    : "";
  try {
    const aiResult = await callAI({
      model: "claude-sonnet-4-20250514",
      maxTokens: 400,
      messages: [{
        role: "user",
        content: `Du er en art director for betakaroten.plus — en luksuriøs helse/skjønnhets-blogg om betakaroten og naturlig hudpleie.

Lag en UNIK og SPESIFIKK fotobeskrivelse for hovedbildet til denne artikkelen:

TITTEL: "${title}"
UTDRAG: "${(excerpt || "").slice(0, 300)}"
NØKKELORD: "${keywords || ""}"
${styleDirective ? `\nSTILDIREKTIV (VIKTIG — FØLG DETTE): ${styleDirective}` : ""}${motifInstruction}${dimensionInstruction}${historyContext}

Krav:
- Beskriv en helt unik scene som INGEN annen artikkel ville brukt
- FØLG den valgte motivkategorien og scene-instruksjonen nøye
- BRUK den spesifiserte komposisjonen, lyssettingen og fargetonen i beskrivelsen
- Scenen skal visuelt representere artikkelen tema på en kreativ måte
- VARIER typen scene basert på den valgte kategorien
- Vis mennesker i ULIKE ALDRE (20-50+) der det passer, men følg kategori-instruksjonen
- Inkluder spesifikke detaljer: sted, tidspunkt, lys, farger, objekter, handling
- Tonen skal matche luxury lifestyle — varm, autentisk, premium
- Bildet skal fungere som et sterk hero-bilde i widescreen-format
- Bruk engelsk, 3-5 setninger
- Aldri nevn tekst/logo/watermark

Svar KUN med bildebeskrivelsen.`
      }],
    });
    const text = aiResult.text.trim();
    if (text.length > 30) return text;
  } catch (err) {
    console.warn("[ImagePipeline] Featured prompt generation failed:", err);
  }
  if (motifContext?.sceneInstruction) return motifContext.sceneInstruction;
  return `Editorial lifestyle photograph related to: ${title}. Unique composition, luxury aesthetic, warm natural lighting, premium feel`;
}

export { generateContextualPrompt, generateFeaturedPrompt, buildPhotorealisticPrompt, saveImageResult as saveImageToStorage };

async function generateAIImage(
  prompt: string,
  size: "1024x1024" | "1536x1024" | "1024x1536" = "1536x1024"
): Promise<{ buffer: Buffer; contentType: string } | null> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    console.warn("[ImagePipeline] No OPENAI_API_KEY — skipping AI image generation");
    return null;
  }

  try {
    const openai = new OpenAI({ apiKey });

    const safePrompt = buildPhotorealisticPrompt(prompt);
    console.log(`[ImagePipeline] gpt-image-1 prompt:\n${safePrompt.substring(0, 300)}...`);

    const response = await openai.images.generate({
      model: "gpt-image-1",
      prompt: safePrompt,
      n: 1,
      size,
      quality: "high",
    } as any);

    const b64 = response.data?.[0]?.b64_json;
    if (!b64) return null;

    return {
      buffer: Buffer.from(b64, "base64"),
      contentType: "image/png",
    };
  } catch (err: any) {
    if (err?.code === "content_policy_violation" || err?.message?.includes("content_policy")) {
      console.warn("[ImagePipeline] Content filter triggered — trying safe product fallback");
      try {
        const openai2 = new OpenAI({ apiKey });
        const fallbackPrompt = buildPhotorealisticPrompt(
          "A rustic kitchen counter with fresh orange carrots, sliced mango, leafy greens, and natural supplement capsules in a small ceramic bowl. Warm inviting food photography scene"
        );
        const fallbackResponse = await openai2.images.generate({
          model: "gpt-image-1",
          prompt: fallbackPrompt,
          n: 1,
          size,
          quality: "high",
        } as any);
        const fallbackB64 = fallbackResponse.data?.[0]?.b64_json;
        if (!fallbackB64) return null;
        return { buffer: Buffer.from(fallbackB64, "base64"), contentType: "image/png" };
      } catch (fallbackErr) {
        console.error("[ImagePipeline] Product fallback also failed:", fallbackErr);
        return null;
      }
    }
    console.error("[ImagePipeline] AI image generation failed:", err);
    return null;
  }
}

function extractSectionContext(html: string, widgetPosition: number): string {
  const before = html.substring(Math.max(0, widgetPosition - 1000), widgetPosition);
  const after = html.substring(widgetPosition, Math.min(html.length, widgetPosition + 1000));

  const h2Before = before.lastIndexOf('<h2');
  const sectionStart = h2Before >= 0 ? before.substring(h2Before) : before.substring(Math.max(0, before.length - 400));

  const h2After = after.indexOf('<h2', 10);
  const sectionEnd = h2After >= 0 ? after.substring(0, h2After) : after.substring(0, Math.min(after.length, 400));

  return (sectionStart + sectionEnd).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

export async function processArticleImages(
  articleId: string,
  htmlContent: string,
  slug?: string | null,
  articleTitle?: string,
): Promise<string> {
  try {
    const v2Settings = await shouldUseVisualEngineV2(articleId);
    if (v2Settings.enabled) {
      console.log(`[ImagePipeline] Routing to Visual Engine V2 for article ${articleId} (source: ${v2Settings.source})`);
      return await processArticleImagesV2(articleId, htmlContent, slug, articleTitle);
    }
    const regex = /<div\s+data-widget="contextual-image"\s+data-query="([^"]*)"\s+data-alt="([^"]*)"\s+data-caption="([^"]*)"[^>]*><\/div>/gi;
    const matches: RegExpExecArray[] = [];
    let m: RegExpExecArray | null;
    while ((m = regex.exec(htmlContent)) !== null) {
      matches.push(m);
    }

    if (matches.length === 0) {
      console.log(`[ImagePipeline] No contextual-image widgets found in article ${articleId}`);
      return await injectProductImageOverCta(htmlContent);
    }

    console.log(`[ImagePipeline] Found ${matches.length} contextual-image widget(s) in article ${articleId}`);

    let title = articleTitle || "";
    if (!title) {
      const art = await storage.getArticleById(articleId);
      title = art?.title || "";
    }

    const recentLog = await getRecentImageLog(25);
    const recentCategories = recentLog.map(l => l.motifCategory);

    const plainContent = htmlContent.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    const motif = await selectImageMotif(title, plainContent, recentLog);
    console.log(`[ImagePipeline] Selected motif: ${motif.category}, composition: ${motif.composition}, lighting: ${motif.lighting}, colorTone: ${motif.colorTone}`);

    let processedHtml = htmlContent;
    let imageIndex = 0;

    for (const match of matches) {
      const [fullMatch, query, alt, caption] = match;
      imageIndex++;

      try {
        let downloaded: { buffer: Buffer; contentType: string } | null = null;
        let altText = alt || `Illustrasjon: ${query}`;
        let isAiGenerated = false;
        let usedMethod = "pexels";
        let usedPrompt = query;

        const sectionContext = extractSectionContext(htmlContent, match.index);
        const contextualPrompt = await generateContextualPrompt(title, sectionContext, query, {
          category: motif.category,
          sceneInstruction: motif.sceneInstruction,
          recentCategories,
          composition: motif.composition,
          lighting: motif.lighting,
          colorTone: motif.colorTone,
        });
        usedPrompt = contextualPrompt;
        console.log(`[ImagePipeline] Contextual prompt for image ${imageIndex}: "${contextualPrompt.substring(0, 150)}..."`);

        downloaded = await generateAIImage(contextualPrompt, "1536x1024");
        if (downloaded) {
          isAiGenerated = true;
          usedMethod = "ai";
          altText = alt || `Illustrasjon: ${query}`;
        }

        if (!downloaded) {
          console.log(`[ImagePipeline] AI failed for "${query}" — trying Pexels fallback`);
          const enrichedQuery = buildSearchQuery(query);
          const photo = await searchPexels(enrichedQuery);
          if (photo) {
            downloaded = await downloadImage(photo.src.large);
            if (downloaded) {
              altText = alt || photo.alt || `Illustrasjon: ${query}`;
              usedMethod = "pexels";
              usedPrompt = enrichedQuery;
            }
          }
        }

        if (!downloaded) {
          console.warn(`[ImagePipeline] Both Pexels and gpt-image-1 failed for "${query}", removing marker`);
          processedHtml = processedHtml.replace(fullMatch, '');
          continue;
        }

        const ext = downloaded.contentType.includes("png") ? "png" : "jpg";
        const ctxCacheBuster = Date.now().toString(36);
        const filename = `${slug || articleId}-contextual-${imageIndex}-${ctxCacheBuster}.${ext}`;
        const publicUrl = await uploadBufferToStorage(downloaded.buffer, filename, downloaded.contentType);

        if (!publicUrl) {
          console.warn(`[ImagePipeline] Failed to upload image for query "${query}", removing marker`);
          processedHtml = processedHtml.replace(fullMatch, '');
          continue;
        }

        await storage.createMediaAsset({
          type: "image",
          filename,
          originalName: filename,
          mimeType: downloaded.contentType,
          size: downloaded.buffer.length,
          objectPath: publicUrl,
          url: publicUrl,
          altText,
          aiGenerated: isAiGenerated,
        });

        await logGeneratedImage(
          articleId,
          motif.category,
          usedPrompt,
          usedMethod,
          publicUrl,
          altText,
          "contextual",
          motif.composition,
          motif.lighting,
          motif.colorTone,
        );

        const figureHtml = `<figure class="contextual-image" style="margin: 2rem 0;"><img src="${publicUrl}" alt="${altText}" loading="lazy" style="width: 100%;" />${caption ? `<figcaption style="text-align: center; font-size: 0.875rem; color: #78716c; margin-top: 0.5rem;">${caption}</figcaption>` : ''}</figure>`;

        processedHtml = processedHtml.replace(fullMatch, figureHtml);
        console.log(`[ImagePipeline] Contextual image ${imageIndex} (${isAiGenerated ? 'gpt-image-1' : 'Pexels'}): ${publicUrl}`);

      } catch (imgErr) {
        console.warn(`[ImagePipeline] Error processing contextual image "${query}":`, imgErr);
        processedHtml = processedHtml.replace(fullMatch, '');
      }
    }

    processedHtml = await injectProductImageOverCta(processedHtml);

    return processedHtml;
  } catch (error) {
    console.error("[ImagePipeline] processArticleImages error:", error);
    return htmlContent;
  }
}

// ────────────────────────────────────────────────────────────────────────
// Visual Engine V2 integration
// ────────────────────────────────────────────────────────────────────────

export async function shouldUseVisualEngineV2(articleId?: string): Promise<{
  enabled: boolean;
  variants: number;
  similarityThreshold: number;
  source: "global" | "article-override";
}> {
  try {
    const [settings] = await db.select().from(pipelineSettings).limit(1);
    const globalEnabled = !!settings?.useVisualEngineV2;
    const globalVariants = Math.max(1, Math.min(5, settings?.visualEngineV2Variants ?? 3));
    const similarityThreshold = settings?.visualEngineV2SimilarityThreshold ?? 0.85;

    if (articleId) {
      try {
        const [art] = await db
          .select({
            override: articles.useVisualEngineV2Override,
            variantsOverride: articles.visualEngineV2VariantsOverride,
          })
          .from(articles)
          .where(eq(articles.id, articleId))
          .limit(1);
        if (art && art.override !== null && art.override !== undefined) {
          const variants = art.override
            ? Math.max(1, Math.min(5, art.variantsOverride ?? globalVariants))
            : globalVariants;
          return {
            enabled: art.override,
            variants,
            similarityThreshold,
            source: "article-override",
          };
        }
      } catch (err) {
        console.warn("[ImagePipeline] Article override lookup failed:", err);
      }
    }

    return {
      enabled: globalEnabled,
      variants: globalVariants,
      similarityThreshold,
      source: "global",
    };
  } catch {
    return { enabled: false, variants: 3, similarityThreshold: 0.85, source: "global" };
  }
}

export async function processArticleImagesV2(
  articleId: string,
  htmlContent: string,
  slug?: string | null,
  articleTitle?: string,
): Promise<string> {
  const v2 = await import("./engines/visual-engine-v2");
  const { imageVariants } = await import("@shared/schema");
  try {
    const sections = v2.parseArticleSections(htmlContent);
    const sectionsWithWidgets = sections.filter(s => s.widgetMatch);
    if (sectionsWithWidgets.length === 0) {
      console.log(`[ImagePipelineV2] No contextual-image widgets found in article ${articleId}`);
      return await injectProductImageOverCta(htmlContent);
    }

    console.log(`[ImagePipelineV2] Found ${sectionsWithWidgets.length} sections with image widgets`);

    let title = articleTitle || "";
    if (!title) {
      const art = await storage.getArticleById(articleId);
      title = art?.title || "";
    }

    const settings = await shouldUseVisualEngineV2(articleId);
    const brand = await v2.buildBrandContext();
    const recentLogs = await v2.getRecentImageEmbeddings(50);
    const recentEmbeddings = recentLogs
      .map(l => ({ embedding: (l.embedding as number[] | null) || null }))
      .filter(r => r.embedding !== null);

    try {
      await db.delete(imageVariants).where(eq(imageVariants.articleId, articleId));
    } catch (err) {
      console.warn("[ImagePipelineV2] Could not clear prior variants:", err);
    }

    let processedHtml = htmlContent;
    let totalCostNok = 0;

    for (const section of sectionsWithWidgets) {
      const widget = section.widgetMatch!;
      try {
        const variants = await v2.generateVariantsForSection(
          title,
          section,
          brand,
          false,
          recentEmbeddings,
          {
            variantsPerSection: settings.variants,
            similarityThreshold: settings.similarityThreshold,
            regenerateOnHighSimilarity: true,
            maxRegenAttempts: 1,
          },
        );

        if (variants.length === 0) {
          console.warn(`[ImagePipelineV2] No variants generated for section "${section.heading}" — falling back to Pexels`);
          const enrichedQuery = buildSearchQuery(widget.query);
          const photo = await searchPexels(enrichedQuery);
          if (photo) {
            const downloaded = await downloadImage(photo.src.large);
            if (downloaded) {
              const result = await saveImageResult(articleId, downloaded, slug, widget.query, widget.alt || `Illustrasjon: ${widget.query}`, `v2-fallback-${section.index}`, false);
              if (result) {
                const figureHtml = `<figure class="contextual-image" style="margin: 2rem 0;"><img src="${result.url}" alt="${result.alt}" loading="lazy" style="width: 100%;" />${widget.caption ? `<figcaption style="text-align: center; font-size: 0.875rem; color: #78716c; margin-top: 0.5rem;">${widget.caption}</figcaption>` : ''}</figure>`;
                processedHtml = processedHtml.replace(widget.fullMatch, figureHtml);
              }
            }
          }
          continue;
        }

        const scores = await Promise.all(
          variants.map(v => v2.criticScoreVariant(title, section, brand, v.prompt, v.description, v.similarityWarning)),
        );
        const bestIdx = v2.pickBestVariant(scores);

        const savedUrls: Array<{ url: string; alt: string } | null> = [];
        for (let i = 0; i < variants.length; i++) {
          const cand = variants[i];
          const altText = widget.alt || `Illustrasjon: ${section.heading}`;
          const saved = await saveImageResult(
            articleId,
            { buffer: cand.imageBuffer, contentType: cand.contentType },
            slug,
            section.heading,
            altText,
            `v2-s${section.index}-v${i}`,
            true,
          );
          savedUrls.push(saved);
          totalCostNok += cand.costNok;

          if (saved) {
            await db.insert(imageVariants).values({
              articleId,
              sectionIndex: section.index,
              sectionHeading: section.heading,
              imageType: "contextual",
              imageUrl: saved.url,
              altText,
              prompt: cand.prompt,
              description: cand.description,
              method: "ai",
              embedding: cand.embedding as any,
              qualityScore: scores[i].overall,
              brandFitScore: scores[i].brandFit,
              authenticityScore: scores[i].authenticity,
              relevanceScore: scores[i].relevance,
              criticReason: scores[i].reason,
              similarityWarning: cand.similarityWarning ?? undefined,
              isSelected: i === bestIdx,
              costNok: cand.costNok,
            });
            await maybeNotifySimilarityWarning(articleId, section.heading || `Seksjon ${section.index + 1}`, cand.similarityWarning, settings.similarityThreshold);
          }
        }

        const winner = savedUrls[bestIdx];
        const winnerCand = variants[bestIdx];
        if (winner) {
          await logGeneratedImage(
            articleId,
            "lifestyle",
            winnerCand.prompt,
            "ai",
            winner.url,
            winner.alt,
            "contextual",
            "wide_shot",
            "natural_daylight",
            "warm",
            {
              embedding: winnerCand.embedding,
              embeddingDescription: winnerCand.description,
              sectionIndex: section.index,
              sectionHeading: section.heading,
              qualityScore: scores[bestIdx].overall,
              costNok: winnerCand.costNok,
            },
          );
          if (winnerCand.embedding) {
            recentEmbeddings.push({ embedding: winnerCand.embedding });
          }

          const figureHtml = `<figure class="contextual-image" data-variant-section="${section.index}" style="margin: 2rem 0;"><img src="${winner.url}" alt="${winner.alt}" loading="lazy" style="width: 100%;" />${widget.caption ? `<figcaption style="text-align: center; font-size: 0.875rem; color: #78716c; margin-top: 0.5rem;">${widget.caption}</figcaption>` : ''}</figure>`;
          processedHtml = processedHtml.replace(widget.fullMatch, figureHtml);
          console.log(`[ImagePipelineV2] Section ${section.index} "${section.heading}": picked variant ${bestIdx + 1}/${variants.length} (score ${scores[bestIdx].overall})`);
        }
      } catch (sectionErr) {
        console.error(`[ImagePipelineV2] Error processing section "${section.heading}":`, sectionErr);
        processedHtml = processedHtml.replace(widget.fullMatch, '');
      }
    }

    if (totalCostNok > 0) {
      try {
        const { recordContentCost } = await import("./scheduler/content-pipeline");
        await recordContentCost(
          articleId,
          "image_generation_v2",
          { inputTokens: 0, outputTokens: 0, totalCost: totalCostNok / 100 } as any,
          `Bilde-AI 2.0: ${sectionsWithWidgets.length} seksjoner × ${settings.variants} varianter`,
        );
      } catch (costErr) {
        console.warn("[ImagePipelineV2] Cost logging failed:", costErr);
      }
    }

    processedHtml = await injectProductImageOverCta(processedHtml);
    return processedHtml;
  } catch (error) {
    console.error("[ImagePipelineV2] processArticleImagesV2 error:", error);
    return htmlContent;
  }
}

async function saveImageResult(
  articleId: string,
  downloaded: { buffer: Buffer; contentType: string },
  slug: string | null | undefined,
  title: string,
  altText: string,
  suffix: string,
  aiGenerated: boolean
): Promise<{ url: string; alt: string } | null> {
  const ext = downloaded.contentType.includes("png") ? "png" : "jpg";
  const cacheBuster = Date.now().toString(36);
  const filename = `${slug || articleId}-${suffix}-${cacheBuster}.${ext}`;
  const publicUrl = await uploadBufferToStorage(downloaded.buffer, filename, downloaded.contentType);
  if (!publicUrl) return null;

  await storage.createMediaAsset({
    type: "image",
    filename,
    originalName: filename,
    mimeType: downloaded.contentType,
    size: downloaded.buffer.length,
    objectPath: publicUrl,
    url: publicUrl,
    altText,
    aiGenerated,
  });

  return { url: publicUrl, alt: altText };
}

export async function regenerateSingleImage(
  query: string,
  articleId: string,
  slug?: string | null,
  articleTitle?: string,
  sectionContext?: string,
): Promise<{ url: string; alt: string } | null> {
  try {
    console.log(`[ImagePipeline] Regenerating single image for query: "${query}"`);

    const title = articleTitle || query;
    const context = sectionContext || "";

    const recentLog = await getRecentImageLog(25);
    const recentCategories = recentLog.map(l => l.motifCategory);
    const motif = await selectImageMotif(title, context || query, recentLog);

    const uniquePrompt = await generateContextualPrompt(title, context, query, {
      category: motif.category,
      sceneInstruction: motif.sceneInstruction,
      recentCategories,
      composition: motif.composition,
      lighting: motif.lighting,
      colorTone: motif.colorTone,
    });
    console.log(`[ImagePipeline] AI-generated unique prompt: "${uniquePrompt.substring(0, 200)}..."`);

    const aiResult = await generateAIImage(uniquePrompt);
    if (aiResult) {
      const alt = `Illustrasjon: ${query}`;
      const result = await saveImageResult(articleId, aiResult, slug, query, alt, `contextual-regen`, true);
      if (result) {
        await logGeneratedImage(articleId, motif.category, uniquePrompt, "ai", result.url, alt, "contextual-regen", motif.composition, motif.lighting, motif.colorTone);
        console.log(`[ImagePipeline] Single image regenerated (AI): ${result.url}`);
        return result;
      }
    }

    console.log("[ImagePipeline] AI generation failed, trying Pexels as fallback");
    const enrichedQuery = buildSearchQuery(query);
    const photo = await searchPexels(enrichedQuery);
    if (photo) {
      const downloaded = await downloadImage(photo.src.large);
      if (downloaded) {
        const alt = photo.alt || `Illustrasjon: ${query}`;
        const result = await saveImageResult(articleId, downloaded, slug, query, alt, `contextual-regen`, false);
        if (result) {
          await logGeneratedImage(articleId, motif.category, enrichedQuery, "pexels", result.url, alt, "contextual-regen", motif.composition, motif.lighting, motif.colorTone);
          console.log(`[ImagePipeline] Single image regenerated (Pexels fallback): ${result.url}`);
          return result;
        }
      }
    }

    console.log("[ImagePipeline] Single image regeneration failed");
    return null;
  } catch (error) {
    console.error("[ImagePipeline] Single image regen error:", error);
    return null;
  }
}

export interface ImagePlanPreview {
  motifCategory: string;
  motifLabel: string;
  composition: string;
  compositionLabel: string;
  lighting: string;
  lightingLabel: string;
  colorTone: string;
  colorToneLabel: string;
  sourcePreference: "ai" | "pexels";
  sceneInstruction: string;
}

export async function previewImagePlan(
  title: string,
  keyword?: string | null,
  excerpt?: string | null,
): Promise<ImagePlanPreview> {
  const recentLog = await getRecentImageLog(25);
  const plainContent = `${title} ${excerpt || ""} ${keyword || ""}`;
  const motif = await selectImageMotif(title, plainContent, recentLog);

  const hasOpenAI = !!process.env.OPENAI_API_KEY;

  return {
    motifCategory: motif.category,
    motifLabel: MOTIF_CATEGORY_DESCRIPTIONS[motif.category] || motif.category,
    composition: motif.composition,
    compositionLabel: COMPOSITION_DESCRIPTIONS[motif.composition] || motif.composition,
    lighting: motif.lighting,
    lightingLabel: LIGHTING_DESCRIPTIONS[motif.lighting] || motif.lighting,
    colorTone: motif.colorTone,
    colorToneLabel: COLOR_TONE_DESCRIPTIONS[motif.colorTone] || motif.colorTone,
    sourcePreference: hasOpenAI ? "ai" : "pexels",
    sceneInstruction: motif.sceneInstruction,
  };
}

export async function generateFeaturedImageV2(
  articleId: string,
  title: string,
  excerpt?: string | null,
  slug?: string | null,
  keywords?: string | null,
): Promise<{ url: string; alt: string } | null> {
  const v2 = await import("./engines/visual-engine-v2");
  const { imageVariants } = await import("@shared/schema");
  try {
    console.log(`[ImagePipelineV2] Generating featured (hero) image variants for "${title}"`);

    const article = await storage.getArticleById(articleId);
    const plainContent = (article?.content || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    const heroBody = [excerpt || "", keywords || "", plainContent].filter(Boolean).join(" ").slice(0, 1500) || title;

    const heroSection = {
      index: -1,
      heading: title,
      body: heroBody,
      widgetMatch: undefined,
    };

    const settings = await shouldUseVisualEngineV2(articleId);
    const brand = await v2.buildBrandContext();
    const recentLogs = await v2.getRecentImageEmbeddings(50);
    const recentEmbeddings = recentLogs
      .map(l => ({ embedding: (l.embedding as number[] | null) || null }))
      .filter(r => r.embedding !== null);

    try {
      await db
        .delete(imageVariants)
        .where(and(eq(imageVariants.articleId, articleId), eq(imageVariants.imageType, "featured")));
    } catch (err) {
      console.warn("[ImagePipelineV2] Could not clear prior featured variants:", err);
    }

    const variants = await v2.generateVariantsForSection(
      title,
      heroSection,
      brand,
      true,
      recentEmbeddings,
      {
        variantsPerSection: settings.variants,
        similarityThreshold: settings.similarityThreshold,
        regenerateOnHighSimilarity: true,
        maxRegenAttempts: 1,
      },
    );

    if (variants.length === 0) {
      console.warn("[ImagePipelineV2] No hero variants generated — caller may use Pexels fallback");
      return null;
    }

    const scores = await Promise.all(
      variants.map(v => v2.criticScoreVariant(title, heroSection, brand, v.prompt, v.description, v.similarityWarning)),
    );
    const bestIdx = v2.pickBestVariant(scores);

    const altText = `Illustrasjon: ${title}`;
    let totalCostNok = 0;
    let winnerUrl: string | null = null;
    let winnerAlt: string = altText;

    for (let i = 0; i < variants.length; i++) {
      const cand = variants[i];
      const saved = await saveImageResult(
        articleId,
        { buffer: cand.imageBuffer, contentType: cand.contentType },
        slug,
        title,
        altText,
        `v2-hero-v${i}`,
        true,
      );
      totalCostNok += cand.costNok;
      if (!saved) continue;
      if (i === bestIdx) {
        winnerUrl = saved.url;
        winnerAlt = saved.alt;
      }
      await db.insert(imageVariants).values({
        articleId,
        sectionIndex: -1,
        sectionHeading: title,
        imageType: "featured",
        imageUrl: saved.url,
        altText,
        prompt: cand.prompt,
        description: cand.description,
        method: "ai",
        embedding: cand.embedding as any,
        qualityScore: scores[i].overall,
        brandFitScore: scores[i].brandFit,
        authenticityScore: scores[i].authenticity,
        relevanceScore: scores[i].relevance,
        criticReason: scores[i].reason,
        similarityWarning: cand.similarityWarning ?? undefined,
        isSelected: i === bestIdx,
        costNok: cand.costNok,
      });
      await maybeNotifySimilarityWarning(articleId, title, cand.similarityWarning, settings.similarityThreshold);
    }

    if (!winnerUrl) {
      console.warn("[ImagePipelineV2] No hero variant could be saved");
      return null;
    }

    await db.update(articles)
      .set({ featuredImageUrl: winnerUrl, featuredImageAlt: winnerAlt })
      .where(eq(articles.id, articleId));

    const winnerCand = variants[bestIdx];
    await logGeneratedImage(
      articleId,
      "lifestyle",
      winnerCand.prompt,
      "ai",
      winnerUrl,
      winnerAlt,
      "featured",
      "wide_shot",
      "natural_daylight",
      "warm",
      {
        embedding: winnerCand.embedding,
        embeddingDescription: winnerCand.description,
        sectionIndex: -1,
        sectionHeading: title,
        qualityScore: scores[bestIdx].overall,
        costNok: winnerCand.costNok,
      },
    );

    if (totalCostNok > 0) {
      try {
        const { recordContentCost } = await import("./scheduler/content-pipeline");
        await recordContentCost(
          articleId,
          "image_generation_v2",
          { inputTokens: 0, outputTokens: 0, totalCost: totalCostNok / 100 } as any,
          `Bilde-AI 2.0: hovedbilde × ${variants.length} varianter`,
        );
      } catch (costErr) {
        console.warn("[ImagePipelineV2] Featured cost logging failed:", costErr);
      }
    }

    console.log(`[ImagePipelineV2] Featured: picked variant ${bestIdx + 1}/${variants.length} (score ${scores[bestIdx].overall}) → ${winnerUrl}`);
    return { url: winnerUrl, alt: winnerAlt };
  } catch (error) {
    console.error("[ImagePipelineV2] generateFeaturedImageV2 error:", error);
    return null;
  }
}

export async function generateArticleFeaturedImage(
  articleId: string,
  title: string,
  excerpt?: string | null,
  slug?: string | null,
  keywords?: string | null
): Promise<{ url: string; alt: string } | null> {
  try {
    const v2Settings = await shouldUseVisualEngineV2(articleId);
    if (v2Settings.enabled) {
      console.log(`[ImagePipeline] Routing featured image to Visual Engine V2 for article ${articleId} (source: ${v2Settings.source})`);
      const v2Result = await generateFeaturedImageV2(articleId, title, excerpt, slug, keywords);
      if (v2Result) return v2Result;
      console.log(`[ImagePipeline] V2 featured generation returned no result — falling back to legacy/Pexels path`);
    }

    console.log(`[ImagePipeline] Generating featured image for "${title}"`);

    const recentLog = await getRecentImageLog(25);
    const recentCategories = recentLog.map(l => l.motifCategory);
    const plainContent = `${title} ${excerpt || ""} ${keywords || ""}`;
    const motif = await selectImageMotif(title, plainContent, recentLog);
    console.log(`[ImagePipeline] Featured motif: ${motif.category}, composition: ${motif.composition}, lighting: ${motif.lighting}, colorTone: ${motif.colorTone}`);

    const aiSubject = await generateFeaturedPrompt(title, excerpt, keywords, {
      category: motif.category,
      sceneInstruction: motif.sceneInstruction,
      recentCategories,
      composition: motif.composition,
      lighting: motif.lighting,
      colorTone: motif.colorTone,
    });
    console.log(`[ImagePipeline] Featured AI prompt: "${aiSubject.substring(0, 200)}..."`);
    const aiResult = await generateAIImage(aiSubject);

    if (aiResult) {
      const alt = `Illustrasjon: ${title}`;
      const result = await saveImageResult(articleId, aiResult, slug, title, alt, "featured", true);
      if (result) {
        await db.update(articles)
          .set({ featuredImageUrl: result.url, featuredImageAlt: result.alt })
          .where(eq(articles.id, articleId));

        await logGeneratedImage(articleId, motif.category, aiSubject, "ai", result.url, alt, "featured", motif.composition, motif.lighting, motif.colorTone);

        console.log(`[ImagePipeline] Featured image (gpt-image-1): ${result.url}`);
        return result;
      }
    }

    console.log("[ImagePipeline] AI failed — trying Pexels fallback for featured image");
    const searchQuery = buildSearchQuery(title, keywords);
    const photo = await searchPexels(searchQuery);
    if (photo) {
      const downloaded = await downloadImage(photo.src.large);
      if (downloaded) {
        const alt = photo.alt || `Illustrasjon for ${title}`;
        const result = await saveImageResult(articleId, downloaded, slug, title, alt, "featured", false);
        if (result) {
          await db.update(articles)
            .set({ featuredImageUrl: result.url, featuredImageAlt: result.alt })
            .where(eq(articles.id, articleId));

          await logGeneratedImage(articleId, motif.category, searchQuery, "pexels", result.url, alt, "featured", motif.composition, motif.lighting, motif.colorTone);

          console.log(`[ImagePipeline] Featured image (Pexels fallback): ${result.url}`);
          return result;
        }
      }
    }

    console.log("[ImagePipeline] Both AI and Pexels failed — no featured image");
    return null;
  } catch (error) {
    console.error("[ImagePipeline] Error generating featured image:", error);
    return null;
  }
}
