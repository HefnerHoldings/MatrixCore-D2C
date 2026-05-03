// Task #820 — Storefront-side: live-sending med video-spiller, produkt-
// overlay og ett-klikks-kjøp via Vipps/Apple Pay.
//
// Klienten henter konfigen fra `/api/storefront/v1/live/:slug`. Video-
// spilleren er bevisst tynn i MVP: HLS rendres med <video> + native
// `playsInline`, mens YouTube/Vimeo embeddes som iframe. Produktoverlayet
// vises basert på lokal video-tid mot `cueAtSec` / `durationSec`.

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useLocation } from "wouter";
import { sdk } from "@/lib/sdk";
import { isFeatureDisabled, type LiveShowPublic, type LiveShowOverlay } from "@matrixcore/storefront-sdk";
import { FeatureOffBanner } from "@/components/FeatureOffBanner";

function fmtNok(minor: number): string {
  return `${(minor / 100).toFixed(2)} kr`;
}

function ensureVisitorId(): string {
  if (typeof window === "undefined") return "ssr";
  const KEY = "storefront:live:visitor";
  try {
    const existing = window.localStorage.getItem(KEY);
    if (existing) return existing;
    const id = `v-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
    window.localStorage.setItem(KEY, id);
    return id;
  } catch { return `v-${Date.now().toString(36)}`; }
}

export default function Live() {
  const { slug } = useParams<{ slug: string }>();
  const [show, setShow] = useState<LiveShowPublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [featureOff, setFeatureOff] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [, setLocation] = useLocation();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const visitorId = useMemo(() => ensureVisitorId(), []);
  const reportedRef = useRef<Set<string>>(new Set());

  // Hent konfig.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    sdk.getLiveShow(slug)
      .then((data) => {
        if (cancelled) return;
        setShow(data);
        setLoading(false);
        // Telle visning én gang per side-last.
        sdk.sendLiveShowEvent(slug, { kind: "view", visitorId }).catch(() => { /* best-effort */ });
      })
      .catch((e) => {
        if (cancelled) return;
        if (isFeatureDisabled(e, "live_shopping")) setFeatureOff(true);
        else if (e && typeof e === "object" && "status" in e && (e as { status?: number }).status === 404) {
          setError("Sendingen finnes ikke");
        } else {
          setError(e instanceof Error ? e.message : String(e));
        }
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [slug, visitorId]);

  // For HLS: følg <video> sin currentTime og monter hls.js når nettleseren
  // ikke har native HLS-støtte (Safari/iOS gjør det; Chrome/Firefox ikke).
  useEffect(() => {
    if (!show) return;
    if (show.videoKind === "hls") {
      const v = videoRef.current;
      if (!v) return;
      const tick = () => setCurrentTime(v.currentTime);
      v.addEventListener("timeupdate", tick);

      const canNative = v.canPlayType("application/vnd.apple.mpegurl") !== "";
      let hlsInstance: { destroy: () => void } | null = null;
      if (!canNative) {
        // Lazy-import hls.js — pakken er valgfri. Faller tilbake til en
        // tydelig feilmelding hvis verken native eller hls.js er tilgjengelig.
        (async () => {
          try {
            const mod = (await import(/* @vite-ignore */ "hls.js")) as { default: new () => { loadSource: (u: string) => void; attachMedia: (m: HTMLMediaElement) => void; destroy: () => void } } | null;
            const Hls = mod?.default;
            if (Hls) {
              const inst = new Hls();
              inst.loadSource(show.videoUrl);
              inst.attachMedia(v);
              hlsInstance = inst;
            } else {
              setError("Nettleseren støtter ikke HLS — installer hls.js eller bruk Safari.");
            }
          } catch {
            setError("Nettleseren støtter ikke HLS — installer hls.js eller bruk Safari.");
          }
        })();
      }
      return () => {
        v.removeEventListener("timeupdate", tick);
        if (hlsInstance) hlsInstance.destroy();
      };
    }
    // Embed-modus: estimate based on wall-clock.
    const startMs = new Date(show.startAt).getTime();
    const id = window.setInterval(() => {
      setCurrentTime(Math.max(0, (Date.now() - startMs) / 1000));
    }, 500);
    return () => window.clearInterval(id);
  }, [show]);

  // Aktive overlays: enten pinned, eller cue-vinduet er aktivt.
  const activeOverlays: LiveShowOverlay[] = useMemo(() => {
    if (!show) return [];
    return show.products.filter((p) => {
      if (p.pinned) return true;
      return currentTime >= p.cueAtSec && currentTime < p.cueAtSec + p.durationSec;
    });
  }, [show, currentTime]);

  // Rapporter product_view én gang per overlay-id.
  useEffect(() => {
    if (!show) return;
    for (const o of activeOverlays) {
      const key = `view:${o.id}`;
      if (reportedRef.current.has(key)) continue;
      reportedRef.current.add(key);
      sdk.sendLiveShowEvent(slug, { kind: "product_view", productSlug: o.productSlug, visitorId }).catch(() => { /* best-effort */ });
    }
  }, [activeOverlays, show, slug, visitorId]);

  async function buyNow(overlay: LiveShowOverlay, provider: "vipps" | "applepay") {
    if (!show) return;
    if (!overlay.productId) {
      setError("Produktet er ikke koblet til katalogen — admin må re-knytte overlayet.");
      return;
    }
    setBusy(overlay.id);
    setError(null);
    try {
      sdk.sendLiveShowEvent(slug, { kind: "product_click", productSlug: overlay.productSlug, visitorId }).catch(() => {});
      sdk.sendLiveShowEvent(slug, { kind: "buy_started", productSlug: overlay.productSlug, visitorId, metadata: { provider } }).catch(() => {});

      // Server prises og validerer linjen — vi sender kun productId + qty.
      // `buy_completed` skrives server-side når PSP bekrefter ordren; vi
      // emitter aldri den hendelsen fra klient.
      const draft = await sdk.createCheckoutDraft({
        lines: [{ productId: overlay.productId, qty: 1 }],
        customer: {},
        discountCode: show.discountCode ?? null,
      });
      // Persister live-konteksten slik at /kasse-flyten (uavhengig av om
      // den går gjennom express-betaling eller standard form) kan
      // forwarde `liveShowSlug` til /checkout/submit. Server-handleren
      // skriver da `buy_completed` med verifisert orderId/totalMinor.
      try {
        if (typeof window !== "undefined") {
          window.sessionStorage.setItem("storefront:live:slug", slug);
          window.sessionStorage.setItem("storefront:live:provider", provider);
        }
      } catch { /* noop — sessionStorage kan være blokkert */ }
      setLocation(`/kasse?draft=${encodeURIComponent(draft.draftId)}&live=${encodeURIComponent(slug)}&provider=${encodeURIComponent(provider)}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setBusy(null); }
  }

  if (loading) return <section data-testid="page-live-loading"><p>Laster sending …</p></section>;
  if (featureOff) return <FeatureOffBanner feature="live_shopping" message="Live-shopping er ikke aktivert for denne butikken." />;
  if (error || !show) {
    return (
      <section data-testid="page-live-error">
        <h1>Live-shopping</h1>
        <p style={{ color: "crimson" }} data-testid="text-live-error">{error ?? "Sendingen finnes ikke"}</p>
      </section>
    );
  }

  const applePaySupported =
    typeof window !== "undefined" &&
    typeof (window as { ApplePaySession?: { canMakePayments?: () => boolean } }).ApplePaySession?.canMakePayments === "function";

  return (
    <section data-testid="page-live">
      <header style={{ marginBottom: 16 }}>
        <h1 data-testid="text-live-title">{show.title}</h1>
        {show.description && <p data-testid="text-live-desc">{show.description}</p>}
        <div style={{ fontSize: 12, color: "#666" }} data-testid="text-live-meta">
          {new Date(show.startAt).toLocaleString("no-NO")} – {new Date(show.endAt).toLocaleString("no-NO")} ·
          status: <strong data-testid="text-live-status">{show.status}</strong>
          {show.discountCode && <> · rabattkode: <code data-testid="text-live-discount">{show.discountCode}</code></>}
        </div>
      </header>

      <div style={{ position: "relative", background: "#000", aspectRatio: "16/9", overflow: "hidden" }} data-testid="frame-live-video">
        {show.videoKind === "hls" && (
          <video
            ref={videoRef}
            src={show.videoUrl}
            poster={show.posterUrl ?? undefined}
            controls
            playsInline
            autoPlay
            style={{ width: "100%", height: "100%" }}
            data-testid="video-live"
          />
        )}
        {show.videoKind === "youtube" && (
          <iframe
            src={show.videoUrl}
            title={show.title}
            allow="autoplay; encrypted-media; picture-in-picture"
            allowFullScreen
            style={{ width: "100%", height: "100%", border: 0 }}
            data-testid="iframe-live-youtube"
          />
        )}
        {show.videoKind === "vimeo" && (
          <iframe
            src={show.videoUrl}
            title={show.title}
            allow="autoplay; encrypted-media; picture-in-picture"
            allowFullScreen
            style={{ width: "100%", height: "100%", border: 0 }}
            data-testid="iframe-live-vimeo"
          />
        )}

        {/* Aktive produktoverlay vises overlappende nederst. */}
        {activeOverlays.length > 0 && (
          <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: 12, background: "linear-gradient(transparent, rgba(0,0,0,0.7))" }}
               data-testid="overlay-products">
            <div style={{ display: "flex", gap: 8, overflowX: "auto" }}>
              {activeOverlays.map((o) => (
                <div key={o.id} style={{ background: "white", borderRadius: 8, padding: 8, minWidth: 240, display: "flex", gap: 8 }}
                     data-testid={`overlay-product-${o.id}`}>
                  {o.imageUrl && <img src={o.imageUrl} alt={o.productName} style={{ width: 56, height: 56, objectFit: "cover", borderRadius: 4 }} />}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} data-testid={`text-overlay-name-${o.id}`}>{o.productName}</div>
                    <div style={{ fontSize: 12, color: "#444" }} data-testid={`text-overlay-price-${o.id}`}>{fmtNok(o.priceMinor)}</div>
                    <div style={{ display: "flex", gap: 4, marginTop: 4 }}>
                      <button
                        type="button"
                        onClick={() => buyNow(o, "vipps")}
                        disabled={busy !== null}
                        style={{ background: "#FF5B24", color: "white", border: 0, padding: "6px 10px", borderRadius: 4, fontSize: 12, fontWeight: 600 }}
                        data-testid={`button-buy-vipps-${o.id}`}
                      >{busy === o.id ? "…" : "Vipps"}</button>
                      {applePaySupported && (
                        <button
                          type="button"
                          onClick={() => buyNow(o, "applepay")}
                          disabled={busy !== null}
                          style={{ background: "black", color: "white", border: 0, padding: "6px 10px", borderRadius: 4, fontSize: 12, fontWeight: 600 }}
                          data-testid={`button-buy-applepay-${o.id}`}
                        >Apple Pay</button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Liste over alle produkter (også de som ikke er aktive akkurat nå). */}
      <div style={{ marginTop: 16 }} data-testid="list-all-products">
        <h2 style={{ fontSize: 16 }}>Alle produkter i denne sendingen</h2>
        {show.products.length === 0 && <p data-testid="text-no-products"><em>Ingen produkter er knyttet til sendingen ennå.</em></p>}
        <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {show.products.map((p) => (
            <li key={p.id} style={{ display: "flex", justifyContent: "space-between", padding: "0.4rem 0", borderBottom: "1px solid #eee" }} data-testid={`row-product-${p.id}`}>
              <span>{p.productName} <em style={{ color: "#888", fontSize: 12 }}>(cue {p.cueAtSec}s)</em></span>
              <span>{fmtNok(p.priceMinor)}</span>
            </li>
          ))}
        </ul>
      </div>

      {error && <p style={{ color: "crimson", marginTop: 12 }} data-testid="text-buy-error">{error}</p>}
    </section>
  );
}
