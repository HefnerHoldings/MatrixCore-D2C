import { useRef, useEffect, useCallback } from "react";

export type OrbState = "idle" | "listening" | "thinking" | "speaking" | "happy" | "alert" | "sleeping" | "processing";

interface CoreOrbCanvasProps {
  state: OrbState;
  amplitude: number;
  size: number;
  className?: string;
  freqDataRef?: React.MutableRefObject<Uint8Array | null>;
}

interface Particle {
  angle: number;
  radius: number;
  baseRadius: number;
  speed: number;
  size: number;
  opacity: number;
  layer: number;
  offset: number;
  wobble: number;
  wobbleSpeed: number;
}

interface EnergyRing {
  radius: number;
  width: number;
  speed: number;
  opacity: number;
  phase: number;
  color: string;
}

const STATE_CONFIGS: Record<OrbState, {
  primaryColor: [number, number, number];
  secondaryColor: [number, number, number];
  particleCount: number;
  rotationSpeed: number;
  pulseSpeed: number;
  pulseIntensity: number;
  glowIntensity: number;
  ringCount: number;
  turbulence: number;
  innerGlow: number;
}> = {
  idle: {
    primaryColor: [212, 175, 55],
    secondaryColor: [184, 134, 11],
    particleCount: 120,
    rotationSpeed: 0.3,
    pulseSpeed: 0.8,
    pulseIntensity: 0.15,
    glowIntensity: 0.6,
    ringCount: 3,
    turbulence: 0.2,
    innerGlow: 0.5,
  },
  listening: {
    primaryColor: [218, 165, 32],
    secondaryColor: [240, 200, 80],
    particleCount: 180,
    rotationSpeed: 0.6,
    pulseSpeed: 2.0,
    pulseIntensity: 0.4,
    glowIntensity: 0.7,
    ringCount: 5,
    turbulence: 0.4,
    innerGlow: 0.6,
  },
  thinking: {
    primaryColor: [180, 140, 40],
    secondaryColor: [212, 175, 55],
    particleCount: 200,
    rotationSpeed: 1.2,
    pulseSpeed: 1.5,
    pulseIntensity: 0.3,
    glowIntensity: 0.5,
    ringCount: 4,
    turbulence: 0.6,
    innerGlow: 0.4,
  },
  speaking: {
    primaryColor: [212, 175, 55],
    secondaryColor: [240, 200, 80],
    particleCount: 160,
    rotationSpeed: 0.5,
    pulseSpeed: 3.0,
    pulseIntensity: 0.5,
    glowIntensity: 0.8,
    ringCount: 4,
    turbulence: 0.3,
    innerGlow: 0.7,
  },
  happy: {
    primaryColor: [240, 200, 80],
    secondaryColor: [184, 134, 11],
    particleCount: 200,
    rotationSpeed: 0.8,
    pulseSpeed: 2.5,
    pulseIntensity: 0.35,
    glowIntensity: 0.7,
    ringCount: 5,
    turbulence: 0.3,
    innerGlow: 0.6,
  },
  alert: {
    primaryColor: [139, 30, 63],
    secondaryColor: [160, 26, 58],
    particleCount: 220,
    rotationSpeed: 1.5,
    pulseSpeed: 4.0,
    pulseIntensity: 0.5,
    glowIntensity: 0.9,
    ringCount: 6,
    turbulence: 0.8,
    innerGlow: 0.8,
  },
  sleeping: {
    primaryColor: [80, 65, 25],
    secondaryColor: [60, 50, 20],
    particleCount: 60,
    rotationSpeed: 0.1,
    pulseSpeed: 0.3,
    pulseIntensity: 0.1,
    glowIntensity: 0.2,
    ringCount: 2,
    turbulence: 0.05,
    innerGlow: 0.15,
  },
  processing: {
    primaryColor: [180, 140, 40],
    secondaryColor: [218, 165, 32],
    particleCount: 250,
    rotationSpeed: 2.0,
    pulseSpeed: 3.0,
    pulseIntensity: 0.4,
    glowIntensity: 0.7,
    ringCount: 6,
    turbulence: 0.5,
    innerGlow: 0.5,
  },
};

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpColor(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

export function CoreOrbCanvas({ state, amplitude, size, className, freqDataRef }: CoreOrbCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animRef = useRef<number>(0);
  const timeRef = useRef(0);
  const particlesRef = useRef<Particle[]>([]);
  const ringsRef = useRef<EnergyRing[]>([]);
  const currentConfigRef = useRef(STATE_CONFIGS.idle);
  const targetConfigRef = useRef(STATE_CONFIGS.idle);
  const transitionRef = useRef(1);

  const initParticles = useCallback((count: number) => {
    const particles: Particle[] = [];
    for (let i = 0; i < count; i++) {
      const layer = Math.floor(Math.random() * 3);
      const baseR = 0.25 + layer * 0.12 + Math.random() * 0.08;
      particles.push({
        angle: Math.random() * Math.PI * 2,
        radius: baseR,
        baseRadius: baseR,
        speed: (0.2 + Math.random() * 0.8) * (layer === 0 ? 1.5 : layer === 1 ? 1.0 : 0.6),
        size: 0.5 + Math.random() * 2.5,
        opacity: 0.3 + Math.random() * 0.7,
        layer,
        offset: Math.random() * Math.PI * 2,
        wobble: Math.random() * 0.05,
        wobbleSpeed: 0.5 + Math.random() * 2,
      });
    }
    return particles;
  }, []);

  const initRings = useCallback((count: number, primary: [number, number, number], secondary: [number, number, number]) => {
    const rings: EnergyRing[] = [];
    for (let i = 0; i < count; i++) {
      const t = i / Math.max(1, count - 1);
      const color = lerpColor(primary, secondary, t);
      rings.push({
        radius: 0.28 + i * 0.06,
        width: 1 + Math.random() * 1.5,
        speed: 0.3 + i * 0.15,
        opacity: 0.15 + (1 - t) * 0.25,
        phase: (i * Math.PI * 2) / count,
        color: `${Math.round(color[0])}, ${Math.round(color[1])}, ${Math.round(color[2])}`,
      });
    }
    return rings;
  }, []);

  useEffect(() => {
    targetConfigRef.current = STATE_CONFIGS[state] || STATE_CONFIGS.idle;
    transitionRef.current = 0;
  }, [state]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    const ctx = canvas.getContext("2d")!;
    ctx.scale(dpr, dpr);

    const config = STATE_CONFIGS[state];
    particlesRef.current = initParticles(config.particleCount);
    ringsRef.current = initRings(config.ringCount, config.primaryColor, config.secondaryColor);
    currentConfigRef.current = { ...config };

    const render = () => {
      timeRef.current += 0.016;
      const t = timeRef.current;

      if (transitionRef.current < 1) {
        transitionRef.current = Math.min(1, transitionRef.current + 0.02);
        const tr = transitionRef.current;
        const cur = currentConfigRef.current;
        const tgt = targetConfigRef.current;
        cur.primaryColor = lerpColor(cur.primaryColor, tgt.primaryColor, tr * 0.05);
        cur.secondaryColor = lerpColor(cur.secondaryColor, tgt.secondaryColor, tr * 0.05);
        cur.rotationSpeed = lerp(cur.rotationSpeed, tgt.rotationSpeed, tr * 0.03);
        cur.pulseSpeed = lerp(cur.pulseSpeed, tgt.pulseSpeed, tr * 0.03);
        cur.pulseIntensity = lerp(cur.pulseIntensity, tgt.pulseIntensity, tr * 0.03);
        cur.glowIntensity = lerp(cur.glowIntensity, tgt.glowIntensity, tr * 0.03);
        cur.turbulence = lerp(cur.turbulence, tgt.turbulence, tr * 0.03);
        cur.innerGlow = lerp(cur.innerGlow, tgt.innerGlow, tr * 0.03);
      }

      const cfg = currentConfigRef.current;
      const cx = size / 2;
      const cy = size / 2;
      const baseRadius = size * 0.35;
      const ampBoost = 1 + amplitude * 0.5;
      const pulse = Math.sin(t * cfg.pulseSpeed) * cfg.pulseIntensity;

      ctx.clearRect(0, 0, size, size);

      const outerGlow = ctx.createRadialGradient(cx, cy, baseRadius * 0.2, cx, cy, baseRadius * 1.6);
      const [pr, pg, pb] = cfg.primaryColor;
      const [sr2, sg2, sb2] = cfg.secondaryColor;
      outerGlow.addColorStop(0, `rgba(${pr}, ${pg}, ${pb}, ${cfg.innerGlow * 0.5 * ampBoost})`);
      outerGlow.addColorStop(0.3, `rgba(${sr2}, ${sg2}, ${sb2}, ${cfg.glowIntensity * 0.2 * ampBoost})`);
      outerGlow.addColorStop(0.6, `rgba(${pr}, ${pg}, ${pb}, ${cfg.glowIntensity * 0.1 * ampBoost})`);
      outerGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = outerGlow;
      ctx.fillRect(0, 0, size, size);

      const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, baseRadius * 0.5);
      coreGrad.addColorStop(0, `rgba(${pr}, ${pg}, ${pb}, ${cfg.innerGlow * (0.6 + pulse) * ampBoost})`);
      coreGrad.addColorStop(0.3, `rgba(${sr2}, ${sg2}, ${sb2}, ${cfg.innerGlow * 0.25})`);
      coreGrad.addColorStop(0.7, `rgba(${pr}, ${pg}, ${pb}, ${cfg.innerGlow * 0.08})`);
      coreGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius * 0.5, 0, Math.PI * 2);
      ctx.fill();

      for (const ring of ringsRef.current) {
        const r = ring.radius * size * (1 + pulse * 0.5) * ampBoost;
        const rotAngle = t * ring.speed;
        
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rotAngle);

        const tiltX = Math.sin(t * 0.3 + ring.phase) * 0.3;
        ctx.scale(1, 0.3 + Math.abs(Math.cos(t * 0.2 + ring.phase)) * 0.7);

        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${ring.color}, ${Math.min(1, ring.opacity * 1.8 * ampBoost)})`;
        ctx.lineWidth = ring.width * 1.3;
        ctx.shadowColor = `rgba(${ring.color}, ${Math.min(1, ring.opacity * 0.8)})`;
        ctx.shadowBlur = 12;
        ctx.stroke();
        ctx.restore();
      }

      for (const p of particlesRef.current) {
        p.angle += p.speed * cfg.rotationSpeed * 0.016;
        const wobbleOffset = Math.sin(t * p.wobbleSpeed + p.offset) * p.wobble * cfg.turbulence * 5;
        const r = (p.baseRadius + wobbleOffset + pulse * 0.03) * size * ampBoost;

        const verticalCompress = 0.4 + Math.abs(Math.sin(p.offset + t * 0.1)) * 0.6;
        const x = cx + Math.cos(p.angle) * r;
        const y = cy + Math.sin(p.angle) * r * verticalCompress;

        const colorT = (p.layer / 2);
        const color = lerpColor(cfg.primaryColor, cfg.secondaryColor, colorT);
        const [cr, cg, cb] = color;

        const pSize = p.size * (1 + amplitude * 0.3);
        
        ctx.beginPath();
        ctx.arc(x, y, pSize, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${Math.round(cr)}, ${Math.round(cg)}, ${Math.round(cb)}, ${Math.min(1, p.opacity * (0.85 + amplitude * 0.15))})`;
        ctx.shadowColor = `rgba(${Math.round(cr)}, ${Math.round(cg)}, ${Math.round(cb)}, 0.8)`;
        ctx.shadowBlur = pSize * 5;
        ctx.fill();
      }

      ctx.shadowBlur = 0;
      ctx.shadowColor = "transparent";

      if (state === "speaking" || (freqDataRef?.current && amplitude > 0.02)) {
        const freq = freqDataRef?.current;
        const barCount = 28;
        const maxBarHeight = baseRadius * 1.1;
        const barWidth = Math.max(1.2, (size * 0.62) / (barCount * 1.6));
        const spacing = (size * 0.62) / barCount;
        const startX = (size - spacing * (barCount - 1)) / 2;
        const [br, bg, bb] = cfg.secondaryColor;
        const [pr2, pg2, pb2] = cfg.primaryColor;

        for (let i = 0; i < barCount; i++) {
          let level: number;
          if (freq && freq.length > 0) {
            const mirrored = i < barCount / 2 ? barCount / 2 - 1 - i : i - barCount / 2;
            const idx = Math.min(freq.length - 1, Math.floor((mirrored / (barCount / 2)) * (freq.length * 0.55)));
            level = freq[idx] / 255;
          } else {
            const noise =
              Math.sin(t * 9 + i * 0.7) * 0.4 +
              Math.sin(t * 14 + i * 1.3) * 0.3 +
              Math.sin(t * 5.5 + i * 0.4) * 0.3;
            level = (noise * 0.5 + 0.5) * Math.max(amplitude, 0.15);
          }
          const env = Math.sin((i / (barCount - 1)) * Math.PI);
          const h = Math.max(2, level * env * maxBarHeight * (0.6 + amplitude * 1.2));
          const x = startX + i * spacing - barWidth / 2;
          const y = cy - h / 2;

          const grad = ctx.createLinearGradient(0, y, 0, y + h);
          grad.addColorStop(0, `rgba(${pr2}, ${pg2}, ${pb2}, ${0.85})`);
          grad.addColorStop(0.5, `rgba(${br}, ${bg}, ${bb}, 0.95)`);
          grad.addColorStop(1, `rgba(${pr2}, ${pg2}, ${pb2}, ${0.85})`);
          ctx.fillStyle = grad;
          ctx.shadowColor = `rgba(${br}, ${bg}, ${bb}, 0.7)`;
          ctx.shadowBlur = 8;
          const r = Math.min(barWidth / 2, 2);
          ctx.beginPath();
          if (typeof (ctx as any).roundRect === "function") {
            (ctx as any).roundRect(x, y, barWidth, h, r);
          } else {
            ctx.rect(x, y, barWidth, h);
          }
          ctx.fill();
        }
        ctx.shadowBlur = 0;
        ctx.shadowColor = "transparent";
      }

      if (amplitude > 0.1) {
        const waveCount = 8;
        const [sr, sg, sb] = cfg.secondaryColor;
        for (let i = 0; i < waveCount; i++) {
          const wAngle = (i / waveCount) * Math.PI * 2 + t * 2;
          const wR = baseRadius * (0.3 + amplitude * 0.3);
          const wX = cx + Math.cos(wAngle) * wR;
          const wY = cy + Math.sin(wAngle) * wR * 0.5;
          
          ctx.beginPath();
          ctx.arc(wX, wY, 1 + amplitude * 3, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${sr}, ${sg}, ${sb}, ${amplitude * 0.6})`;
          ctx.shadowColor = `rgba(${sr}, ${sg}, ${sb}, 0.4)`;
          ctx.shadowBlur = 10;
          ctx.fill();
        }
        ctx.shadowBlur = 0;
        ctx.shadowColor = "transparent";
      }

      animRef.current = requestAnimationFrame(render);
    };

    animRef.current = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(animRef.current);
    };
  }, [size, state, initParticles, initRings]);

  useEffect(() => {
    const cfg = currentConfigRef.current;
    cfg.pulseIntensity = STATE_CONFIGS[state].pulseIntensity * (1 + amplitude * 0.5);
  }, [amplitude, state]);

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      className={className}
      style={{ width: size, height: size }}
      data-testid="core-orb-canvas"
    />
  );
}
