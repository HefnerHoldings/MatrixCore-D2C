// Task #888 + Task #2014 (SS-4) — Søk-side.
//
// Bruker server-side FTS via `sdk.search()` (SS-1) og fyrer hele
// søke-event-modellen (SS-4):
//   - search_performed   — fyres med queryId fra server-respons
//   - search_impression  — fyres én gang per (queryId) når resultat-lista vises
//   - product_click      — source=search_result + position + queryId
//   - search_abandoned   — på unmount/query-bytte hvis ingen klikk innen 10 s
//
// Refined-deteksjon gjøres server-side: et nytt `search_performed`
// innen 5 s for samme visitor blir lagret som `search_refined` med
// `from_query` satt til forrige queryNorm.

import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { sdk } from "@/lib/sdk";
import { DesignSlot } from "@/components/DesignSlot";
import { useTracking } from "@/hooks/useTracking";
import type { SearchProductHit } from "@matrixcore/storefront-sdk";

function readQueryFromUrl(): string {
  if (typeof window === "undefined") return "";
  const params = new URLSearchParams(window.location.search);
  return (params.get("q") ?? "").trim();
}

interface SearchState {
  query: string;
  queryId: string | null;
  products: SearchProductHit[];
  totalCount: number;
  tookMs: number;
  hadTypoCorrection: boolean;
}

const EMPTY_STATE: SearchState = {
  query: "",
  queryId: null,
  products: [],
  totalCount: 0,
  tookMs: 0,
  hadTypoCorrection: false,
};

const ABANDON_DELAY_MS = 10_000;

export default function Sok() {
  const [state, setState] = useState<SearchState>(EMPTY_STATE);
  const [query, setQuery] = useState<string>(() => readQueryFromUrl());
  const [error, setError] = useState<string | null>(null);
  const { track } = useTracking();

  // Per-økt-tilstand: holder rede på "har klikket" + "abandon-timer".
  const clickedRef = useRef<Set<string>>(new Set());
  const lastQueryIdRef = useRef<string | null>(null);
  const abandonTimerRef = useRef<number | null>(null);
  const impressionFiredRef = useRef<Set<string>>(new Set());

  // Send `search_abandoned` for forrige query hvis ingen klikk skjedde
  // innen ABANDON_DELAY_MS. Resetter ved ny query eller unmount.
  function scheduleAbandon(queryId: string, queryText: string, resultCount: number): void {
    if (abandonTimerRef.current != null) {
      window.clearTimeout(abandonTimerRef.current);
    }
    abandonTimerRef.current = window.setTimeout(() => {
      if (clickedRef.current.has(queryId)) return;
      void track({
        eventName: "search_abandoned",
        url: typeof window !== "undefined" ? window.location.pathname : null,
        payload: {
          queryId,
          query: queryText,
          resultCount,
        },
      });
    }, ABANDON_DELAY_MS);
  }

  // Debounced search — kall server-FTS og fyr search_performed +
  // search_impression. Server omklassifiserer til search_refined hvis
  // dette er en ny query innen 5 s for samme visitor.
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setState(EMPTY_STATE);
      return;
    }
    let cancelled = false;
    const t = window.setTimeout(async () => {
      try {
        const r = await sdk.search({ q: trimmed, limit: 20 });
        if (cancelled) return;
        const next: SearchState = {
          query: r.query,
          queryId: r.queryId,
          products: r.products,
          totalCount: r.totalCount,
          tookMs: r.tookMs,
          hadTypoCorrection: r.hadTypoCorrection,
        };
        setState(next);
        setError(null);

        // Fyr search_performed med queryId + tookMs + hadTypoCorrection.
        void track({
          eventName: "search_performed",
          url: typeof window !== "undefined" ? window.location.pathname : null,
          payload: {
            queryId: r.queryId,
            query: trimmed,
            resultCount: r.totalCount,
            tookMs: r.tookMs,
            hadTypoCorrection: r.hadTypoCorrection,
          },
        });

        // Schedule abandoned-timer for denne queryId.
        lastQueryIdRef.current = r.queryId;
        scheduleAbandon(r.queryId, trimmed, r.totalCount);
      } catch (e) {
        if (!cancelled) setError(String(e));
      }
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
    // track er stabil (useCallback med []), scheduleAbandon er en lokal
    // closure som leser refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  // Fyr search_impression én gang per (queryId) når resultat-lista vises.
  useEffect(() => {
    const qid = state.queryId;
    if (!qid) return;
    if (state.products.length === 0) return;
    if (impressionFiredRef.current.has(qid)) return;
    impressionFiredRef.current.add(qid);
    void track({
      eventName: "search_impression",
      url: typeof window !== "undefined" ? window.location.pathname : null,
      payload: {
        queryId: qid,
        query: state.query,
        resultCount: state.totalCount,
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.queryId, state.products.length]);

  // Cleanup abandon-timer ved unmount; ikke fyr abandoned ved unmount —
  // brukeren kan ha navigert til et produkt, og navigeringen håndteres
  // separat via product_click. Tidligere "set + clear"-mønster passer
  // best med tids-vinduet (10 s uten klikk).
  useEffect(() => {
    return () => {
      if (abandonTimerRef.current != null) {
        window.clearTimeout(abandonTimerRef.current);
        abandonTimerRef.current = null;
      }
    };
  }, []);

  const results = state.products;
  const showEmptyQuery = !query.trim();
  const showNoResults = !showEmptyQuery && results.length === 0 && state.queryId !== null && !error;

  return (
    <section data-testid="page-search">
      <DesignSlot id="search-header" label="Søk" hint="Søk i produkt-katalogen.">
        <h1 data-testid="text-search-title">Søk</h1>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Hva leter du etter?"
          data-testid="input-search-query"
          style={{ padding: "8px 10px", border: "1px solid #ccc", borderRadius: 6, fontSize: 14, width: "100%", maxWidth: 360 }}
        />
      </DesignSlot>

      <DesignSlot id="search-results" label="Søkeresultater" hint="Treff i produkt-katalogen — klikk fyrer product_click(source: search_result).">
        {error && <p data-testid="text-search-error" style={{ color: "crimson", fontSize: 12 }}>{error}</p>}
        {showEmptyQuery && <p data-testid="text-search-empty-query" style={{ fontSize: 12, color: "#666" }}>Skriv noe i søke-feltet for å se treff.</p>}
        {showNoResults && (
          <p data-testid="text-search-no-results" style={{ fontSize: 12, color: "#666" }}>
            Ingen treff for «{query}».
          </p>
        )}
        {results.length > 0 && (
          <ul
            data-testid="list-search-results"
            style={{
              listStyle: "none",
              padding: 0,
              margin: "0.5rem 0 0",
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))",
              gap: 12,
            }}
          >
            {results.map((p, idx) => (
              <li key={p.id}>
                <Link
                  href={`/produkt/${p.slug}`}
                  data-testid={`link-search-result-${p.slug}`}
                  onClick={() => {
                    if (state.queryId) clickedRef.current.add(state.queryId);
                    void track({
                      eventName: "product_click",
                      url: typeof window !== "undefined" ? window.location.pathname : null,
                      payload: {
                        productId: p.id,
                        productSlug: p.slug,
                        query: state.query,
                        queryId: state.queryId,
                        position: idx + 1,
                        source: "search_result",
                      },
                    });
                  }}
                  style={{
                    display: "block",
                    border: "1px solid #e5e7eb",
                    borderRadius: 6,
                    padding: "0.75rem",
                    textDecoration: "none",
                    color: "inherit",
                  }}
                >
                  <strong data-testid={`text-search-result-name-${p.slug}`}>{p.name}</strong>
                  {p.priceMinor != null && (
                    <div data-testid={`text-search-result-price-${p.slug}`} style={{ fontSize: "0.85em", color: "#475569", marginTop: 4 }}>
                      {(p.priceMinor / 100).toFixed(2)} NOK
                    </div>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </DesignSlot>
    </section>
  );
}
