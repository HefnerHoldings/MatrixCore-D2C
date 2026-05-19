import type { ReactNode } from "react";
import type { ArticleSummary } from "@/hooks/useAdminApi";
import i18n from "@/i18n";

export function StateNote({ children, testId }: { children: ReactNode; testId: string }) {
  return (
    <div
      className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded"
      data-testid={testId}
    >
      {children}
    </div>
  );
}

export function ErrorNote({ message, testId }: { message: string; testId: string }) {
  return (
    <div
      className="text-[12px] text-rose-700 px-3 py-2 bg-rose-50 border border-rose-200 rounded"
      data-testid={testId}
    >
      {message}
    </div>
  );
}

export const mndShort = ["Jan", "Feb", "Mar", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Des"];
export const getDayLabels = (): Record<string, string> => ({
  mon: "Man",
  tue: "Tir",
  wed: "Ons",
  thu: "Tor",
  fri: "Fre",
  sat: i18n.t("adminI18n.innholdsStudioHelpers.sat", "L\u00f8r"),
  sun: i18n.t("adminI18n.innholdsStudioHelpers.sun", "S\u00f8n"),
});
export const donutPalette = [
  "bg-violet-500",
  "bg-violet-400",
  "bg-blue-500",
  "bg-amber-500",
  "bg-emerald-500",
  "bg-rose-500",
  "bg-slate-400",
];

export function reviewStatus(a: ArticleSummary): {
  tone: "ok" | "warn" | "crit" | "info" | "neutral";
  label: string;
} {
  switch (a.status) {
    case "draft":
      return { tone: "neutral", label: "Utkast" };
    case "in_review":
    case "review":
      return { tone: "warn", label: "Til review" };
    case "scheduled":
      return { tone: "info", label: "Planlagt" };
    case "published":
      return { tone: "ok", label: "Publisert" };
    case "failed":
      return { tone: "crit", label: "Feilet" };
    default:
      return { tone: "neutral", label: a.status };
  }
}

export function formatNumber(n: number): string {
  if (n >= 1000) {
    return (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, "") + "k";
  }
  return String(n);
}

export function formatMinutes(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m > 0 ? `${h}t ${m}m` : `${h}t`;
}

export function formatRevertWindow(ms: number): string {
  const min = Math.max(0, Math.round(ms / 60000));
  if (min < 60) return `${min} min igjen`;
  return `${Math.floor(min / 60)}t ${min % 60}m igjen`;
}

export function riskLabel(r: "missing_hero" | "missing_sources" | "missing_factcheck"): string {
  switch (r) {
    case "missing_hero":
      return "hero-bilde";
    case "missing_sources":
      return "kilder";
    case "missing_factcheck":
      return "faktasjekk";
  }
}
