interface StatusBadgeProps {
  status: string;
  size?: "sm" | "md";
  customColors?: Record<string, string>;
}

const defaultColors: Record<string, string> = {
  ok: "bg-emerald-50 text-emerald-700 border-emerald-200",
  active: "bg-emerald-50 text-emerald-700 border-emerald-200",
  completed: "bg-emerald-50 text-emerald-700 border-emerald-200",
  published: "bg-emerald-50 text-emerald-700 border-emerald-200",
  godkjent: "bg-emerald-50 text-emerald-700 border-emerald-200",
  warning: "bg-amber-50 text-amber-700 border-amber-200",
  pending: "bg-amber-50 text-amber-700 border-amber-200",
  venter: "bg-amber-50 text-amber-700 border-amber-200",
  draft: "bg-stone-50 text-stone-600 border-stone-200",
  utkast: "bg-stone-50 text-stone-600 border-stone-200",
  inactive: "bg-stone-50 text-stone-500 border-stone-200",
  error: "bg-red-50 text-red-700 border-red-200",
  failed: "bg-red-50 text-red-700 border-red-200",
  avvist: "bg-red-50 text-red-700 border-red-200",
  cancelled: "bg-red-50 text-red-700 border-red-200",
  critical: "bg-red-50 text-red-700 border-red-200",
  kritisk: "bg-red-50 text-red-700 border-red-200",
  info: "bg-stone-50 text-stone-700 border-stone-200",
  ny: "bg-stone-50 text-stone-700 border-stone-200",
};

const statusLabels: Record<string, string> = {
  ok: "OK",
  active: "Aktiv",
  completed: "Fullført",
  published: "Publisert",
  warning: "Advarsel",
  pending: "Venter",
  draft: "Utkast",
  inactive: "Inaktiv",
  error: "Feil",
  failed: "Mislykket",
  cancelled: "Kansellert",
  critical: "Kritisk",
  info: "Info",
};

export function StatusBadge({ status, size = "sm", customColors }: StatusBadgeProps) {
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
    status === "ok" ? "bg-emerald-500" :
    status === "warning" ? "bg-amber-500" :
    status === "error" ? "bg-red-500" :
    "bg-stone-300";
  return <span className={`w-2 h-2 ${color} ${status === "ok" ? "animate-pulse" : ""}`} />;
}
