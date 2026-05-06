// useExitIntentConfig: henter admin-persisted exit-intent-
// konfig via storefront-v1-SDK. Ved `feature_disabled` returnerer vi
// `enabled:false` så overlayet aldri rendres.

import { useEffect, useState } from "react";
import { sdk } from "@/lib/sdk";
import { isFeatureDisabled, type ExitIntentConfig } from "@matrixcore/storefront-sdk";

export interface UseExitIntentConfigOptions {
  loader?: () => Promise<ExitIntentConfig>;
}

export function useExitIntentConfig(
  opts: UseExitIntentConfigOptions = {},
): { config: ExitIntentConfig | null; loading: boolean; disabled: boolean } {
  const [config, setConfig] = useState<ExitIntentConfig | null>(null);
  const [loading, setLoading] = useState(true);
  // Skiller "admin har slått av exit_intent" fra "admin har bevisst
  // satt enabled=false i konfigen" — kun den første skal trigge
  // FeatureOffBanner i admin-preview.
  const [disabled, setDisabled] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = opts.loader ?? (() => sdk.getExitIntent());
    load()
      .then((c) => {
        if (cancelled) return;
        setConfig(c);
        setDisabled(false);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        if (isFeatureDisabled(err, "exit_intent")) {
          setConfig({
            enabled: false,
            title: "",
            body: "",
            kind: "discount",
            ctaLabel: "",
            dismissLabel: "",
            discountCode: null,
            aiHandlerUrl: null,
          });
          setDisabled(true);
        } else {
          // eslint-disable-next-line no-console
          console.warn("useExitIntentConfig: load failed", err);
          setConfig(null);
        }
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [opts.loader]);

  return { config, loading, disabled };
}
