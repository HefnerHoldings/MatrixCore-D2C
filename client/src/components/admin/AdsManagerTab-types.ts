export type View = "campaigns" | "builder" | "adset-detail" | "knowledge-base";

export interface Campaign {
  id: string; name: string; objective: string; status: string;
  targetAudience: Record<string, unknown>; budget: number; budgetType: string;
  startDate: string; endDate: string; notes: string;
  totalSpend: number; totalConversions: number; totalRevenue: number;
  createdAt: string; updatedAt: string;
}

export interface Variant {
  id: string; creativeId: string; campaignId: string; variantLabel: string;
  utmContent: string; primaryText: string; headline: string;
  description: string; callToAction: string; imageUrl: string;
  imagePath: string; trackingUrl: string; status: string;
  impressions: number; clicks: number; spend: number;
  conversions: number; revenue: number; cpa: number;
  roas: string; ctr: string; notes: string;
  createdAt: string; updatedAt: string;
}

export interface FormState {
  campaign: {
    name: string; objective: string; budget: string;
    budgetType: string; notes: string; startDate: string; endDate: string;
  };
  targeting: {
    ageMin: number; ageMax: number; gender: string;
    locations: string[]; interests: string[]; customAudience: string;
  };
  variants: Array<{
    variantLabel: string; primaryText: string; headline: string;
    description: string; callToAction: string;
  }>;
  copyFramework: string;
  tone: string;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AdsManagerTabProps {
  onBack?: () => void;
}

export const CTA_OPTIONS = [
  { value: "SHOP_NOW", label: "Kjøp nå" },
  { value: "LEARN_MORE", label: "Les mer" },
  { value: "SIGN_UP", label: "Registrer deg" },
  { value: "ORDER_NOW", label: "Bestill nå" },
  { value: "GET_OFFER", label: "Få tilbud" },
];

export const FRAMEWORK_OPTIONS = [
  { value: "PAS", label: "PAS (Problem → Løsning)" },
  { value: "AIDA", label: "AIDA (Oppmerksomhet → Handling)" },
  { value: "before_after", label: "Før/Etter" },
  { value: "social_proof", label: "Sosialt bevis" },
  { value: "ugc", label: "UGC-stil" },
  { value: "benefit_focused", label: "Fordelsfokusert" },
];

export const OBJECTIVE_OPTIONS = [
  { value: "conversions", label: "Konverteringer" },
  { value: "traffic", label: "Trafikk" },
  { value: "awareness", label: "Merkevarebevissthet" },
  { value: "engagement", label: "Engasjement" },
];

export const TONE_OPTIONS = [
  { value: "casual", label: "Avslappet" },
  { value: "professional", label: "Profesjonell" },
  { value: "urgent", label: "Hastepreget" },
  { value: "luxurious", label: "Luksuriøst" },
  { value: "playful", label: "Leken" },
];

export const STATUS_COLORS: Record<string, string> = {
  draft: "bg-stone-100 text-stone-600",
  active: "bg-emerald-50 text-emerald-700",
  paused: "bg-amber-50 text-amber-700",
  completed: "bg-stone-100 text-stone-700",
  archived: "bg-stone-100 text-stone-500",
  winner: "bg-emerald-50 text-emerald-700",
  loser: "bg-red-50 text-red-600",
};

export function formatKr(value: number): string {
  return value.toLocaleString("nb-NO", { minimumFractionDigits: 0, maximumFractionDigits: 0 }) + " kr";
}

export function getEmptyFormState(): FormState {
  return {
    campaign: { name: "", objective: "conversions", budget: "", budgetType: "daily", notes: "", startDate: "", endDate: "" },
    targeting: { ageMin: 25, ageMax: 55, gender: "female", locations: ["Norge"], interests: [], customAudience: "" },
    variants: [],
    copyFramework: "benefit_focused",
    tone: "casual",
  };
}
