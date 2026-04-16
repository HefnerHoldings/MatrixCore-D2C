export interface ParsedAdRow {
  campaign: string;
  impressions: number;
  clicks: number;
  spend: number;
  conversions: number;
  date?: string;
  platform?: string;
}

export interface ParseResult {
  success: boolean;
  rows: ParsedAdRow[];
  errors: string[];
  detectedFormat: string;
}

function parseNorwegianNumber(value: string): number {
  let cleaned = value.trim().replace(/\s/g, "");
  cleaned = cleaned.replace(/kr\.?/i, "").trim();
  cleaned = cleaned.replace(/%/g, "").trim();

  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(cleaned)) {
    cleaned = cleaned.replace(/,/g, "");
  } else if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(cleaned)) {
    cleaned = cleaned.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})*$/.test(cleaned)) {
    cleaned = cleaned.replace(/\./g, "");
  } else if (/,\d{1,2}$/.test(cleaned)) {
    cleaned = cleaned.replace(",", ".");
  }

  const num = parseFloat(cleaned);
  return isNaN(num) ? 0 : num;
}

function detectSeparator(lines: string[]): string {
  let tabCount = 0;
  let commaCount = 0;
  let semiCount = 0;

  for (const line of lines.slice(0, 5)) {
    tabCount += (line.match(/\t/g) || []).length;
    semiCount += (line.match(/;/g) || []).length;
    const commaMatches = line.replace(/\d{1,3}(,\d{3})+/g, "").match(/,/g);
    commaCount += (commaMatches || []).length;
  }

  if (tabCount >= commaCount && tabCount >= semiCount) return "\t";
  if (semiCount >= commaCount) return ";";
  return ",";
}

const COLUMN_ALIASES: Record<string, string[]> = {
  campaign: ["campaign", "kampanje", "campaign name", "kampanjenavn", "ad group", "annonsegruppe", "ad set"],
  impressions: ["impressions", "visninger", "impr", "imp", "impr."],
  clicks: ["clicks", "klikk", "link clicks", "lenkeklikk"],
  spend: ["spend", "kostnad", "cost", "amount spent", "beløp brukt", "amount", "brukt"],
  conversions: ["conversions", "konverteringer", "conv", "konv", "results", "resultater", "purchases", "kjøp"],
  date: ["date", "dato", "day", "dag", "reporting starts", "rapporteringsstart"],
};

function matchColumn(header: string): string | null {
  const h = header.toLowerCase().trim();
  for (const [key, aliases] of Object.entries(COLUMN_ALIASES)) {
    if (aliases.some(a => h === a || h.includes(a))) return key;
  }
  return null;
}

function detectPlatformFromContent(text: string): string | undefined {
  const lower = text.toLowerCase();
  if (lower.includes("facebook") || lower.includes("meta") || lower.includes("fb")) return "meta";
  if (lower.includes("google") || lower.includes("adwords")) return "google";
  if (lower.includes("tiktok")) return "tiktok";
  if (lower.includes("snapchat") || lower.includes("snap")) return "snapchat";
  return undefined;
}

export function parseAdTableText(rawText: string): ParseResult {
  const errors: string[] = [];

  const lines = rawText
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l.length > 0);

  if (lines.length < 2) {
    return { success: false, rows: [], errors: ["For lite data — minst 2 linjer kreves (header + data)"], detectedFormat: "unknown" };
  }

  const separator = detectSeparator(lines);
  const detectedFormat = separator === "\t" ? "tab-separert" : separator === ";" ? "semikolon-separert" : "komma-separert";

  const headerLine = lines[0];
  const headers = headerLine.split(separator).map(h => h.trim());

  const columnMap: Record<string, number> = {};
  for (let i = 0; i < headers.length; i++) {
    const match = matchColumn(headers[i]);
    if (match && !(match in columnMap)) {
      columnMap[match] = i;
    }
  }

  if (!("campaign" in columnMap)) {
    const possibleCampaignCol = headers.findIndex(h => {
      const lower = h.toLowerCase();
      return !matchColumn(h) && lower.length > 2 && !lower.match(/^\d+$/);
    });
    if (possibleCampaignCol >= 0) {
      columnMap["campaign"] = possibleCampaignCol;
    }
  }

  if (!("campaign" in columnMap)) {
    return { success: false, rows: [], errors: ["Fant ikke kampanje-kolonne i dataene"], detectedFormat };
  }

  const platform = detectPlatformFromContent(rawText);
  const rows: ParsedAdRow[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(separator).map(c => c.trim());
    if (cols.length < 2) continue;

    try {
      const campaign = cols[columnMap["campaign"]] || "";
      if (!campaign || campaign.toLowerCase() === "total" || campaign.toLowerCase() === "totalt" || campaign.toLowerCase() === "sum") continue;

      const row: ParsedAdRow = {
        campaign,
        impressions: "impressions" in columnMap ? Math.round(parseNorwegianNumber(cols[columnMap["impressions"]] || "0")) : 0,
        clicks: "clicks" in columnMap ? Math.round(parseNorwegianNumber(cols[columnMap["clicks"]] || "0")) : 0,
        spend: "spend" in columnMap ? Math.round(parseNorwegianNumber(cols[columnMap["spend"]] || "0") * 100) : 0,
        conversions: "conversions" in columnMap ? Math.round(parseNorwegianNumber(cols[columnMap["conversions"]] || "0")) : 0,
        platform,
      };

      if ("date" in columnMap && cols[columnMap["date"]]) {
        row.date = cols[columnMap["date"]];
      }

      rows.push(row);
    } catch (e) {
      errors.push(`Linje ${i + 1}: Kunne ikke parse — ${String(e)}`);
    }
  }

  return {
    success: rows.length > 0,
    rows,
    errors,
    detectedFormat,
  };
}

export function interpolateAdSpendData(
  dataPoints: Array<{ date: string; spend: number; impressions: number; clicks: number; conversions: number }>,
): Array<{ date: string; spend: number; impressions: number; clicks: number; conversions: number; isEstimated: boolean }> {
  if (dataPoints.length < 2) return dataPoints.map(d => ({ ...d, isEstimated: false }));

  const sorted = [...dataPoints].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  const result: Array<{ date: string; spend: number; impressions: number; clicks: number; conversions: number; isEstimated: boolean }> = [];

  for (let i = 0; i < sorted.length; i++) {
    result.push({ ...sorted[i], isEstimated: false });

    if (i < sorted.length - 1) {
      const currentDate = new Date(sorted[i].date);
      const nextDate = new Date(sorted[i + 1].date);
      const daysBetween = Math.round((nextDate.getTime() - currentDate.getTime()) / (1000 * 60 * 60 * 24));

      if (daysBetween > 1) {
        const current = sorted[i];
        const next = sorted[i + 1];

        for (let d = 1; d < daysBetween; d++) {
          const ratio = d / daysBetween;
          const interpolatedDate = new Date(currentDate);
          interpolatedDate.setDate(interpolatedDate.getDate() + d);

          result.push({
            date: interpolatedDate.toISOString().split("T")[0],
            spend: Math.round(current.spend + (next.spend - current.spend) * ratio),
            impressions: Math.round(current.impressions + (next.impressions - current.impressions) * ratio),
            clicks: Math.round(current.clicks + (next.clicks - current.clicks) * ratio),
            conversions: Math.round(current.conversions + (next.conversions - current.conversions) * ratio),
            isEstimated: true,
          });
        }
      }
    }
  }

  return result;
}
