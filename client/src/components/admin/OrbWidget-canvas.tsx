import { useRef, useEffect } from "react";
import { STATE_CFG, hexToHsl, hslToHex, lerpHsl } from "./OrbWidget-types";
import type { OrbStateAnim } from "./OrbWidget-types";

interface ParticleLayer {
  particles: Array<{
    angle: number;
    speed: number;
    rJitter: number;
    phase: number;
    pSize: number;
    bright: boolean;
    opacity: number;
  }>;
  depth: number;
  radiusMult: number;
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
    const hex2 = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, "0");
    const PI2 = Math.PI * 2;

    const makeLayers = (): ParticleLayer[] => {
      const baseCount = Math.max(20, Math.round(W * 0.8));
      return [
        {
          depth: 0.55,
          radiusMult: 0.7,
          particles: Array.from({ length: Math.round(baseCount * 0.5) }, () => ({
            angle: Math.random() * PI2,
            speed: 0.001 + Math.random() * 0.003,
            rJitter: (Math.random() - 0.5) * W * 0.02,
            phase: Math.random() * PI2,
            pSize: 0.25 + Math.random() * 0.7,
            bright: Math.random() > 0.85,
            opacity: 0.2 + Math.random() * 0.45,
          })),
        },
        {
          depth: 1.0,
          radiusMult: 1.0,
          particles: Array.from({ length: baseCount }, (_, i) => ({
            angle: (i / baseCount) * PI2 + (Math.random() - 0.5) * 0.25,
            speed: 0.002 + Math.random() * 0.004,
            rJitter: (Math.random() - 0.5) * W * 0.028,
            phase: Math.random() * PI2,
            pSize: 0.35 + Math.random() * 1.0,
            bright: Math.random() > 0.78,
            opacity: 0.35 + Math.random() * 0.65,
          })),
        },
        {
          depth: 1.45,
          radiusMult: 1.18,
          particles: Array.from({ length: Math.round(baseCount * 0.35) }, () => ({
            angle: Math.random() * PI2,
            speed: 0.003 + Math.random() * 0.005,
            rJitter: (Math.random() - 0.5) * W * 0.035,
            phase: Math.random() * PI2,
            pSize: 0.4 + Math.random() * 1.3,
            bright: Math.random() > 0.7,
            opacity: 0.15 + Math.random() * 0.5,
          })),
        },
      ];
    };

    const layers = makeLayers();

    const NS = Math.max(6, Math.round(W * 0.28));
    const smoke = Array.from({ length: NS }, () => ({
      angle: -Math.PI / 2 + (Math.random() - 0.5) * 0.5,
      life: Math.random(),
      lifeSpeed: 0.006 + Math.random() * 0.012,
      riseSpeed: 0.18 + Math.random() * 0.22,
      driftX: (Math.random() - 0.5) * 0.22,
      offsetX: (Math.random() - 0.5) * W * 0.035,
      pSize: 0.9 + Math.random() * 1.8,
    }));

    const NT = Math.max(3, Math.round(W * 0.11));
    const trails = Array.from({ length: NT }, () => ({
      a1: Math.random() * PI2,
      a2: Math.random() * PI2,
      aCtrl: Math.random() * PI2,
      ctrlR: W * (0.08 + Math.random() * 0.18),
      opacity: 0.08 + Math.random() * 0.2,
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
    let hotAngle = -Math.PI * 0.5;

    const draw = () => {
      ctx.clearRect(0, 0, W, W);
      t++;

      const s = STATE_CFG[stateRef.current];
      // Bruk hub-tintet palett kun for idle/dreaming. Andre tilstander
      // beholder semantiske farger (blå=lytter, lilla=tenker, grønn=snakker)
      // som kommuniserer AI-status uavhengig av hub.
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
      const breathe = 1 + audioLvl * 0.18;
      const ringR = BASE_R * currentSpreadMult * breathe;
      const speedM = currentSpeedMult;

      const rawDX = dragDeltaRef?.current.x ?? 0;
      const rawDY = dragDeltaRef?.current.y ?? 0;
      smoothDragX += (rawDX - smoothDragX) * 0.12;
      smoothDragY += (rawDY - smoothDragY) * 0.12;

      const rotPhaseX = t * 0.0025;
      const rotPhaseY = t * 0.0032;
      const rotTiltX = Math.sin(rotPhaseX) * 0.12;
      const rotTiltY = Math.cos(rotPhaseY) * 0.12;

      hotAngle += 0.007 * speedM * currentSwirlDir;

      const atmoG = ctx.createRadialGradient(cx, cy, 0, cx, cy, ringR * 0.88);
      atmoG.addColorStop(0, col0 + hex2(currentGlowAlpha * 55));
      atmoG.addColorStop(0.6, col0 + hex2(currentGlowAlpha * 22));
      atmoG.addColorStop(1, col0 + "00");
      ctx.fillStyle = atmoG;
      ctx.beginPath();
      ctx.arc(cx, cy, ringR * 0.88, 0, PI2);
      ctx.fill();

      trails.forEach(tr => {
        tr.a1 += tr.speed * speedM * currentSwirlDir * 1.0;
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
        ctx.lineWidth = 0.55;
        ctx.stroke();
      });

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, ringR, 0, PI2);
      ctx.strokeStyle = col0 + hex2(currentGlowAlpha * 110);
      ctx.lineWidth = 1.3;
      ctx.shadowColor = col0;
      ctx.shadowBlur = W * 0.055 * breathe;
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.restore();

      layers.forEach(layer => {
        const layerR = ringR * layer.radiusMult;
        const dragOffX = smoothDragX * layer.depth * 2.5;
        const dragOffY = smoothDragY * layer.depth * 2.5;

        layer.particles.forEach((rp, i) => {
          rp.angle += rp.speed * speedM * currentSwirlDir;

          const perspZ = Math.cos(rp.angle) * rotTiltX + Math.sin(rp.angle) * rotTiltY;
          const perspScale = 1 + perspZ * 0.25 * layer.depth;

          const r = layerR + rp.rJitter * (1 + 0.2 * Math.sin(t * 0.028 + rp.phase));
          const baseX = cx + Math.cos(rp.angle) * r * perspScale;
          const baseY = cy + Math.sin(rp.angle) * r * perspScale;
          const x = baseX + dragOffX;
          const y = baseY + dragOffY;

          const diff = Math.abs(((rp.angle - hotAngle) % PI2 + PI2 * 1.5) % PI2 - Math.PI);
          const hotness = Math.max(0, 1 - diff / (Math.PI * 0.30));
          const flk = 0.45 + 0.55 * Math.sin(t * 0.062 + rp.phase * 2.4);
          const alpha = rp.opacity * flk * (0.5 + layer.depth * 0.5) + hotness * 0.55;
          const ps = rp.pSize * (1 + hotness * 1.0) * perspScale;
          const colIdx = i % currentHsl.length;
          const col_r = hslToHex(...currentHsl[colIdx]);

          if (rp.bright || hotness > 0.45) {
            const pg = ctx.createRadialGradient(x, y, 0, x, y, ps * 4.5);
            pg.addColorStop(0, "#ffffff" + hex2(Math.min(alpha, 1) * 240));
            pg.addColorStop(0.2, col0 + hex2(alpha * 190));
            pg.addColorStop(1, col0 + "00");
            ctx.fillStyle = pg;
            ctx.beginPath();
            ctx.arc(x, y, ps * 4.5, 0, PI2);
            ctx.fill();
          } else {
            const pg = ctx.createRadialGradient(x, y, 0, x, y, ps * 2.8);
            pg.addColorStop(0, col_r + hex2(alpha * 200));
            pg.addColorStop(1, col_r + "00");
            ctx.fillStyle = pg;
            ctx.beginPath();
            ctx.arc(x, y, ps * 2.8, 0, PI2);
            ctx.fill();
          }
        });
      });

      const hx = cx + Math.cos(hotAngle) * ringR;
      const hy = cy + Math.sin(hotAngle) * ringR;
      const hPulse = 1 + 0.22 * Math.sin(t * 0.055);
      const hR = W * 0.10 * hPulse * breathe;
      const hg = ctx.createRadialGradient(hx, hy, 0, hx, hy, hR);
      hg.addColorStop(0, "#ffffff");
      hg.addColorStop(0.18, col0 + "ee");
      hg.addColorStop(0.55, col0 + "55");
      hg.addColorStop(1, col0 + "00");
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.arc(hx, hy, hR, 0, PI2);
      ctx.fill();

      smoke.forEach(sp => {
        sp.life += sp.lifeSpeed * speedM;
        if (sp.life >= 1) {
          sp.angle = hotAngle + (Math.random() - 0.5) * 0.55;
          sp.life = 0;
          sp.offsetX = (Math.random() - 0.5) * W * 0.035;
          sp.driftX = (Math.random() - 0.5) * 0.22;
        }
        const sx0 = cx + Math.cos(sp.angle) * ringR;
        const sy0 = cy + Math.sin(sp.angle) * ringR;
        const riseY = sp.life * W * 0.50 * sp.riseSpeed;
        const sx = sx0 + sp.offsetX + sp.driftX * sp.life * W * 0.28;
        const sy = sy0 - riseY;
        const a = (1 - sp.life) * 0.42 * currentGlowAlpha * 4.5;
        if (a < 0.01) return;
        const ss = sp.pSize * (1 + sp.life * 2.5);
        const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, ss * 4);
        sg.addColorStop(0, col0 + hex2(a * 180));
        sg.addColorStop(0.5, col0 + hex2(a * 55));
        sg.addColorStop(1, col0 + "00");
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(sx, sy, ss * 4, 0, PI2);
        ctx.fill();
      });

      if (s.ringOut) {
        for (let k = 0; k < 2; k++) {
          const ph = ((t * 0.027) + k * 0.5) % 1;
          const r2 = ringR + ph * W * 0.14;
          const a2 = (1 - ph) * 0.6;
          ctx.beginPath();
          ctx.arc(cx, cy, r2, 0, PI2);
          ctx.strokeStyle = col0 + hex2(a2 * 255);
          ctx.lineWidth = 1.4;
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
          ctx.lineWidth = 1.0;
          ctx.stroke();
        }
      }

      if (s.connectDist > 0 && t % 3 === 0) {
        const ia = Math.random() * PI2;
        const ib = Math.random() * PI2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ia) * ringR * 0.86, cy + Math.sin(ia) * ringR * 0.86);
        ctx.lineTo(cx + Math.cos(ib) * ringR * 0.82, cy + Math.sin(ib) * ringR * 0.82);
        ctx.strokeStyle = col0 + "55";
        ctx.lineWidth = 0.4;
        ctx.stroke();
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
