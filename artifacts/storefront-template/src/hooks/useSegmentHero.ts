// useSegmentHero: henter server-side klassifisert segment +
// admin-persisted hero-varianter via storefront-v1-SDK. Server leser
// `mc_segment`-cookien fra requesten og returnerer både valgt segment
// og alle varianter, så fronten rendrer riktig variant uten flicker.
//
// Ved `feature_disabled` (segment_personalization) signaliserer vi
// `disabled:true` slik at Home faller tilbake til en statisk hero.

import { useEffect, useState } from "react";
import { sdk } from "@/lib/sdk";
import { isFeatureDisabled, type SegmentHeroResponse } from "@matrixcore/storefront-sdk";

export interface UseSegmentHeroOptions {
  loader?: () => Promise<SegmentHeroResponse>;
}

export interface UseSegmentHeroResult {
  data: SegmentHeroResponse | null;
  loading: boolean;
  disabled: boolean;
}

function readSegmentCookie(): string | undefined {
  if (typeof document === "undefined") return undefined;
  const match = document.cookie
    .split(";")
    .map((p) => p.trim())
    .find((p) => p.startsWith("mc_segment="));
  if (!match) return undefined;
  const raw = decodeURIComponent(match.slice("mc_segment=".length));
  return raw === "anonymous" || raw === "returning" || raw === "subscriber" ? raw : undefined;
}

export function useSegmentHero(opts: UseSegmentHeroOptions = {}): UseSegmentHeroResult {
  const [data, setData] = useState<SegmentHeroResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [disabled, setDisabled] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // Send mc_segment-cookien som eksplisitt hint i query-stringen.
    // Cookien settes på storefront-domenet, men admin-API-et kan kjøre
    // på et annet origin der cross-site-cookies er blokkert; query-
    // hintet sikrer at server-klassifiseringen ser segmentet uansett.
    const hint = readSegmentCookie();
    const load = opts.loader ?? (() => sdk.getSegmentHero(hint));
    load()
      .then((d) => {
        if (cancelled) return;
        setData(d);
        setDisabled(false);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        if (isFeatureDisabled(err, "segment_personalization")) {
          setDisabled(true);
        } else {
          // eslint-disable-next-line no-console
          console.warn("useSegmentHero: load failed", err);
        }
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [opts.loader]);

  return { data, loading, disabled };
}
