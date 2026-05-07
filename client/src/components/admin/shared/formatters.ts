export function fmt(n: number | null | undefined): string {
  if (n == null || isNaN(n)) return "0";
  return n.toLocaleString("nb-NO");
}


export function fmtPercent(n: number | null | undefined): string {
  if (n == null || isNaN(n)) return "0%";
  return `${n.toFixed(1)}%`;
}

// Task #1672 — Tidsstempler i admin-UIet respekterer brukerens valgte
// tidssone og datoformat (Mine preferanser-kortet i Innstillinger).
// Default forblir `dd.MM.yyyy` i `Europe/Oslo` så eksisterende oppsett
// fungerer uendret for brukere uten lagrede valg.
import { formatAdminDate } from "@/lib/admin-display-preferences";

export function fmtDate(d: string | Date | null | undefined): string {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  if (Number.isNaN(date.getTime())) return "—";
  return formatAdminDate(date);
}

export function fmtDateTime(d: string | Date | null | undefined): string {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  if (Number.isNaN(date.getTime())) return "—";
  return formatAdminDate(date, { withTime: true });
}

export function fmtTime(seconds: number | null | undefined): string {
  if (seconds == null || isNaN(seconds)) return "0s";
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return `${h}t ${m}m`;
}

export function fmtCompact(n: number | null | undefined): string {
  if (n == null || isNaN(n)) return "0";
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return fmt(n);
}

export function pctChange(current: number, previous: number): number | null {
  if (previous === 0) return current > 0 ? 100 : null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export function pageName(url: string): string {
  const map: Record<string, string> = {
    "/": "Forside",
    "/teknologi": "Teknologi",
    "/ingredienser": "Ingredienser",
    "/virkestoffer": "Virkestoffer",
    "/fordeler": "Fordeler",
    "/slik-fungerer-det": "Slik fungerer det",
    "/maksimal-opptak": "Maksimalt opptak",
    "/bestill": "Bestilling",
    "/takk": "Takk-side",
    "/historier": "Historier",
    "/support": "Support",
    "/kundeservice": "Kundeservice",
  };
  return map[url] || url;
}
