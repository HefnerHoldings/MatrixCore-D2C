import { useEffect, useState } from "react";
import { useRoute } from "wouter";
import { sdk } from "@/lib/sdk";
import { DesignSlot } from "@/components/DesignSlot";
import type { Category as CategoryT } from "@matrixcore/storefront-sdk";

export default function Category() {
  const [, params] = useRoute<{ slug: string }>("/kategori/:slug");
  const slug = params?.slug;
  const [cat, setCat] = useState<CategoryT | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!slug) return;
    sdk.getCategory(slug).then(setCat).catch((e) => setError(String(e)));
  }, [slug]);
  if (error) return <div>Fant ikke kategorien.</div>;
  if (!cat) return <div>Laster …</div>;
  return (
    <section data-testid="page-category">
      <DesignSlot id="category-hero" label="Kategori-hero" hint="Tittel + bilde for kategorien.">
        <h1>{cat.name}</h1>
        {cat.description && <p>{cat.description}</p>}
      </DesignSlot>
      <DesignSlot id="category-filters" label="Filter / sortering" hint="Sortering og filter-chips." />
      <DesignSlot id="category-grid" label="Produkt-grid" hint="Kategoriens produkter i grid-visning." />
      <DesignSlot id="category-seo-text" label="Kategori SEO-tekst" hint="Lengre tekst nederst for SEO." />
    </section>
  );
}
