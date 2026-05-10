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

import { useState } from "react";
import { Link } from "wouter";
import { useI18n } from "@/lib/i18n";
import { FeatureOffBanner } from "@/components/FeatureOffBanner";
import { RatesFreshness } from "@/components/RatesFreshness";
import { useAdminPreview } from "@/hooks/useAdminPreview";

// Task #1977 — Bundle B-4. Variant for en komponent (lest fra
// `bundle_variants`). Vises som radio-knapper under komponenten i
// PDP-en når listen ikke er tom.
export interface BundleComponentVariant {
  id: string;
  variantSku: string;
  label: string;
  productId?: string | null;
  priceAdjustmentMinor?: number | null;
  isDefault?: boolean;
  sortOrder?: number;
}

export interface BundleComponentItem {
  componentSku: string;
  quantity: number;
  /** Vises i listen — fyll inn fra produkt-katalog når tilgjengelig. */
  name?: string;
  unitPriceMinor?: number;
  /** Produkt-id (fra katalogen) — sendes som payload på product_click. */
  productId?: string;
  /** Produkt-slug — gjør komponent-navnet til en lenke til /produkt/:slug. */
  productSlug?: string;
  /** Task #1977 — id på bundle_components-raden (FK). */
  bundleComponentId?: string;
  /** Task #1977 — valgfri/dynamic-felter (drives av admin-Bundles.tsx). */
  isOptional?: boolean;
  minQuantity?: number;
  maxQuantity?: number;
  /** Task #1977 — varianter (radio-valg per komponent). */
  variants?: BundleComponentVariant[];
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
  /**
   * Valgfri callback når brukeren klikker en komponent-lenke. Eier-en
   * av blokk-en bruker denne til å sende `product_click(source: bundle_component)`.
   * Kalles én gang per klikk — selve navigasjonen håndteres av Link.
   */
  onComponentClick?: (
    bundle: BundleViewModel,
    component: BundleComponentItem,
  ) => void;
  /** Vises som overskrift. Default "Kjøpes ofte sammen". */
  heading?: string;
  /** Tom-tilstand: ingen render hvis 0 bundles og hideWhenEmpty=true. */
  hideWhenEmpty?: boolean;
  currency?: string;
  /**
   * Settes til `true` av kalleren når SDK-et har returnert
   * `feature_disabled` for `bundles`-featuren. I admin-preview
   * (eller når `previewDisabled` er satt eksplisitt) viser vi da et
   * `FeatureOffBanner` så pilot-redaktører ser at funksjonen er av —
   * sluttkunder får fortsatt ingenting.
   */
  disabled?: boolean;
  /** Eksplisitt overstyring av admin-preview-modus. Default
   *  (undefined) leser `window.__MATRIXCORE__.adminPreview` via
   *  `useAdminPreview()`. Samme mønster som `CookieBanner`/`TrackingRoot`. */
  previewDisabled?: boolean;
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
  onComponentClick,
  heading = "Kjøpes ofte sammen",
  hideWhenEmpty = true,
  currency = "NOK",
  disabled = false,
  previewDisabled,
}: BundleBlockProps) {
  const { formatPrice } = useI18n();
  const adminPreview = useAdminPreview();
  const showDisabledBanner = previewDisabled ?? adminPreview;
  const fmt = (minor: number | null | undefined): string =>
    minor == null ? "—" : formatPrice(minor, currency);
  if (disabled) {
    if (!showDisabledBanner) return null;
    return <FeatureOffBanner feature="bundles" />;
  }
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
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
        <h2 style={{ margin: 0 }}>{heading}</h2>
        {/* Task #1415 — Felles trust-signal for hele blokk-en, ikke
            per bundle, så vi unngår repetert støy når flere bundles
            vises samtidig. */}
        <RatesFreshness testIdSuffix="bundles" />
      </div>
      <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 12 }}>
        {bundles.map((b) => (
          <BundleCard
            key={b.id}
            bundle={b}
            fmt={fmt}
            onAddBundle={onAddBundle}
            onComponentClick={onComponentClick}
          />
        ))}
      </ul>
    </section>
  );
}

// Task #1977 — Bundle B-4: Per-bundle kort med intern state for
// variant-valg pr. komponent. Defaulteres til komponent-variant med
// `isDefault=true`, ellers første variant. Når brukeren trykker "Legg
// alle i kurv" beriker vi `bundle.components` med valgt `variantSku`
// og `variantPriceAdjustmentMinor` før vi sender til kalleren — slik
// at PDP/Checkout-callerne kan forwarde dem direkte til
// `addBundleToCart` uten å måtte kjenne til state-en her.
function BundleCard({
  bundle: b,
  fmt,
  onAddBundle,
  onComponentClick,
}: {
  bundle: BundleViewModel;
  fmt: (m: number | null | undefined) => string;
  onAddBundle?: (bundle: BundleViewModel) => void;
  onComponentClick?: (b: BundleViewModel, c: BundleComponentItem) => void;
}) {
  const compId = (c: BundleComponentItem, i: number) =>
    c.bundleComponentId ?? `${c.componentSku}-${i}`;
  const [selected, setSelected] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    b.components.forEach((c, i) => {
      const variants = c.variants ?? [];
      if (variants.length === 0) return;
      const def = variants.find((v) => v.isDefault) ?? variants[0];
      init[compId(c, i)] = def.variantSku;
    });
    return init;
  });
  const pct = discountPct(b);

  function handleAdd() {
    if (!onAddBundle) return;
    // Bundles uten varianter sendes uendret videre — slik at eldre
    // kalle-tester (og kallere som ikke kjenner `_selectedVariants`)
    // får tilbake nøyaktig den samme `BundleViewModel`-referansen.
    const hasAnyVariants = b.components.some((c) => (c.variants?.length ?? 0) > 0);
    if (!hasAnyVariants) {
      onAddBundle(b);
      return;
    }
    const enriched: BundleViewModel = {
      ...b,
      components: b.components.map((c, i) => {
        const variants = c.variants ?? [];
        if (variants.length === 0) return c;
        const sku = selected[compId(c, i)];
        const v = variants.find((x) => x.variantSku === sku);
        if (!v) return c;
        return { ...c, variants, productId: v.productId ?? c.productId };
      }),
    };
    // Kalleren leser `selected` via en sidekanal: vi attacher en
    // ikke-typebeskyttet `_selectedVariants` map slik at PDP/Checkout
    // kan plukke ut SKU + pris-justering uten å måtte refaktorere
    // BundleViewModel. (Brukes kun her — ikke en del av kontrakten.)
    (enriched as unknown as { _selectedVariants?: Record<string, { variantSku: string; priceAdjustmentMinor: number | null }> })._selectedVariants =
      Object.fromEntries(
        b.components.map((c, i) => {
          const variants = c.variants ?? [];
          if (variants.length === 0) return [compId(c, i), { variantSku: "", priceAdjustmentMinor: 0 }];
          const sku = selected[compId(c, i)];
          const v = variants.find((x) => x.variantSku === sku);
          return [compId(c, i), { variantSku: sku, priceAdjustmentMinor: v?.priceAdjustmentMinor ?? 0 }];
        }),
      );
    onAddBundle(enriched);
  }

  return (
    <li
      data-testid={`bundle-card-${b.bundleSku}`}
      style={{ border: "1px solid #e5e7eb", borderRadius: 6, padding: "0.75rem 1rem" }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
        <strong data-testid={`text-bundle-name-${b.bundleSku}`}>{b.name}</strong>
        <span data-testid={`text-bundle-price-${b.bundleSku}`}>{fmt(b.bundlePriceMinor)}</span>
      </div>
      {b.description && <p style={{ margin: "0.25rem 0", fontSize: "0.9em", color: "#475569" }}>{b.description}</p>}
      <ul data-testid={`list-bundle-components-${b.bundleSku}`} style={{ fontSize: "0.85em", color: "#475569", margin: "0.5rem 0", paddingLeft: "1.25rem" }}>
        {b.components.map((c, i) => {
          const label = c.name ?? c.componentSku;
          const variants = c.variants ?? [];
          const cid = compId(c, i);
          return (
            <li key={cid} data-testid={`text-bundle-component-${b.bundleSku}-${i}`}>
              {c.productSlug ? (
                <Link
                  href={`/produkt/${c.productSlug}`}
                  data-testid={`link-bundle-component-${b.bundleSku}-${c.componentSku}`}
                  onClick={() => onComponentClick?.(b, c)}
                  style={{ color: "inherit", textDecoration: "underline" }}
                >
                  {label}
                </Link>
              ) : (
                label
              )} × {c.quantity}
              {variants.length > 0 && (
                <select
                  data-testid={`select-bundle-variant-${b.bundleSku}-${i}`}
                  value={selected[cid] ?? ""}
                  onChange={(e) => setSelected((s) => ({ ...s, [cid]: e.target.value }))}
                  style={{ marginLeft: 8 }}
                >
                  {variants.map((v) => (
                    <option key={v.id} value={v.variantSku}>
                      {v.label}
                      {v.priceAdjustmentMinor && v.priceAdjustmentMinor !== 0
                        ? ` (${v.priceAdjustmentMinor > 0 ? "+" : ""}${fmt(v.priceAdjustmentMinor)})`
                        : ""}
                    </option>
                  ))}
                </select>
              )}
            </li>
          );
        })}
      </ul>
      {pct !== null && (
        <div data-testid={`text-bundle-discount-${b.bundleSku}`} style={{ fontSize: "0.85em", color: "#15803d" }}>
          Spar {pct}% mot å kjøpe enkeltvis
        </div>
      )}
      <button
        type="button"
        data-testid={`button-add-bundle-${b.bundleSku}`}
        onClick={handleAdd}
        style={{ marginTop: 8 }}
      >
        Legg alle i kurv
      </button>
    </li>
  );
}
