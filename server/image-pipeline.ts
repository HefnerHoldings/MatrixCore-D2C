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

function buildDallePrompt(title: string, keywords?: string | null, context?: string, safeMode = false): string {
  const titleLower = title.toLowerCase();
  const base = "Professional editorial photograph for a Scandinavian health and beauty brand. Natural lighting, warm golden tones, shallow depth of field. No text, no logos, no watermarks.";

  if (safeMode) {
    if (titleLower.includes("sol") || titleLower.includes("brun") || titleLower.includes("tan") || titleLower.includes("gylden")) {
      return `${base} Golden sunlight streaming through a window onto fresh carrots, mangoes, and apricots arranged on a linen cloth. Warm summer glow, Scandinavian interior.`;
    }
    if (titleLower.includes("mat") || titleLower.includes("spis") || titleLower.includes("diett") || titleLower.includes("kost")) {
      return `${base} Beautiful flat-lay of colorful healthy foods rich in beta-carotene — sweet potatoes, carrots, mangoes, apricots, spinach, bell peppers. Appetizing overhead food photography on rustic wood.`;
    }
    if (titleLower.includes("vitamin") || titleLower.includes("kosttilskudd") || titleLower.includes("supplement") || titleLower.includes("tablett")) {
      return `${base} Natural health supplement capsules in an amber glass bottle next to fresh orange carrots and sliced mangoes on a marble surface. Clean, modern wellness aesthetic.`;
    }
    if (titleLower.includes("hud") || titleLower.includes("skin") || titleLower.includes("hudpleie")) {
      return `${base} Luxurious skincare products with natural botanical ingredients arranged on a clean white surface with soft golden light.`;
    }
    if (titleLower.includes("vinter")) {
      return `${base} Cozy winter wellness scene — warm tea, supplements, candles, and orange fruits on a knitted blanket. Soft natural light, Scandinavian hygge atmosphere.`;
    }
    if (context) {
      const safeContext = context.replace(/woman|man|person|people|portrait|face|girl|lady/gi, "wellness scene");
      return `${base} ${safeContext}. Warm tones, clean composition, wellness aesthetic.`;
    }
    return `${base} Natural wellness products and fresh orange vegetables arranged elegantly on a light wooden surface. Warm Scandinavian aesthetic.`;
  }

  if (titleLower.includes("sol") || titleLower.includes("brun") || titleLower.includes("tan") || titleLower.includes("gylden")) {
    return `${base} A smiling Scandinavian woman enjoying golden sunlight outdoors in a garden. She has a warm, healthy sun-kissed glow. Lifestyle photography, candid and natural.`;
  }
  if (titleLower.includes("antioksidant")) {
    return `${base} A happy woman in a bright kitchen holding a smoothie bowl full of colorful berries and leafy greens. Fresh fruits and vegetables on the counter. Healthy lifestyle.`;
  }
  if (titleLower.includes("vitamin") || titleLower.includes("kosttilskudd") || titleLower.includes("supplement") || titleLower.includes("tablett")) {
    return `${base} A woman holding a glass of water and a supplement capsule, smiling in a bright modern kitchen. Fresh fruits and a supplement bottle on the counter. Wellness lifestyle.`;
  }
  if (titleLower.includes("kollagen") || titleLower.includes("collagen")) {
    return `${base} A woman applying skincare serum to her cheek in a bright bathroom mirror. Clean skin, natural makeup, soft morning light. Premium skincare routine.`;
  }
  if (titleLower.includes("hår") || titleLower.includes("hair")) {
    return `${base} A woman brushing her long healthy shiny hair by a window. Soft natural light, Scandinavian interior. Hair care and wellness concept.`;
  }
  if (titleLower.includes("negler") || titleLower.includes("nails")) {
    return `${base} Close-up of a woman's well-manicured natural nails holding a cup of herbal tea. Soft warm lighting, cozy spa aesthetic.`;
  }
  if (titleLower.includes("mat") || titleLower.includes("spis") || titleLower.includes("diett") || titleLower.includes("kost")) {
    return `${base} A woman preparing a colorful healthy meal with carrots, sweet potatoes, mangoes, and leafy greens in a bright Scandinavian kitchen. Overhead food photography.`;
  }
  if (titleLower.includes("hud") || titleLower.includes("skin") || titleLower.includes("hudpleie")) {
    return `${base} A woman with clear glowing skin smiling softly in natural light. Minimalist Scandinavian setting, skincare and wellness concept. Warm tones.`;
  }
  if (titleLower.includes("vinter")) {
    return `${base} A woman in a cozy sweater holding a warm drink by a frost-covered window. Soft natural light, warm indoor tones, Scandinavian hygge atmosphere.`;
  }
  if (titleLower.includes("sommer") || titleLower.includes("ferie")) {
    return `${base} A woman with healthy bronzed skin enjoying a summer day in a Scandinavian garden. Light dress, natural smile, golden hour sunlight.`;
  }

  if (context) {
    return `${base} ${context}. Warm tones, natural setting, lifestyle photography.`;
  }

  return `${base} A woman with radiant healthy skin in a bright natural setting, holding a glass of orange juice. Warm Scandinavian aesthetic, lifestyle wellness photography.`;
}

async function generateDalleImage(
  prompt: string,
  size: "1792x1024" | "1024x1024" = "1792x1024"
): Promise<{ buffer: Buffer; contentType: string; blocked?: boolean } | null> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    console.error("[ImagePipeline] OPENAI_API_KEY not configured — cannot generate DALL-E image");
    return null;
  }

  try {
    const openai = new OpenAI({ apiKey });
    const response = await openai.images.generate({
      model: "dall-e-3",
      prompt,
      n: 1,
      size,
      quality: "standard",
    });

    const imageUrl = response.data?.[0]?.url;
    if (!imageUrl) {
      console.error("[ImagePipeline] DALL-E returned no image URL");
      return null;
    }

    const res = await fetch(imageUrl);
    if (!res.ok) {
      console.error(`[ImagePipeline] Failed to download DALL-E image: ${res.status}`);
      return null;
    }

    const arrayBuffer = await res.arrayBuffer();
    return { buffer: Buffer.from(arrayBuffer), contentType: "image/png" };
  } catch (err: any) {
    const msg = err?.message || String(err);
    if (msg.includes("content_policy_violation") || msg.includes("content filters") || msg.includes("safety")) {
      console.warn(`[ImagePipeline] DALL-E content filter blocked prompt, will retry with safe mode`);
      return { buffer: Buffer.alloc(0), contentType: "image/png", blocked: true };
    }
    console.error("[ImagePipeline] DALL-E generation failed:", msg);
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
  const skinKeywords = [
    "hudpleie", "hud", "hudkvalitet", "ansikt", "skjønnhet",
    "solbrun", "solbruning", "solfarge", "glow",
    "antioksidant", "vitamin", "kosttilskudd", "supplement",
    "kollagen", "betakaroten", "astaxanthin",
    "negler", "hår",
  ];

  const titleLower = title.toLowerCase();

  if (titleLower.includes("sol") || titleLower.includes("brun") || titleLower.includes("tan")) {
    return "woman golden tan skin sunshine beauty";
  }
  if (titleLower.includes("antioksidant") || titleLower.includes("vitamin")) {
    return "healthy skin supplements vitamins beauty";
  }
  if (titleLower.includes("kollagen") || titleLower.includes("collagen")) {
    return "youthful skin collagen beauty glow";
  }
  if (titleLower.includes("hår") || titleLower.includes("hair")) {
    return "beautiful healthy hair woman beauty";
  }
  if (titleLower.includes("negler") || titleLower.includes("nails")) {
    return "beautiful nails beauty care manicure";
  }
  if (titleLower.includes("hud") || titleLower.includes("skin")) {
    return "beautiful healthy skin woman skincare";
  }

  const hasBeautyContext = skinKeywords.some(kw => titleLower.includes(kw));
  if (hasBeautyContext) {
    return "woman beauty skincare healthy glow";
  }

  return "beauty skincare healthy lifestyle woman";
}

async function acquireImage(
  searchQuery: string,
  title: string,
  keywords: string | null | undefined,
  context: string | undefined,
  dalleSize: "1792x1024" | "1024x1024" = "1792x1024"
): Promise<{ buffer: Buffer; contentType: string; alt: string; aiGenerated: boolean } | null> {
  const pexelsPhoto = await searchPexels(searchQuery);
  if (pexelsPhoto) {
    const downloaded = await downloadImage(pexelsPhoto.src.large);
    if (downloaded) {
      return {
        ...downloaded,
        alt: pexelsPhoto.alt || "",
        aiGenerated: false,
      };
    }
  }

  console.log(`[ImagePipeline] Pexels unavailable, using DALL-E (people-first)`);
  const peoplePrompt = buildDallePrompt(title, keywords, context, false);
  const generated = await generateDalleImage(peoplePrompt, dalleSize);

  if (generated && !generated.blocked) {
    return {
      buffer: generated.buffer,
      contentType: generated.contentType,
      alt: searchQuery,
      aiGenerated: true,
    };
  }

  if (generated?.blocked) {
    console.log(`[ImagePipeline] Retrying DALL-E with safe mode (product/food images)`);
    const safePrompt = buildDallePrompt(title, keywords, context, true);
    const safeGenerated = await generateDalleImage(safePrompt, dalleSize);
    if (safeGenerated && !safeGenerated.blocked) {
      return {
        buffer: safeGenerated.buffer,
        contentType: safeGenerated.contentType,
        alt: searchQuery,
        aiGenerated: true,
      };
    }
  }

  return null;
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
        const image = await acquireImage(query, query, null, query, "1024x1024");

        if (!image) {
          console.warn(`[ImagePipeline] No image source available for query "${query}", removing marker`);
          processedHtml = processedHtml.replace(fullMatch, '');
          continue;
        }

        const ext = image.contentType.includes("png") ? "png" : "jpg";
        const filename = `${slug || articleId}-contextual-${imageIndex}.${ext}`;
        const publicUrl = await uploadBufferToStorage(image.buffer, filename, image.contentType);

        if (!publicUrl) {
          console.warn(`[ImagePipeline] Failed to upload image for query "${query}", removing marker`);
          processedHtml = processedHtml.replace(fullMatch, '');
          continue;
        }

        const altText = alt || image.alt || `Illustrasjon: ${query}`;

        await storage.createMediaAsset({
          type: "image",
          filename,
          originalName: filename,
          mimeType: image.contentType,
          size: image.buffer.length,
          objectPath: publicUrl,
          url: publicUrl,
          altText,
          aiGenerated: image.aiGenerated,
        });

        const figureHtml = `<figure class="contextual-image" style="margin: 2rem 0;"><img src="${publicUrl}" alt="${altText}" loading="lazy" style="width: 100%; border-radius: 0.5rem;" />${caption ? `<figcaption style="text-align: center; font-size: 0.875rem; color: #78716c; margin-top: 0.5rem;">${caption}</figcaption>` : ''}</figure>`;

        processedHtml = processedHtml.replace(fullMatch, figureHtml);
        const source = image.aiGenerated ? "DALL-E" : "Pexels";
        console.log(`[ImagePipeline] Contextual image ${imageIndex} placed (${source}): ${publicUrl}`);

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

    console.log(`[ImagePipeline] Search query: "${searchQuery}"`);

    const image = await acquireImage(searchQuery, title, keywords, undefined, "1792x1024");

    if (!image) {
      console.error("[ImagePipeline] No image source available (Pexels + DALL-E both failed)");
      return null;
    }

    const ext = image.contentType.includes("png") ? "png" : "jpg";
    const filename = `${slug || articleId}-featured.${ext}`;
    const publicUrl = await uploadBufferToStorage(image.buffer, filename, image.contentType);
    if (!publicUrl) return null;

    const alt = image.alt || `Illustrasjon for ${title}`;
    const source = image.aiGenerated ? "DALL-E" : "Pexels";

    await storage.createMediaAsset({
      type: "image",
      filename,
      originalName: filename,
      mimeType: image.contentType,
      size: image.buffer.length,
      objectPath: publicUrl,
      url: publicUrl,
      altText: alt,
      aiGenerated: image.aiGenerated,
    });

    await db.update(articles)
      .set({ featuredImageUrl: publicUrl, featuredImageAlt: alt })
      .where(eq(articles.id, articleId));

    console.log(`[ImagePipeline] Featured image saved (${source}): ${publicUrl}`);
    return { url: publicUrl, alt };
  } catch (error) {
    console.error("[ImagePipeline] Error generating featured image:", error);
    return null;
  }
}
