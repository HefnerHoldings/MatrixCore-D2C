// Lokal kopi av `formatKr` fra admin-shellet (`client/src/lib/admin-utils.ts`).
// Holdes inline her så portal-bundlen ikke trekker inn admin-utils
// (Task #541 — full bundle-uavhengighet).
export function formatKr(value: number | undefined | null): string {
  if (value == null || isNaN(value)) return "0 kr";
  return (
    value.toLocaleString("nb-NO", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }) + " kr"
  );
}
