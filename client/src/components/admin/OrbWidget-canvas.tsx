import { useRef, useEffect } from "react";
import { STATE_CFG, hexToHsl, hslToHex, lerpHsl } from "./OrbWidget-types";
import type { OrbStateAnim } from "./OrbWidget-types";

// Lexi-orb: én organisme bygget av en sværm små lyse mikropiler
// fordelt i et 3D-VOLUM (ikke bare på en sfæreflate). Hver partikkel
// peker i en tilfeldig retning, og hele svermen roterer langsomt
// som en levende sky.

interface SwarmDot {
  // Sfæriske koordinater (r ∈ [0.45, 1.0], theta polar, phi azimut).
  r: number;
  theta: number;
  phi: number;
  // Pilen peker i en TILFELDIG 2D-retning (uavhengig av posisjon)
  // — det er det som gir "sværm"-følelsen i stedet for sol-stråler.
  ang: number;
  // Per-partikkel flicker-fase.
  phase: number;
  size: number;
  // Tilfeldig spinn så pilen ikke ser statisk ut.
  spin: number;
  // ~5 % er sterke highlights med mild glow.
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
    const BASE_R = W * 0.42;
    const PI2 = Math.PI * 2;
    const hex2 = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, "0");

    // Antall partikler skaleres med størrelse — gir tett "sky" ved
    // 76 px og er fortsatt synlig ved 24 px.
    const COUNT = Math.min(2200, Math.max(700, Math.round(W * 12)));
    const GOLDEN = Math.PI * (3 - Math.sqrt(5));

    const dots: SwarmDot[] = Array.from({ length: COUNT }, (_, i) => {
      // Volum-fordeling: bias mot ytre 60 % av sfæren slik at
      // svermen ser ut som en kuleformet "sky" (litt tettere ved
      // horisonten enn ved senter).
      const u = Math.random();
      const r = 0.45 + Math.pow(u, 0.55) * 0.55;
      // Jevn retnings-fordeling med gylden vinkel for å unngå klumper.
      const phi = GOLDEN * i + Math.random() * 0.4;
      const cosTheta = 1 - 2 * Math.random();
      const theta = Math.acos(cosTheta);
      return {
        r,
        theta,
        phi,
        ang: Math.random() * PI2,
        phase: Math.random() * PI2,
        size: 0.5 + Math.random() * 0.85,
        spin: (Math.random() - 0.5) * 0.012,
        bright: Math.random() > 0.95,
      };
    });

    const currentHsl: [number, number, number][] = STATE_CFG.idle.colors.map(c => hexToHsl(c));
    let currentGlowAlpha = STATE_CFG.idle.glowAlpha;
    let currentSpreadMult = STATE_CFG.idle.spreadMult;
    let currentSpeedMult = STATE_CFG.idle.speedMult;
    let currentSwirlDir = STATE_CFG.idle.swirlDir;

    let smoothDragX = 0;
    let smoothDragY = 0;

    let t = 0;
    let yaw = 0;

    // Pre-allokerte buffere — null GC-jitter per frame.
    type Projected = {
      x: number; y: number; z: number;
      ang: number; size: number; phase: number; bright: boolean;
      depth01: number;
    };
    const projected: Projected[] = Array.from({ length: COUNT }, () => ({
      x: 0, y: 0, z: 0, ang: 0, size: 0, phase: 0, bright: false, depth01: 0,
    }));
    const order: number[] = Array.from({ length: COUNT }, (_, i) => i);

    const draw = () => {
      ctx.clearRect(0, 0, W, W);
      t++;

      const s = STATE_CFG[stateRef.current];
      // Hub-tintet kun for idle/dreaming.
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

      const audioLvl = audioLevelRef?.current ?? 0;
      const breathe = 1 + audioLvl * 0.14 + Math.sin(t * 0.025) * 0.012;
      const ringR = BASE_R * currentSpreadMult * breathe;
      const speedM = currentSpeedMult;

      const rawDX = dragDeltaRef?.current.x ?? 0;
      const rawDY = dragDeltaRef?.current.y ?? 0;
      smoothDragX += (rawDX - smoothDragX) * 0.12;
      smoothDragY += (rawDY - smoothDragY) * 0.12;

      yaw += 0.0030 * speedM * currentSwirlDir;
      const tiltX = Math.sin(t * 0.0028) * 0.18;
      const cosTilt = Math.cos(tiltX);
      const sinTilt = Math.sin(tiltX);

      // Kuleformet vignett bak svermen — gir den karakteristiske
      // mørke "rommet" i Lexi-designet og tonerer state-fargen.
      const vignR = ringR * 1.18;
      const vignG = ctx.createRadialGradient(cx, cy, ringR * 0.35, cx, cy, vignR);
      vignG.addColorStop(0, col0 + hex2(currentGlowAlpha * 30));
      vignG.addColorStop(0.55, col0 + hex2(currentGlowAlpha * 14));
      vignG.addColorStop(0.92, col0 + hex2(currentGlowAlpha * 4));
      vignG.addColorStop(1, col0 + "00");
      ctx.fillStyle = vignG;
      ctx.beginPath();
      ctx.arc(cx, cy, vignR, 0, PI2);
      ctx.fill();

      // Projiser alle dots in-place.
      for (let i = 0; i < COUNT; i++) {
        const d = dots[i];
        d.ang += d.spin;
        const sx = Math.sin(d.theta) * Math.cos(d.phi + yaw);
        const sy = Math.cos(d.theta);
        const sz = Math.sin(d.theta) * Math.sin(d.phi + yaw);
        const ry = sy * cosTilt - sz * sinTilt;
        const rz = sy * sinTilt + sz * cosTilt;
        const r = ringR * d.r;
        const px = cx + sx * r + smoothDragX * 1.0;
        const py = cy + ry * r + smoothDragY * 1.0;
        const p = projected[i];
        p.x = px; p.y = py; p.z = rz;
        p.ang = d.ang; p.size = d.size; p.phase = d.phase;
        p.bright = d.bright;
        p.depth01 = (rz + 1) * 0.5;
      }

      // Z-sorter index-array.
      order.sort((a, b) => projected[a].z - projected[b].z);

      // Tegn hver partikkel som en bittesmå chevron-pil i sin egen
      // (tilfeldige) retning — hvitt med liten state-farge-tinting.
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      const baseLen = Math.max(1.6, W * 0.038);

      for (let oi = 0; oi < order.length; oi++) {
        const i = order[oi];
        const p = projected[i];

        const flk = 0.7 + 0.3 * Math.sin(t * 0.05 + p.phase * 2.4);
        // Front mye sterkere enn bak; aldri 0 så svermen kjennes
        // volumetrisk, ikke som en flate.
        const baseAlpha = 0.18 + p.depth01 * 0.78;
        const alpha = baseAlpha * flk * currentGlowAlpha * 1.6 * (1 + audioLvl * 0.2);
        if (alpha < 0.02) continue;

        const psize = p.size * (0.85 + p.depth01 * 0.4);
        const armLen = baseLen * psize;
        const lineWidth = Math.max(0.45, armLen * 0.22);

        // Chevron i partikkelens egen retning (ikke radielt).
        const ux = Math.cos(p.ang);
        const uy = Math.sin(p.ang);
        const ox = -uy;
        const oy = ux;
        const tipX = p.x + ux * armLen * 0.5;
        const tipY = p.y + uy * armLen * 0.5;
        const baseX = p.x - ux * armLen * 0.4;
        const baseY = p.y - uy * armLen * 0.4;
        const armSpread = 0.7;
        const a1x = baseX + ox * armLen * 0.4 * Math.sin(armSpread);
        const a1y = baseY + oy * armLen * 0.4 * Math.sin(armSpread);
        const a2x = baseX - ox * armLen * 0.4 * Math.sin(armSpread);
        const a2y = baseY - oy * armLen * 0.4 * Math.sin(armSpread);

        // Hvit kjernefarge med subtil state-farge-tint.
        if (p.bright && p.depth01 > 0.5) {
          ctx.save();
          ctx.shadowColor = col0;
          ctx.shadowBlur = lineWidth * 6;
          ctx.strokeStyle = "#ffffff" + hex2(Math.min(alpha * 1.3, 1) * 250);
          ctx.lineWidth = lineWidth * 1.15;
          ctx.beginPath();
          ctx.moveTo(a1x, a1y);
          ctx.lineTo(tipX, tipY);
          ctx.lineTo(a2x, a2y);
          ctx.stroke();
          ctx.restore();
        } else {
          // Mix hvit + state-farge for variasjon. Bruker hsl-blanding
          // ved å ta lyse versjoner av currentHsl[i % 4].
          const hsl = currentHsl[i % currentHsl.length];
          const lightCol = hslToHex(hsl[0], Math.max(20, hsl[1] - 20), Math.min(94, hsl[2] + 30));
          ctx.strokeStyle = lightCol + hex2(Math.min(alpha, 1) * 240);
          ctx.lineWidth = lineWidth;
          ctx.beginPath();
          ctx.moveTo(a1x, a1y);
          ctx.lineTo(tipX, tipY);
          ctx.lineTo(a2x, a2y);
          ctx.stroke();
        }
      }

      // Liten sentral kjerne — diskret lyspunkt i midten.
      const corePulse = 1 + 0.18 * Math.sin(t * 0.05) + audioLvl * 0.4;
      const coreR = Math.max(1.0, W * 0.022) * corePulse;
      const coreG = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR * 4.5);
      coreG.addColorStop(0, "#ffffff");
      coreG.addColorStop(0.2, col0 + "cc");
      coreG.addColorStop(0.55, col0 + "33");
      coreG.addColorStop(1, col0 + "00");
      ctx.fillStyle = coreG;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR * 4.5, 0, PI2);
      ctx.fill();

      // State-spesifikke ringer (listening/thinking signal).
      if (s.ringOut) {
        for (let k = 0; k < 2; k++) {
          const ph = ((t * 0.027) + k * 0.5) % 1;
          const r2 = ringR + ph * W * 0.14;
          const a2 = (1 - ph) * 0.5;
          ctx.beginPath();
          ctx.arc(cx, cy, r2, 0, PI2);
          ctx.strokeStyle = col0 + hex2(a2 * 255);
          ctx.lineWidth = 1.0;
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
