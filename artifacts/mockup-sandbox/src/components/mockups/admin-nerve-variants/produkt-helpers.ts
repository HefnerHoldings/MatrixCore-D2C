import type { ProductRow } from "../../../hooks/useAdminApi";
import type { ProduktRecord } from "./ProduktDetaljDrawer";

export const PRODUKT_GRADIENTS = [
  "from-amber-200 to-amber-500",
  "from-orange-200 to-orange-600",
  "from-rose-200 to-rose-500",
  "from-yellow-200 to-yellow-500",
  "from-sky-200 to-sky-500",
  "from-amber-100 to-rose-400",
  "from-amber-300 to-amber-700",
  "from-slate-200 to-slate-500",
];

export function gradientFor(slug: string): string {
  let h = 0;
  for (let i = 0; i < (slug ?? "").length; i++) h = (h * 31 + slug.charCodeAt(i)) >>> 0;
  return PRODUKT_GRADIENTS[h % PRODUKT_GRADIENTS.length];
}

export function initialsFor(name: string): string {
  return (name ?? "")
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase()
    .slice(0, 2) || "P";
}

export function statusTone(s: string): "ok" | "warn" | "crit" | "neutral" {
  if (s === "active") return "ok";
  if (s === "draft") return "warn";
  if (s === "archived") return "crit";
  return "neutral";
}

export function statusText(s: string): string {
  if (s === "active") return "Aktiv";
  if (s === "draft") return "Utkast";
  if (s === "archived") return "Utgått";
  return s;
}

export function lagerLabel(s: string): string {
  if (s === "active") return "På lager";
  if (s === "draft") return "Utkast";
  if (s === "archived") return "Utgått";
  return s;
}

export function recordFromProduct(p: ProductRow): ProduktRecord {
  return {
    id: p.id,
    navn: p.name,
    sku: p.slug,
    pris: "—",
    lager: lagerLabel(p.status),
    initialer: initialsFor(p.name),
    grad: gradientFor(p.slug),
  };
}

export function findProduct(all: ProductRow[], id: string | null): ProductRow | undefined {
  if (!all.length) return undefined;
  if (!id) return all[0];
  const norm = id.toLowerCase();
  return all.find(
    (p) =>
      p.id === id ||
      (p.slug ?? "").toLowerCase() === norm ||
      (p.id ?? "").toLowerCase() === norm,
  );
}
