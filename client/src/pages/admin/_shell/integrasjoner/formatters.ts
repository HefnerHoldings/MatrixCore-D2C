// Task #1019 — utskilte formatters fra Integrasjoner.tsx.

export function formatTriggeredAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return d.toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" });
  } catch {
    return d.toISOString();
  }
}

// Task #989 — formatér en varighet i ms som "12s", "4m 30s", "2t 15m"
// eller "3d 4t" så drift raskt kan se hvor lenge en alarm var aktiv
// uten å regne fra triggeredAt/resolvedAt.
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "–";
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) {
    const restSec = sec % 60;
    return restSec > 0 ? `${min}m ${restSec}s` : `${min}m`;
  }
  const hr = Math.floor(min / 60);
  if (hr < 24) {
    const restMin = min % 60;
    return restMin > 0 ? `${hr}t ${restMin}m` : `${hr}t`;
  }
  const day = Math.floor(hr / 24);
  const restHr = hr % 24;
  return restHr > 0 ? `${day}d ${restHr}t` : `${day}d`;
}

export function formatJson(value: unknown): string {
  if (value === null || value === undefined) return "—";
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function formatValue(v: unknown): string {
  if (v === undefined) return "undefined";
  if (v === null) return "null";
  if (typeof v === "string") return JSON.stringify(v);
  if (Array.isArray(v) || typeof v === "object") {
    const s = JSON.stringify(v);
    return s.length > 60 ? s.slice(0, 57) + "…" : s;
  }
  return String(v);
}

// Task #1011 — CSV-eksport for ukerapport. Norsk locale: BOM så Excel
// skjønner UTF-8, semikolon som separator og komma som desimal-skille.
export function csvEscapeNb(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? "" : String(value);
  if (/[;"\r\n]/.test(s) || s !== s.trim()) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}
export function formatSecondsNb(ms: number): string {
  const sec = Math.max(0, ms) / 1000;
  return sec.toFixed(1).replace(".", ",");
}
export function formatTimestampNb(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return d.toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" });
  } catch {
    return d.toISOString();
  }
}
