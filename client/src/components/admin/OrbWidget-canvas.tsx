import { useRef, useEffect } from "react";
import { STATE_CFG, hexToHsl, hslToHex, lerpHsl } from "./OrbWidget-types";
import type { OrbStateAnim } from "./OrbWidget-types";

// Lexi-orb: én organisme bygget av små piler som peker utover fra
// senteret. Hver "partikkel" sitter på en 3D-sfære som roterer
// langsomt; pilene projiseres til 2D og tegnes med dybde-skala/alpha
// så orben føles levende og volumetrisk.

interface SphereDot {
  // Sfære-koordinater (theta = polar, phi = azimut) — bevares mellom
  // frames slik at rotasjonen blir jevn.
  theta: number;
  phi: number;
  // Liten radial jitter så orben ikke ser perfekt geometrisk ut.
  rJitter: number;
  // Per-pile flicker så individuelle piler "puster" i utakt.
  phase: number;
  size: number;
  // ~15 % av pilene er "bright" for å gi spredte highlights.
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

    // Antall piler skalerer med størrelse. Vi bruker Fibonacci-
    // spherical-sampling for jevn fordeling på kuleflaten.
    const COUNT = Math.max(140, Math.round(W * 1.4));
    const GOLDEN = Math.PI * (3 - Math.sqrt(5));

    const dots: SphereDot[] = Array.from({ length: COUNT }, (_, i) => {
      const y = 1 - (i / (COUNT - 1)) * 2; // -1..1
      const radiusAtY = Math.sqrt(1 - y * y);
      const phi = GOLDEN * i;
      const theta = Math.acos(y);
      return {
        theta,
        phi,
        rJitter: (Math.random() - 0.5) * 0.06,
        phase: Math.random() * PI2,
        size: 0.55 + Math.random() * 0.7 + radiusAtY * 0.25,
        bright: Math.random() > 0.86,
      };
    });

    // Lyse trail-buer som svisjer rundt orben — gir samme "energi-felt"-
    // følelse som forrige versjon, men matchet til monokrom Lexi-stil.
    const NT = Math.max(3, Math.round(W * 0.08));
    const trails = Array.from({ length: NT }, () => ({
      a1: Math.random() * PI2,
      a2: Math.random() * PI2,
      aCtrl: Math.random() * PI2,
      ctrlR: W * (0.06 + Math.random() * 0.14),
      opacity: 0.06 + Math.random() * 0.16,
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
    // Sfære-rotasjon (Y-akse spinn + svak X-tilt for liv).
    let yaw = 0;

    const draw = () => {
      ctx.clearRect(0, 0, W, W);
      t++;

      const s = STATE_CFG[stateRef.current];
      // Bruk hub-tintet palett kun for idle/dreaming. Andre tilstander
      // beholder semantiske farger (blå=lytter, lilla=tenker, grønn=snakker)
      // så AI-status alltid er lesbar uavhengig av Lexi-tema.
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
      const breathe = 1 + audioLvl * 0.18 + Math.sin(t * 0.025) * 0.015;
      const ringR = BASE_R * currentSpreadMult * breathe;
      const speedM = currentSpeedMult;

      const rawDX = dragDeltaRef?.current.x ?? 0;
      const rawDY = dragDeltaRef?.current.y ?? 0;
      smoothDragX += (rawDX - smoothDragX) * 0.12;
      smoothDragY += (rawDY - smoothDragY) * 0.12;

      // Sfæren spinner langsomt rundt Y-aksen; tilt vingler over tid.
      yaw += 0.0035 * speedM * currentSwirlDir;
      const tiltX = Math.sin(t * 0.0028) * 0.18;

      // Atmospheric halo (mykt indre lys).
      const atmoG = ctx.createRadialGradient(cx, cy, 0, cx, cy, ringR * 1.05);
      atmoG.addColorStop(0, col0 + hex2(currentGlowAlpha * 70));
      atmoG.addColorStop(0.5, col0 + hex2(currentGlowAlpha * 24));
      atmoG.addColorStop(1, col0 + "00");
      ctx.fillStyle = atmoG;
      ctx.beginPath();
      ctx.arc(cx, cy, ringR * 1.05, 0, PI2);
      ctx.fill();

      // Bakgrunns-trails.
      trails.forEach(tr => {
        tr.a1 += tr.speed * speedM * currentSwirlDir;
        tr.a2 += tr.speed * speedM * currentSwirlDir * 0.65;
        tr.aCtrl += tr.speed * speedM * currentSwirlDir * 1.35;
        const r1 = ringR * 0.88, r2 = ringR * 0.84;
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
        ctx.strokeStyle = col1 + hex2(a * 190);
        ctx.lineWidth = 0.5;
        ctx.stroke();
      });

      // 3D → 2D-projeksjon. For hver pil:
      //   • beregn 3D-posisjon på sfæren (med yaw + tilt)
      //   • dybde z bestemmer alpha + størrelse + om pilen ligger
      //     på baksiden (skjules av "horisonten")
      //   • tegn pilen som en chevron som peker fra senter mot punktet.
      const cosTilt = Math.cos(tiltX);
      const sinTilt = Math.sin(tiltX);

      // Sortér ikke per frame (for kostbart) — i stedet tegnes baksiden
      // først ved å iterere to passes basert på z-tegn.
      type Projected = {
        x: number; y: number; z: number; ux: number; uy: number;
        size: number; phase: number; bright: boolean; idx: number;
      };
      const projected: Projected[] = [];

      for (let i = 0; i < dots.length; i++) {
        const d = dots[i];
        const r = ringR * (1 + d.rJitter);
        // Sfære i lokalt koordinatsystem.
        const sx = Math.sin(d.theta) * Math.cos(d.phi + yaw);
        const sy = Math.cos(d.theta);
        const sz = Math.sin(d.theta) * Math.sin(d.phi + yaw);
        // X-tilt rotasjon.
        const ry = sy * cosTilt - sz * sinTilt;
        const rz = sy * sinTilt + sz * cosTilt;
        const px = cx + sx * r + smoothDragX * 1.2;
        const py = cy + ry * r + smoothDragY * 1.2;
        // Enhetsvektor fra senter til projisert posisjon (radial
        // retning i 2D) — pilen peker langs denne.
        const dx = px - cx;
        const dy = py - cy;
        const len = Math.hypot(dx, dy) || 1;
        projected.push({
          x: px, y: py, z: rz,
          ux: dx / len, uy: dy / len,
          size: d.size, phase: d.phase, bright: d.bright, idx: i,
        });
      }

      // Pass 1: bak-siden (z < 0) — svakere.
      // Pass 2: front-siden (z >= 0) — full styrke.
      const drawDot = (p: Projected, frontFacing: boolean) => {
        const flk = 0.55 + 0.45 * Math.sin(t * 0.05 + p.phase * 2.4);
        // Dybde-faktor: 0 (bak) → 1 (front).
        const depth = (p.z + 1) * 0.5;
        const baseAlpha = frontFacing ? (0.45 + depth * 0.55) : (0.10 + depth * 0.18);
        const alpha = baseAlpha * flk * currentGlowAlpha * 1.6;
        if (alpha < 0.02) return;

        // Pilen tegnes som en kort chevron langs (ux, uy).
        const pSize = p.size * (0.85 + depth * 0.35) * (1 + (audioLvl * 0.25));
        const armLen = pSize * 2.6;
        const armSpread = 0.55; // rad
        const tipX = p.x + p.ux * armLen * 0.55;
        const tipY = p.y + p.uy * armLen * 0.55;
        const baseX = p.x - p.ux * armLen * 0.45;
        const baseY = p.y - p.uy * armLen * 0.45;
        // Chevron-armer: ortogonale forskyvninger.
        const ox = -p.uy;
        const oy = p.ux;
        const armA1x = baseX + Math.cos(armSpread) * ox * pSize * 1.2 - Math.sin(armSpread) * p.ux * pSize * 0.6;
        const armA1y = baseY + Math.cos(armSpread) * oy * pSize * 1.2 - Math.sin(armSpread) * p.uy * pSize * 0.6;
        const armA2x = baseX - Math.cos(armSpread) * ox * pSize * 1.2 - Math.sin(armSpread) * p.ux * pSize * 0.6;
        const armA2y = baseY - Math.cos(armSpread) * oy * pSize * 1.2 - Math.sin(armSpread) * p.uy * pSize * 0.6;

        const colorIdx = p.idx % currentHsl.length;
        const dotCol = hslToHex(...currentHsl[colorIdx]);
        const useBright = (p.bright && frontFacing) || (frontFacing && depth > 0.92);

        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.lineWidth = Math.max(0.5, pSize * 0.55);

        if (useBright) {
          // Glow-shadow for highlight-piler.
          ctx.save();
          ctx.shadowColor = dotCol;
          ctx.shadowBlur = pSize * 3.2;
          ctx.strokeStyle = "#ffffff" + hex2(Math.min(alpha * 1.2, 1) * 240);
          ctx.beginPath();
          ctx.moveTo(armA1x, armA1y);
          ctx.lineTo(tipX, tipY);
          ctx.lineTo(armA2x, armA2y);
          ctx.stroke();
          ctx.restore();
        } else {
          ctx.strokeStyle = dotCol + hex2(alpha * 230);
          ctx.beginPath();
          ctx.moveTo(armA1x, armA1y);
          ctx.lineTo(tipX, tipY);
          ctx.lineTo(armA2x, armA2y);
          ctx.stroke();
        }
      };

      // Z-sortér så piler nærmest betrakteren tegnes sist (dekker
      // baksiden korrekt). N er ≤450, så O(N log N) er ubetydelig.
      projected.sort((a, b) => a.z - b.z);
      for (const p of projected) drawDot(p, p.z >= 0);

      // Sentralt lyspunkt — Lexi sin "kjerne".
      const corePulse = 1 + 0.18 * Math.sin(t * 0.05) + audioLvl * 0.4;
      const coreR = W * 0.045 * corePulse;
      const coreG = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR * 4.2);
      coreG.addColorStop(0, "#ffffff");
      coreG.addColorStop(0.18, col0 + "ee");
      coreG.addColorStop(0.5, col0 + "55");
      coreG.addColorStop(1, col0 + "00");
      ctx.fillStyle = coreG;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR * 4.2, 0, PI2);
      ctx.fill();

      // State-spesifikke ringer (beholdt fra tidligere versjon for at
      // listening/thinking/speaking fortsatt får ekstra signal).
      if (s.ringOut) {
        for (let k = 0; k < 2; k++) {
          const ph = ((t * 0.027) + k * 0.5) % 1;
          const r2 = ringR + ph * W * 0.14;
          const a2 = (1 - ph) * 0.6;
          ctx.beginPath();
          ctx.arc(cx, cy, r2, 0, PI2);
          ctx.strokeStyle = col0 + hex2(a2 * 255);
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
      }

      if (s.ringIn) {
        for (let k = 0; k < 2; k++) {
          const ph = ((t * 0.023) + k * 0.5) % 1;
          const r2 = W * 0.48 - ph * (W * 0.48 - ringR * 0.65);
          const a2 = ph * 0.55;
          ctx.beginPath();
          ctx.arc(cx, cy, r2, 0, PI2);
          ctx.strokeStyle = col0 + hex2(a2 * 255);
          ctx.lineWidth = 0.9;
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
