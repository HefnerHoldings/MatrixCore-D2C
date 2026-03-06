import { storage } from "./storage";
import { db } from "./db";
import { objectStorageClient } from "./replit_integrations/object_storage/objectStorage";
import { articles } from "@shared/schema";
import { eq } from "drizzle-orm";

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
        const photo = await searchPexels(query);
        if (!photo) {
          console.warn(`[ImagePipeline] No Pexels result for query "${query}", removing marker`);
          processedHtml = processedHtml.replace(fullMatch, '');
          continue;
        }

        const imageUrl = photo.src.large;
        const downloaded = await downloadImage(imageUrl);
        if (!downloaded) {
          console.warn(`[ImagePipeline] Failed to download image for query "${query}", removing marker`);
          processedHtml = processedHtml.replace(fullMatch, '');
          continue;
        }

        const ext = downloaded.contentType.includes("png") ? "png" : "jpg";
        const filename = `${slug || articleId}-contextual-${imageIndex}.${ext}`;
        const publicUrl = await uploadBufferToStorage(downloaded.buffer, filename, downloaded.contentType);

        if (!publicUrl) {
          console.warn(`[ImagePipeline] Failed to upload image for query "${query}", removing marker`);
          processedHtml = processedHtml.replace(fullMatch, '');
          continue;
        }

        const altText = alt || photo.alt || `Illustrasjon: ${query}`;

        await storage.createMediaAsset({
          type: "image",
          filename,
          originalName: filename,
          mimeType: downloaded.contentType,
          size: downloaded.buffer.length,
          objectPath: publicUrl,
          url: publicUrl,
          altText,
          aiGenerated: false,
        });

        const figureHtml = `<figure class="contextual-image" style="margin: 2rem 0;"><img src="${publicUrl}" alt="${altText}" loading="lazy" style="width: 100%; border-radius: 0.5rem;" />${caption ? `<figcaption style="text-align: center; font-size: 0.875rem; color: #78716c; margin-top: 0.5rem;">${caption}</figcaption>` : ''}</figure>`;

        processedHtml = processedHtml.replace(fullMatch, figureHtml);
        console.log(`[ImagePipeline] Contextual image ${imageIndex} placed: ${publicUrl}`);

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

    const photo = await searchPexels(searchQuery);

    if (photo) {
      const imageUrl = photo.src.large;
      const downloaded = await downloadImage(imageUrl);
      if (!downloaded) {
        console.error("[ImagePipeline] Failed to download Pexels image");
        return null;
      }

      const ext = downloaded.contentType.includes("png") ? "png" : "jpg";
      const filename = `${slug || articleId}-featured.${ext}`;
      const publicUrl = await uploadBufferToStorage(downloaded.buffer, filename, downloaded.contentType);
      if (!publicUrl) return null;

      const alt = photo.alt || `Illustrasjon for ${title}`;

      await storage.createMediaAsset({
        type: "image",
        filename,
        originalName: filename,
        mimeType: downloaded.contentType,
        size: downloaded.buffer.length,
        objectPath: publicUrl,
        url: publicUrl,
        altText: alt,
        aiGenerated: false,
      });

      await db.update(articles)
        .set({ featuredImageUrl: publicUrl, featuredImageAlt: alt })
        .where(eq(articles.id, articleId));

      console.log(`[ImagePipeline] Featured image saved: ${publicUrl}`);
      return { url: publicUrl, alt };
    }

    console.log("[ImagePipeline] No Pexels API key or no results — skipping image generation");
    return null;
  } catch (error) {
    console.error("[ImagePipeline] Error generating featured image:", error);
    return null;
  }
}
