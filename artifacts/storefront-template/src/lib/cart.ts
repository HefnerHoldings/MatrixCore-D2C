const STORAGE_KEY = "mc_cart_pending";

export interface CartLine {
  id: string;
  sku: string;
  qty: number;
  unitPriceMinor: number | null;
  name: string | null;
  fromBundleSku: string | null;
  fromBundleId: string | null;
  /** Unik per "Legg alle i kurv"-trykk; brukes for re-prising på server. */
  fromBundleInstanceId: string | null;
}

export interface CartSnapshot {
  lines: CartLine[];
  totalMinor: number;
}

function read(): CartLine[] {
  if (typeof sessionStorage === "undefined") return [];
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CartLine[]) : [];
  } catch {
    return [];
  }
}

function write(lines: CartLine[]): void {
  if (typeof sessionStorage === "undefined") return;
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(lines));
}

export function getCart(): CartSnapshot {
  const lines = read();
  const totalMinor = lines.reduce((s, l) => s + (l.unitPriceMinor ?? 0) * l.qty, 0);
  return { lines, totalMinor };
}

export function addBundleToCart(b: {
  bundleId: string;
  bundleSku: string;
  bundlePriceMinor: number | null;
  components: Array<{ componentSku: string; quantity: number; name?: string | null; unitPriceMinor?: number | null }>;
}): void {
  const lines = read();
  // Klient-side estimat for visning: fordel bundle-pris proporsjonalt.
  // Server reprises mot bundleId i `/checkout/drafts`, så denne summen
  // er kun for å vise "live" sub-total mens brukeren handler.
  const componentSum = b.components.reduce((s, c) => s + (c.unitPriceMinor ?? 0) * c.quantity, 0);
  const useBundlePrice = b.bundlePriceMinor != null && componentSum > 0;
  const ratio = useBundlePrice ? (b.bundlePriceMinor as number) / componentSum : 1;
  const ts = Date.now().toString(36);
  const instanceId = `bi_${ts}_${Math.random().toString(36).slice(2, 10)}`;
  for (const c of b.components) {
    const baseUnit = c.unitPriceMinor ?? 0;
    lines.push({
      id: `${b.bundleSku}-${c.componentSku}-${instanceId}`,
      sku: c.componentSku,
      qty: c.quantity,
      unitPriceMinor: useBundlePrice ? Math.round(baseUnit * ratio) : (c.unitPriceMinor ?? null),
      name: c.name ?? null,
      fromBundleSku: b.bundleSku,
      fromBundleId: b.bundleId,
      fromBundleInstanceId: instanceId,
    });
  }
  write(lines);
}

export function removeCartLine(id: string): void {
  write(read().filter((l) => l.id !== id));
}

export function clearCart(): void {
  if (typeof sessionStorage === "undefined") return;
  sessionStorage.removeItem(STORAGE_KEY);
}
