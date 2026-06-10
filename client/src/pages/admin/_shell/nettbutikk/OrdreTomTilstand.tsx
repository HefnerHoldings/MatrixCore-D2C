import { useTranslation } from "react-i18next";
import { NerveShell, nettbutikkNav, Card, ACCENTS } from "../shared/_shell";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("ordre");

export default function OrdreTomTilstand() {
  const { t } = useTranslation();

  const filtre: { label: string; verdi: string; key: string }[] = [
    { key: "status",  label: t("orders.emptyState.filterLabels.status"),  verdi: t("orders.emptyState.filterValues.new") },
    { key: "date",    label: t("orders.emptyState.filterLabels.date"),    verdi: t("orders.emptyState.filterValues.last7days") },
    { key: "payment", label: t("orders.emptyState.filterLabels.payment"), verdi: t("orders.emptyState.filterValues.vipps") },
  ];

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={[t("orders.crumbStore"), t("orders.crumbOrders")]}
      pageTitle={t("orders.pageTitle")}
      pageSubtitle={t("orders.emptyState.subtitleStats")}
      nav={nav}
      accent={accent}
      headerActions={
        <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-ny-ordre">{t("orders.emptyState.newManualOrder")}</button>
      }
    >
      <Card title={t("orders.emptyState.filterCardTitle")} subtitle={t("orders.emptyState.filterCardSubtitle")}>
        <div className="flex flex-wrap gap-2">
          {filtre.map((f) => (
            <button
              key={f.key}
              className={`text-[12px] px-3 py-1.5 rounded-full border ${accent.soft} ${accent.text} border-transparent flex items-center gap-2 font-medium`}
              data-testid={`chip-aktiv-filter-${f.key}`}
            >
              <span className="text-slate-500 font-normal">{f.label}:</span> {f.verdi} ●
            </button>
          ))}
        </div>
      </Card>

      <div className="bg-white rounded-lg border border-slate-200 grid place-items-center text-center px-8" style={{ minHeight: "60vh" }}>
        <div className="max-w-md">
          <div className="mx-auto w-20 h-20 rounded-full bg-slate-100 grid place-items-center text-slate-400 text-3xl mb-5">✎</div>
          <div className="text-lg font-semibold text-slate-900" data-testid="text-tom-tilstand-tittel">{t("orders.emptyState.title")}</div>
          <div className="text-sm text-slate-500 mt-2">{t("orders.emptyState.description")}</div>
          <div className="flex justify-center gap-2 mt-6">
            <button className="text-sm border border-slate-200 rounded-md px-4 py-2 hover:bg-slate-50" data-testid="btn-fjern-alle-filtre">{t("orders.emptyState.removeAllFilters")}</button>
            <button className={`text-sm ${accent.bg} text-white rounded-md px-4 py-2`} data-testid="btn-opprett-ordre">{t("orders.emptyState.createManually")}</button>
          </div>
        </div>
      </div>
    </NerveShell>
  );
}
