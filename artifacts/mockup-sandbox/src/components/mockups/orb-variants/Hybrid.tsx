import { useEffect, useRef } from "react";
import "./_group.css";

export function Hybrid() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const SIZE = 240;
    canvas.width = SIZE * dpr;
    canvas.height = SIZE * dpr;
    canvas.style.width = SIZE + "px";
    canvas.style.height = SIZE + "px";
    canvas.style.filter = "blur(0.3px)";
    const ctx = canvas.getContext("2d")!;
    ctx.scale(dpr, dpr);

    const W = SIZE, H = SIZE, cx = W / 2, cy = H / 2;
    const R = W * 0.42;

    type P = { phi: number; theta: number; r: number; speed: number; offset: number };
    const N = 280;
    const particles: P[] = Array.from({ length: N }, () => ({
      phi: Math.random() * Math.PI * 2,
      theta: Math.acos(2 * Math.random() - 1),
      r: R * (0.78 + Math.random() * 0.24),
      speed: 0.003 + Math.random() * 0.005,
      offset: Math.random() * 1000,
    }));

    // simple 1D-ish noise via stacked sinus
    const noise = (x: number, y: number, t: number) =>
      Math.sin(x * 1.7 + t) * 0.5 +
      Math.sin(y * 2.3 - t * 1.1) * 0.3 +
      Math.sin((x + y) * 1.1 + t * 0.7) * 0.2;

    let raf = 0;
    let t = 0;
    const loop = () => {
      t++;
      ctx.clearRect(0, 0, W, H);

      // outer bloom-halo
      for (let i = 3; i >= 1; i--) {
        const g = ctx.createRadialGradient(cx, cy, R * 0.3, cx, cy, R * (0.8 + i * 0.25));
        g.addColorStop(0, `rgba(36,135,181,${0.18 / i})`);
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      }

      // svart kjerne-dybde
      const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.55);
      core.addColorStop(0, "rgba(0,0,0,0.97)");
      core.addColorStop(0.7, "rgba(0,5,12,0.6)");
      core.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = core;
      ctx.fillRect(0, 0, W, H);

      // partikler m/ noise-displacement
      const pts: { x: number; y: number; d: number; s: number; a: number }[] = [];
      for (const p of particles) {
        p.phi += p.speed;
        const nx = noise(Math.cos(p.phi), Math.sin(p.theta), t * 0.008 + p.offset) * 0.06;
        const x3 = Math.sin(p.theta) * Math.cos(p.phi);
        const y3 = Math.sin(p.theta) * Math.sin(p.phi);
        const z3 = Math.cos(p.theta);
        const depth = (z3 + 1) / 2;
        const rr = p.r * (1 + nx);
        pts.push({
          x: cx + x3 * rr,
          y: cy + y3 * rr * 0.95,
          d: depth,
          s: 1.2 + depth * 2.6,
          a: 0.3 + depth * 0.65,
        });
      }
      pts.sort((a, b) => a.d - b.d);

      ctx.globalCompositeOperation = "lighter";
      for (const p of pts) {
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.s * 3);
        g.addColorStop(0, `rgba(190,225,238,${p.a})`);
        g.addColorStop(0.5, `rgba(80,170,206,${p.a * 0.4})`);
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.s * 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalCompositeOperation = "source-over";

      // fresnel-rim
      const rim = ctx.createRadialGradient(cx, cy, R * 0.85, cx, cy, R * 1.05);
      rim.addColorStop(0, "rgba(0,0,0,0)");
      rim.addColorStop(0.5, "rgba(120,200,235,0.55)");
      rim.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = rim;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.05, 0, Math.PI * 2);
      ctx.fill();

      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="orb-stage">
      <div className="label">Variant D</div>
      <h2>Hybrid — Bloom + fresnel</h2>
      <div className="frame"><canvas ref={ref} /></div>
      <p className="desc">Vår partikkel-tilnærming forsterket med additive bloom-glød per partikkel, noise-drevet displacement og en fresnel-rim rundt sfæren. Beholder data-feel, mer fysisk dybde.</p>
    </div>
  );
}
