// useBundles: henter aktive bundles via storefront-v1-SDK.
//
// SDK-en kaller `GET /api/storefront/v1/bundles?productId=…`. Hooken
// håndterer to spesielle utfall fra serveren:
//   - `feature_disabled` (HTTP 404): admin har slått av "bundles"-
//     featuren — vi setter tom liste og `disabled:true` så BundleBlock
//     skjules på fronten.
//   - vanlig nettverks-/parse-feil: tom liste + `loading:false`.
//
// Task #888 — Bundle-komponenter sender `product_click` (source:
// bundle_component) når komponentnavnet rendres som Link. Storefront-
// kontrakten (`bundleComponent` i shared/contracts/storefront-v1.ts)
// returnerer `productId` men ikke `productSlug`. For å lage trygge
// /produkt/:slug-lenker slår vi opp slug via `sdk.listProducts()` etter
// at bundles er lastet. Lookup-en gjøres én gang per hook-instans.

import { useEffect, useState } from "react";
import { sdk } from "@/lib/sdk";
import {
  isFeatureDisabled,
  type BundleListResponse,
  type ProductListResponse,
} from "@matrixcore/storefront-sdk";
import type { BundleViewModel } from "@/components/BundleBlock";

export interface UseBundlesOptions {
  /** Filter bundles til de som inneholder gitt produkt-id (produktside). */
  forProductId?: string;
  /** Override loader (test). */
  loader?: (opts?: { productId?: string }) => Promise<BundleListResponse>;
  /**
   * Override product-loader (test). Brukes til å mappe productId → slug
   * for komponent-lenker. Default-en kaller `sdk.listProducts()`.
   */
  productLoader?: () => Promise<ProductListResponse>;
}

export interface UseBundlesResult {
  bundles: BundleViewModel[];
  loading: boolean;
  disabled: boolean;
}

function toViewModel(
  b: BundleListResponse["bundles"][number],
  slugById: Map<string, string>,
): BundleViewModel {
  return {
    id: b.id,
    bundleSku: b.bundleSku,
    name: b.name,
    description: b.description ?? null,
    bundlePriceMinor: b.bundlePriceMinor ?? null,
    components: b.components.map((c) => ({
      componentSku: c.componentSku,
      quantity: c.quantity,
      name: c.name ?? undefined,
      unitPriceMinor: c.unitPriceMinor ?? undefined,
      productId: c.productId ?? undefined,
      // productSlug resolveres via katalog-oppslag (id → slug). Hvis
      // productId mangler, eller produktet ikke finnes i katalogen,
      // beholder vi udefinert — da rendres komponenten som ren tekst.
      productSlug: c.productId ? slugById.get(c.productId) : undefined,
    })),
  };
}

export function useBundles(opts: UseBundlesOptions = {}): UseBundlesResult {
  const [bundles, setBundles] = useState<BundleViewModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [disabled, setDisabled] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const loadBundles = opts.loader
      ? () => opts.loader!({ productId: opts.forProductId })
      : () => sdk.listBundles({ productId: opts.forProductId });
    const loadProducts = opts.productLoader
      ? () => opts.productLoader!()
      : () => sdk.listProducts();

    loadBundles()
      .then(async (resp) => {
        if (cancelled) return;
        // Samle unike productIds som vi trenger slug-er for. Hvis
        // ingen komponenter har productId, hopper vi over katalog-
        // kallet — slug-mappen blir tom og lenker rendres ikke.
        const ids = new Set<string>();
        for (const b of resp.bundles) {
          for (const c of b.components) {
            if (c.productId) ids.add(c.productId);
          }
        }
        const slugById = new Map<string, string>();
        if (ids.size > 0) {
          try {
            const products = await loadProducts();
            for (const p of products.products) {
              if (ids.has(p.id)) slugById.set(p.id, p.slug);
            }
          } catch (err) {
            // Hvis katalog-oppslag feiler beholder vi tom slug-map —
            // komponentene rendres som ren tekst i stedet for å
            // krasje hele bundle-blokken.
            // eslint-disable-next-line no-console
            console.warn("useBundles: produkt-slug-oppslag feilet", err);
          }
        }
        if (cancelled) return;
        setBundles(resp.bundles.map((b) => toViewModel(b, slugById)));
        setDisabled(false);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        if (isFeatureDisabled(err, "bundles")) {
          setBundles([]);
          setDisabled(true);
        } else {
          // eslint-disable-next-line no-console
          console.warn("useBundles: load failed", err);
          setBundles([]);
        }
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [opts.forProductId, opts.loader, opts.productLoader]);

  return { bundles, loading, disabled };
}
