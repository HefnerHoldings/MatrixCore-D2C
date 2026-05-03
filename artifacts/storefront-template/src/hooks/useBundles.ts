// useBundles: henter aktive bundles via storefront-v1-SDK.
//
// SDK-en kaller `GET /api/storefront/v1/bundles?productId=…`. Hooken
// håndterer to spesielle utfall fra serveren:
//   - `feature_disabled` (HTTP 404): admin har slått av "bundles"-
//     featuren — vi setter tom liste og `disabled:true` så BundleBlock
//     skjules på fronten.
//   - vanlig nettverks-/parse-feil: tom liste + `loading:false`.

import { useEffect, useState } from "react";
import { sdk } from "@/lib/sdk";
import { isFeatureDisabled, type BundleListResponse } from "@matrixcore/storefront-sdk";
import type { BundleViewModel } from "@/components/BundleBlock";

export interface UseBundlesOptions {
  /** Filter bundles til de som inneholder gitt produkt-id (produktside). */
  forProductId?: string;
  /** Override loader (test). */
  loader?: (opts?: { productId?: string }) => Promise<BundleListResponse>;
}

export interface UseBundlesResult {
  bundles: BundleViewModel[];
  loading: boolean;
  disabled: boolean;
}

function toViewModel(b: BundleListResponse["bundles"][number]): BundleViewModel {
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
    })),
  };
}

export function useBundles(opts: UseBundlesOptions = {}): UseBundlesResult {
  const [bundles, setBundles] = useState<BundleViewModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [disabled, setDisabled] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = opts.loader
      ? () => opts.loader!({ productId: opts.forProductId })
      : () => sdk.listBundles({ productId: opts.forProductId });
    load()
      .then((resp) => {
        if (cancelled) return;
        setBundles(resp.bundles.map(toViewModel));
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
  }, [opts.forProductId, opts.loader]);

  return { bundles, loading, disabled };
}
