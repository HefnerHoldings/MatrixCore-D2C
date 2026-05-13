import { useEffect, useRef } from "react";
import "./_group.css";

export function Current() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const SIZE = 240;
    canvas.width = SIZE * dpr;
    canvas.height = SIZE * dpr;
    canvas.style.width = SIZE + "px";
    canvas.style.height = SIZE + "px";
    const ctx = canvas.getContext("2d")!;
    ctx.scale(dpr, dpr);

    const W = SIZE, H = SIZE, cx = W / 2, cy = H / 2;
    const ringR = W * 0.42;

    type P = { phi: number; theta: number; r: number; speed: number };
    const N = 220;
    const particles: P[] = Array.from({ length: N }, () => ({
      phi: Math.random() * Math.PI * 2,
      theta: Math.acos(2 * Math.random() - 1),
      r: ringR * (0.65 + Math.random() * 0.35),
      speed: 0.0035 + Math.random() * 0.004,
    }));

    let raf = 0;
    let t = 0;
    const loop = () => {
      t++;
      ctx.clearRect(0, 0, W, H);

      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, ringR * 1.6);
      grad.addColorStop(0, "rgba(16,106,133,0.45)");
      grad.addColorStop(0.6, "rgba(36,135,181,0.12)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, ringR * 0.62);
      core.addColorStop(0, "rgba(0,0,0,0.95)");
      core.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = core;
      ctx.fillRect(0, 0, W, H);

      const pts: { x: number; y: number; d: number; s: number }[] = [];
      for (const p of particles) {
        p.phi += p.speed;
        p.theta += Math.sin(t * 0.005 + p.phi) * 0.003;
        const x3 = Math.sin(p.theta) * Math.cos(p.phi);
        const y3 = Math.sin(p.theta) * Math.sin(p.phi);
        const z3 = Math.cos(p.theta);
        const depth = (z3 + 1) / 2;
        const x = cx + x3 * p.r;
        const y = cy + y3 * p.r * 0.95;
        pts.push({ x, y, d: depth, s: 1.5 + depth * 3 });
      }
      pts.sort((a, b) => a.d - b.d);

      ctx.strokeStyle = "rgba(160,210,230,0.18)";
      ctx.lineWidth = 0.5;
      for (let i = 0; i < pts.length; i += 2) {
        for (let j = i + 1; j < Math.min(i + 8, pts.length); j++) {
          const dx = pts[i].x - pts[j].x, dy = pts[i].y - pts[j].y;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d < 28) {
            ctx.globalAlpha = (1 - d / 28) * 0.4 * pts[i].d;
            ctx.beginPath();
            ctx.moveTo(pts[i].x, pts[i].y);
            ctx.lineTo(pts[j].x, pts[j].y);
            ctx.stroke();
          }
        }
      }
      ctx.globalAlpha = 1;

      for (const p of pts) {
        ctx.fillStyle = `rgba(180,220,235,${0.25 + p.d * 0.65})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.s, 0, Math.PI * 2);
        ctx.fill();
      }

      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="orb-stage">
      <div className="label">Variant A</div>
      <h2>Current — Partikkel-sfære</h2>
      <div className="frame"><canvas ref={ref} /></div>
      <p className="desc">Canvas 2D, 220 sfæriske partikler med dybde-sortering, konstellasjons-linjer og svart kjerne. Vår nåværende implementasjon.</p>
    </div>
  );
}
