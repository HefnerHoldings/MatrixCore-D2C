import { storage } from "../storage";
import crypto from "crypto";

export function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') { current += '"'; i++; }
      else if (ch === '"') { inQuotes = false; }
      else { current += ch; }
    } else {
      if (ch === '"') { inQuotes = true; }
      else if (ch === ',' || ch === ';' || ch === '\t') { fields.push(current.trim()); current = ""; }
      else { current += ch; }
    }
  }
  fields.push(current.trim());
  return fields;
}

export function parseNorwegianNumber(val: string): number {
  if (!val) return 0;
  const cleaned = val.replace(/\s/g, "").replace(/[^\d.,\-]/g, "");
  const hasCommaDecimal = /\d+,\d{1,2}$/.test(cleaned);
  let normalized: string;
  if (hasCommaDecimal) {
    normalized = cleaned.replace(/\./g, "").replace(",", ".");
  } else {
    normalized = cleaned.replace(/,/g, "");
  }
  const num = parseFloat(normalized);
  return isNaN(num) ? 0 : Math.round(num);
}

export function detectColumns(headers: string[]): Record<string, number> {
  const map: Record<string, number> = {};
  const lower = headers.map(h => h.toLowerCase().replace(/[^a-zæøå0-9]/g, ""));
  const patterns: Record<string, string[]> = {
    campaign: ["kampanje", "campaign", "kampanjenavn", "campaignname", "navn", "name", "annonse"],
    impressions: ["visninger", "impressions", "imp", "views", "impr"],
    clicks: ["klikk", "clicks", "click", "clk"],
    ctr: ["ctr", "klikkrate", "clickthrough", "clickrate"],
    spend: ["forbruk", "spend", "cost", "kostnad", "budget", "brukt", "beløp"],
    periodStart: ["startdato", "start", "fra", "from", "periodstart"],
    periodEnd: ["sluttdato", "slutt", "til", "to", "periodend", "end"],
    period: ["periode", "period", "dato", "date", "tidsrom", "daterange"],
  };
  for (const [field, keys] of Object.entries(patterns)) {
    for (let i = 0; i < lower.length; i++) {
      if (keys.some(k => lower[i].includes(k))) {
        map[field] = i;
        break;
      }
    }
  }
  if (map.campaign === undefined && lower.length > 0) map.campaign = 0;
  if (map.impressions === undefined && lower.length > 1) map.impressions = 1;
  if (map.clicks === undefined && lower.length > 2) map.clicks = 2;
  return map;
}

interface CsvCampaign {
  campaignName: string;
  impressions: number;
  clicks: number;
  ctr: string;
  spend: number;
  periodStart: string;
  periodEnd: string;
}

export function parseCsvCampaigns(content: string): { campaigns: CsvCampaign[]; colMap: Record<string, number> } | { error: string } {
  const lines = content.split(/\r?\n/).filter(l => l.trim().length > 0);

  if (lines.length < 2) {
    return { error: "Filen må ha minst en overskriftsrad og en datarad" };
  }

  const headers = parseCsvLine(lines[0]);
  const colMap = detectColumns(headers);

  if (colMap.campaign === undefined) {
    return { error: "Kunne ikke finne kampanjekolonne i filen. Forventede kolonner: Kampanje, Visninger, Klikk, CTR, Forbruk" };
  }

  const todayStr = new Date().toISOString().split("T")[0];
  const parsed: CsvCampaign[] = [];

  for (let i = 1; i < lines.length; i++) {
    const fields = parseCsvLine(lines[i]);
    const name = colMap.campaign !== undefined ? fields[colMap.campaign] : "";
    if (!name) continue;

    const impressions = colMap.impressions !== undefined ? parseNorwegianNumber(fields[colMap.impressions]) : 0;
    const clicks = colMap.clicks !== undefined ? parseNorwegianNumber(fields[colMap.clicks]) : 0;
    const spend = colMap.spend !== undefined ? parseNorwegianNumber(fields[colMap.spend]) : 0;
    let ctr: string;
    if (colMap.ctr !== undefined && fields[colMap.ctr]) {
      const raw = fields[colMap.ctr].replace(/%/g, "").replace(",", ".").trim();
      const parsedVal = parseFloat(raw);
      ctr = isNaN(parsedVal) ? (impressions > 0 ? ((clicks / impressions) * 100).toFixed(2) : "0") : parsedVal.toFixed(2);
    } else {
      ctr = impressions > 0 ? ((clicks / impressions) * 100).toFixed(2) : "0";
    }

    let periodStart = todayStr;
    let periodEnd = todayStr;
    if (colMap.period !== undefined && fields[colMap.period]) {
      const datePattern = /(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/g;
      const dates: string[] = [];
      let m;
      while ((m = datePattern.exec(fields[colMap.period])) !== null) {
        const d = m[1].padStart(2, "0");
        const mo = m[2].padStart(2, "0");
        const y = m[3].length === 2 ? `20${m[3]}` : m[3];
        dates.push(`${y}-${mo}-${d}`);
      }
      if (dates.length >= 2) { periodStart = dates[0]; periodEnd = dates[1]; }
      else if (dates.length === 1) { periodStart = dates[0]; periodEnd = dates[0]; }
    }
    if (colMap.periodStart !== undefined && fields[colMap.periodStart]) {
      periodStart = fields[colMap.periodStart].trim();
    }
    if (colMap.periodEnd !== undefined && fields[colMap.periodEnd]) {
      periodEnd = fields[colMap.periodEnd].trim();
    }

    parsed.push({ campaignName: name, impressions, clicks, ctr, spend, periodStart, periodEnd });
  }

  return { campaigns: parsed, colMap };
}

export async function importVgCsvData(parsed: CsvCampaign[], fileName: string) {
  const campaigns = await storage.getAdCampaigns();
  const vgCampaigns = campaigns.filter(c => c.platform === "vg");
  let matched = 0;
  let snapshotsCreated = 0;
  const todayStr = new Date().toISOString().split("T")[0];

  for (const row of parsed) {
    const normalizedRowName = row.campaignName.toLowerCase().replace(/[^a-z0-9æøå]+/g, " ").trim();

    const matchedCampaign = vgCampaigns.find(c => {
      const normalizedName = c.name.toLowerCase().replace(/[^a-z0-9æøå]+/g, " ").trim();
      return normalizedName === normalizedRowName ||
             normalizedName.includes(normalizedRowName) ||
             normalizedRowName.includes(normalizedName);
    });

    if (matchedCampaign) {
      matched++;
      const variants = await storage.getAdVariantsByCampaign(matchedCampaign.id);
      const targetVariant = variants[0];

      if (targetVariant) {
        const existingSnapshots = await storage.getPerformanceSnapshotsByPlatform("vg", 1);
        const alreadySynced = existingSnapshots.some(s =>
          s.variantId === targetVariant.id &&
          s.date.toISOString().split("T")[0] === todayStr
        );

        if (!alreadySynced) {
          await storage.createPerformanceSnapshot({
            variantId: targetVariant.id,
            platform: "vg",
            date: new Date(),
            impressions: row.impressions,
            clicks: row.clicks,
            spend: row.spend,
            ctr: row.ctr,
            conversions: 0,
            revenue: 0,
            cpa: 0,
            roas: "0",
          });
          snapshotsCreated++;

          await storage.updateAdVariant(targetVariant.id, {
            impressions: row.impressions,
            clicks: row.clicks,
            spend: row.spend,
            ctr: row.ctr,
          });

          await storage.updateAdCampaign(matchedCampaign.id, {
            totalSpend: row.spend,
          });
        }
      }
    }
  }

  await storage.createAdmarketSyncLog({
    status: "completed",
    campaignsFound: parsed.length,
    campaignsMatched: matched,
    snapshotsCreated,
    syncData: {
      source: "csv-import",
      fileName,
      importedAt: new Date().toISOString(),
      campaigns: parsed.map(c => ({
        campaignName: c.campaignName,
        impressions: c.impressions,
        clicks: c.clicks,
        ctr: c.ctr,
        spend: c.spend,
        periodStart: c.periodStart,
        periodEnd: c.periodEnd,
      })),
    },
  });

  return { rowsParsed: parsed.length, campaignsMatched: matched, snapshotsCreated };
}

export async function syncAdmarketData() {
  const { scrapeAdmarketData } = await import("../admarket-scraper");
  const result = await scrapeAdmarketData();

  if (!result.success) {
    await storage.createAdmarketSyncLog({
      status: "failed",
      errorMessage: result.error || "Ukjent feil",
      campaignsFound: 0,
      campaignsMatched: 0,
      snapshotsCreated: 0,
    });
    return { success: false, error: result.error };
  }

  const campaigns = await storage.getAdCampaigns();
  const vgCampaigns = campaigns.filter(c => c.platform === "vg");
  let matched = 0;
  let snapshotsCreated = 0;
  const todayStr = new Date().toISOString().split("T")[0];

  for (const scraped of result.campaigns) {
    const normalizedScrapedName = scraped.campaignName.toLowerCase().replace(/[^a-z0-9æøå]+/g, " ").trim();

    const matchedCampaign = vgCampaigns.find(c => {
      const normalizedName = c.name.toLowerCase().replace(/[^a-z0-9æøå]+/g, " ").trim();
      return normalizedName === normalizedScrapedName ||
             normalizedName.includes(normalizedScrapedName) ||
             normalizedScrapedName.includes(normalizedName);
    });

    if (matchedCampaign) {
      matched++;

      const variants = await storage.getAdVariantsByCampaign(matchedCampaign.id);
      const targetVariant = variants[0];

      if (targetVariant) {
        const existingSnapshots = await storage.getPerformanceSnapshotsByPlatform("vg", 1);
        const alreadySynced = existingSnapshots.some(s =>
          s.variantId === targetVariant.id &&
          s.date.toISOString().split("T")[0] === todayStr
        );

        if (!alreadySynced) {
          const ctr = scraped.impressions > 0
            ? ((scraped.clicks / scraped.impressions) * 100).toFixed(2)
            : "0";

          await storage.createPerformanceSnapshot({
            variantId: targetVariant.id,
            platform: "vg",
            date: new Date(),
            impressions: scraped.impressions,
            clicks: scraped.clicks,
            spend: scraped.spend,
            ctr,
            conversions: 0,
            revenue: 0,
            cpa: 0,
            roas: "0",
          });
          snapshotsCreated++;

          await storage.updateAdVariant(targetVariant.id, {
            impressions: scraped.impressions,
            clicks: scraped.clicks,
            spend: scraped.spend,
            ctr,
          });

          await storage.updateAdCampaign(matchedCampaign.id, {
            totalSpend: scraped.spend,
          });
        }
      }
    }
  }

  await storage.createAdmarketSyncLog({
    status: "completed",
    campaignsFound: result.campaigns.length,
    campaignsMatched: matched,
    snapshotsCreated,
    syncData: {
      scrapedAt: result.scrapedAt,
      campaigns: result.campaigns.map(c => ({
        campaignName: c.campaignName,
        impressions: c.impressions,
        clicks: c.clicks,
        ctr: c.ctr,
        spend: c.spend,
        periodStart: c.periodStart,
        periodEnd: c.periodEnd,
      })),
    },
  });

  return {
    success: true,
    campaignsFound: result.campaigns.length,
    campaignsMatched: matched,
    snapshotsCreated,
    scrapedAt: result.scrapedAt,
    campaigns: result.campaigns,
  };
}

export async function generateAdImage(params: {
  angleType?: string;
  hook?: string;
  imageStyle: string;
  imageFormat: string;
  campaignGoal?: string;
}) {
  const sizeMap: Record<string, "1024x1024" | "1792x1024" | "1024x1792"> = {
    horizontal: "1792x1024",
    square: "1024x1024",
    vertical: "1024x1792",
  };

  const stylePrompts: Record<string, string> = {
    product: "Premium product photography of Ditt Produkt supplement bottle on a warm gradient background with golden light. Elegant, clean, minimalist product shot. Warm amber and gold tones.",
    lifestyle: "Lifestyle photo of a happy Scandinavian woman outdoors in natural daylight, glowing healthy skin, holding a supplement bottle. Natural, authentic, sun-kissed look. No text.",
    minimalist: "Minimalist flat lay with Ditt Produkt supplement bottle, fresh orange slices, carrots and small golden capsules on a clean white surface. Warm golden light.",
    ugc: "Authentic selfie-style photo of a woman showing glowing skin, candid and natural, warm lighting. No filters, genuine look.",
  };

  const basePrompt = stylePrompts[params.imageStyle] || stylePrompts["product"];
  const angleAddition = params.hook ? ` Mood: ${params.hook.substring(0, 100)}` : "";
  const fullPrompt = basePrompt + angleAddition;

  const { OpenAI } = await import("openai");
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

  const size = sizeMap[params.imageFormat];
  const response = await openai.images.generate({
    model: "gpt-image-1",
    prompt: fullPrompt,
    n: 1,
    size: size as "1024x1024" | "1792x1024" | "1024x1792",
    quality: "high" as "high",
  });

  const b64 = response.data?.[0]?.b64_json;
  if (!b64) {
    throw new Error("Bildet ble ikke generert");
  }

  const buffer = Buffer.from(b64, "base64");
  const filename = `ad-image-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.png`;

  const { objectStorageClient } = await import("../replit_integrations/object_storage/objectStorage");
  const publicPaths = process.env.PUBLIC_OBJECT_SEARCH_PATHS || "";
  const firstPath = publicPaths.split(",")[0]?.trim();
  if (!firstPath) {
    throw new Error("Object storage ikke konfigurert");
  }
  const parts = firstPath.replace(/^\//, "").split("/");
  const bucketName = parts[0];
  const prefix = parts.slice(1).join("/");
  const objectName = `${prefix}/ad-images/${filename}`;
  const bucket = objectStorageClient.bucket(bucketName);
  const file = bucket.file(objectName);
  await file.save(buffer, {
    contentType: "image/png",
    metadata: { cacheControl: "public, max-age=31536000" },
  });

  return { imageUrl: `/public/ad-images/${filename}`, imagePath: objectName, filename };
}

export function isAllowedImageUrl(url: string): boolean {
  if (url.startsWith("/public/")) return true;
  if (url.startsWith("/objects/")) return true;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const hostname = parsed.hostname;
    if (hostname === "localhost" || hostname === "127.0.0.1" || hostname.startsWith("10.") || hostname.startsWith("172.") || hostname.startsWith("192.168.")) return false;
    return true;
  } catch {
    return false;
  }
}

export async function fetchImageBuffer(imageUrl: string, req: any): Promise<Buffer> {
  const { objectStorageClient } = await import("../replit_integrations/object_storage/objectStorage");
  const publicPaths = process.env.PUBLIC_OBJECT_SEARCH_PATHS || "";
  const firstPath = publicPaths.split(",")[0]?.trim();
  if (!firstPath) throw new Error("Object storage ikke konfigurert");

  const parts = firstPath.replace(/^\//, "").split("/");
  const bucketName = parts[0];
  const prefix = parts.slice(1).join("/");

  if (imageUrl.startsWith("/public/")) {
    const objectName = `${prefix}/${imageUrl.replace("/public/", "")}`;
    const bucket = objectStorageClient.bucket(bucketName);
    const file = bucket.file(objectName);
    const [data] = await file.download();
    return Buffer.from(data);
  }

  if (!isAllowedImageUrl(imageUrl)) throw new Error("Ugyldig bilde-URL");
  const fullUrl = imageUrl.startsWith("http") ? imageUrl : `${req.protocol}://${req.get("host")}${imageUrl}`;
  const response = await fetch(fullUrl, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error("Kunne ikke laste ned bildet");
  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

function getStorageConfig() {
  const publicPaths = process.env.PUBLIC_OBJECT_SEARCH_PATHS || "";
  const firstPath = publicPaths.split(",")[0]?.trim();
  if (!firstPath) throw new Error("Object storage ikke konfigurert");
  const parts = firstPath.replace(/^\//, "").split("/");
  return { bucketName: parts[0], prefix: parts.slice(1).join("/") };
}

export async function aiEditImage(imageBuffer: Buffer, prompt: string, options?: { quality?: string }): Promise<Buffer> {
  const { OpenAI } = await import("openai");
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const { Readable } = await import("stream");
  const stream = Readable.from(imageBuffer);
  (stream as any).name = "image.png";

  const result = await openai.images.edit({
    model: "gpt-image-1",
    image: stream as any,
    prompt,
    size: "1024x1024",
    ...(options?.quality ? { quality: options.quality as any } : {}),
  });

  const b64 = result.data?.[0]?.b64_json;
  if (!b64) throw new Error("AI-behandling ga ingen resultater");
  return Buffer.from(b64, "base64");
}

export async function saveToStorage(buffer: Buffer, filename: string, contentType: string = "image/png"): Promise<{ imageUrl: string; imagePath: string }> {
  const { objectStorageClient } = await import("../replit_integrations/object_storage/objectStorage");
  const { bucketName, prefix } = getStorageConfig();
  const objectName = `${prefix}/ad-images/${filename}`;
  const bucket = objectStorageClient.bucket(bucketName);
  const file = bucket.file(objectName);
  await file.save(buffer, {
    contentType,
    metadata: { cacheControl: "public, max-age=31536000" },
  });
  return { imageUrl: `/public/ad-images/${filename}`, imagePath: objectName };
}

export async function exportAllFormats(imageBuffer: Buffer) {
  const sharp = (await import("sharp")).default;
  const formats = [
    { name: "meta-feed-1x1", width: 1080, height: 1080 },
    { name: "stories-9x16", width: 1080, height: 1920 },
    { name: "horizontal-16x9", width: 1920, height: 1080 },
    { name: "vg-native-1200x627", width: 1200, height: 627 },
    { name: "google-display-1200x628", width: 1200, height: 628 },
  ];

  const results: Array<{ format: string; imageUrl: string }> = [];
  const timestamp = Date.now();

  for (const fmt of formats) {
    try {
      const resized = await sharp(imageBuffer)
        .resize(fmt.width, fmt.height, { fit: "cover", position: "center" })
        .png({ quality: 90 })
        .toBuffer();

      const filename = `exports/export-${fmt.name}-${timestamp}.png`;
      const saved = await saveToStorage(resized, filename);
      results.push({ format: fmt.name, imageUrl: saved.imageUrl });
    } catch (err) {
      console.warn(`Failed to export format ${fmt.name}:`, err);
    }
  }

  return results;
}
