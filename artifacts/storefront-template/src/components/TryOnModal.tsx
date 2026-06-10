// AR-lett "Se på meg"-modal: bruker kan laste opp bilde eller ta bilde
// via kamera, velge en Ditt Produkt-nyanse, samtykke (GDPR), og se før/etter
// med en slider når serveren er ferdig med generering.

import { useEffect, useRef, useState } from "react";
import { sdk } from "@/lib/sdk";

const MAX_BYTES = 5 * 1024 * 1024;

export interface RoyalTanShade {
  id: string;
  label: string;
  hex: string;
}

const DEFAULT_SHADES: RoyalTanShade[] = [
  { id: "lys", label: "Lys", hex: "#E2B58A" },
  { id: "medium", label: "Medium", hex: "#C68A5B" },
  { id: "morck", label: "Mørk", hex: "#8C5A36" },
];

export interface TryOnModalProps {
  productId: string;
  shades?: RoyalTanShade[];
  onClose: () => void;
  onAddToCart?: (shade: RoyalTanShade) => void;
}

type Phase = "input" | "uploading" | "polling" | "ready" | "failed";

export function TryOnModal({
  productId,
  shades = DEFAULT_SHADES,
  onClose,
  onAddToCart,
}: TryOnModalProps) {
  const [shade, setShade] = useState<RoyalTanShade>(shades[0]);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [phase, setPhase] = useState<Phase>("input");
  const [error, setError] = useState<string | null>(null);
  const [outputUrl, setOutputUrl] = useState<string | null>(null);
  const [sliderPos, setSliderPos] = useState(50);
  const [cameraOpen, setCameraOpen] = useState(false);
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    return () => {
      if (pollTimer.current) clearTimeout(pollTimer.current);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [previewUrl]);

  async function startCamera() {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Kamera er ikke tilgjengelig i denne nettleseren.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 720 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      }, 0);
    } catch (err) {
      setError(err instanceof Error ? `Kunne ikke åpne kamera: ${err.message}` : "Kunne ikke åpne kamera.");
    }
  }

  function stopCamera() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  }

  async function captureFromCamera() {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement("canvas");
    const w = video.videoWidth || 720;
    const h = video.videoHeight || 720;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, w, h);
    const blob: Blob | null = await new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.9));
    if (!blob) {
      setError("Kunne ikke lagre kamera-bildet.");
      return;
    }
    const f = new File([blob], "camera.jpg", { type: "image/jpeg" });
    handleFile(f);
    stopCamera();
  }

  function handleFile(f: File | null) {
    setError(null);
    if (!f) {
      setFile(null);
      return;
    }
    if (f.size > MAX_BYTES) {
      setError(`Bildet er for stort (maks 5 MB). Ditt: ${(f.size / 1024 / 1024).toFixed(1)} MB.`);
      return;
    }
    if (f.type !== "image/png" && f.type !== "image/jpeg") {
      setError("Kun PNG og JPEG støttes.");
      return;
    }
    setFile(f);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(URL.createObjectURL(f));
  }

  async function fileToBase64(f: File): Promise<string> {
    const buf = await f.arrayBuffer();
    let binary = "";
    const bytes = new Uint8Array(buf);
    for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  }

  async function pollSession(id: string, deadline: number): Promise<void> {
    if (Date.now() > deadline) {
      setPhase("failed");
      setError("Genereringen tok for lang tid. Prøv igjen.");
      return;
    }
    try {
      const view = await sdk.getTryOnSession(id);
      if (view.status === "ready" && view.outputImageUrl) {
        setOutputUrl(view.outputImageUrl);
        setPhase("ready");
        return;
      }
      if (view.status === "failed") {
        setPhase("failed");
        setError(view.errorMessage ?? "Generering feilet.");
        return;
      }
      pollTimer.current = setTimeout(() => pollSession(id, deadline), 2000);
    } catch (err) {
      setPhase("failed");
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function onGenerate() {
    if (!file) {
      setError("Last opp et bilde først.");
      return;
    }
    if (!consent) {
      setError("Du må godta at bildet brukes til generering.");
      return;
    }
    setError(null);
    setPhase("uploading");
    try {
      const b64 = await fileToBase64(file);
      const view = await sdk.createTryOnSession({
        productId,
        colorHex: shade.hex,
        imageBase64: b64,
        imageMime: file.type as "image/png" | "image/jpeg",
        consent: true,
      });
      setPhase("polling");
      const deadline = Date.now() + 60_000;
      pollTimer.current = setTimeout(() => pollSession(view.id, deadline), 1500);
    } catch (err) {
      setPhase("failed");
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg.includes("rate_limited")
        ? "Du har nådd maks 3 forsøk per time. Prøv igjen senere."
        : msg);
    }
  }

  function onAdd() {
    onAddToCart?.(shade);
    onClose();
  }

  return (
    <div
      data-testid="modal-try-on"
      role="dialog"
      aria-modal="true"
      aria-labelledby="try-on-title"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(15, 23, 42, 0.55)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1000,
        padding: 16,
      }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        style={{
          background: "white",
          borderRadius: 12,
          width: "min(640px, 100%)",
          maxHeight: "90vh",
          overflow: "auto",
          padding: 24,
          fontFamily: "system-ui, sans-serif",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <h2 id="try-on-title" data-testid="text-try-on-title" style={{ margin: 0, fontSize: 20 }}>
            Se på meg — Ditt Produkt
          </h2>
          <button
            type="button"
            data-testid="button-try-on-close"
            onClick={onClose}
            style={{ border: 0, background: "transparent", fontSize: 24, cursor: "pointer", lineHeight: 1 }}
            aria-label="Lukk"
          >×</button>
        </div>

        {phase !== "ready" && (
          <>
            <p style={{ fontSize: 14, color: "#475569", marginTop: 0 }}>
              Last opp et bilde av deg, velg ønsket nyanse, og se hvordan du
              kan se ut. Bildet slettes automatisk innen 24 timer.
            </p>

            <label style={{ display: "block", marginTop: 12 }}>
              <span style={{ fontSize: 13, fontWeight: 600 }}>1. Velg bilde (PNG/JPEG, ≤ 5 MB)</span>
              <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 6, flexWrap: "wrap" }}>
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  data-testid="input-try-on-file"
                  onChange={(e) => handleFile(e.target.files?.[0] ?? null)}
                />
                <button
                  type="button"
                  data-testid="button-try-on-camera"
                  onClick={() => (cameraOpen ? stopCamera() : startCamera())}
                  style={{ padding: "6px 12px", border: "1px solid #cbd5e1", background: "white", borderRadius: 6, cursor: "pointer", fontSize: 13 }}
                >
                  {cameraOpen ? "Lukk kamera" : "Bruk kamera"}
                </button>
              </div>
            </label>

            {cameraOpen && (
              <div style={{ marginTop: 12 }} data-testid="container-try-on-camera">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  style={{ width: "100%", maxHeight: 320, borderRadius: 6, background: "#000" }}
                />
                <button
                  type="button"
                  data-testid="button-try-on-capture"
                  onClick={captureFromCamera}
                  style={{ marginTop: 8, padding: "8px 16px", border: 0, background: "#0f172a", color: "white", borderRadius: 6, cursor: "pointer", fontWeight: 600 }}
                >
                  Ta bilde
                </button>
              </div>
            )}

            {previewUrl && (
              <img
                src={previewUrl}
                alt="Forhåndsvisning"
                data-testid="img-try-on-preview"
                style={{ marginTop: 12, maxWidth: "100%", maxHeight: 200, borderRadius: 6 }}
              />
            )}

            <fieldset style={{ marginTop: 16, border: "1px solid #e2e8f0", borderRadius: 6, padding: 12 }}>
              <legend style={{ fontSize: 13, fontWeight: 600, padding: "0 6px" }}>2. Velg nyanse</legend>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {shades.map((s) => (
                  <button
                    type="button"
                    key={s.id}
                    data-testid={`button-try-on-shade-${s.id}`}
                    onClick={() => setShade(s)}
                    aria-pressed={shade.id === s.id}
                    style={{
                      background: s.hex,
                      color: "#fff",
                      border: shade.id === s.id ? "3px solid #0f172a" : "1px solid #cbd5e1",
                      borderRadius: 6,
                      padding: "10px 16px",
                      cursor: "pointer",
                      minWidth: 90,
                      fontWeight: 600,
                      textShadow: "0 1px 1px rgba(0,0,0,0.4)",
                    }}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </fieldset>

            <label style={{ display: "block", marginTop: 16, fontSize: 13 }}>
              <input
                type="checkbox"
                data-testid="checkbox-try-on-consent"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                style={{ marginRight: 8 }}
              />
              Jeg samtykker til at bildet brukes til denne genereringen, og at det slettes innen 24 timer.
            </label>

            {error && (
              <p data-testid="text-try-on-error" style={{ color: "#a33", fontSize: 13, marginTop: 12 }}>
                {error}
              </p>
            )}

            <div style={{ marginTop: 16, display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button
                type="button"
                onClick={onClose}
                data-testid="button-try-on-cancel"
                style={{ padding: "10px 16px", border: "1px solid #cbd5e1", background: "white", borderRadius: 6, cursor: "pointer" }}
              >
                Avbryt
              </button>
              <button
                type="button"
                data-testid="button-try-on-generate"
                onClick={onGenerate}
                disabled={phase === "uploading" || phase === "polling" || !file || !consent}
                style={{
                  padding: "10px 20px",
                  border: 0,
                  background: "#0f172a",
                  color: "white",
                  borderRadius: 6,
                  cursor: phase === "input" ? "pointer" : "default",
                  fontWeight: 600,
                }}
              >
                {phase === "uploading" ? "Laster opp …" : phase === "polling" ? "Genererer …" : "Generér"}
              </button>
            </div>
          </>
        )}

        {phase === "ready" && previewUrl && outputUrl && (
          <div data-testid="container-try-on-result">
            <p style={{ fontSize: 14, color: "#0f172a", marginTop: 0 }}>
              Slik kan du se ut med <strong>{shade.label}</strong>. Dra slideren for før/etter.
            </p>
            <div
              style={{
                position: "relative",
                width: "100%",
                aspectRatio: "1 / 1",
                borderRadius: 8,
                overflow: "hidden",
                background: "#f1f5f9",
              }}
            >
              <img
                src={previewUrl}
                alt="Før"
                style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }}
              />
              <img
                src={outputUrl}
                alt="Etter"
                data-testid="img-try-on-after"
                style={{
                  position: "absolute",
                  inset: 0,
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  clipPath: `inset(0 0 0 ${sliderPos}%)`,
                }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={sliderPos}
              data-testid="input-try-on-slider"
              onChange={(e) => setSliderPos(Number(e.target.value))}
              style={{ width: "100%", marginTop: 12 }}
              aria-label="Før/etter-slider"
            />
            <div style={{ marginTop: 16, display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button
                type="button"
                onClick={onClose}
                data-testid="button-try-on-done"
                style={{ padding: "10px 16px", border: "1px solid #cbd5e1", background: "white", borderRadius: 6, cursor: "pointer" }}
              >
                Lukk
              </button>
              <button
                type="button"
                data-testid="button-try-on-add-to-cart"
                onClick={onAdd}
                style={{ padding: "10px 20px", border: 0, background: "#0f172a", color: "white", borderRadius: 6, cursor: "pointer", fontWeight: 600 }}
              >
                Legg i kurv ({shade.label})
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
