//
// Render-laget for bundles. Admin-siden `Bundles.tsx` lager bundle-SKU-er
// med komponenter; her vises de på produktside og i kasse. Klikker
// brukeren "Legg til alle" emitter komponenten en `onAddBundle`-callback
// med komponent-linjene + bundle-pris så cart/checkout-laget kan legge
// dem i samme ordre med riktig bundle-pris.
//
// Bundle-data tas via prop slik at samme komponent kan brukes både fra
// produktside (filtrert på produktet) og fra checkout (alle aktive
// suggested bundles). Fetching ligger i hooks/useBundles.

import { useI18n } from "@/lib/i18n";

export interface BundleComponentItem {
  componentSku: string;
  quantity: number;
  /** Vises i listen — fyll inn fra produkt-katalog når tilgjengelig. */
  name?: string;
  unitPriceMinor?: number;
}

export interface BundleViewModel {
  id: string;
  bundleSku: string;
  name: string;
  description?: string | null;
  bundlePriceMinor: number | null;
  components: BundleComponentItem[];
}

export interface BundleBlockProps {
  bundles: BundleViewModel[];
  /** Valgfri callback når brukeren legger bundle i kurv. */
  onAddBundle?: (bundle: BundleViewModel) => void;
  /** Vises som overskrift. Default "Kjøpes ofte sammen". */
  heading?: string;
  /** Tom-tilstand: ingen render hvis 0 bundles og hideWhenEmpty=true. */
  hideWhenEmpty?: boolean;
  currency?: string;
}

function sumComponentPrice(b: BundleViewModel): number {
  return b.components.reduce((s, c) => s + (c.unitPriceMinor ?? 0) * c.quantity, 0);
}

function discountPct(b: BundleViewModel): number | null {
  const sum = sumComponentPrice(b);
  if (!sum || b.bundlePriceMinor == null || b.bundlePriceMinor >= sum) return null;
  return Math.round(((sum - b.bundlePriceMinor) / sum) * 100);
}

export function BundleBlock({
  bundles,
  onAddBundle,
  heading = "Kjøpes ofte sammen",
  hideWhenEmpty = true,
  currency = "NOK",
}: BundleBlockProps) {
  const { formatPrice } = useI18n();
  const fmt = (minor: number | null | undefined): string =>
    minor == null ? "—" : formatPrice(minor, currency);
  if (bundles.length === 0) {
    if (hideWhenEmpty) return null;
    return (
      <section data-testid="block-bundles-empty">
        <h2>{heading}</h2>
        <p><em>Ingen anbefalte bundles ennå.</em></p>
      </section>
    );
  }

  return (
    <section data-testid="block-bundles">
      <h2>{heading}</h2>
      <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 12 }}>
        {bundles.map((b) => {
          const pct = discountPct(b);
          return (
            <li
              key={b.id}
              data-testid={`bundle-card-${b.bundleSku}`}
              style={{ border: "1px solid #e5e7eb", borderRadius: 6, padding: "0.75rem 1rem" }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                <strong data-testid={`text-bundle-name-${b.bundleSku}`}>{b.name}</strong>
                <span data-testid={`text-bundle-price-${b.bundleSku}`}>{fmt(b.bundlePriceMinor)}</span>
              </div>
              {b.description && <p style={{ margin: "0.25rem 0", fontSize: "0.9em", color: "#475569" }}>{b.description}</p>}
              <ul data-testid={`list-bundle-components-${b.bundleSku}`} style={{ fontSize: "0.85em", color: "#475569", margin: "0.5rem 0", paddingLeft: "1.25rem" }}>
                {b.components.map((c, i) => (
                  <li key={`${c.componentSku}-${i}`} data-testid={`text-bundle-component-${b.bundleSku}-${i}`}>
                    {c.name ?? c.componentSku} × {c.quantity}
                  </li>
                ))}
              </ul>
              {pct !== null && (
                <div data-testid={`text-bundle-discount-${b.bundleSku}`} style={{ fontSize: "0.85em", color: "#15803d" }}>
                  Spar {pct}% mot å kjøpe enkeltvis
                </div>
              )}
              <button
                type="button"
                data-testid={`button-add-bundle-${b.bundleSku}`}
                onClick={() => onAddBundle?.(b)}
                style={{ marginTop: 8 }}
              >
                Legg alle i kurv
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
