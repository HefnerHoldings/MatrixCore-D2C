import { useEffect, useRef } from "react";
import "./_group.css";

export function SiriWave() {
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

    const W = SIZE, H = SIZE;
    const cx = W / 2, cy = H / 2;
    const R = W * 0.42;

    const waves = [
      { color: "#5DC8E8", amp: 0.28, freq: 2.1, speed: 0.018, phase: 0 },
      { color: "#2487B5", amp: 0.22, freq: 2.6, speed: 0.022, phase: 1.4 },
      { color: "#106a85", amp: 0.18, freq: 1.7, speed: 0.014, phase: 2.7 },
      { color: "#0a3a4f", amp: 0.14, freq: 3.1, speed: 0.026, phase: 3.9 },
    ];

    let raf = 0;
    let t = 0;
    const loop = () => {
      t++;
      ctx.clearRect(0, 0, W, H);

      // halo
      const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.5);
      halo.addColorStop(0, "rgba(36,135,181,0.30)");
      halo.addColorStop(0.6, "rgba(16,106,133,0.10)");
      halo.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, W, H);

      // sphere bg disk
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.clip();

      const bg = ctx.createRadialGradient(cx, cy - R * 0.3, R * 0.1, cx, cy, R);
      bg.addColorStop(0, "#0d2a3a");
      bg.addColorStop(1, "#02101a");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // sinus-bølger horisontalt gjennom midten
      for (const w of waves) {
        ctx.beginPath();
        for (let x = -R; x <= R; x += 1) {
          // envelope: amplitudefall mot kantene
          const env = Math.sqrt(Math.max(0, 1 - (x / R) * (x / R)));
          const y = Math.sin((x / R) * Math.PI * w.freq + t * w.speed + w.phase) * w.amp * R * env;
          if (x === -R) ctx.moveTo(cx + x, cy + y);
          else ctx.lineTo(cx + x, cy + y);
        }
        for (let x = R; x >= -R; x -= 1) {
          const env = Math.sqrt(Math.max(0, 1 - (x / R) * (x / R)));
          const y = Math.sin((x / R) * Math.PI * w.freq + t * w.speed + w.phase) * w.amp * R * env;
          ctx.lineTo(cx + x, cy + y + 2);
        }
        ctx.closePath();
        const grad = ctx.createLinearGradient(cx - R, cy, cx + R, cy);
        grad.addColorStop(0, w.color + "00");
        grad.addColorStop(0.5, w.color + "cc");
        grad.addColorStop(1, w.color + "00");
        ctx.fillStyle = grad;
        ctx.globalCompositeOperation = "screen";
        ctx.fill();
      }
      ctx.globalCompositeOperation = "source-over";
      ctx.restore();

      // rim
      ctx.strokeStyle = "rgba(120,200,232,0.4)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.stroke();

      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="orb-stage">
      <div className="label">Variant C</div>
      <h2>Siri-bølge — Voice-stil</h2>
      <div className="frame"><canvas ref={ref} /></div>
      <p className="desc">Klassisk iOS9-Siri estetikk — fire sinus-bølger med ulike frekvenser stables i en disk. Føles mer som en stemme-assistent enn en data-orb.</p>
    </div>
  );
}
