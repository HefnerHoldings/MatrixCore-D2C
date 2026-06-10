// Task #2012 (SS-2) — Sok-siden bytter klient-substring-matching ut med
// server-side FTS via `sdk.search`. UX uendret, men:
//   - resultatene rankes server-side (FTS → trigram-fall-back),
//   - vi viser "mente du …?"-banner når trigram-fall-back ble brukt,
//   - hvert synlig treff fyrer `search_impression` med `position` + `queryId`
//     (én batch per server-respons / queryId),
//   - klikk-eventet får `position` + `queryId` slik at SS-4 kan beregne CTR
//     per posisjon og koble klikk til riktig spørring.
//
// Klikk-event-strategi (jf. SS-2 code-review):
// Template-storefronten beholder `product_click` (med `source: "search_result"`)
// for klikk fra søkeresultater for å bevare admin-aggregeringen som ble
// etablert før Task #2012. Ditt Produkt sender i tillegg `search_click` fra
// sin egen /sok-side (begge er allowlistet i tracking-routen). Begge
// persisteres til `search_analytics_events` av server-routen, så SS-4 kan
// aggregere på `eventName IN ('product_click','search_click')` med
// `source = 'search_result'` for å fange begge.

import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { sdk } from "@/lib/sdk";
import { DesignSlot } from "@/components/DesignSlot";
import { useTracking } from "@/hooks/useTracking";
import type { SearchResponse, SearchProductHit, TrendingSearchResponse } from "@matrixcore/storefront-sdk";

function readQueryFromUrl(): string {
  if (typeof window === "undefined") return "";
  const params = new URLSearchParams(window.location.search);
  return (params.get("q") ?? "").trim();
}

const DEBOUNCE_MS = 250;

export default function Sok() {
  const [query, setQuery] = useState<string>(() => readQueryFromUrl());
  const [debounced, setDebounced] = useState<string>(query);
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [trending, setTrending] = useState<TrendingSearchResponse["queries"]>([]);
  // Task #2068 — Når brukeren starter et søk via trending-widgeten, husker
  // vi det her slik at påfølgende `product_click` kan forwarde
  // `searchSource: "trending"` og admin-rapporten kan attribuere klikket
  // (og dermed konvertering) til widgeten. Resettes så snart brukeren
  // skriver i input-feltet — da er det ikke lenger trending-trafikk.
  const [searchSource, setSearchSource] = useState<string | null>(null);
  // Task #2458 — Når brukeren klikker "Mente du <correctedQuery>?"-banneret,
  // husker vi den opprinnelige queryen her slik at påfølgende
  // search_impression/product_click-events kan sende `fromQuery=<original>`.
  // Dette lar SS-4/admin koble klikk på korrigert-resultatet tilbake til
  // den feilstavede spørringen for trakt-analyse. Resettes så snart
  // brukeren skriver i input-feltet eller velger trending — da er det
  // ikke lenger en "Mente du …?"-refinement.
  const [fromQuery, setFromQuery] = useState<string | null>(null);
  const { track } = useTracking();

  // Task #2057 — Hent trending-søk én gang ved mount; vises som chips
  // når input er tomt for å hjelpe discoverability.
  useEffect(() => {
    let cancelled = false;
    sdk.fetchTrending({ limit: 5 })
      .then((r) => { if (!cancelled) setTrending(r.queries); })
      .catch(() => { /* trending er nice-to-have — svelg feil */ });
    return () => { cancelled = true; };
  }, []);

  // Debounce input → server-fetch.
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(query.trim()), DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [query]);

  useEffect(() => {
    if (!debounced || debounced.length < 2) {
      setResult(null);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    sdk.search(debounced, { limit: 20 })
      .then((r) => {
        if (cancelled) return;
        setResult(r);
        setError(null);
      })
      .catch((e) => {
        if (cancelled) return;
        setError(String(e));
      })
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [debounced]);

  const products: SearchProductHit[] = useMemo(() => result?.products ?? [], [result]);

  // `search_performed` (impression-summary) — én per (query, resultCount).
  const lastPerformedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!result) return;
    // Dedupe på queryId — hver server-respons er en ny "performed"-event,
    // selv om brukeren re-søker samme tekst (matcher Ditt Produkt-mønsteret
    // og gir SS-4 per-spørring-fidelity).
    const key = result.queryId;
    if (lastPerformedRef.current === key) return;
    lastPerformedRef.current = key;
    void track({
      eventName: "search_performed",
      url: typeof window !== "undefined" ? window.location.pathname : null,
      payload: {
        queryId: result.queryId,
        query: debounced,
        resultCount: result.totalCount,
        hadTypoCorrection: result.hadTypoCorrection,
        // Task #2458 — Hvis brukeren akkurat klikket "Mente du …?"-banneret,
        // forward original-query slik at admin kan se hvilke feilstavinger
        // som faktisk ble omformulert til et nytt søk.
        fromQuery: fromQuery ?? undefined,
      },
    });
  }, [result, debounced, fromQuery, track]);

  // `search_impression` per synlig treff (batchet — én send-runde per
  // resultatskifte), med 0-basert `position`.
  const lastImpressionKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!result || products.length === 0) return;
    // Dedupe på queryId — én batch impressions per server-respons.
    const key = result.queryId;
    if (lastImpressionKeyRef.current === key) return;
    lastImpressionKeyRef.current = key;
    const queryId = result.queryId;
    products.forEach((p, idx) => {
      void track({
        eventName: "search_impression",
        url: typeof window !== "undefined" ? window.location.pathname : null,
        payload: {
          queryId,
          query: debounced,
          productId: p.id,
          productSlug: p.slug,
          position: idx,
          resultCount: result.totalCount,
          // Task #2458 — Hvis treffene vises fordi brukeren akkurat klikket
          // "Mente du …?", taggér impressions med original-query.
          fromQuery: fromQuery ?? undefined,
        },
      });
    });
  }, [result, products, debounced, fromQuery, track]);

  return (
    <section data-testid="page-search">
      <DesignSlot id="search-header" label="Søk" hint="Søk i produkt-katalogen.">
        <h1 data-testid="text-search-title">Søk</h1>
        <input
          type="search"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setSearchSource(null); setFromQuery(null); }}
          placeholder="Hva leter du etter?"
          data-testid="input-search-query"
          style={{ padding: "8px 10px", border: "1px solid #ccc", borderRadius: 6, fontSize: 14, width: "100%", maxWidth: 360 }}
        />
      </DesignSlot>

      <DesignSlot id="search-results" label="Søkeresultater" hint="Server-rangerte treff fra produkt-katalogen.">
        {error && <p data-testid="text-search-error" style={{ color: "crimson", fontSize: 12 }}>{error}</p>}
        {!debounced && (
          <>
            <p data-testid="text-search-empty-query" style={{ fontSize: 12, color: "#666" }}>
              Skriv noe i søke-feltet for å se treff.
            </p>
            {/* Task #2057 — Trending nå-widget. Klikk fyller søkefeltet
                og fyrer `search_performed` med `source: "trending"`
                slik at vi kan måle effekten av widgeten. */}
            {trending.length > 0 && (
              <div data-testid="region-search-trending" style={{ marginTop: 12 }}>
                <p style={{ fontSize: 12, color: "#666", margin: "0 0 6px" }}>Trending nå</p>
                <ul
                  data-testid="list-search-trending"
                  style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexWrap: "wrap", gap: 6 }}
                >
                  {trending.map((tq) => (
                    <li key={tq.query}>
                      <button
                        type="button"
                        data-testid={`button-search-trending-${tq.query}`}
                        onClick={() => {
                          setQuery(tq.query);
                          // Task #2068 — markér påfølgende klikk som
                          // trending-trafikk så CTR + konvertering kan
                          // attribueres til widgeten i admin-rapporten.
                          setSearchSource("trending");
                          void track({
                            eventName: "search_performed",
                            url: typeof window !== "undefined" ? window.location.pathname : null,
                            payload: {
                              query: tq.query,
                              source: "trending",
                            },
                          });
                        }}
                        style={{
                          padding: "4px 10px",
                          borderRadius: 999,
                          border: "1px solid #cbd5e1",
                          background: "#f8fafc",
                          color: "#1e293b",
                          fontSize: 12,
                          cursor: "pointer",
                        }}
                      >
                        {tq.query}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
        {debounced && loading && !result && (
          <p data-testid="text-search-loading" style={{ fontSize: 12, color: "#666" }}>Søker …</p>
        )}
        {/* Task #2458 — "Mente du <correctedQuery>?"-banner.
            Vises når Typesense har korrigert spørringen (felt fra
            /api/storefront/v1/search). Klikk på forslaget gjør et nytt
            søk og taggér påfølgende impressions/clicks med
            `fromQuery=<original>` slik at trakt-analysen kan koble
            klikket tilbake til den opprinnelige feilstavingen. */}
        {result && result.correctedQuery && result.correctedQuery !== debounced && (
          <p
            data-testid="text-search-did-you-mean"
            style={{ fontSize: 13, color: "#475569", marginBottom: 8 }}
          >
            Mente du{" "}
            <button
              type="button"
              data-testid="button-search-did-you-mean"
              onClick={() => {
                const original = debounced;
                const corrected = result.correctedQuery!;
                setFromQuery(original);
                setSearchSource(null);
                setQuery(corrected);
                setDebounced(corrected);
              }}
              style={{
                background: "none",
                border: "none",
                padding: 0,
                color: "#0a58ca",
                textDecoration: "underline",
                fontSize: 13,
                cursor: "pointer",
              }}
            >
              «{result.correctedQuery}»
            </button>
            ?
          </p>
        )}
        {result && result.hadTypoCorrection && products.length > 0 && (
          <p
            data-testid="text-search-typo-correction"
            style={{ fontSize: 13, color: "#475569", marginBottom: 8 }}
          >
            Mente du noe annet? Viser de nærmeste treffene for «{debounced}».
          </p>
        )}
        {debounced && result && products.length === 0 && !loading && (
          <div data-testid="state-search-empty" style={{ marginTop: 8 }}>
            <p data-testid="text-search-no-results" style={{ fontSize: 12, color: "#666" }}>
              Ingen treff for «{debounced}».
            </p>
            {/* Task #2015 (SS-5) — Orb fallback: vi vet kunden søkte, men
                fant ikke noe. Send dem til kundeportalen med Orb forhåndsåpnet
                og spørringen i URL slik at Orb-assistenten kan hjelpe. */}
            <a
              href={`/min-side?orb=open&q=${encodeURIComponent(debounced)}`}
              data-testid="link-search-orb"
              style={{
                display: "inline-block",
                marginTop: 8,
                fontSize: 12,
                color: "#0a58ca",
                textDecoration: "underline",
              }}
            >
              Spør Orb om dette
            </a>
          </div>
        )}
        {products.length > 0 && (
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
            {products.map((p, idx) => (
              <li key={p.id}>
                <Link
                  href={`/produkt/${p.slug}`}
                  data-testid={`link-search-result-${p.slug}`}
                  onClick={() => {
                    void track({
                      eventName: "product_click",
                      url: typeof window !== "undefined" ? window.location.pathname : null,
                      payload: {
                        queryId: result?.queryId,
                        productId: p.id,
                        productSlug: p.slug,
                        query: debounced,
                        source: "search_result",
                        // Task #2068 — videresend kilde-attribusjon for
                        // klikket. Server vil arve den fra siste
                        // search_performed hvis ikke satt eksplisitt.
                        searchSource: searchSource ?? undefined,
                        position: idx,
                        // Task #2458 — Hvis treffene ble vist via
                        // "Mente du …?"-omformulering, tagg klikket med
                        // original-query for trakt-analyse.
                        fromQuery: fromQuery ?? undefined,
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
