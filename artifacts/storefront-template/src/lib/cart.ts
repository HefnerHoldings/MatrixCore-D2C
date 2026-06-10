const STORAGE_KEY = "mc_cart_pending";

export interface CartLine {
  id: string;
  sku: string;
  /**
   * Faktisk produkt-id (UUID) — brukes til scope-validering i
   * /api/discount-codes/apply og i ordre-pipelinen. Eldre linjer eller
   * bundle-komponenter (som bare har SKU) lagrer null her, og fronten
   * faller tilbake til SKU når den må sende noe.
   */
  productId: string | null;
  qty: number;
  unitPriceMinor: number | null;
  name: string | null;
  fromBundleSku: string | null;
  fromBundleId: string | null;
  /** Unik per "Legg alle i kurv"-trykk; brukes for re-prising på server. */
  fromBundleInstanceId: string | null;
  /**
   * Task #1977 — Bundle B-4. ID-en til `bundle_components`-raden denne
   * cart-linjen representerer. Server-validatoren i /checkout/drafts
   * krever feltet for bundle-linjer slik at vi kan håndheve optional/
   * dynamic min-max og slå opp varianter.
   */
  fromBundleComponentId?: string | null;
  /**
   * Task #1977 — Valgt variant-SKU (fra `bundle_variants`) når komponent-
   * en har varianter. Avviker fra `sku` (komponentens default-SKU) når
   * kunden bytter variant. Server bruker denne når den persisterer
   * `order_items.variant_sku` og evaluerer pris-justering.
   */
  variantSku?: string | null;
  /**
   * Task #572 — markerer at linjen er en abonnements-linje (recurring
   * purchase). Kassen bruker flagget til å vise FeatureOffBanner med
   * butikkens egen `disabledMessages.subscriptions`-tekst når fronten
   * har slått av "subscriptions"-featuren, slik at kunden får en
   * forklaring i stedet for et stille submit-feil. Eldre/uten-flagg-
   * linjer behandles som engangs-ordre (default = false).
   */
  isSubscription?: boolean;
  /**
   * Task #1623 — Fornyelses-intervall (i uker) for abonnements-linjer.
   * Settes kun når `isSubscription === true`; recurring-flyten på
   * serveren bruker verdien til å planlegge neste ordre. Tillatte
   * verdier i UI-en er 4/6/8, men feltet typer `number` for å være
   * fremover-kompatibelt med flere intervaller. Eldre linjer uten
   * feltet (eller engangs-linjer) lagrer undefined.
   */
  subscriptionIntervalWeeks?: number;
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
  // Task #1977 — Bundle B-4. PDP sender nå `bundleComponentId` (FK til
  // `bundle_components.id`) og en valgfri `variantSku`/`variantPrice-
  // AdjustmentMinor` pr. komponent. Server-validatoren krever
  // `bundleComponentId` for at den skal kunne håndheve optional/min/
  // max og slå opp varianter; eldre fronten uten feltet vil bli
  // avvist (akseptabel break siden bundle-flyten er ny).
  components: Array<{
    bundleComponentId: string;
    componentSku: string;
    quantity: number;
    name?: string | null;
    unitPriceMinor?: number | null;
    variantSku?: string | null;
    variantPriceAdjustmentMinor?: number | null;
  }>;
}): void {
  const lines = read();
  // Klient-side estimat for visning: fordel bundle-pris proporsjonalt
  // og legg på varianten sin pris-justering. Server reprises mot
  // bundleId+bundleComponentId+variantSku i `/checkout/drafts`, så
  // denne summen er kun for å vise "live" sub-total i UI-en.
  const componentSum = b.components.reduce((s, c) => s + (c.unitPriceMinor ?? 0) * c.quantity, 0);
  const useBundlePrice = b.bundlePriceMinor != null && componentSum > 0;
  const ratio = useBundlePrice ? (b.bundlePriceMinor as number) / componentSum : 1;
  const ts = Date.now().toString(36);
  const instanceId = `bi_${ts}_${Math.random().toString(36).slice(2, 10)}`;
  for (const c of b.components) {
    const baseUnit = c.unitPriceMinor ?? 0;
    const adj = c.variantPriceAdjustmentMinor ?? 0;
    const lineSku = c.variantSku ?? c.componentSku;
    lines.push({
      id: `${b.bundleSku}-${lineSku}-${instanceId}`,
      sku: lineSku,
      productId: null,
      qty: c.quantity,
      unitPriceMinor: (useBundlePrice ? Math.round(baseUnit * ratio) : (c.unitPriceMinor ?? 0)) + adj,
      name: c.name ?? null,
      fromBundleSku: b.bundleSku,
      fromBundleId: b.bundleId,
      fromBundleInstanceId: instanceId,
      fromBundleComponentId: c.bundleComponentId,
      variantSku: c.variantSku ?? null,
    });
  }
  write(lines);
}

// Enkel én-produkt-tillegg (ingen bundle). Brukes bl.a. fra try-on-modal
// når kunden trykker "Legg i kurv" etter en generering. Vi tagger linjen
// med en valgfri `note` (f.eks. "Ditt Produkt — Medium") slik at fronten
// kan vise konteksten i mini-kurven.
export function addProductToCart(p: {
  productId: string;
  sku?: string | null;
  name: string | null;
  unitPriceMinor: number | null;
  qty?: number;
  note?: string | null;
  isSubscription?: boolean;
  subscriptionIntervalWeeks?: number;
}): void {
  const lines = read();
  const ts = Date.now().toString(36);
  const sku = p.sku ?? p.productId;
  const isSubscription = p.isSubscription === true;
  // Lagre intervall kun for abonnements-linjer; engangs-ordre skal
  // ikke ha feltet i det hele tatt slik at eldre konsumenter ikke
  // tolker en uskyldig verdi som "fornyelse".
  const intervalWeeks =
    isSubscription && typeof p.subscriptionIntervalWeeks === "number"
      ? p.subscriptionIntervalWeeks
      : undefined;
  lines.push({
    id: `${sku}-${ts}-${Math.random().toString(36).slice(2, 8)}`,
    sku,
    productId: p.productId,
    qty: p.qty ?? 1,
    unitPriceMinor: p.unitPriceMinor,
    name: p.note ? `${p.name ?? sku} (${p.note})` : (p.name ?? null),
    fromBundleSku: null,
    fromBundleId: null,
    fromBundleInstanceId: null,
    isSubscription: isSubscription ? true : undefined,
    subscriptionIntervalWeeks: intervalWeeks,
  });
  write(lines);
}

export function removeCartLine(id: string): void {
  write(read().filter((l) => l.id !== id));
}

export function clearCart(): void {
  if (typeof sessionStorage === "undefined") return;
  sessionStorage.removeItem(STORAGE_KEY);
}
