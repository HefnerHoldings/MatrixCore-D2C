import { useRef, useEffect } from "react";
import { STATE_CFG, hexToHsl, hslToHex, lerpHsl } from "./OrbWidget-types";
import type { OrbStateAnim } from "./OrbWidget-types";

// Lexi-orb: én organisme bygget av tusenvis av tette, små lys-spikes
// fordelt på en 3D-sfære. Hver spike er en kort radial linje (1–3 px)
// som peker utover fra sfærens midte. Resultatet er en synlig "hud"
// i stedet for en diffus skytåke.

interface SphereSpike {
  // Sfære-koordinater (theta = polar, phi = azimut). Bevares mellom
  // frames slik at rotasjonen blir jevn.
  theta: number;
  phi: number;
  // Per-spike flicker-fase.
  phase: number;
  // Spike-lengde-faktor (0.5–1.5).
  len: number;
  // Spike-bredde-faktor.
  thick: number;
  // ~6 % er "bright" highlights (litt sterkere lys + glow).
  bright: boolean;
}

export function OrbCanvas({
  state,
  size,
  style,
  title,
  "data-testid": dataTestId,
  dragDeltaRef,
  audioLevelRef,
  idleColors,
}: {
  state: OrbStateAnim;
  size: number;
  style?: React.CSSProperties;
  title?: string;
  "data-testid"?: string;
  dragDeltaRef?: React.MutableRefObject<{ x: number; y: number }>;
  audioLevelRef?: React.MutableRefObject<number>;
  /**
   * Hub-tintet palett som overstyrer STATE_CFG.idle.colors.
   * Endring av denne propen rebygger ikke canvas-en — fargene
   * leses live via `idleColorsRef.current` i animasjonsløkken.
   */
  idleColors?: string[];
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef(state);
  const animRef = useRef<number>(0);
  const idleColorsRef = useRef<string[] | undefined>(idleColors);

  useEffect(() => { stateRef.current = state; }, [state]);
  useEffect(() => { idleColorsRef.current = idleColors; }, [idleColors]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = size;
    const cx = W / 2;
    const cy = W / 2;
    const BASE_R = W * 0.385;
    const PI2 = Math.PI * 2;
    const hex2 = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, "0");

    // Tett pakket spike-hud. Antallet skaleres aggressivt med størrelse
    // så orben ser like tett ut ved 24 px (minimized) og 76 px (full).
    const COUNT = Math.min(4500, Math.max(1200, Math.round(W * 24)));
    const GOLDEN = Math.PI * (3 - Math.sqrt(5));

    const spikes: SphereSpike[] = Array.from({ length: COUNT }, (_, i) => {
      const y = 1 - (i / (COUNT - 1)) * 2; // -1..1
      const phi = GOLDEN * i;
      const theta = Math.acos(y);
      return {
        theta,
        phi,
        phase: Math.random() * PI2,
        len: 0.55 + Math.random() * 0.95,
        thick: 0.45 + Math.random() * 0.5,
        bright: Math.random() > 0.94,
      };
    });

    // Lyse trail-buer som svisjer rundt orben — gir samme "energi-felt"-
    // følelse som forrige versjon, men matchet til monokrom Lexi-stil.
    const NT = Math.max(2, Math.round(W * 0.06));
    const trails = Array.from({ length: NT }, () => ({
      a1: Math.random() * PI2,
      a2: Math.random() * PI2,
      aCtrl: Math.random() * PI2,
      ctrlR: W * (0.05 + Math.random() * 0.12),
      opacity: 0.04 + Math.random() * 0.12,
      phase: Math.random() * PI2,
      speed: 0.0015 + Math.random() * 0.0025,
    }));

    const currentHsl: [number, number, number][] = STATE_CFG.idle.colors.map(c => hexToHsl(c));
    let currentGlowAlpha = STATE_CFG.idle.glowAlpha;
    let currentSpreadMult = STATE_CFG.idle.spreadMult;
    let currentSpeedMult = STATE_CFG.idle.speedMult;
    let currentSwirlDir = STATE_CFG.idle.swirlDir;

    let smoothDragX = 0;
    let smoothDragY = 0;

    let t = 0;
    let yaw = 0;

    // Pre-allokert buffer for projisert geometri — unngår GC-jitter
    // når COUNT er høyt (1800–4000+).
    type Projected = {
      x: number; y: number; z: number;
      ux: number; uy: number;
      depth01: number;
    };
    const projected: Projected[] = Array.from({ length: COUNT }, () => ({
      x: 0, y: 0, z: 0, ux: 0, uy: 0, depth01: 0,
    }));
    const order: number[] = Array.from({ length: COUNT }, (_, i) => i);

    const draw = () => {
      ctx.clearRect(0, 0, W, W);
      t++;

      const s = STATE_CFG[stateRef.current];
      // Hub-tintet palett kun for idle/dreaming. Andre tilstander
      // beholder semantiske farger så AI-status alltid er lesbar.
      const tinted = (stateRef.current === "idle" || stateRef.current === "dreaming") && idleColorsRef.current && idleColorsRef.current.length > 0;
      const activeColors = tinted ? idleColorsRef.current! : s.colors;
      const lerpSpeed = 0.04;
      for (let i = 0; i < 4; i++) {
        const targetHsl = hexToHsl(activeColors[i % activeColors.length]);
        currentHsl[i] = lerpHsl(currentHsl[i], targetHsl, lerpSpeed);
      }
      currentGlowAlpha += (s.glowAlpha - currentGlowAlpha) * lerpSpeed;
      currentSpreadMult += (s.spreadMult - currentSpreadMult) * lerpSpeed;
      currentSpeedMult += (s.speedMult - currentSpeedMult) * lerpSpeed;
      currentSwirlDir += (s.swirlDir - currentSwirlDir) * lerpSpeed;

      const col0 = hslToHex(...currentHsl[0]);
      const col1 = hslToHex(...currentHsl[1]);

      const audioLvl = audioLevelRef?.current ?? 0;
      const breathe = 1 + audioLvl * 0.16 + Math.sin(t * 0.025) * 0.012;
      const ringR = BASE_R * currentSpreadMult * breathe;
      const speedM = currentSpeedMult;

      const rawDX = dragDeltaRef?.current.x ?? 0;
      const rawDY = dragDeltaRef?.current.y ?? 0;
      smoothDragX += (rawDX - smoothDragX) * 0.12;
      smoothDragY += (rawDY - smoothDragY) * 0.12;

      yaw += 0.0035 * speedM * currentSwirlDir;
      const tiltX = Math.sin(t * 0.0028) * 0.18;
      const cosTilt = Math.cos(tiltX);
      const sinTilt = Math.sin(tiltX);

      // Veldig subtil indre halo — Lexi skal være "spike-hud", ikke
      // skytåke. Halo bare antyder bakgrunnsglød.
      const atmoG = ctx.createRadialGradient(cx, cy, ringR * 0.85, cx, cy, ringR * 1.18);
      atmoG.addColorStop(0, col0 + hex2(currentGlowAlpha * 22));
      atmoG.addColorStop(0.7, col0 + hex2(currentGlowAlpha * 8));
      atmoG.addColorStop(1, col0 + "00");
      ctx.fillStyle = atmoG;
      ctx.beginPath();
      ctx.arc(cx, cy, ringR * 1.18, 0, PI2);
      ctx.fill();

      // Bakgrunns-trails.
      trails.forEach(tr => {
        tr.a1 += tr.speed * speedM * currentSwirlDir;
        tr.a2 += tr.speed * speedM * currentSwirlDir * 0.65;
        tr.aCtrl += tr.speed * speedM * currentSwirlDir * 1.35;
        const r1 = ringR * 0.92, r2 = ringR * 0.86;
        const x1 = cx + Math.cos(tr.a1) * r1;
        const y1 = cy + Math.sin(tr.a1) * r1;
        const x2 = cx + Math.cos(tr.a2) * r2;
        const y2 = cy + Math.sin(tr.a2) * r2;
        const xc = cx + Math.cos(tr.aCtrl) * tr.ctrlR;
        const yc = cy + Math.sin(tr.aCtrl) * tr.ctrlR;
        const flk = 0.4 + 0.6 * Math.sin(t * 0.038 + tr.phase);
        const a = tr.opacity * flk;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.quadraticCurveTo(xc, yc, x2, y2);
        ctx.strokeStyle = col1 + hex2(a * 180);
        ctx.lineWidth = 0.45;
        ctx.stroke();
      });

      // Projiser alle spikes (in-place i pre-allokert buffer).
      for (let i = 0; i < COUNT; i++) {
        const sp = spikes[i];
        const sx = Math.sin(sp.theta) * Math.cos(sp.phi + yaw);
        const sy = Math.cos(sp.theta);
        const sz = Math.sin(sp.theta) * Math.sin(sp.phi + yaw);
        const ry = sy * cosTilt - sz * sinTilt;
        const rz = sy * sinTilt + sz * cosTilt;
        const px = cx + sx * ringR + smoothDragX * 1.0;
        const py = cy + ry * ringR + smoothDragY * 1.0;
        const dx = px - cx;
        const dy = py - cy;
        const len = Math.hypot(dx, dy) || 1;
        const p = projected[i];
        p.x = px; p.y = py; p.z = rz;
        p.ux = dx / len; p.uy = dy / len;
        p.depth01 = (rz + 1) * 0.5;
      }

      // Z-sorter index-array (reuse) så fronten dekker baksiden.
      order.sort((a, b) => projected[a].z - projected[b].z);

      // Tegn alle spikes som korte radiale streker som strekker seg
      // litt ut over sfærens omkrets — silhuetten skal være piggete.
      ctx.lineCap = "round";
      // baseLen skaleres så spikes er synlige selv ved 24 px.
      const baseLen = Math.max(2.0, W * 0.06);
      for (let oi = 0; oi < order.length; oi++) {
        const i = order[oi];
        const p = projected[i];
        const sp = spikes[i];

        const frontFacing = p.z >= 0;
        // Rask flicker — synlig variasjon men ikke distraherende.
        const flk = 0.65 + 0.35 * Math.sin(t * 0.05 + sp.phase * 2.4);
        // Dybde-bidrag: front er sterkere, bak ses så vidt.
        const baseAlpha = frontFacing
          ? (0.55 + p.depth01 * 0.45)
          : (0.05 + p.depth01 * 0.08);
        const alpha = baseAlpha * flk * currentGlowAlpha * 2.0 * (1 + audioLvl * 0.25);
        if (alpha < 0.015) continue;

        const lineLen = baseLen * sp.len * (0.8 + p.depth01 * 0.5);
        const lineWidth = Math.max(0.55, W * 0.012 * sp.thick * (0.85 + p.depth01 * 0.35));
        // Start INNI sfæren og gå LITT utover horisonten — gir
        // den karakteristiske piggete Lexi-silhuetten.
        const innerR = ringR * 0.92;
        const outerR = innerR + lineLen;
        const x0 = cx + p.ux * innerR;
        const y0 = cy + p.uy * innerR;
        const x1 = cx + p.ux * outerR;
        const y1 = cy + p.uy * outerR;

        const colorIdx = i % currentHsl.length;
        const dotCol = hslToHex(...currentHsl[colorIdx]);

        ctx.strokeStyle = dotCol + hex2(Math.min(alpha, 1) * 230);
        ctx.lineWidth = lineWidth;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();

        // Sparsomme highlight-spikes med liten glow.
        if (sp.bright && frontFacing && p.depth01 > 0.55) {
          ctx.save();
          ctx.shadowColor = dotCol;
          ctx.shadowBlur = lineWidth * 5;
          ctx.strokeStyle = "#ffffff" + hex2(Math.min(alpha * 1.4, 1) * 240);
          ctx.lineWidth = lineWidth * 1.1;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1 + p.ux * lineLen * 0.15, y1 + p.uy * lineLen * 0.15);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Sentralt lyspunkt — liten, presis "kjerne". Skal ikke
      // overdøve spike-huden.
      const corePulse = 1 + 0.18 * Math.sin(t * 0.05) + audioLvl * 0.4;
      const coreR = Math.max(1.2, W * 0.018) * corePulse;
      const coreG = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR * 5);
      coreG.addColorStop(0, "#ffffff");
      coreG.addColorStop(0.18, col0 + "dd");
      coreG.addColorStop(0.55, col0 + "33");
      coreG.addColorStop(1, col0 + "00");
      ctx.fillStyle = coreG;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR * 5, 0, PI2);
      ctx.fill();

      // State-spesifikke ringer (listening/thinking signal).
      if (s.ringOut) {
        for (let k = 0; k < 2; k++) {
          const ph = ((t * 0.027) + k * 0.5) % 1;
          const r2 = ringR + ph * W * 0.14;
          const a2 = (1 - ph) * 0.55;
          ctx.beginPath();
          ctx.arc(cx, cy, r2, 0, PI2);
          ctx.strokeStyle = col0 + hex2(a2 * 255);
          ctx.lineWidth = 1.1;
          ctx.stroke();
        }
      }

      if (s.ringIn) {
        for (let k = 0; k < 2; k++) {
          const ph = ((t * 0.023) + k * 0.5) % 1;
          const r2 = W * 0.48 - ph * (W * 0.48 - ringR * 0.65);
          const a2 = ph * 0.5;
          ctx.beginPath();
          ctx.arc(cx, cy, r2, 0, PI2);
          ctx.strokeStyle = col0 + hex2(a2 * 255);
          ctx.lineWidth = 0.85;
          ctx.stroke();
        }
      }

      animRef.current = requestAnimationFrame(draw);
    };

    draw();
    return () => cancelAnimationFrame(animRef.current);
  }, [size]);

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      title={title}
      data-testid={dataTestId}
      style={{ display: "block", userSelect: "none", touchAction: "none", ...style }}
    />
  );
}
