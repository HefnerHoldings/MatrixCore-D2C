/**
 * MatrixCoreLoader — Cinematic boot animation for the MatrixCORE admin shell.
 *
 * Replaces the plain grey spinner with a full-screen dark loading screen:
 * - Near-black background with a subtle cascading teal character rain on canvas
 * - Centred WordmarkRule wordmark as the focal point
 * - Monospace loading text with blinking cursor below the wordmark
 * - Smooth fade-in on mount; admin content fades in on top via its own CSS
 */

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { WordmarkRule } from "./matrixcore-logos/WordmarkRule";

// ---------------------------------------------------------------------------
// Character rain canvas
// ---------------------------------------------------------------------------

const RAIN_CHARS = "01アイウエオカキクケコサシスセソタチツテトナニヌネノ∴∵≡≈∞";
const RAIN_COLOR = "#10b981"; // teal-500

function useCharacterRain(
  canvasRef: React.RefObject<HTMLCanvasElement | null>,
  enabled: boolean,
) {
  useEffect(() => {
    if (!enabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const fontSize = 13;
    let columns = 0;
    let drops: number[] = [];
    let rafId: number;

    function resize() {
      if (!canvas) return;
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      columns = Math.floor(canvas.width / fontSize);
      drops = Array.from({ length: columns }, () =>
        Math.floor(Math.random() * -canvas.height / fontSize)
      );
    }

    function draw() {
      if (!canvas || !ctx) return;

      // Dim background — trails fade slowly for ghost-trail effect
      ctx.fillStyle = "rgba(5, 5, 8, 0.18)";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.font = `${fontSize}px "Courier New", monospace`;

      for (let i = 0; i < drops.length; i++) {
        const y = drops[i] * fontSize;
        if (y < 0 || y > canvas.height) {
          // Skip off-screen drops (they are still "above" the canvas)
          if (y > canvas.height) {
            drops[i] = Math.floor(Math.random() * -20);
          }
          drops[i]++;
          continue;
        }

        const char = RAIN_CHARS[Math.floor(Math.random() * RAIN_CHARS.length)];
        const isLeading = drops[i] >= 0;

        // Leading character is bright; the rest are very dim
        ctx.fillStyle = isLeading
          ? `rgba(16, 185, 129, ${Math.random() * 0.3 + 0.08})`
          : `rgba(16, 185, 129, ${Math.random() * 0.12 + 0.03})`;

        ctx.fillText(char, i * fontSize, y);
        drops[i]++;
      }

      rafId = requestAnimationFrame(draw);
    }

    resize();
    window.addEventListener("resize", resize);
    rafId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, [canvasRef, enabled]);
}

// ---------------------------------------------------------------------------
// Blinking cursor / dot-dot-dot pulse
// ---------------------------------------------------------------------------

function LoadingText({ label }: { label: string }) {
  const [dots, setDots] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setDots((d) => (d + 1) % 4), 500);
    return () => clearInterval(id);
  }, []);

  return (
    <p
      className="text-xs tracking-[0.22em] uppercase select-none"
      style={{
        fontFamily: '"Courier New", "Courier", monospace',
        color: "#10b981",
        opacity: 0.72,
        minWidth: "18ch",
        textAlign: "center",
      }}
      aria-live="polite"
      aria-label={label}
    >
      {label}
      <span aria-hidden style={{ display: "inline-block", width: "3ch", textAlign: "left" }}>
        {".".repeat(dots)}
      </span>
    </p>
  );
}

// ---------------------------------------------------------------------------
// Scanline overlay (CSS only — zero JS overhead)
// ---------------------------------------------------------------------------

const scanlineStyle: React.CSSProperties = {
  position: "absolute",
  inset: 0,
  backgroundImage:
    "repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(0,0,0,0.07) 2px, rgba(0,0,0,0.07) 4px)",
  pointerEvents: "none",
  zIndex: 1,
};

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

/**
 * Re-rendrer komponenten når #splash legges til/fjernes fra DOM-en, så vi
 * faktisk bytter fra "ingen ting" (splash dekker oss) til ekte loader når
 * HTML-splashen tas ned — selv hvis parent-staten ikke endrer seg
 * (f.eks. en treg /api/admin/session). Bruker useSyncExternalStore for å
 * få stabilt snapshot uten extra useEffect-rundganger.
 */
function useSplashPresent() {
  return useSyncExternalStore(
    (cb) => {
      if (typeof document === "undefined") return () => {};
      const obs = new MutationObserver(cb);
      obs.observe(document.body, { childList: true, subtree: false });
      return () => obs.disconnect();
    },
    () =>
      typeof document !== "undefined" && !!document.getElementById("splash"),
    () => false,
  );
}

export function MatrixCoreLoader() {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Unngå at vi stacker to identiske lasteskjermer: så lenge HTML-splashen
  // i index.html fortsatt henger i DOM-en viser den allerede nøyaktig samme
  // animasjon. Vi rendrer da ingenting her — og bytter til ekte loader så
  // snart splashen fjernes (selv om parent-staten ikke endrer seg).
  const splashStillUp = useSplashPresent();

  useCharacterRain(canvasRef, !splashStillUp);

  if (splashStillUp) {
    return null;
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "#050508",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 28,
        zIndex: 9999,
        animation: "mcl-fadein 0.45s ease both",
      }}
      aria-busy="true"
      aria-label={t("shell.loadingMatrixCore")}
    >
      {/* Keyframes */}
      <style>{`
        @keyframes mcl-fadein {
          from { opacity: 0; }
          to   { opacity: 1; }
        }
        @keyframes mcl-pulse-glow {
          0%, 100% { opacity: 0.18; }
          50%       { opacity: 0.38; }
        }
      `}</style>

      {/* Character rain canvas — bottom-most layer */}
      <canvas
        ref={canvasRef}
        aria-hidden
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          opacity: 0.65,
        }}
      />

      {/* Scanline overlay */}
      <div aria-hidden style={scanlineStyle} />

      {/* Pulsing radial glow behind the wordmark */}
      <div
        aria-hidden
        style={{
          position: "absolute",
          width: 420,
          height: 220,
          borderRadius: "50%",
          background:
            "radial-gradient(ellipse at center, rgba(16,185,129,0.22) 0%, transparent 70%)",
          animation: "mcl-pulse-glow 2.8s ease-in-out infinite",
          zIndex: 2,
          pointerEvents: "none",
        }}
      />

      {/* Wordmark + loading text — above all decorative layers */}
      <div
        style={{
          position: "relative",
          zIndex: 3,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 22,
        }}
      >
        {/* loading=false: HTML-splashen har allerede vist én loading-runde
            som fyller bar-en helt til 100%. Hvis denne React-loaderen
            rekker å rendre (f.eks. 6 s hard-fallback), skal vi IKKE starte
            en ny 0%→28%-animasjon — det ville se ut som "runde to". */}
        <WordmarkRule size={52} variant="dark" loading={false} />

        <LoadingText label={t("shell.loadingMatrixCore")} />
      </div>
    </div>
  );
}
