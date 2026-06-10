// Task #2012 (SS-2) — Ditt Produkt: full søke-side på /sok?q=…
//
// Kaller `sdk.search` direkte (royal-tan har ingen useTracking-hook —
// vi bruker `sdk.trackEvent` i stedet, samme mønster som Article.tsx).
// Sender `search_performed`, `search_impression` (per synlig treff,
// med posisjon + queryId) og `search_click` (med posisjon + queryId)
// for å mate SS-4-attribusjonen. Pagination er server-drevet via
// limit/offset — vi viser «Forrige»/«Neste» når totalCount > limit.

import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { sdk } from "@/lib/sdk";
import type { SearchResponse, SearchProductHit } from "@matrixcore/storefront-sdk";

const DEBOUNCE_MS = 250;
const PAGE_SIZE = 12;

function parseSearchString(search: string): { q: string; page: number } {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const pageRaw = Number(params.get("page") ?? "0");
  return {
    q: (params.get("q") ?? "").trim(),
    page: Number.isFinite(pageRaw) ? Math.max(0, Math.floor(pageRaw)) : 0,
  };
}

function trackSafe(event: Parameters<typeof sdk.trackEvent>[0]): void {
  // Tracking er gated på `tracking_pixels` — admin kan ha skrudd det av
  // for fronten. Vi svelger feil her, akkurat som Article.tsx, så søk
  // aldri blokkeres av en disabled tracking-feature.
  void sdk.trackEvent(event).catch(() => undefined);
}

export default function Sok() {
  const [location, navigate] = useLocation();
  // wouter's `useLocation()` returnerer kun pathname i prod (browser-
  // location-hook), men memory-location lagrer hele path+search uendret.
  // For å støtte begge: ta search fra location hvis '?' fins der, ellers
  // fall tilbake til window.location.search.
  const qIdx = location.indexOf("?");
  const search = qIdx >= 0
    ? location.slice(qIdx)
    : (typeof window !== "undefined" ? window.location.search : "");
  const initialRef = useRef<{ q: string; page: number } | null>(null);
  if (initialRef.current === null) initialRef.current = parseSearchString(search);
  const [query, setQuery] = useState<string>(initialRef.current.q);
  const [debounced, setDebounced] = useState<string>(initialRef.current.q);
  const [page, setPage] = useState<number>(initialRef.current.page);
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      const trimmed = query.trim();
      setDebounced((prev) => {
        // Reset til side 0 når brukeren endrer query (ikke når kun page bytter).
        if (prev !== trimmed) setPage(0);
        return trimmed;
      });
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [query]);

  // Hold URL i synk slik at sider kan deles og refresh beholder query+page.
  useEffect(() => {
    const params = new URLSearchParams();
    if (debounced) params.set("q", debounced);
    if (page > 0) params.set("page", String(page));
    const qs = params.toString();
    const target = qs ? `/sok?${qs}` : "/sok";
    const current = `/sok${search ? (search.startsWith("?") ? search : `?${search}`) : ""}`;
    if (target !== current) {
      navigate(target, { replace: true });
    }
  }, [debounced, page, navigate, search]);

  useEffect(() => {
    if (!debounced || debounced.length < 2) {
      setResult(null);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    sdk.search({ q: debounced, limit: PAGE_SIZE, offset: page * PAGE_SIZE })
      .then((r) => {
        if (cancelled) return;
        setResult(r);
        setError(null);
      })
      .catch((e) => !cancelled && setError(String(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [debounced, page]);

  const products: SearchProductHit[] = useMemo(() => result?.products ?? [], [result]);
  const totalPages = result ? Math.max(1, Math.ceil(result.totalCount / PAGE_SIZE)) : 0;
  const hasPrev = page > 0;
  const hasNext = result ? (page + 1) * PAGE_SIZE < result.totalCount : false;

  const lastPerformedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!result) return;
    // queryId i nøkkelen sikrer at hver server-respons (= hver paginering / re-søk)
    // teller som en ny "performed" event slik at SS-4 ser side-bytter.
    const key = result.queryId;
    if (lastPerformedRef.current === key) return;
    lastPerformedRef.current = key;
    trackSafe({
      eventName: "search_performed",
      url: typeof window !== "undefined" ? window.location.pathname : null,
      payload: {
        queryId: result.queryId,
        query: debounced,
        page,
        resultCount: result.totalCount,
        hadTypoCorrection: result.hadTypoCorrection,
      },
    });
  }, [result, debounced, page]);

  const lastImpressionKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!result || products.length === 0) return;
    const key = `${result.queryId}|${products.map((p) => p.id).join(",")}`;
    if (lastImpressionKeyRef.current === key) return;
    lastImpressionKeyRef.current = key;
    const queryId = result.queryId;
    products.forEach((p, idx) => {
      trackSafe({
        eventName: "search_impression",
        url: typeof window !== "undefined" ? window.location.pathname : null,
        payload: {
          queryId,
          query: debounced,
          productId: p.id,
          productSlug: p.slug,
          // Absolutt posisjon i hele resultsettet, ikke bare på siden.
          position: page * PAGE_SIZE + idx,
          resultCount: result.totalCount,
        },
      });
    });
  }, [result, products, debounced, page]);

  return (
    <section data-testid="page-search">
      <h1>Søk</h1>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Hva leter du etter?"
        data-testid="input-search-query"
        style={{
          padding: "10px 12px",
          border: "1px solid #4a3522",
          borderRadius: 6,
          fontSize: 16,
          width: "100%",
          maxWidth: 480,
          background: "#fff",
        }}
      />

      {error && (
        <p data-testid="text-search-error" className="rt-error" style={{ marginTop: 12 }}>
          Klarte ikke å søke: {error}
        </p>
      )}

      {!debounced && (
        <p
          data-testid="text-search-empty-query"
          className="rt-muted"
          style={{ marginTop: 16 }}
        >
          Skriv noe i søke-feltet for å se treff.
        </p>
      )}

      {debounced && loading && !result && (
        <p data-testid="text-search-loading" className="rt-muted" style={{ marginTop: 16 }}>
          Søker …
        </p>
      )}

      {result && result.hadTypoCorrection && products.length > 0 && (
        <p
          data-testid="text-search-typo-correction"
          style={{ marginTop: 12, color: "#5a4630", fontStyle: "italic" }}
        >
          Mente du noe annet? Viser de nærmeste treffene for «{debounced}».
        </p>
      )}

      {debounced && result && products.length === 0 && !loading && (
        <div data-testid="state-search-empty" style={{ marginTop: 16 }}>
          <p data-testid="text-search-no-results" className="rt-muted">
            Ingen treff for «{debounced}».
          </p>
          <Link
            href={`/min-side?orb=open&q=${encodeURIComponent(debounced)}`}
            className="rt-button"
            data-testid="link-search-orb"
          >
            Spør Ditt Produkt-rådgiveren
          </Link>
        </div>
      )}

      {products.length > 0 && (
        <>
          <p
            data-testid="text-search-result-count"
            className="rt-muted"
            style={{ marginTop: 12 }}
          >
            {result?.totalCount ?? products.length} treff
          </p>
          <div className="rt-grid" style={{ marginTop: 8 }} data-testid="list-search-results">
            {products.map((p, idx) => {
              const absolutePosition = page * PAGE_SIZE + idx;
              return (
                <Link
                  key={p.id}
                  href={`/bestill?produkt=${p.slug}`}
                  className="rt-card"
                  data-testid={`link-search-result-${p.slug}`}
                  onClick={() => {
                    trackSafe({
                      eventName: "search_click",
                      url: typeof window !== "undefined" ? window.location.pathname : null,
                      payload: {
                        queryId: result?.queryId,
                        productId: p.id,
                        productSlug: p.slug,
                        query: debounced,
                        source: "search_result",
                        position: absolutePosition,
                      },
                    });
                  }}
                >
                  {p.imageUrl && (
                    <img
                      src={p.imageUrl}
                      alt={p.name}
                      style={{ width: "100%", borderRadius: 4 }}
                    />
                  )}
                  <h3 data-testid={`text-search-result-name-${p.slug}`}>{p.name}</h3>
                  {p.description && <p className="rt-muted">{p.description}</p>}
                  {p.priceMinor != null && (
                    <p>
                      <strong data-testid={`text-search-result-price-${p.slug}`}>
                        {(p.priceMinor / 100).toFixed(0)} NOK
                      </strong>
                    </p>
                  )}
                </Link>
              );
            })}
          </div>

          {totalPages > 1 && (
            <nav
              aria-label="Søkeresultat-paginering"
              data-testid="nav-search-pagination"
              style={{ marginTop: 16, display: "flex", gap: 8, alignItems: "center" }}
            >
              <button
                type="button"
                data-testid="button-search-prev"
                disabled={!hasPrev}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="rt-button"
                style={{ opacity: hasPrev ? 1 : 0.4 }}
              >
                Forrige
              </button>
              <span data-testid="text-search-page-indicator" className="rt-muted">
                Side {page + 1} av {totalPages}
              </span>
              <button
                type="button"
                data-testid="button-search-next"
                disabled={!hasNext}
                onClick={() => setPage((p) => p + 1)}
                className="rt-button"
                style={{ opacity: hasNext ? 1 : 0.4 }}
              >
                Neste
              </button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
