import { useState, useEffect, useRef } from "react";

export interface HighlightItem {
  orbId: string;
  delay?: number;
  duration?: number;
}

interface HighlightRect {
  orbId: string;
  top: number;
  left: number;
  width: number;
  height: number;
  startTime: number;
  duration: number;
}

interface OrbHighlightOverlayProps {
  highlights: HighlightItem[];
  onHighlightElement?: (orbId: string, rect: DOMRect) => void;
  onAllDone?: () => void;
}

const DEFAULT_DURATION = 5000;
const PULSE_COUNT = 3;
const SCROLL_SETTLE_MS = 300;
const GOLD_COLOR = "#D4AF37";

export function OrbHighlightOverlay({ highlights, onHighlightElement, onAllDone }: OrbHighlightOverlayProps) {
  const [activeRects, setActiveRects] = useState<HighlightRect[]>([]);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const highlightsKeyRef = useRef("");
  const hasRectsRef = useRef(false);

  useEffect(() => {
    const key = highlights.map(h => h.orbId).join(",");
    if (key === highlightsKeyRef.current || highlights.length === 0) return;
    highlightsKeyRef.current = key;

    timersRef.current.forEach(t => clearTimeout(t));
    timersRef.current = [];
    setActiveRects([]);

    let cumulativeDelay = 0;
    let lastItemEnd = 0;

    for (let i = 0; i < highlights.length; i++) {
      const h = highlights[i];
      const itemDelay = h.delay ?? (i === 0 ? 0 : 1200);
      cumulativeDelay += itemDelay;
      const duration = h.duration ?? DEFAULT_DURATION;
      const itemStartTime = cumulativeDelay + SCROLL_SETTLE_MS;
      lastItemEnd = Math.max(lastItemEnd, itemStartTime + duration);

      const timer = setTimeout(() => {
        const el = document.querySelector(`[data-orb-id="${h.orbId}"]`);
        if (!el) return;

        el.scrollIntoView({ behavior: "smooth", block: "center" });

        const settleTimer = setTimeout(() => {
          const rect = el.getBoundingClientRect();

          if (onHighlightElement) {
            onHighlightElement(h.orbId, rect);
          }

          const newRect: HighlightRect = {
            orbId: h.orbId,
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
            startTime: Date.now(),
            duration,
          };

          setActiveRects(prev => [...prev, newRect]);

          const removeTimer = setTimeout(() => {
            setActiveRects(prev => prev.filter(r => r.orbId !== h.orbId));
          }, duration);
          timersRef.current.push(removeTimer);
        }, SCROLL_SETTLE_MS);
        timersRef.current.push(settleTimer);
      }, cumulativeDelay);
      timersRef.current.push(timer);
    }

    const doneTimer = setTimeout(() => {
      highlightsKeyRef.current = "";
      if (onAllDone) onAllDone();
    }, lastItemEnd + 200);
    timersRef.current.push(doneTimer);

    return () => {
      timersRef.current.forEach(t => clearTimeout(t));
      timersRef.current = [];
    };
  }, [highlights, onHighlightElement, onAllDone]);

  useEffect(() => {
    const hasRects = activeRects.length > 0;
    if (hasRects === hasRectsRef.current && !hasRects) return;
    hasRectsRef.current = hasRects;
    if (!hasRects) return;

    let frame: number;
    const update = () => {
      setActiveRects(prev => {
        const now = Date.now();
        return prev
          .filter(r => now - r.startTime < r.duration)
          .map(r => {
            const el = document.querySelector(`[data-orb-id="${r.orbId}"]`);
            if (!el) return r;
            const rect = el.getBoundingClientRect();
            return { ...r, top: rect.top, left: rect.left, width: rect.width, height: rect.height };
          });
      });
      frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [activeRects.length > 0]);

  if (activeRects.length === 0) return null;

  return (
    <>
      <style>{`
        @keyframes orbHighlightPulse {
          0% { box-shadow: 0 0 0 0 ${GOLD_COLOR}66, inset 0 0 0 0 ${GOLD_COLOR}11; opacity: 1; }
          25% { box-shadow: 0 0 12px 4px ${GOLD_COLOR}55, inset 0 0 8px 0 ${GOLD_COLOR}22; opacity: 1; }
          50% { box-shadow: 0 0 0 0 ${GOLD_COLOR}33, inset 0 0 0 0 ${GOLD_COLOR}11; opacity: 0.85; }
          75% { box-shadow: 0 0 12px 4px ${GOLD_COLOR}55, inset 0 0 8px 0 ${GOLD_COLOR}22; opacity: 1; }
          100% { box-shadow: 0 0 0 0 ${GOLD_COLOR}00, inset 0 0 0 0 ${GOLD_COLOR}00; opacity: 0; }
        }
      `}</style>
      <div
        style={{
          position: "fixed",
          inset: 0,
          pointerEvents: "none",
          zIndex: 9998,
        }}
        data-testid="orb-highlight-overlay"
      >
        {activeRects.map((r) => {
          const elapsed = Date.now() - r.startTime;
          const progress = Math.min(elapsed / r.duration, 1);
          const pulseDuration = r.duration / PULSE_COUNT;

          return (
            <div
              key={r.orbId}
              style={{
                position: "fixed",
                top: r.top - 4,
                left: r.left - 4,
                width: r.width + 8,
                height: r.height + 8,
                border: `2px solid ${GOLD_COLOR}`,
                borderRadius: 8,
                animation: `orbHighlightPulse ${pulseDuration}ms ease-in-out ${PULSE_COUNT}`,
                animationFillMode: "forwards",
                opacity: progress > 0.9 ? 1 - (progress - 0.9) * 10 : 1,
                transition: "top 0.1s, left 0.1s, width 0.1s, height 0.1s",
              }}
              data-testid={`orb-highlight-${r.orbId}`}
            />
          );
        })}
      </div>
    </>
  );
}
