// Task #888 — Søk-side. Filtrerer produkt-katalogen klient-side på
// substring-match i navn og kort-beskrivelse, og fyrer `product_click`
// med `source: "search_result"` når kunden klikker et resultat.

import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { sdk } from "@/lib/sdk";
import { DesignSlot } from "@/components/DesignSlot";
import { useTracking } from "@/hooks/useTracking";
import type { Product } from "@matrixcore/storefront-sdk";

function readQueryFromUrl(): string {
  if (typeof window === "undefined") return "";
  const params = new URLSearchParams(window.location.search);
  return (params.get("q") ?? "").trim();
}

function matches(p: Product, q: string): boolean {
  if (!q) return false;
  const needle = q.toLowerCase();
  if (p.name.toLowerCase().includes(needle)) return true;
  if (p.shortDescription && p.shortDescription.toLowerCase().includes(needle)) return true;
  return false;
}

export default function Sok() {
  const [products, setProducts] = useState<Product[]>([]);
  const [query, setQuery] = useState<string>(() => readQueryFromUrl());
  const [error, setError] = useState<string | null>(null);
  // `track` er stabil (useCallback med [] deps) — re-render trigger
  // ikke duplikat-events.
  const { track } = useTracking();

  useEffect(() => {
    let cancelled = false;
    sdk.listProducts()
      .then((p) => !cancelled && setProducts(p.products))
      .catch((e) => !cancelled && setError(String(e)));
    return () => { cancelled = true; };
  }, []);

  const results = useMemo(() => products.filter((p) => matches(p, query)), [products, query]);

  // Task #937 — Fyr `search_performed` (impression) når en spørring har
  // stabilisert seg i 600 ms. Brukes som denominator for CTR i admin-
  // rapporten. Vi sender én event per unik (query, resultCount)-par
  // innen samme sesjon for å unngå spam ved hver tastetrykk.
  const lastSearchKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) return;
    if (products.length === 0) return; // Vent til katalogen er lastet.
    const key = `${trimmed.toLowerCase()}|${results.length}`;
    if (lastSearchKeyRef.current === key) return;
    const t = window.setTimeout(() => {
      if (lastSearchKeyRef.current === key) return;
      lastSearchKeyRef.current = key;
      void track({
        eventName: "search_performed",
        url: typeof window !== "undefined" ? window.location.pathname : null,
        payload: {
          query: trimmed,
          resultCount: results.length,
        },
      });
    }, 600);
    return () => window.clearTimeout(t);
  }, [query, results.length, products.length, track]);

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
        {!query && <p data-testid="text-search-empty-query" style={{ fontSize: 12, color: "#666" }}>Skriv noe i søke-feltet for å se treff.</p>}
        {query && results.length === 0 && (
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
            {results.map((p) => (
              <li key={p.id}>
                <Link
                  href={`/produkt/${p.slug}`}
                  data-testid={`link-search-result-${p.slug}`}
                  onClick={() => {
                    void track({
                      eventName: "product_click",
                      url: typeof window !== "undefined" ? window.location.pathname : null,
                      payload: {
                        productId: p.id,
                        productSlug: p.slug,
                        query,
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
                  <div data-testid={`text-search-result-price-${p.slug}`} style={{ fontSize: "0.85em", color: "#475569", marginTop: 4 }}>
                    {(p.priceMinor / 100).toFixed(2)} {p.currency}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </DesignSlot>
    </section>
  );
}
