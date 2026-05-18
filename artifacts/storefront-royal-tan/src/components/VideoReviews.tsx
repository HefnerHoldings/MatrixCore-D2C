// Task #2204 — Video-anmeldelse-karusell for storefronten.
//
// Henter godkjente video-anmeldelser via `sdk.listVideoReviews()` og
// rendrer en horisontal stripe med thumbnails. Klikk på en thumbnail
// åpner en modal med <video controls playsInline> for mobil-vennlig
// avspilling. Ved feature_disabled (`reviews` av i admin) skjules
// hele seksjonen stille — vi viser ikke en off-banner her siden
// tekst-anmeldelsene allerede har sin egen.

import { useEffect, useRef, useState } from "react";
import { sdk } from "@/lib/sdk";
import { isFeatureDisabled, type VideoReviewListResponse } from "@matrixcore/storefront-sdk";

function formatDuration(sec: number | null): string | null {
  if (sec == null || !Number.isFinite(sec) || sec <= 0) return null;
  const total = Math.round(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export default function VideoReviews({ limit = 12 }: { limit?: number }) {
  const [data, setData] = useState<VideoReviewListResponse | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  // Task #2225 — Sørg for at `view_video_review` kun fyres én gang per
  // side-mount, uavhengig av React strict-mode double-effect og senere
  // re-render. Vi triggrer først når karusellen faktisk vises (≥1 review).
  const viewTrackedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    sdk.listVideoReviews(limit)
      .then((r) => { if (!cancelled) setData(r); })
      .catch((e) => {
        if (cancelled) return;
        if (isFeatureDisabled(e, "reviews")) {
          setData({ reviews: [], total: 0 });
        } else {
          // Stille fallback — produktsiden skal ikke krasje fordi
          // video-anmeldelser feiler.
          // eslint-disable-next-line no-console
          console.warn("listVideoReviews failed", e);
        }
      });
    return () => { cancelled = true; };
  }, [limit]);

  // Lukk modal med Escape-tasten.
  useEffect(() => {
    if (!openId) return;
    function onKey(ev: KeyboardEvent) {
      if (ev.key === "Escape") setOpenId(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openId]);

  // Task #2225 — Fyr `view_video_review` én gang når karusellen faktisk
  // vises. Vi gjør dette i en effect (ikke under render) for å unngå
  // side-effekter i render-fasen. Feature-gate (`tracking_pixels`)
  // håndteres av `sdk.trackEvent`-ruten, så vi sender uten lokal sjekk.
  useEffect(() => {
    if (viewTrackedRef.current) return;
    if (!data || data.reviews.length === 0) return;
    viewTrackedRef.current = true;
    sdk.trackEvent({
      eventName: "view_video_review",
      url: typeof window !== "undefined" ? window.location.href : null,
      payload: { count: data.reviews.length },
    }).catch((e) => {
      // eslint-disable-next-line no-console
      console.warn("trackEvent view_video_review failed", e);
    });
  }, [data]);

  if (!data || data.reviews.length === 0) return null;

  const active = openId ? data.reviews.find((r) => r.id === openId) ?? null : null;

  function openReview(reviewId: string) {
    setOpenId(reviewId);
    // Task #2225 — Spor avspilling (modal-åpning) per review-id. Respekterer
    // `tracking_pixels` via server-routen.
    sdk.trackEvent({
      eventName: "play_video_review",
      url: typeof window !== "undefined" ? window.location.href : null,
      payload: { reviewId },
    }).catch((e) => {
      // eslint-disable-next-line no-console
      console.warn("trackEvent play_video_review failed", e);
    });
  }

  return (
    <section data-testid="region-video-reviews" style={{ marginTop: 24 }}>
      <h2 style={{ marginBottom: 12 }}>Kunder forteller</h2>
      <div
        data-testid="list-video-reviews"
        style={{
          display: "flex",
          gap: 12,
          overflowX: "auto",
          paddingBottom: 8,
          scrollSnapType: "x mandatory",
        }}
      >
        {data.reviews.map((r) => {
          const dur = formatDuration(r.durationSec);
          return (
            <button
              key={r.id}
              type="button"
              onClick={() => openReview(r.id)}
              data-testid={`button-video-review-${r.id}`}
              aria-label={`Spill av video-anmeldelse fra ${r.customerName}`}
              style={{
                flex: "0 0 auto",
                width: 160,
                border: "1px solid #d8c8a8",
                borderRadius: 8,
                background: "#fdf8ef",
                padding: 0,
                cursor: "pointer",
                overflow: "hidden",
                scrollSnapAlign: "start",
                position: "relative",
              }}
            >
              <div
                style={{
                  position: "relative",
                  width: "100%",
                  paddingTop: "150%",
                  background: "#1a1208",
                }}
              >
                {r.thumbnailUrl ? (
                  <img
                    src={r.thumbnailUrl}
                    alt=""
                    loading="lazy"
                    data-testid={`img-video-review-thumb-${r.id}`}
                    style={{
                      position: "absolute",
                      inset: 0,
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                    }}
                  />
                ) : (
                  <div
                    style={{
                      position: "absolute",
                      inset: 0,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color: "#f5e9d6",
                      fontSize: 32,
                    }}
                    aria-hidden="true"
                  >
                    ♦
                  </div>
                )}
                <div
                  aria-hidden="true"
                  style={{
                    position: "absolute",
                    top: "50%",
                    left: "50%",
                    transform: "translate(-50%, -50%)",
                    width: 44,
                    height: 44,
                    borderRadius: "50%",
                    background: "rgba(63, 42, 22, 0.85)",
                    color: "#f5e9d6",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 18,
                  }}
                >
                  ▶
                </div>
                {dur && (
                  <span
                    data-testid={`text-video-review-duration-${r.id}`}
                    style={{
                      position: "absolute",
                      bottom: 6,
                      right: 6,
                      background: "rgba(0,0,0,0.7)",
                      color: "#fff",
                      fontSize: 11,
                      padding: "2px 6px",
                      borderRadius: 4,
                    }}
                  >
                    {dur}
                  </span>
                )}
              </div>
              <div
                style={{
                  padding: "8px 10px",
                  fontSize: 13,
                  color: "#3f2a16",
                  textAlign: "left",
                }}
                data-testid={`text-video-review-name-${r.id}`}
              >
                {r.customerName}
              </div>
            </button>
          );
        })}
      </div>

      {active && (
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label={`Video-anmeldelse fra ${active.customerName}`}
          data-testid="dialog-video-review"
          onClick={(e) => { if (e.target === e.currentTarget) setOpenId(null); }}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.8)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
            padding: 16,
          }}
        >
          <div
            style={{
              position: "relative",
              maxWidth: 480,
              width: "100%",
              background: "#1a1208",
              borderRadius: 8,
              overflow: "hidden",
            }}
          >
            <button
              type="button"
              onClick={() => setOpenId(null)}
              data-testid="button-video-review-close"
              aria-label="Lukk video"
              style={{
                position: "absolute",
                top: 8,
                right: 8,
                zIndex: 2,
                width: 36,
                height: 36,
                borderRadius: "50%",
                border: "none",
                background: "rgba(0,0,0,0.6)",
                color: "#fff",
                fontSize: 18,
                cursor: "pointer",
              }}
            >
              ×
            </button>
            <video
              key={active.id}
              src={active.videoUrl}
              poster={active.thumbnailUrl ?? undefined}
              controls
              autoPlay
              playsInline
              data-testid="video-video-review-player"
              style={{ width: "100%", height: "auto", display: "block", maxHeight: "80vh" }}
            />
            <div style={{ padding: "10px 12px", color: "#f5e9d6", fontSize: 13 }}>
              {active.customerName}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
