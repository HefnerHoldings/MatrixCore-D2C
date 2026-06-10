import { useEffect, useRef, useState } from "react";
import { useRoute, Link } from "wouter";
import { sdk } from "@/lib/sdk";

interface OrderProduct {
  productSlug: string;
  productName: string;
}

const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const ALLOWED_VIDEO_TYPES = ["video/mp4", "video/quicktime"];

interface VerifyTokenResponse {
  valid: boolean;
  alreadySubmitted: boolean;
  customerName?: string | null;
  customerEmail?: string | null;
  orderId?: string | null;
  reviewId?: string | null;
  products?: OrderProduct[];
}

export default function Anmeldelse() {
  const [, params] = useRoute<{ token: string }>("/anmeldelse/:token");
  const token = params?.token;
  const [rating, setRating] = useState(5);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [products, setProducts] = useState<OrderProduct[]>([]);
  const [productSlug, setProductSlug] = useState<string>("");
  const [tokenLoading, setTokenLoading] = useState(true);

  // Video-anmeldelse-state (Task #2191).
  const [mode, setMode] = useState<"text" | "video">("text");
  const [phone, setPhone] = useState("");
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [videoConsent, setVideoConsent] = useState(false);
  const [videoAge, setVideoAge] = useState(false);
  const [videoProgress, setVideoProgress] = useState<number | null>(null);
  const [videoStage, setVideoStage] = useState<string>("");
  const previewUrlRef = useRef<string | null>(null);

  useEffect(() => () => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
  }, []);

  // Task #1058 — Hent ordrelinjene koblet til token-en så vi vet om
  // anmelderen må velge hvilket produkt anmeldelsen gjelder. Server-
  // siden krever uansett `productSlug` ved POST når ordren har > 1
  // distinkt slug; vi gjør det også synlig i UI så bruker ikke får
  // 400 etter å ha trykket "Send".
  useEffect(() => {
    let cancelled = false;
    if (!token) { setTokenLoading(false); return; }
    (async () => {
      try {
        const res = await fetch(`/api/reviews/verify-token/${encodeURIComponent(token)}`);
        if (!res.ok) return;
        const data = (await res.json()) as VerifyTokenResponse;
        if (cancelled) return;
        if (data.customerName && !name) setName(data.customerName);
        if (data.customerEmail && !email) setEmail(data.customerEmail);
        const list = Array.isArray(data.products) ? data.products : [];
        setProducts(list);
        // For én-produkts-ordrer lar vi server auto-utlede sluggen så
        // SDK-payloaden er minimal — vi sender kun productSlug når
        // brukeren faktisk har valgt mellom flere alternativer.
      } catch {
        // Stille fallback — formet vil fortsatt fungere for single-
        // produkt-ordrer (auto-utleding på server).
      } finally {
        if (!cancelled) setTokenLoading(false);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const needsProductChoice = products.length > 1;
  const productChoiceMissing = needsProductChoice && !productSlug;

  function onPickVideo(file: File | null) {
    setError(null);
    if (!file) {
      setVideoFile(null);
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
      setVideoPreviewUrl(null);
      return;
    }
    if (!ALLOWED_VIDEO_TYPES.includes(file.type)) {
      setError("Kun MP4 og MOV er tillatt.");
      return;
    }
    if (file.size > MAX_VIDEO_BYTES) {
      setError("Videoen er for stor (maks 50 MB).");
      return;
    }
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    const url = URL.createObjectURL(file);
    previewUrlRef.current = url;
    setVideoPreviewUrl(url);
    setVideoFile(file);
  }

  // Last opp en blob til en signert PUT-URL og rapporter framdrift.
  // XMLHttpRequest brukes for `progress`-event — `fetch` har ikke
  // upload-progress i dagens nettlesere.
  function uploadWithProgress(uploadUrl: string, blob: Blob, contentType: string, onPct: (p: number) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", uploadUrl, true);
      xhr.setRequestHeader("Content-Type", contentType);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onPct(Math.round((e.loaded / e.total) * 100));
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) resolve();
        else reject(new Error(`Opplasting feilet (HTTP ${xhr.status})`));
      };
      xhr.onerror = () => reject(new Error("Nettverksfeil under opplasting"));
      xhr.send(blob);
    });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (productChoiceMissing) {
      setError("Velg hvilket produkt anmeldelsen gjelder.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (mode === "video") {
        if (!videoFile) { setError("Velg en video først."); setBusy(false); return; }
        if (!videoConsent || !videoAge) {
          setError("Du må godta vilkårene og bekrefte at du er over 18 år.");
          setBusy(false);
          return;
        }
        if (!phone) { setError("Telefon er påkrevd for video-anmeldelser."); setBusy(false); return; }
        const [first, ...rest] = name.trim().split(/\s+/);
        const lastName = rest.join(" ") || first || "—";
        // 1) Video-upload — server genererer thumbnail + duration via ffmpeg.
        setVideoStage("Forbereder opplasting …");
        setVideoProgress(0);
        const videoUploadResp = await sdk.requestVideoReviewUploadUrl({
          name: videoFile.name,
          size: videoFile.size,
          contentType: videoFile.type,
        });
        setVideoStage("Laster opp video …");
        await uploadWithProgress(videoUploadResp.uploadUrl, videoFile, videoFile.type, setVideoProgress);
        // 2) Submit — sender kun objectPath, server resolverer URL og
        //    lager thumbnail server-side (uavhengig av hva nettleseren får til).
        setVideoStage("Sender inn …");
        await sdk.submitVideoReview({
          firstName: first || name || "—",
          lastName,
          email,
          phone,
          videoPath: videoUploadResp.objectPath,
          termsAccepted: true,
          ageConfirmed: true,
          orderToken: token ?? null,
        });
        setDone(true);
      } else {
        await sdk.submitReview({
          customerName: name,
          customerEmail: email,
          rating,
          title: title || null,
          body,
          orderToken: token ?? null,
          productSlug: productSlug || undefined,
        });
        setDone(true);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setVideoStage("");
      setVideoProgress(null);
    }
  }

  if (done) {
    return (
      <section data-testid="page-anmeldelse-done">
        <h1>Tusen takk!</h1>
        <p>Anmeldelsen din er sendt og blir publisert etter en kort gjennomgang.</p>
        <Link href="/" className="rt-button rt-button-secondary">Tilbake til forsiden</Link>
      </section>
    );
  }

  return (
    <section data-testid="page-anmeldelse">
      <h1>Skriv en anmeldelse</h1>
      <p className="rt-muted">Hjelp andre med ærlige tilbakemeldinger om Ditt Produkt.</p>

      <div className="rt-card" style={{ marginBottom: 16, display: "flex", gap: 8 }} data-testid="group-mode-toggle">
        <button
          type="button"
          className="rt-button"
          onClick={() => setMode("text")}
          style={{
            background: mode === "text" ? "var(--rt-bronze)" : "transparent",
            color: mode === "text" ? "white" : "var(--rt-bronze-dark)",
            border: "1px solid var(--rt-bronze-dark)",
            flex: 1,
          }}
          data-testid="button-mode-text"
        >
          Skriv anmeldelse
        </button>
        <button
          type="button"
          className="rt-button"
          onClick={() => setMode("video")}
          style={{
            background: mode === "video" ? "var(--rt-bronze)" : "transparent",
            color: mode === "video" ? "white" : "var(--rt-bronze-dark)",
            border: "1px solid var(--rt-bronze-dark)",
            flex: 1,
          }}
          data-testid="button-mode-video"
        >
          Send video
        </button>
      </div>

      <form onSubmit={submit} className="rt-card">
        {needsProductChoice && (
          <div className="rt-form-row" data-testid="group-product-choice">
            <label>Hvilket produkt gjelder anmeldelsen?</label>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {products.map((p) => (
                <label key={p.productSlug} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <input
                    type="radio"
                    name="productSlug"
                    value={p.productSlug}
                    checked={productSlug === p.productSlug}
                    onChange={() => setProductSlug(p.productSlug)}
                    data-testid={`radio-product-${p.productSlug}`}
                    required
                  />
                  <span data-testid={`text-product-name-${p.productSlug}`}>{p.productName}</span>
                </label>
              ))}
            </div>
          </div>
        )}

        {mode === "text" && (
          <div className="rt-form-row">
            <label>Vurdering</label>
            <div style={{ display: "flex", gap: 8 }}>
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  type="button"
                  key={n}
                  onClick={() => setRating(n)}
                  className="rt-button"
                  style={{
                    background: n <= rating ? "var(--rt-bronze)" : "transparent",
                    color: n <= rating ? "white" : "var(--rt-bronze-dark)",
                    border: "1px solid var(--rt-bronze-dark)",
                    width: 44,
                    padding: "8px 0",
                  }}
                  data-testid={`button-rating-${n}`}
                  aria-label={`${n} av 5 stjerner`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="rt-form-row">
          <label htmlFor="name">Navn</label>
          <input id="name" required className="rt-input" value={name} onChange={(e) => setName(e.target.value)}
            data-testid="input-name" />
        </div>
        <div className="rt-form-row">
          <label htmlFor="email">E-post</label>
          <input id="email" type="email" required className="rt-input" value={email} onChange={(e) => setEmail(e.target.value)}
            data-testid="input-email" />
        </div>

        {mode === "text" ? (
          <>
            <div className="rt-form-row">
              <label htmlFor="title">Overskrift (valgfritt)</label>
              <input id="title" className="rt-input" value={title} onChange={(e) => setTitle(e.target.value)}
                data-testid="input-title" />
            </div>
            <div className="rt-form-row">
              <label htmlFor="body">Anmeldelse</label>
              <textarea id="body" required className="rt-textarea" rows={5} value={body} onChange={(e) => setBody(e.target.value)}
                data-testid="textarea-body" />
            </div>
          </>
        ) : (
          <>
            <div className="rt-form-row">
              <label htmlFor="phone">Telefon</label>
              <input id="phone" type="tel" required className="rt-input" value={phone}
                onChange={(e) => setPhone(e.target.value)} data-testid="input-phone" />
            </div>
            <div className="rt-form-row">
              <label htmlFor="video-file">Video (MP4 eller MOV, maks 50 MB)</label>
              <input
                id="video-file"
                type="file"
                accept="video/mp4,video/quicktime"
                onChange={(e) => onPickVideo(e.target.files?.[0] ?? null)}
                data-testid="input-video-file"
              />
              {videoPreviewUrl && (
                <video
                  src={videoPreviewUrl}
                  controls
                  playsInline
                  style={{ maxWidth: "100%", marginTop: 8, borderRadius: 8 }}
                  data-testid="video-preview"
                />
              )}
            </div>
            <div className="rt-form-row" style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
              <input id="video-consent" type="checkbox" checked={videoConsent}
                onChange={(e) => setVideoConsent(e.target.checked)} data-testid="checkbox-video-consent" />
              <label htmlFor="video-consent" style={{ fontSize: 14 }}>
                Jeg gir Ditt Produkt tillatelse til å bruke videoen i markedsføring og på nettsiden.
              </label>
            </div>
            <div className="rt-form-row" style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
              <input id="video-age" type="checkbox" checked={videoAge}
                onChange={(e) => setVideoAge(e.target.checked)} data-testid="checkbox-video-age" />
              <label htmlFor="video-age" style={{ fontSize: 14 }}>
                Jeg bekrefter at jeg er over 18 år.
              </label>
            </div>
            {videoProgress !== null && (
              <div className="rt-form-row" data-testid="text-video-progress">
                <div style={{ fontSize: 13, marginBottom: 4 }}>{videoStage}</div>
                <div style={{ background: "var(--rt-cream)", height: 8, borderRadius: 4, overflow: "hidden" }}>
                  <div
                    style={{
                      width: `${videoProgress}%`,
                      height: "100%",
                      background: "var(--rt-bronze)",
                      transition: "width 120ms linear",
                    }}
                  />
                </div>
              </div>
            )}
          </>
        )}

        {error && <div className="rt-error" data-testid="text-anmeldelse-error">{error}</div>}

        <button type="submit"
          disabled={
            busy || tokenLoading || !name || !email || productChoiceMissing ||
            (mode === "text" ? body.length < 2 : !videoFile || !videoConsent || !videoAge || !phone)
          }
          className="rt-button"
          data-testid="button-submit-review">
          {busy ? (mode === "video" ? (videoStage || "Laster opp …") : "Sender …") : (mode === "video" ? "Send video" : "Send anmeldelse")}
        </button>
      </form>
    </section>
  );
}
