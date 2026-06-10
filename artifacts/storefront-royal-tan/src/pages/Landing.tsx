// Task #623 — Ditt Produkt landings-side per kampanje-slug.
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

// Task #1270 — Når URL inneholder `?preview=draft`, skal siden ikke
// hente fra SDK. I stedet poster den `rt-landing-preview-ready` til
// `window.parent` og venter på `rt-landing-preview-payload` med
// ulagrede blokker fra admin-editoren. Dette lar admin se ekte
// storefront-rendering av utkastet uten å publisere.
function isPreviewMode(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return new URLSearchParams(window.location.search).get("preview") === "draft";
  } catch {
    return false;
  }
}

interface PreviewPayloadMessage {
  type: "rt-landing-preview-payload";
  page: LandingPage;
}

function isPreviewPayload(m: unknown): m is PreviewPayloadMessage {
  if (!m || typeof m !== "object") return false;
  const obj = m as Record<string, unknown>;
  if (obj.type !== "rt-landing-preview-payload") return false;
  const page = obj.page as Record<string, unknown> | undefined;
  return !!page && Array.isArray((page as { blocks?: unknown }).blocks);
}

export default function Landing() {
  const [match, params] = useRoute<{ slug: string }>("/landing/:slug");
  const slug = match ? params?.slug ?? null : null;
  const [page, setPage] = useState<LandingPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview] = useState<boolean>(() => isPreviewMode());

  // Task #1251 — `?preview=<token>` (alt enn det magiske ordet `draft`)
  // lar admin dele en signert utkast-lenke som rendrer ulagrede blokker
  // i samme renderer som live-siden. `?preview=draft` er reservert for
  // iframe-postMessage-flyten i Task #1270 over.
  const previewToken = (() => {
    if (typeof window === "undefined") return null;
    const t = new URLSearchParams(window.location.search).get("preview");
    if (!t || t.trim().length === 0) return null;
    if (t === "draft") return null;
    return t;
  })();

  useEffect(() => {
    if (!slug) return;
    if (preview) return;
    setPage(null);
    setError(null);
    let cancelled = false;
    sdk.getLandingPage(slug, previewToken ? { previewToken } : undefined)
      .then((lp) => { if (!cancelled) setPage(lp); })
      .catch((e: unknown) => {
        if (cancelled) return;
        const msg = e instanceof Error ? e.message : String(e);
        setError(msg);
      });
    return () => { cancelled = true; };
  }, [slug, preview, previewToken]);

  // Task #1270 — Lytt etter draft-payload fra admin-editor og signaliser
  // klar til foreldre-vinduet. Vi godtar kun meldinger fra `window.parent`
  // (samme iframe som lastet siden) og foretrekker `document.referrer`
  // som mål-origin når den finnes — slik at payloaden ikke kan plantes
  // av andre vinduer eller dokumenter.
  useEffect(() => {
    if (!preview) return;
    let parentOrigin = "*";
    try {
      const ref = document.referrer ? new URL(document.referrer).origin : "";
      if (ref && ref !== "null") parentOrigin = ref;
    } catch {
      /* behold "*" */
    }
    function onMessage(ev: MessageEvent) {
      if (ev.source !== window.parent) return;
      if (parentOrigin !== "*" && ev.origin !== parentOrigin) return;
      if (!isPreviewPayload(ev.data)) return;
      setPage(ev.data.page);
      setError(null);
    }
    window.addEventListener("message", onMessage);
    try {
      window.parent?.postMessage({ type: "rt-landing-preview-ready" }, parentOrigin);
    } catch {
      /* ignore — kan skje hvis siden er åpnet utenfor iframe */
    }
    return () => window.removeEventListener("message", onMessage);
  }, [preview]);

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
    return (
      <div className="rt-card" data-testid="status-landing-loading">
        {preview ? "Venter på utkast fra editor …" : "Laster landings-side …"}
      </div>
    );
  }
  return (
    <div data-testid={`page-landing-${page.slug}`}>
      <LandingBlocks blocks={page.blocks} />
    </div>
  );
}
