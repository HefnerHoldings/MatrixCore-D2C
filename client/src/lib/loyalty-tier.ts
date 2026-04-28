export type LoyaltyTierStyle = {
  badgeClass: string;
  solidBadgeClass: string;
  dotClass: string;
};

const PLATINUM: LoyaltyTierStyle = {
  badgeClass:
    "bg-gradient-to-r from-[#F5F5F7] to-[#E5E4E2] text-[#1C1C1C] ring-1 ring-[#C9C8C5]",
  solidBadgeClass:
    "bg-gradient-to-r from-[#F5F5F7] to-[#E5E4E2] text-[#1C1C1C] ring-1 ring-[#C9C8C5]",
  dotClass: "bg-[#C9C8C5]",
};

const GOLD: LoyaltyTierStyle = {
  badgeClass: "bg-[#D4AF37]/15 text-[#7A5C00] ring-1 ring-[#D4AF37]/40",
  solidBadgeClass: "bg-[#D4AF37] text-[#1C1C1C]",
  dotClass: "bg-[#D4AF37]",
};

const SILVER: LoyaltyTierStyle = {
  badgeClass: "bg-[#E5E7EB] text-[#3F3F46] ring-1 ring-[#9CA3AF]/60",
  solidBadgeClass: "bg-[#9CA3AF] text-[#1C1C1C]",
  dotClass: "bg-[#9CA3AF]",
};

const BRONZE: LoyaltyTierStyle = {
  badgeClass: "bg-[#F4E1D2] text-[#7A4A1A] ring-1 ring-[#CD7F32]/50",
  solidBadgeClass: "bg-[#CD7F32] text-white",
  dotClass: "bg-[#CD7F32]",
};

function normalize(name: string | null | undefined): string {
  return (name ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

export function getLoyaltyTierStyle(
  tierName: string | null | undefined,
): LoyaltyTierStyle {
  const n = normalize(tierName);
  if (!n) return GOLD;
  if (n.includes("platina") || n.includes("platinum")) return PLATINUM;
  if (n.includes("gull") || n.includes("gold")) return GOLD;
  if (n.includes("solv") || n.includes("silver")) return SILVER;
  if (n.includes("brons") || n.includes("bronze")) return BRONZE;
  return GOLD;
}

export function isPlatinumTier(tierName: string | null | undefined): boolean {
  const n = normalize(tierName);
  return n.includes("platina") || n.includes("platinum");
}
