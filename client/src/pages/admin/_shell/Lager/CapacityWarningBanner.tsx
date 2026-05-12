import type { CapacityWarning } from "./types";
import i18n from "@/i18n";

// Task #1973 — Inline-banner som vises når PO-receipt eller transfer-receive
// dyttet et lager over registrert vekt-kapasitet.
export function CapacityWarningBanner({
  warning,
  onDismiss,
}: {
  warning: CapacityWarning;
  onDismiss: () => void;
}) {
  const overKg = (warning.overByGrams / 1000).toFixed(1);
  const totalKg = (warning.totalWeightG / 1000).toFixed(1);
  const capKg = warning.capacityWeightG != null ? (warning.capacityWeightG / 1000).toFixed(1) : "—";
  return (
    <div
      className="text-sm bg-rose-50 border border-rose-300 text-rose-800 px-3 py-2 mb-3 flex items-start gap-3"
      data-testid="banner-capacity-warning"
    >
      <span aria-hidden className="text-base leading-none mt-0.5">⚠</span>
      <div className="flex-1">
        <div className="font-medium">
          {i18n.t("adminI18n.capacityWarningBanner.kapasitetOverskredet", "Kapasitet overskredet på")} {warning.warehouseName}
        </div>
        <div className="text-xs mt-0.5">
          {totalKg} kg av {capKg} kg ({warning.percentUsedWeight ?? "—"} %) — over med {overKg} kg.
          {i18n.t("adminI18n.capacityWarningBanner.vurderOverforing", "Vurder overføring til annet lager.")}
        </div>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        className="text-rose-700 hover:text-rose-900 text-xs"
        data-testid="btn-dismiss-capacity-warning"
      >Lukk</button>
    </div>
  );
}
