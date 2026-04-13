import { db } from "../db";
import { brandResearchScans, brandGalleryAssets, brandbooks, brandRules, products } from "@shared/schema";
import { eq, desc, and } from "drizzle-orm";
import { routeModelCall, parseJsonObject } from "./model-router";
import type { BrandResearchScan, InsertBrandResearchScan } from "@shared/schema";

interface PageData {
  url: string;
  title: string;
  description: string;
  headings: string[];
  paragraphs: string[];
  ctas: string[];
  images: Array<{ src: string; alt: string; type: string }>;
  metaDescription: string;
  ogImage: string;
}

export async function getAllScans(): Promise<BrandResearchScan[]> {
  return db.select().from(brandResearchScans).orderBy(desc(brandResearchScans.createdAt));
}

export async function getScanById(id: string): Promise<BrandResearchScan | undefined> {
  const [scan] = await db.select().from(brandResearchScans).where(eq(brandResearchScans.id, id));
  return scan;
}

export async function getScansByProductId(productId: string): Promise<BrandResearchScan[]> {
  return db.select().from(brandResearchScans)
    .where(eq(brandResearchScans.productId, productId))
    .orderBy(desc(brandResearchScans.createdAt));
}

export async function deleteScan(id: string): Promise<void> {
  await db.delete(brandResearchScans).where(eq(brandResearchScans.id, id));
}

async function fetchPageHtml(url: string): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; BrandResearchBot/1.0)",
        "Accept": "text/html",
      },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.text();
  } finally {
    clearTimeout(timeout);
  }
}

function extractPageData(html: string, url: string): PageData {
  const titleMatch = html.match(/<title[^>]*>(.*?)<\/title>/is);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, " ").trim() : "";

  const metaDescMatch = html.match(/<meta[^>]*name=["']description["'][^>]*content=["']([^"']*)["']/is)
    || html.match(/<meta[^>]*content=["']([^"']*)["'][^>]*name=["']description["']/is);
  const metaDescription = metaDescMatch ? metaDescMatch[1].trim() : "";

  const ogImageMatch = html.match(/<meta[^>]*property=["']og:image["'][^>]*content=["']([^"']*)["']/is)
    || html.match(/<meta[^>]*content=["']([^"']*)["'][^>]*property=["']og:image["']/is);
  const ogImage = ogImageMatch ? ogImageMatch[1].trim() : "";

  const headings: string[] = [];
  const headingRegex = /<h[1-6][^>]*>(.*?)<\/h[1-6]>/gis;
  let match;
  while ((match = headingRegex.exec(html)) !== null) {
    const text = match[1].replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
    if (text.length > 2 && text.length < 300) headings.push(text);
  }

  const paragraphs: string[] = [];
  const pRegex = /<p[^>]*>(.*?)<\/p>/gis;
  while ((match = pRegex.exec(html)) !== null) {
    const text = match[1].replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
    if (text.length > 20 && text.length < 1000) paragraphs.push(text);
  }

  const ctas: string[] = [];
  const buttonRegex = /<(?:button|a)[^>]*class[^>]*(?:btn|cta|button|kjøp|bestill)[^>]*>(.*?)<\/(?:button|a)>/gis;
  while ((match = buttonRegex.exec(html)) !== null) {
    const text = match[1].replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
    if (text.length > 1 && text.length < 100) ctas.push(text);
  }
  const ctaLinkRegex = /<a[^>]*>(.*?(?:kjøp|bestill|prøv|start|abonner|les mer|se mer|handle|shop).*?)<\/a>/gis;
  while ((match = ctaLinkRegex.exec(html)) !== null) {
    const text = match[1].replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
    if (text.length > 1 && text.length < 100 && !ctas.includes(text)) ctas.push(text);
  }

  const images: Array<{ src: string; alt: string; type: string }> = [];
  const imgRegex = /<img[^>]*src=["']([^"']+)["'][^>]*(?:alt=["']([^"']*)["'])?[^>]*>/gis;
  while ((match = imgRegex.exec(html)) !== null) {
    let src = match[1].trim();
    const alt = match[2]?.trim() || "";
    if (src.startsWith("/")) {
      try {
        const base = new URL(url);
        src = `${base.protocol}//${base.host}${src}`;
      } catch {}
    }
    if (src.startsWith("http") && !src.includes("data:")) {
      const type = alt.toLowerCase().includes("logo") ? "logo"
        : src.includes("product") || alt.toLowerCase().includes("produkt") ? "product"
        : "content";
      images.push({ src, alt, type });
    }
  }

  return {
    url,
    title,
    description: metaDescription,
    headings: headings.slice(0, 30),
    paragraphs: paragraphs.slice(0, 30),
    ctas: [...new Set(ctas)].slice(0, 15),
    images: images.slice(0, 40),
    metaDescription,
    ogImage,
  };
}

function discoverInternalLinks(html: string, baseUrl: string): string[] {
  const base = new URL(baseUrl);
  const links = new Set<string>();
  const linkRegex = /href=["']([^"'#]+)["']/gi;
  let match;
  while ((match = linkRegex.exec(html)) !== null) {
    let href = match[1].trim();
    if (href.startsWith("/") && !href.startsWith("//")) {
      href = `${base.protocol}//${base.host}${href}`;
    }
    try {
      const linkUrl = new URL(href);
      if (linkUrl.host === base.host && !href.match(/\.(jpg|jpeg|png|gif|svg|css|js|pdf|zip|mp4|webm|woff|woff2|ttf|ico)$/i)) {
        const clean = `${linkUrl.protocol}//${linkUrl.host}${linkUrl.pathname}`.replace(/\/$/, "");
        links.add(clean);
      }
    } catch {}
  }
  return Array.from(links);
}

export async function crawlDomain(domain: string, productId?: string): Promise<BrandResearchScan> {
  const baseUrl = domain.startsWith("http") ? domain : `https://${domain}`;

  const [scan] = await db.insert(brandResearchScans).values({
    productId: productId || null,
    domain,
    status: "scanning",
  }).returning();

  try {
    const homeHtml = await fetchPageHtml(baseUrl);
    const homeData = extractPageData(homeHtml, baseUrl);

    const internalLinks = discoverInternalLinks(homeHtml, baseUrl);
    const pagesToScan = [baseUrl, ...internalLinks.slice(0, 24)];
    const uniquePages = [...new Set(pagesToScan)];

    const allPages: Array<{ url: string; title: string; description: string }> = [];
    const allTexts: Array<{ page: string; headings: string[]; paragraphs: string[]; ctas: string[] }> = [];
    const allImages: Array<{ url: string; alt: string; page: string; type: string }> = [];

    for (const pageUrl of uniquePages) {
      try {
        const html = pageUrl === baseUrl ? homeHtml : await fetchPageHtml(pageUrl);
        const data = extractPageData(html, pageUrl);

        allPages.push({ url: data.url, title: data.title, description: data.description });
        allTexts.push({ page: data.url, headings: data.headings, paragraphs: data.paragraphs, ctas: data.ctas });

        for (const img of data.images) {
          if (!allImages.find(i => i.url === img.src)) {
            allImages.push({ url: img.src, alt: img.alt, page: data.url, type: img.type });
          }
        }
      } catch (err) {
        allPages.push({ url: pageUrl, title: "(feil ved henting)", description: String(err) });
      }
    }

    const [updated] = await db.update(brandResearchScans)
      .set({
        pages: allPages,
        extractedTexts: allTexts,
        extractedImages: allImages,
        status: "analyzing",
      })
      .where(eq(brandResearchScans.id, scan.id))
      .returning();

    const brandVoice = await analyzeBrandVoice(allTexts, allImages, allPages, domain);

    const [final] = await db.update(brandResearchScans)
      .set({
        brandVoiceAnalysis: brandVoice,
        status: "completed",
        completedAt: new Date(),
      })
      .where(eq(brandResearchScans.id, scan.id))
      .returning();

    return final;
  } catch (error: any) {
    const [failed] = await db.update(brandResearchScans)
      .set({ status: "failed", error: error.message })
      .where(eq(brandResearchScans.id, scan.id))
      .returning();
    return failed;
  }
}

async function analyzeBrandVoice(
  texts: Array<{ page: string; headings: string[]; paragraphs: string[]; ctas: string[] }>,
  images: Array<{ url: string; alt: string; page: string; type: string }>,
  pages: Array<{ url: string; title: string; description: string }>,
  domain: string,
): Promise<BrandResearchScan["brandVoiceAnalysis"]> {
  const allHeadings = texts.flatMap(t => t.headings).slice(0, 50);
  const allParagraphs = texts.flatMap(t => t.paragraphs).slice(0, 30);
  const allCtas = [...new Set(texts.flatMap(t => t.ctas))].slice(0, 20);
  const pageTitles = pages.map(p => `${p.title} — ${p.url}`).slice(0, 25);
  const imageDescriptions = images.slice(0, 20).map(i => `${i.alt || "(uten alt)"} [${i.type}] på ${i.page}`);

  const prompt = `Du er en brand-analytiker. Analyser innholdet fra nettstedet "${domain}" og bygg en komplett brand voice-profil.

SIDETITLER:
${pageTitles.join("\n")}

OVERSKRIFTER (utvalg):
${allHeadings.join("\n")}

BRØDTEKST (utvalg):
${allParagraphs.slice(0, 15).join("\n\n")}

CALL-TO-ACTION-TEKSTER:
${allCtas.join(", ")}

BILDEINNHOLD:
${imageDescriptions.join("\n")}

Returner BARE gyldig JSON med denne strukturen:
{
  "toneWords": ["ord som beskriver tonen, min 6 stk"],
  "avoidWords": ["ord/uttrykk brandet unngår, min 5 stk"],
  "voiceStyle": "Én setning som beskriver brand voice",
  "colorPalette": ["#hex-farger du kan gjenkjenne fra innholdet, min 3"],
  "typography": ["typografi-beskrivelser basert på innholdet"],
  "keyMessages": ["hovedbudskap som går igjen, min 3 stk"],
  "emotionalTone": "Beskrivelse av emosjonell tone",
  "targetAudienceInferred": "Hvem brandet henvender seg til",
  "brandPersonality": "Kort beskrivelse av brandets personlighet",
  "visualStyle": "Beskrivelse av visuell stil"
}`;

  try {
    const response = await routeModelCall({
      tier: "reasoning",
      systemPrompt: "Du er ekspert på merkevareanalyse og brand strategy. Svar alltid på norsk. Returner kun gyldig JSON.",
      userPrompt: prompt,
    });

    const parsed = parseJsonObject(response.text);
    return {
      toneWords: (parsed.toneWords as string[]) || [],
      avoidWords: (parsed.avoidWords as string[]) || [],
      voiceStyle: (parsed.voiceStyle as string) || "",
      colorPalette: (parsed.colorPalette as string[]) || [],
      typography: (parsed.typography as string[]) || [],
      keyMessages: (parsed.keyMessages as string[]) || [],
      emotionalTone: (parsed.emotionalTone as string) || "",
      targetAudienceInferred: (parsed.targetAudienceInferred as string) || "",
      brandPersonality: (parsed.brandPersonality as string) || "",
      visualStyle: (parsed.visualStyle as string) || "",
    };
  } catch {
    return {
      toneWords: [],
      avoidWords: [],
      voiceStyle: "Analyse feilet",
      colorPalette: [],
      typography: [],
      keyMessages: [],
      emotionalTone: "",
      targetAudienceInferred: "",
      brandPersonality: "",
      visualStyle: "",
    };
  }
}

export async function applyResearchToBrandbook(scanId: string, brandbookId: string): Promise<void> {
  const scan = await getScanById(scanId);
  if (!scan || !scan.brandVoiceAnalysis) throw new Error("Scan not found or incomplete");

  const voice = scan.brandVoiceAnalysis;
  const rulesToCreate = [
    { category: "tone", ruleType: "tone_words", value: voice.toneWords, priority: 8 },
    { category: "tone", ruleType: "avoid_words", value: voice.avoidWords, priority: 8 },
    { category: "tone", ruleType: "voice", value: { style: voice.voiceStyle, personality: voice.brandPersonality, emotionalTone: voice.emotionalTone }, priority: 7 },
    { category: "visual", ruleType: "color_palette", value: voice.colorPalette, priority: 8 },
    { category: "visual", ruleType: "visual_style", value: { style: voice.visualStyle, typography: voice.typography }, priority: 7 },
    { category: "tone", ruleType: "key_messages", value: voice.keyMessages, priority: 6 },
    { category: "tone", ruleType: "target_audience", value: voice.targetAudienceInferred, priority: 6 },
  ];

  for (const rule of rulesToCreate) {
    await db.insert(brandRules).values({ ...rule, brandbookId });
  }
}

export async function getAllGalleryAssets(productId?: string) {
  if (productId) {
    return db.select().from(brandGalleryAssets).where(eq(brandGalleryAssets.productId, productId));
  }
  return db.select().from(brandGalleryAssets);
}

export async function getApprovedGalleryAssets(productId?: string) {
  if (productId) {
    return db.select().from(brandGalleryAssets)
      .where(and(eq(brandGalleryAssets.productId, productId), eq(brandGalleryAssets.approved, true)));
  }
  return db.select().from(brandGalleryAssets).where(eq(brandGalleryAssets.approved, true));
}

export async function createGalleryAsset(data: {
  productId?: string;
  category: string;
  subCategory?: string;
  name: string;
  url: string;
  objectPath?: string;
  mimeType?: string;
  fileSize?: number;
  width?: number;
  height?: number;
  tags?: string[];
  metadata?: Record<string, unknown>;
  canonicalReference?: boolean;
  canonicalAngle?: string;
  duration?: number;
  thumbnailUrl?: string;
  format?: string;
  qualityScore?: number;
  dominantColors?: string[];
  aiAnalysis?: Record<string, unknown>;
  approved?: boolean;
}) {
  const [asset] = await db.insert(brandGalleryAssets).values(data as any).returning();
  return asset;
}

export async function updateGalleryAsset(id: string, data: Partial<{
  category: string;
  subCategory: string;
  name: string;
  tags: string[];
  metadata: Record<string, unknown>;
  sortOrder: number;
  canonicalReference: boolean;
  canonicalAngle: string | null;
  qualityScore: number;
  dominantColors: string[];
  aiAnalysis: Record<string, unknown>;
  approved: boolean;
  duration: number;
  thumbnailUrl: string;
  format: string;
}>) {
  const [asset] = await db.update(brandGalleryAssets)
    .set(data as any)
    .where(eq(brandGalleryAssets.id, id))
    .returning();
  return asset;
}

export async function deleteGalleryAsset(id: string) {
  await db.delete(brandGalleryAssets).where(eq(brandGalleryAssets.id, id));
}

export async function bulkUpdateGalleryAssets(ids: string[], data: Partial<{
  category: string;
  subCategory: string;
  tags: string[];
  approved: boolean;
}>) {
  const results = [];
  for (const id of ids) {
    const [asset] = await db.update(brandGalleryAssets)
      .set(data as any)
      .where(eq(brandGalleryAssets.id, id))
      .returning();
    if (asset) results.push(asset);
  }
  return results;
}

export async function bulkDeleteGalleryAssets(ids: string[]) {
  for (const id of ids) {
    await db.delete(brandGalleryAssets).where(eq(brandGalleryAssets.id, id));
  }
}
