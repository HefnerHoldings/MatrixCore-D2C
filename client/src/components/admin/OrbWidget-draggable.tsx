import { useState, useEffect, useRef, useCallback } from "react";
import { DRAG_THRESHOLD, EDGE_PADDING, ORB_STORAGE_KEY, ORB_SIZE, getDefaultPosition } from "./OrbWidget-types";

export function useDraggableOrb(snapToEdge = true) {
  const [position, setPosition] = useState<{ x: number; y: number }>(() => {
    try {
      const saved = localStorage.getItem(ORB_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed.x === "number" && typeof parsed.y === "number") {
          return {
            x: Math.max(ORB_SIZE / 2, Math.min(window.innerWidth - ORB_SIZE / 2, parsed.x)),
            y: Math.max(ORB_SIZE / 2, Math.min(window.innerHeight - ORB_SIZE / 2, parsed.y)),
          };
        }
      }
    } catch {}
    return getDefaultPosition();
  });

  const isDraggingRef = useRef(false);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ cx: number; cy: number; ox: number; oy: number } | null>(null);
  const dragDeltaRef = useRef({ x: 0, y: 0 });
  const posRef = useRef(position);

  const targetRef = useRef<{ x: number; y: number } | null>(null);
  const springVelRef = useRef({ x: 0, y: 0 });
  const springFrameRef = useRef<number>(0);

  useEffect(() => { posRef.current = position; }, [position]);

  useEffect(() => {
    const timer = setTimeout(() => {
      try { localStorage.setItem(ORB_STORAGE_KEY, JSON.stringify(position)); } catch {}
    }, 500);
    return () => clearTimeout(timer);
  }, [position]);

  useEffect(() => {
    let active = true;
    const animate = () => {
      if (!active) return;
      const target = targetRef.current;
      if (target && !isDraggingRef.current) {
        const dx = target.x - posRef.current.x;
        const dy = target.y - posRef.current.y;
        springVelRef.current.x = (springVelRef.current.x + dx * 0.08) * 0.72;
        springVelRef.current.y = (springVelRef.current.y + dy * 0.08) * 0.72;
        const nx = posRef.current.x + springVelRef.current.x;
        const ny = posRef.current.y + springVelRef.current.y;
        setPosition({ x: nx, y: ny });
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 &&
            Math.abs(springVelRef.current.x) < 0.1 && Math.abs(springVelRef.current.y) < 0.1) {
          setPosition({ x: target.x, y: target.y });
          targetRef.current = null;
        }
      }
      springFrameRef.current = requestAnimationFrame(animate);
    };
    springFrameRef.current = requestAnimationFrame(animate);
    return () => { active = false; cancelAnimationFrame(springFrameRef.current); };
  }, []);

  const startDragTracking = useCallback((e: React.PointerEvent) => {
    dragStartRef.current = { cx: e.clientX, cy: e.clientY, ox: posRef.current.x, oy: posRef.current.y };
    isDraggingRef.current = false;
    setIsDragging(false);
    dragDeltaRef.current = { x: 0, y: 0 };
    targetRef.current = null;
  }, []);

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    if (!dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.cx;
    const dy = e.clientY - dragStartRef.current.cy;
    if (!isDraggingRef.current && Math.sqrt(dx * dx + dy * dy) > DRAG_THRESHOLD) {
      isDraggingRef.current = true;
      setIsDragging(true);
    }
    if (isDraggingRef.current) {
      const nx = Math.max(ORB_SIZE / 2, Math.min(window.innerWidth - ORB_SIZE / 2, dragStartRef.current.ox + dx));
      const ny = Math.max(ORB_SIZE / 2, Math.min(window.innerHeight - ORB_SIZE / 2, dragStartRef.current.oy + dy));
      setPosition({ x: nx, y: ny });
      dragDeltaRef.current = { x: dx * 0.08, y: dy * 0.08 };
    }
  }, []);

  const finishDrag = useCallback((): boolean => {
    const wasDragging = isDraggingRef.current;
    dragStartRef.current = null;
    dragDeltaRef.current = { x: 0, y: 0 };
    if (wasDragging) {
      isDraggingRef.current = false;
      setIsDragging(false);
      if (snapToEdge) {
        const snapX = posRef.current.x < window.innerWidth / 2
          ? EDGE_PADDING + ORB_SIZE / 2
          : window.innerWidth - EDGE_PADDING - ORB_SIZE / 2;
        const snapY = Math.max(ORB_SIZE / 2 + EDGE_PADDING, Math.min(window.innerHeight - ORB_SIZE / 2 - EDGE_PADDING, posRef.current.y));
        springVelRef.current = { x: 0, y: 0 };
        targetRef.current = { x: snapX, y: snapY };
      }
    }
    return wasDragging;
  }, []);

  const moveOrbTo = useCallback((x: number, y: number) => {
    springVelRef.current = { x: 0, y: 0 };
    targetRef.current = {
      x: Math.max(ORB_SIZE / 2, Math.min(window.innerWidth - ORB_SIZE / 2, x)),
      y: Math.max(ORB_SIZE / 2, Math.min(window.innerHeight - ORB_SIZE / 2, y)),
    };
  }, []);

  useEffect(() => {
    const handleResize = () => {
      setPosition(prev => ({
        x: Math.max(ORB_SIZE / 2, Math.min(window.innerWidth - ORB_SIZE / 2, prev.x)),
        y: Math.max(ORB_SIZE / 2, Math.min(window.innerHeight - ORB_SIZE / 2, prev.y)),
      }));
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  return { position, isDragging, isDraggingRef, dragDeltaRef, startDragTracking, handlePointerMove, finishDrag, moveOrbTo };
}
