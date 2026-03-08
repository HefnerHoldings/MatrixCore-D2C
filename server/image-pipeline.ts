import { storage } from "./storage";
import { db } from "./db";
import { objectStorageClient } from "./replit_integrations/object_storage/objectStorage";
import { articles } from "@shared/schema";
import { eq } from "drizzle-orm";
import OpenAI from "openai";

const PEXELS_BASE = "https://api.pexels.com/v1";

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
        "woman golden tan skin sunshine beach",
        "person enjoying sunshine golden hour",
        "woman sunbathing tropical pool resort",
        "golden tanned skin closeup summer",
      ],
    },
    {
      triggers: ["hud", "skin", "hudpleie", "ansikt", "skjønnhet", "glow"],
      queries: [
        "woman radiant healthy skin closeup portrait",
        "woman applying skincare morning routine",
        "clear glowing skin natural beauty portrait",
        "woman touching face beautiful skin natural light",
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

export async function processArticleImages(
  articleId: string,
  htmlContent: string,
  slug?: string | null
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

    let processedHtml = htmlContent;
    let imageIndex = 0;

    for (const match of matches) {
      const [fullMatch, query, alt, caption] = match;
      imageIndex++;

      try {
        let downloaded: { buffer: Buffer; contentType: string } | null = null;
        let altText = alt || `Illustrasjon: ${query}`;
        let isAiGenerated = false;

        const photo = await searchPexels(query);
        if (photo) {
          downloaded = await downloadImage(photo.src.large);
          if (downloaded) {
            altText = alt || photo.alt || `Illustrasjon: ${query}`;
          }
        }

        if (!downloaded) {
          const simplifiedQuery = query.split(" ").slice(0, 3).join(" ");
          if (simplifiedQuery !== query) {
            console.log(`[ImagePipeline] Pexels retry with simplified query: "${simplifiedQuery}"`);
            const retryPhoto = await searchPexels(simplifiedQuery);
            if (retryPhoto) {
              downloaded = await downloadImage(retryPhoto.src.large);
              if (downloaded) {
                altText = alt || retryPhoto.alt || `Illustrasjon: ${query}`;
              }
            }
          }
        }

        if (!downloaded) {
          console.log(`[ImagePipeline] Pexels failed for "${query}" — trying gpt-image-1`);
          downloaded = await generateAIImage(query, "1536x1024");
          if (downloaded) {
            isAiGenerated = true;
            altText = alt || `AI-illustrasjon: ${query}`;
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
): Promise<{ url: string; alt: string } | null> {
  try {
    console.log(`[ImagePipeline] Regenerating single image for query: "${query}"`);

    const photo = await searchPexels(query);
    if (photo) {
      const downloaded = await downloadImage(photo.src.large);
      if (downloaded) {
        const alt = photo.alt || `Illustrasjon: ${query}`;
        const result = await saveImageResult(articleId, downloaded, slug, query, alt, `contextual-regen`, false);
        if (result) {
          console.log(`[ImagePipeline] Single image regenerated (Pexels): ${result.url}`);
          return result;
        }
      }
    }

    console.log("[ImagePipeline] Pexels failed for single regen — trying AI fallback");
    const aiResult = await generateAIImage(query);
    if (aiResult) {
      const alt = `AI-illustrasjon: ${query}`;
      const result = await saveImageResult(articleId, aiResult, slug, query, alt, `contextual-regen`, true);
      if (result) {
        console.log(`[ImagePipeline] Single image regenerated (AI): ${result.url}`);
        return result;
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

    const searchQuery = buildSearchQuery(title, keywords);
    console.log(`[ImagePipeline] Pexels query: "${searchQuery}"`);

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
          console.log(`[ImagePipeline] Featured image (Pexels): ${result.url}`);
          return result;
        }
      }
    }

    console.log("[ImagePipeline] Pexels failed — trying gpt-image-1 fallback");
    const titleLower = title.toLowerCase();
    let aiSubject: string;
    if (titleLower.includes("sol") || titleLower.includes("brun") || titleLower.includes("tan")) {
      aiSubject = "A young woman with warm golden-tanned skin sitting on a wooden dock by a calm lake at golden hour. She wears a loose linen shirt and looks relaxed, gazing at the sunset. Warm summer atmosphere, bokeh water reflections";
    } else if (titleLower.includes("hud") || titleLower.includes("skin") || titleLower.includes("glow")) {
      aiSubject = "Close-up candid portrait of a woman with clear healthy skin, minimal makeup, morning light illuminating her face from the side through a sheer curtain. She has a relaxed genuine half-smile, natural freckles and skin texture visible";
    } else if (titleLower.includes("hår") || titleLower.includes("hair")) {
      aiSubject = "A woman running her fingers through thick healthy hair while standing on an outdoor terrace. Wind catches strands naturally. Bright daylight, lush green background slightly out of focus";
    } else if (titleLower.includes("mat") || titleLower.includes("ernæring") || titleLower.includes("vitamin") || titleLower.includes("kosttilskudd")) {
      aiSubject = "Overhead shot of a rustic wooden table with colorful fresh produce — bright orange carrots, dark green kale, sliced mango, scattered almonds, and a small ceramic bowl with golden supplement capsules. Morning kitchen light from a nearby window, lived-in authentic food styling";
    } else if (titleLower.includes("søvn") || titleLower.includes("sleep") || titleLower.includes("hvile")) {
      aiSubject = "A person peacefully sleeping in a comfortable bed with white linen sheets, soft warm morning light filtering through curtains. Calm bedroom atmosphere, a small plant and a glass of water on the bedside table";
    } else if (titleLower.includes("trening") || titleLower.includes("aktiv") || titleLower.includes("fitness")) {
      aiSubject = "A person jogging on a trail through a sunlit forest in early morning. Wearing simple athletic clothes. Dappled light through tree leaves, slight motion blur suggesting natural movement";
    } else {
      aiSubject = "A woman sitting cross-legged on a sun-drenched wooden balcony overlooking green hills, holding a warm cup of tea. She wears comfortable casual clothing and looks content and relaxed. Natural morning light, organic materials, warm tones";
    }
    const aiResult = await generateAIImage(aiSubject);

    if (aiResult) {
      const alt = `AI-generert illustrasjon: ${title}`;
      const result = await saveImageResult(articleId, aiResult, slug, title, alt, "featured", true);
      if (result) {
        await db.update(articles)
          .set({ featuredImageUrl: result.url, featuredImageAlt: result.alt })
          .where(eq(articles.id, articleId));
        console.log(`[ImagePipeline] Featured image (gpt-image-1): ${result.url}`);
        return result;
      }
    }

    console.log("[ImagePipeline] Both Pexels and gpt-image-1 failed — no featured image");
    return null;
  } catch (error) {
    console.error("[ImagePipeline] Error generating featured image:", error);
    return null;
  }
}
