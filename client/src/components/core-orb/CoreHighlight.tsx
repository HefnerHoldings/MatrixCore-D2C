import { useEffect, useState, useRef } from "react";

interface HighlightTarget {
  id: string;
  rect: DOMRect;
}

interface CoreHighlightProps {
  targets: HighlightTarget[];
  onComplete: () => void;
}

const HIGHLIGHT_DURATION = 3000;
const BLINK_SPEED = 1200;

export function CoreHighlight({ targets, onComplete }: CoreHighlightProps) {
  const [opacity, setOpacity] = useState(0);
  const [phase, setPhase] = useState(0);
  const startRef = useRef(performance.now());
  const animRef = useRef<number>(0);

  const completeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (targets.length === 0) return;

    if (completeTimerRef.current) {
      clearTimeout(completeTimerRef.current);
      completeTimerRef.current = null;
    }

    const animate = (now: number) => {
      const elapsed = now - startRef.current;

      if (elapsed > HIGHLIGHT_DURATION) {
        setOpacity(0);
        completeTimerRef.current = setTimeout(onComplete, 300);
        return;
      }

      const fadeIn = Math.min(elapsed / 400, 1);
      const fadeOut = elapsed > HIGHLIGHT_DURATION - 600 ? (HIGHLIGHT_DURATION - elapsed) / 600 : 1;
      const blink = 0.4 + Math.sin((elapsed / BLINK_SPEED) * Math.PI * 2) * 0.35;
      setOpacity(fadeIn * fadeOut * blink);
      setPhase(elapsed);

      animRef.current = requestAnimationFrame(animate);
    };

    startRef.current = performance.now();
    animRef.current = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(animRef.current);
      if (completeTimerRef.current) {
        clearTimeout(completeTimerRef.current);
        completeTimerRef.current = null;
      }
    };
  }, [targets, onComplete]);

  if (targets.length === 0) return null;

  return (
    <div className="fixed inset-0 z-[9998] pointer-events-none" data-testid="core-highlight-overlay">
      {targets.map((t) => {
        const padding = 6;
        const pulseScale = 1 + Math.sin((phase / BLINK_SPEED) * Math.PI * 2) * 0.02;
        return (
          <div
            key={t.id}
            style={{
              position: "absolute",
              left: t.rect.left - padding,
              top: t.rect.top - padding,
              width: t.rect.width + padding * 2,
              height: t.rect.height + padding * 2,
              borderRadius: 8,
              border: `2px solid rgba(100, 180, 255, ${opacity})`,
              boxShadow: `0 0 ${12 + Math.sin((phase / BLINK_SPEED) * Math.PI * 2) * 8}px rgba(100, 180, 255, ${opacity * 0.6}), inset 0 0 ${8 + Math.sin((phase / BLINK_SPEED) * Math.PI * 2) * 4}px rgba(100, 180, 255, ${opacity * 0.15})`,
              background: `rgba(100, 180, 255, ${opacity * 0.08})`,
              transform: `scale(${pulseScale})`,
              transformOrigin: "center center",
              transition: "opacity 0.15s ease-out",
            }}
          />
        );
      })}
    </div>
  );
}
