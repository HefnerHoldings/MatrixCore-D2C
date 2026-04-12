export interface Campaign {
  id: string;
  name: string;
  status: string;
  platform: string;
  objective: string;
  budget: number | null;
  startDate: string | null;
  endDate: string | null;
  goalType: string;
  goalValue: number | null;
  totalSpend: number;
  totalConversions: number;
  totalRevenue: number;
  shareToken: string | null;
  createdAt: string;
}

export interface Variant {
  id: string;
  campaignId: string;
  variantLabel: string;
  utmId: string | null;
  utmContent: string;
  headline: string | null;
  primaryText: string | null;
  description: string | null;
  callToAction: string | null;
  imageUrl: string | null;
  trackingUrl: string | null;
  impressions: number;
  clicks: number;
  spend: number;
  conversions: number;
  revenue: number;
  cpa: number;
  roas: string;
  ctr: string;
  status: string;
}

export type WizardStep = 1 | 2 | 3;

export interface CampaignForm {
  name: string;
  platform: string;
  startDate: string;
  endDate: string;
  budget: string;
  objective: string;
  goalType: string;
  goalValue: string;
  variants: VariantForm[];
}

export interface VariantForm {
  label: string;
  headline: string;
  primaryText: string;
  utmId: string;
  utmContent: string;
  imageUrl: string;
  landingPageUrl: string;
}

export const PLATFORM_OPTIONS = [
  { value: "vg", label: "VG Native" },
  { value: "facebook", label: "Facebook" },
  { value: "google", label: "Google" },
  { value: "tiktok", label: "TikTok" },
  { value: "custom", label: "Egendefinert" },
];

export const GOAL_TYPE_OPTIONS = [
  { value: "klikk", label: "Klikk" },
  { value: "konverteringer", label: "Konverteringer" },
  { value: "omsetning", label: "Omsetning (kr)" },
  { value: "cpa", label: "Maks CPA (kr)" },
];

export const STATUS_COLORS: Record<string, string> = {
  draft: "bg-stone-100 text-stone-600",
  active: "bg-emerald-50 text-emerald-700",
  paused: "bg-amber-50 text-amber-700",
  completed: "bg-stone-100 text-stone-700",
};

export const STATUS_LABELS: Record<string, string> = {
  draft: "Utkast",
  active: "Aktiv",
  paused: "Pauset",
  completed: "Fullført",
};

export interface CampaignAnalysisTabProps {
  onBack?: () => void;
}

export function buildUtmUrl(baseUrl: string, platform: string, utmId: string, utmContent: string, campaignSlug: string): string {
  try {
    const url = new URL(baseUrl.startsWith("http") ? baseUrl : `https://${baseUrl}`);
    const slug = campaignSlug.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);
    switch (platform) {
      case "vg":
        url.searchParams.set("utm_source", "vg");
        url.searchParams.set("utm_medium", "native");
        url.searchParams.set("utm_campaign", slug);
        url.searchParams.set("utm_id", utmId);
        url.searchParams.set("utm_content", utmContent);
        break;
      case "facebook":
        url.searchParams.set("utm_source", "facebook");
        url.searchParams.set("utm_medium", "paid_social");
        url.searchParams.set("utm_campaign", slug);
        url.searchParams.set("utm_id", utmId);
        url.searchParams.set("utm_content", utmContent);
        break;
      case "google":
        url.searchParams.set("utm_source", "google");
        url.searchParams.set("utm_medium", "cpc");
        url.searchParams.set("utm_campaign", slug);
        url.searchParams.set("utm_id", utmId);
        url.searchParams.set("utm_content", utmContent);
        break;
      case "tiktok":
        url.searchParams.set("utm_source", "tiktok");
        url.searchParams.set("utm_medium", "paid_social");
        url.searchParams.set("utm_campaign", slug);
        url.searchParams.set("utm_id", utmId);
        url.searchParams.set("utm_content", utmContent);
        break;
      default:
        url.searchParams.set("utm_source", platform || "custom");
        url.searchParams.set("utm_medium", "paid");
        url.searchParams.set("utm_campaign", slug);
        url.searchParams.set("utm_id", utmId);
        url.searchParams.set("utm_content", utmContent);
    }
    return url.toString();
  } catch {
    return baseUrl;
  }
}

export function parseVariantsFromText(raw: string): VariantForm[] {
  const labels = "ABCDEFGHIJ";
  const variants: VariantForm[] = [];

  const blocks = raw
    .split(/\n{2,}|(?=\bVariant\s+[A-J]\b)/i)
    .map(b => b.trim())
    .filter(b => b.length > 0);

  const extract = (block: string, keys: string[]): string => {
    for (const key of keys) {
      const re = new RegExp(`(?:^|\\n)\\s*${key}\\s*[:\\-]?\\s*(.+)`, "i");
      const m = block.match(re);
      if (m) return m[1].trim();
    }
    return "";
  };

  for (const block of blocks) {
    const lines = block.split("\n").map(l => l.trim()).filter(l => l.length > 0);
    const urlLine = lines.find(l => l.startsWith("http"));

    if (urlLine) {
      const headlineLine = lines.find(l => l !== urlLine && !l.startsWith("http")) || "";
      let utmId = "";
      let utmContent = "";
      let landingPageUrl = urlLine;
      try {
        const url = new URL(urlLine);
        utmId = url.searchParams.get("utm_id") || "";
        utmContent = url.searchParams.get("utm_content") || "";
        landingPageUrl = `${url.origin}${url.pathname}`;
      } catch {
      }
      if (headlineLine || utmId || utmContent) {
        const label = labels[variants.length] || String(variants.length + 1);
        variants.push({ label, headline: headlineLine, primaryText: "", utmId, utmContent, imageUrl: "", landingPageUrl });
      }
    } else {
      const headline = extract(block, ["overskrift", "headline", "tittel", "title"]);
      const primaryText = extract(block, ["tekst", "annonsetekst", "primærtekst", "primary.?text", "body", "body.?text", "description"]);
      const utmId = extract(block, ["utm_id", "utm-id", "utmid", "bildekode", "bilde.?id", "bilde.?kode", "creative.?id"]);
      const utmContent = extract(block, ["utm_content", "utm-content", "utmcontent", "tekstkode", "tekst.?id", "tekst.?kode", "ad.?id"]);
      const imageUrl = extract(block, ["bilde.?url", "image.?url", "bilde", "image", "img", "src"]);
      const landingPageUrl = extract(block, ["landingsside", "landing.?page", "url", "link"]) || "https://betakaroten.plus";

      if (headline || utmId || utmContent) {
        const label = labels[variants.length] || String(variants.length + 1);
        variants.push({ label, headline, primaryText, utmId, utmContent, imageUrl, landingPageUrl });
      }
    }
  }

  return variants.length > 0 ? variants : [];
}
