import { useEffect, useState } from "react";
import { Link, useRoute } from "wouter";
import { sdk } from "@/lib/sdk";
import { DesignSlot } from "@/components/DesignSlot";
import { DesignSlotsProvider } from "@/components/DesignSlotsProvider";
import { ProductStars } from "@/components/ProductStars";
import { useTracking } from "@/hooks/useTracking";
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
        <DesignSlot id="category-filters" label="Filter / sortering" hint="Sortering og filter-chips." />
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
                    <div data-testid={`text-category-product-price-${p.slug}`} style={{ fontSize: "0.85em", color: "#475569", marginTop: 4 }}>
                      {(p.priceMinor / 100).toFixed(2)} {p.currency}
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
