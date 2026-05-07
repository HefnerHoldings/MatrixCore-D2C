import { useTranslation } from "react-i18next";

interface StatusBadgeProps {
  status: string;
  size?: "sm" | "md";
  customColors?: Record<string, string>;
}

const defaultColors: Record<string, string> = {
  ok: "bg-stone-50 text-stone-700 border-stone-200",
  active: "bg-stone-50 text-stone-700 border-stone-200",
  completed: "bg-stone-50 text-stone-700 border-stone-200",
  published: "bg-stone-50 text-stone-700 border-stone-200",
  godkjent: "bg-stone-50 text-stone-700 border-stone-200",
  warning: "bg-stone-50 text-stone-600 border-stone-200",
  pending: "bg-stone-50 text-stone-600 border-stone-200",
  venter: "bg-stone-50 text-stone-600 border-stone-200",
  draft: "bg-stone-50 text-stone-600 border-stone-200",
  utkast: "bg-stone-50 text-stone-600 border-stone-200",
  inactive: "bg-stone-50 text-stone-500 border-stone-200",
  error: "bg-stone-50 text-stone-600 border-stone-200",
  failed: "bg-stone-50 text-stone-600 border-stone-200",
  avvist: "bg-stone-50 text-stone-600 border-stone-200",
  cancelled: "bg-stone-50 text-stone-600 border-stone-200",
  critical: "bg-stone-50 text-stone-600 border-stone-200",
  kritisk: "bg-stone-50 text-stone-600 border-stone-200",
  info: "bg-stone-50 text-stone-700 border-stone-200",
  ny: "bg-stone-50 text-stone-700 border-stone-200",
};

export function StatusBadge({ status, size = "sm", customColors }: StatusBadgeProps) {
  const { t } = useTranslation();

  const statusLabels: Record<string, string> = {
    ok: "OK",
    active: t("common.active", "Aktiv"),
    completed: t("shared.statusBadge.completed", t("statusBadge:fullfoert")),
    published: t("common.published", "Publisert"),
    warning: t("common.warning", "Advarsel"),
    pending: t("shared.statusBadge.pending", "Venter"),
    draft: t("common.draft", "Utkast"),
    inactive: t("common.inactive", "Inaktiv"),
    error: t("common.error", "Feil"),
    failed: t("shared.statusBadge.failed", "Mislykket"),
    cancelled: t("shared.statusBadge.cancelled", "Kansellert"),
    critical: t("shared.statusBadge.critical", "Kritisk"),
    info: "Info",
  };

  const colors = customColors || defaultColors;
  const colorClass = colors[status.toLowerCase()] || "bg-stone-50 text-stone-600 border-stone-200";
  const label = statusLabels[status.toLowerCase()] || status;
  const sizeClass = size === "sm" ? "px-2 py-0.5 text-[10px]" : "px-2.5 py-1 text-xs";

  return (
    <span className={`inline-flex items-center font-medium border ${colorClass} ${sizeClass}`}>
      {label}
    </span>
  );
}

export function StatusDot({ status }: { status: string }) {
  const color =
    status === "ok" ? "bg-stone-500" :
    status === "warning" ? "bg-stone-500" :
    status === "error" ? "bg-stone-500" :
    "bg-stone-300";
  return <span className={`w-2 h-2 ${color} ${status === "ok" ? "animate-pulse" : ""}`} />;
}
