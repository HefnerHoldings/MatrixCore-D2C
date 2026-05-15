import { useEffect, useState } from "react";
import { Link, useRoute } from "wouter";
import { sdk } from "@/lib/sdk";
import { CurrencyPill } from "@/components/CurrencyPill";
import { DesignSlot } from "@/components/DesignSlot";
import { DesignSlotsProvider } from "@/components/DesignSlotsProvider";
import { ProductStars } from "@/components/ProductStars";
import { useTracking } from "@/hooks/useTracking";
import { useI18n } from "@/lib/i18n";
import type { Category as CategoryT, Product } from "@matrixcore/storefront-sdk";

export default function Category() {
  const [, params] = useRoute<{ slug: string }>("/kategori/:slug");
  const slug = params?.slug;
  const [cat, setCat] = useState<CategoryT | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [error, setError] = useState<string | null>(null);
  // Stabil track-ref fra useTracking — onClick triggrer ikke duplikat-
  // events ved re-render fordi referansen er memoisert.
  const { track } = useTracking();
  const { formatPrice, currency, baseCurrency } = useI18n();
  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    sdk.getCategory(slug)
      .then((c) => !cancelled && setCat(c))
      .catch((e) => !cancelled && setError(String(e)));
    sdk.listProducts()
      .then((p) => !cancelled && setProducts(p.products))
      .catch(() => { /* tomt grid hvis listen er utilgjengelig */ });
    return () => { cancelled = true; };
  }, [slug]);
  if (error) return <div>Fant ikke kategorien.</div>;
  if (!cat) return <div>Laster …</div>;
  return (
    <DesignSlotsProvider surface="page:category">
      <section data-testid="page-category">
        <DesignSlot id="category-hero" label="Kategori-hero" hint="Tittel + bilde for kategorien.">
          <h1>{cat.name}</h1>
          {cat.description && <p>{cat.description}</p>}
        </DesignSlot>
        <DesignSlot id="category-filters" label="Filter / sortering" hint="Sortering og filter-chips.">
          {/* Task #919 — la kunden se og bytte visningsvaluta også her,
              ikke bare i headeren/kassen. Pillen er render-gated på antall
              støttede valutaer, så fronter med kun én valuta beholder
              ren filter-rad. */}
          <div
            data-testid="category-currency-row"
            style={{ display: "flex", justifyContent: "flex-end", margin: "0.25rem 0 0.5rem" }}
          >
            <CurrencyPill testIdSuffix="category" label="Vis priser i" />
          </div>
        </DesignSlot>
        <DesignSlot id="category-grid" label="Produkt-grid" hint="Kategoriens produkter i grid-visning.">
          {products.length > 0 && (
            <ul
              data-testid="list-category-products"
              style={{
                listStyle: "none",
                padding: 0,
                margin: "0.5rem 0 0",
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))",
                gap: 12,
              }}
            >
              {products.map((p) => (
                <li key={p.id}>
                  <Link
                    href={`/produkt/${p.slug}`}
                    data-testid={`link-category-product-${p.slug}`}
                    onClick={() => {
                      // product_click — én per klikk; selve navigasjonen
                      // (page_view) håndteres av TrackingRoot.
                      void track({
                        eventName: "product_click",
                        url: typeof window !== "undefined" ? window.location.pathname : null,
                        payload: {
                          productId: p.id,
                          productSlug: p.slug,
                          categorySlug: cat.slug,
                          source: "category_grid",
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
                    <strong data-testid={`text-category-product-name-${p.slug}`}>{p.name}</strong>
                    {/* Task #919 — pris vises nå i kundens valgte
                        visningsvaluta via useI18n().formatPrice. Når
                        valutaen er en annen enn fronten sin base-valuta
                        markerer vi kortet med en liten "i {currency}"-
                        chip slik at kunden får visuell bekreftelse på
                        at hele grid-en er omregnet. */}
                    <div data-testid={`text-category-product-price-${p.slug}`} style={{ fontSize: "0.85em", color: "#475569", marginTop: 4, display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                      <span>{formatPrice(p.priceMinor, p.currency)}</span>
                      {p.comparePriceMinor != null && p.comparePriceMinor > p.priceMinor && (
                        <span
                          data-testid={`text-category-product-compare-price-${p.slug}`}
                          style={{ color: "#64748b", textDecoration: "line-through", fontSize: "0.9em" }}
                        >
                          {formatPrice(p.comparePriceMinor, p.currency)}
                        </span>
                      )}
                      {/* Task #1952 — "Din avtalepris"-badge når kunden har
                          fått prisen via en tildelt prisliste (Task #1949). */}
                      {p.priceSource?.kind === "price_list" && (
                        <span
                          data-testid={`badge-category-product-price-list-${p.slug}`}
                          title={`Pris: ${p.priceSource.priceListName ?? ""}`}
                          style={{ fontSize: "0.72em", fontWeight: 600, padding: "1px 6px", borderRadius: 999, background: "#0f172a", color: "#f8fafc" }}
                        >
                          Din avtalepris
                        </span>
                      )}
                      {currency !== baseCurrency && (
                        <span
                          data-testid={`badge-category-product-currency-${p.slug}`}
                          style={{ fontSize: "0.75em", padding: "1px 6px", borderRadius: 999, background: "#f1f5f9", color: "#0f172a" }}
                        >
                          {`i ${currency}`}
                        </span>
                      )}
                    </div>
                    {/* Task #1051 — Gjenbruker `ProductStars` fra detalj-
                        siden. `product.rating` er null når fronten ikke
                        har anmeldelser ennå (eller reviews-feature er av
                        i SDK-en) og da rendrer vi ikke blokken i det
                        hele tatt. */}
                    {p.rating && (
                      <ProductStars
                        average={p.rating.average}
                        count={p.rating.count}
                        size="sm"
                      />
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </DesignSlot>
        <DesignSlot id="category-seo-text" label="Kategori SEO-tekst" hint="Lengre tekst nederst for SEO." />
      </section>
    </DesignSlotsProvider>
  );
}
