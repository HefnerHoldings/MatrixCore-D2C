import { storage } from "./storage";
import { db } from "./db";
import { objectStorageClient } from "./replit_integrations/object_storage/objectStorage";
import { articles, pipelineSettings } from "@shared/schema";
import { eq } from "drizzle-orm";
import OpenAI from "openai";
import Anthropic from "@anthropic-ai/sdk";

const PEXELS_BASE = "https://api.pexels.com/v1";

const DEFAULT_STYLE_DIRECTIVE = "Variert og autentisk: Bildene skal vise ekte mennesker med naturlig skandinavisk utseende i forskjellige aldre (20-50+). Varier mellom: vennegjenger på strand/basseng, solbading, sommerferie-stemning, aktive utendørsscener, morgenrutiner med naturlig lys, kvinner med synlig solbrun hud og gylden glød. Unngå sterile/kliniske bilder. Prioriter varme, levende scener med autentisk sommerlivsglede — ikke kun enkeltpersoner mot nøytral bakgrunn.";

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
): Promise<string> {
  const styleDirective = await getImageStyleDirective();
  try {
    const anthropic = new Anthropic();
    const response = await anthropic.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 300,
      messages: [{
        role: "user",
        content: `Du er en art director for en helse/skjønnhets-blogg. Lag en UNIK fotobeskrivelse for et AI-bildeverktøy.

ARTIKKEL: "${articleTitle}"
SEKSJONSINNHOLD (nærliggende tekst): "${sectionContext.slice(0, 500)}"
OPPRINNELIG SØKEORD: "${existingQuery}"
${styleDirective ? `\nSTILDIREKTIV (VIKTIG — FØLG DETTE): ${styleDirective}` : ""}

Krav:
- Beskriv en SPESIFIKK, UNIK scene som er direkte relatert til seksjonens innhold
- Ikke gjenta standardbilder (unngå: enkeltperson mot nøytral bakgrunn, generisk "woman smiling")
- VARIER mellom: vennegjenger, par, grupper, enkeltpersoner, ulike aldre, ulike situasjoner
- Prioriter SOMMERSTEMNING: strand, basseng, solbading, utendørs, ferie, venner sammen, gylden solnedgang
- Vis mennesker med synlig solbrun/gylden hud der det passer
- Inkluder spesifikke detaljer: sted, tidspunkt, lys, handling, objekter, farger
- Bruk engelsk, 2-4 setninger
- Aldri nevn tekst/logo/watermark i beskrivelsen

Svar KUN med bildebeskrivelsen, ingen annen tekst.`
      }],
    });
    const text = response.content[0].type === "text" ? response.content[0].text.trim() : "";
    if (text.length > 20) return text;
  } catch (err) {
    console.warn("[ImagePipeline] AI prompt generation failed, using enhanced fallback:", err);
  }
  const timestamp = Date.now();
  const variation = timestamp % 7;
  const angles = ["close-up", "wide shot", "overhead view", "side angle", "environmental portrait", "detail shot", "candid moment"];
  return `${existingQuery}, ${angles[variation]}, unique composition, editorial style photography`;
}

async function generateFeaturedPrompt(
  title: string,
  excerpt: string | null | undefined,
  keywords: string | null | undefined,
): Promise<string> {
  const styleDirective = await getImageStyleDirective();
  try {
    const anthropic = new Anthropic();
    const response = await anthropic.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 400,
      messages: [{
        role: "user",
        content: `Du er en art director for betakaroten.plus — en luksuriøs helse/skjønnhets-blogg om betakaroten og naturlig hudpleie.

Lag en UNIK og SPESIFIKK fotobeskrivelse for hovedbildet til denne artikkelen:

TITTEL: "${title}"
UTDRAG: "${(excerpt || "").slice(0, 300)}"
NØKKELORD: "${keywords || ""}"
${styleDirective ? `\nSTILDIREKTIV (VIKTIG — FØLG DETTE): ${styleDirective}` : ""}

Krav:
- Beskriv en helt unik scene som INGEN annen artikkel ville brukt
- Scenen skal visuelt representere artikkelen tema på en kreativ måte
- VARIER typen scene: vennegjeng på strand, par ved basseng, solbading, morgenrutine, ferie-øyeblikk, aktiv utendørs
- Vis mennesker i ULIKE ALDRE (20-50+), gjerne grupper/venner, ikke bare enkeltpersoner
- Vis synlig solbrun/gylden hud der det passer — folk som nyter solen og livet
- Inkluder spesifikke detaljer: sted, tidspunkt, lys, farger, objekter, handling
- Tonen skal matche luxury lifestyle — varm, autentisk, premium
- Bildet skal fungere som et sterk hero-bilde i widescreen-format
- Bruk engelsk, 3-5 setninger
- Aldri nevn tekst/logo/watermark

Svar KUN med bildebeskrivelsen.`
      }],
    });
    const text = response.content[0].type === "text" ? response.content[0].text.trim() : "";
    if (text.length > 30) return text;
  } catch (err) {
    console.warn("[ImagePipeline] Featured prompt generation failed:", err);
  }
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
    const regex = /<div\s+data-widget="contextual-image"\s+data-query="([^"]*)"\s+data-alt="([^"]*)"\s+data-caption="([^"]*)"[^>]*><\/div>/gi;
    const matches: RegExpExecArray[] = [];
    let m: RegExpExecArray | null;
    while ((m = regex.exec(htmlContent)) !== null) {
      matches.push(m);
    }

    if (matches.length === 0) {
      console.log(`[ImagePipeline] No contextual-image widgets found in article ${articleId}`);
      return htmlContent;
    }

    console.log(`[ImagePipeline] Found ${matches.length} contextual-image widget(s) in article ${articleId}`);

    let title = articleTitle || "";
    if (!title) {
      const art = await storage.getArticleById(articleId);
      title = art?.title || "";
    }

    let processedHtml = htmlContent;
    let imageIndex = 0;

    for (const match of matches) {
      const [fullMatch, query, alt, caption] = match;
      imageIndex++;

      try {
        let downloaded: { buffer: Buffer; contentType: string } | null = null;
        let altText = alt || `Illustrasjon: ${query}`;
        let isAiGenerated = false;

        const sectionContext = extractSectionContext(htmlContent, match.index);
        const contextualPrompt = await generateContextualPrompt(title, sectionContext, query);
        console.log(`[ImagePipeline] Contextual prompt for image ${imageIndex}: "${contextualPrompt.substring(0, 150)}..."`);

        downloaded = await generateAIImage(contextualPrompt, "1536x1024");
        if (downloaded) {
          isAiGenerated = true;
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

        const figureHtml = `<figure class="contextual-image" style="margin: 2rem 0;"><img src="${publicUrl}" alt="${altText}" loading="lazy" style="width: 100%;" />${caption ? `<figcaption style="text-align: center; font-size: 0.875rem; color: #78716c; margin-top: 0.5rem;">${caption}</figcaption>` : ''}</figure>`;

        processedHtml = processedHtml.replace(fullMatch, figureHtml);
        console.log(`[ImagePipeline] Contextual image ${imageIndex} (${isAiGenerated ? 'gpt-image-1' : 'Pexels'}): ${publicUrl}`);

      } catch (imgErr) {
        console.warn(`[ImagePipeline] Error processing contextual image "${query}":`, imgErr);
        processedHtml = processedHtml.replace(fullMatch, '');
      }
    }

    return processedHtml;
  } catch (error) {
    console.error("[ImagePipeline] processArticleImages error:", error);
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

    const uniquePrompt = await generateContextualPrompt(title, context, query);
    console.log(`[ImagePipeline] AI-generated unique prompt: "${uniquePrompt.substring(0, 200)}..."`);

    const aiResult = await generateAIImage(uniquePrompt);
    if (aiResult) {
      const alt = `Illustrasjon: ${query}`;
      const result = await saveImageResult(articleId, aiResult, slug, query, alt, `contextual-regen`, true);
      if (result) {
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

export async function generateArticleFeaturedImage(
  articleId: string,
  title: string,
  excerpt?: string | null,
  slug?: string | null,
  keywords?: string | null
): Promise<{ url: string; alt: string } | null> {
  try {
    console.log(`[ImagePipeline] Generating featured image for "${title}"`);

    const aiSubject = await generateFeaturedPrompt(title, excerpt, keywords);
    console.log(`[ImagePipeline] Featured AI prompt: "${aiSubject.substring(0, 200)}..."`);
    const aiResult = await generateAIImage(aiSubject);

    if (aiResult) {
      const alt = `Illustrasjon: ${title}`;
      const result = await saveImageResult(articleId, aiResult, slug, title, alt, "featured", true);
      if (result) {
        await db.update(articles)
          .set({ featuredImageUrl: result.url, featuredImageAlt: result.alt })
          .where(eq(articles.id, articleId));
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
