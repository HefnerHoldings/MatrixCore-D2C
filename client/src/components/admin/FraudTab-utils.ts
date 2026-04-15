export function getFraudScoreColor(score: number) {
  if (score >= 31) return { bar: "bg-stone-500", text: "text-stone-500", bg: "bg-stone-50" };
  if (score >= 16) return { bar: "bg-stone-400", text: "text-stone-500", bg: "bg-stone-50" };
  return { bar: "bg-[#D4AF37]", text: "text-[#D4AF37]", bg: "bg-stone-50" };
}

export function parseFraudFlagBreakdown(flags: string | null): { rule: string; points: number | null }[] {
  if (!flags) return [];
  try {
    const parsed = JSON.parse(flags);
    if (Array.isArray(parsed)) {
      return parsed.map((f: string) => {
        const match = f.match(/\((\d+)\s*p\)/i) || f.match(/:\s*(\d+)\s*$/);
        return { rule: f, points: match ? parseInt(match[1], 10) : null };
      });
    }
    return [];
  } catch {
    return flags.split(",").map(f => f.trim()).filter(Boolean).map(f => {
      const match = f.match(/\((\d+)\s*p\)/i) || f.match(/:\s*(\d+)\s*$/);
      return { rule: f, points: match ? parseInt(match[1], 10) : null };
    });
  }
}

export function hasBlockedFlag(flags: string | null): boolean {
  if (!flags) return false;
  return flags.toLowerCase().includes("blokkert");
}

export function parseFraudFlags(flags: string | null): string[] {
  if (!flags) return [];
  try {
    const parsed = JSON.parse(flags);
    if (Array.isArray(parsed)) return parsed;
    return [];
  } catch {
    return flags.split(",").map((f) => f.trim()).filter(Boolean);
  }
}

export function formatDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString("nb-NO", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

export function formatShortDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString("nb-NO", {
    day: "2-digit", month: "2-digit", year: "numeric",
  });
}

export function getTimeBetween(dateA: string, dateB: string): { hours: number; label: string; isShort: boolean } {
  const diff = Math.abs(new Date(dateB).getTime() - new Date(dateA).getTime());
  const hours = diff / (1000 * 60 * 60);
  const isShort = hours < 48;
  if (hours < 1) return { hours, label: `${Math.round(hours * 60)}min`, isShort };
  if (hours < 24) return { hours, label: `${Math.round(hours)}t`, isShort };
  const days = Math.round(hours / 24);
  return { hours, label: `${days}d`, isShort };
}

export function getStatusLabel(status: string | null) {
  const map: Record<string, { label: string; color: string; bg: string }> = {
    completed: { label: "Fullført", color: "text-stone-700", bg: "bg-stone-50" },
    woo_created: { label: "WooCommerce", color: "text-stone-700", bg: "bg-stone-50" },
    fraud_held: { label: "Holdt", color: "text-stone-600", bg: "bg-stone-50" },
    cancelled: { label: "Avvist", color: "text-stone-600", bg: "bg-stone-50" },
    pending: { label: "Venter", color: "text-stone-600", bg: "bg-stone-50" },
    processing: { label: "Behandles", color: "text-stone-700", bg: "bg-stone-50" },
  };
  return map[status || "pending"] || { label: status || "Ukjent", color: "text-stone-600", bg: "bg-stone-50" };
}
