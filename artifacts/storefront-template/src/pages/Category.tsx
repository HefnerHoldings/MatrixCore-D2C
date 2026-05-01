import { useEffect, useState } from "react";
import { useRoute } from "wouter";
import { sdk } from "@/lib/sdk";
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
    <section>
      <h1>{cat.name}</h1>
      {cat.description && <p>{cat.description}</p>}
    </section>
  );
}
