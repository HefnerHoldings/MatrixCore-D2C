// Task #623 — Royal Tan landings-side per kampanje-slug.
//
// Henter `landing/:slug` fra storefront-V1 via SDK og rendrer hver
// blokk via `LandingBlocks`. Blokk-typer som ikke gjenkjennes ignoreres
// stille (forward-compat: admin kan legge til nye typer uten at fronten
// krasjer). SEO-meta settes på document.title/meta-tagger ved montering.

import { useEffect, useState } from "react";
import { Link, useRoute } from "wouter";
import { sdk } from "@/lib/sdk";
import type { LandingPage } from "@matrixcore/storefront-sdk";
import { LandingBlocks } from "@/components/landing/LandingBlocks";

function applySeo(seo: LandingPage["seo"]): () => void {
  const prevTitle = document.title;
  if (seo.metaTitle) document.title = seo.metaTitle;

  function setMeta(name: string, content: string | null, attr: "name" | "property" = "name"): HTMLMetaElement | null {
    let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${name}"]`);
    if (!content) {
      // Fjern bare meta-tagger vi selv har lagt på (markert med data-rt-landing="1").
      if (el && el.dataset.rtLanding === "1") el.remove();
      return null;
    }
    if (!el) {
      el = document.createElement("meta");
      el.setAttribute(attr, name);
      el.dataset.rtLanding = "1";
      document.head.appendChild(el);
    }
    el.setAttribute("content", content);
    return el;
  }

  setMeta("description", seo.metaDescription);
  setMeta("og:title", seo.metaTitle, "property");
  setMeta("og:description", seo.metaDescription, "property");
  setMeta("og:image", seo.ogImage, "property");

  return () => {
    document.title = prevTitle;
    document.head.querySelectorAll<HTMLMetaElement>("meta[data-rt-landing='1']").forEach((el) => el.remove());
  };
}

export default function Landing() {
  const [match, params] = useRoute<{ slug: string }>("/landing/:slug");
  const slug = match ? params?.slug ?? null : null;
  const [page, setPage] = useState<LandingPage | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) return;
    setPage(null);
    setError(null);
    let cancelled = false;
    sdk.getLandingPage(slug)
      .then((lp) => { if (!cancelled) setPage(lp); })
      .catch((e: unknown) => {
        if (cancelled) return;
        const msg = e instanceof Error ? e.message : String(e);
        setError(msg);
      });
    return () => { cancelled = true; };
  }, [slug]);

  useEffect(() => {
    if (!page) return;
    return applySeo(page.seo);
  }, [page]);

  if (!slug) {
    return <div className="rt-error" data-testid="text-landing-missing-slug">Mangler landings-slug.</div>;
  }
  if (error) {
    return (
      <div className="rt-card" data-testid="page-landing-error">
        <h2>Fant ikke landings-siden</h2>
        <p className="rt-muted" data-testid="text-landing-error">{error}</p>
        <Link href="/" className="rt-button" data-testid="link-landing-home">Tilbake til forsiden</Link>
      </div>
    );
  }
  if (!page) {
    return <div className="rt-card" data-testid="status-landing-loading">Laster landings-side …</div>;
  }
  return (
    <div data-testid={`page-landing-${page.slug}`}>
      <LandingBlocks blocks={page.blocks} />
    </div>
  );
}
