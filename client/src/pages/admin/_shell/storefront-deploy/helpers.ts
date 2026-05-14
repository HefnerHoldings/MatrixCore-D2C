// Task #2266 — Hjelpere som brukes på tvers av StorefrontDeploy-panelene.
import type { TimelineFilter } from "./types";

export function classifyTimelineAction(action: string): Exclude<TimelineFilter, "all"> {
  if (action.includes("restart")) return "restart";
  if (action.includes("test")) return "test";
  if (action.includes("health")) return "health";
  return "config";
}

export function canRollbackAction(action: string): boolean {
  return (
    action === "storefront_deploy.update" ||
    action === "storefront_deploy.rollback"
  );
}

export function formatTime(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("nb-NO");
  } catch {
    return iso;
  }
}

export function formatRelative(iso: string | null): string {
  if (!iso) return "aldri";
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "—";
  const diff = Date.now() - then;
  if (diff < 0) return "nå";
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return `${sec} sek siden`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} ${min === 1 ? "minutt" : "minutter"} siden`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} ${hr === 1 ? "time" : "timer"} siden`;
  const d = Math.floor(hr / 24);
  if (d < 30) return `${d} ${d === 1 ? "dag" : "dager"} siden`;
  const mo = Math.floor(d / 30);
  if (mo < 12) return `${mo} ${mo === 1 ? "måned" : "måneder"} siden`;
  const yr = Math.floor(mo / 12);
  return `${yr} ${yr === 1 ? "år" : "år"} siden`;
}

export function makeContactId(): string {
  return `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
