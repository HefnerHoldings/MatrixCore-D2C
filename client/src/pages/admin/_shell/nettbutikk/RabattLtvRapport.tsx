import { NerveShell, nettbutikkNav, Card, ACCENTS } from "../shared/_shell";
import { HubTabs, RABATT_HUB_TABS } from "../shared/HubTabs";
import { useDiscountCodeLtvReport, formatCurrency } from "@/hooks/useAdminApi";
import i18n from "@/i18n";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("rabatt-ltv");

// Task #1966 — LTV-rapport per kode (R-4). Viser snitt-LTV blant
// kunder som har brukt en gitt kode, sammenlignet med snitt-LTV blant
// kunder som ALDRI har brukt en kode (baseline). Aggregatet
// oppdateres hver time fra `runHourlyTasks`.
export default function RabattLtvRapport() {
  const q = useDiscountCodeLtvReport();
  const data = q.data;
  const rows = data?.rows ?? [];
  return (
    <NerveShell
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Rabatter & gavekort", "LTV-rapport"]}
      pageTitle="Rabatt-koder — LTV-rapport (12 mnd)"
      pageSubtitle="Snitt-LTV og retention-rate blant kunder som har brukt en kode, vs baseline"
      activeHub="nettbutikk"
      nav={nav}
      accent={accent}
    >
      <HubTabs activeId="rabatt-ltv" tabs={RABATT_HUB_TABS} />
      <Card title={i18n.t("adminI18n.rabattLtvRapport.cardTitle", "Hvilke koder gir høyest livstidsverdi?")}>
        <div className="text-xs text-slate-500 mb-3" data-testid="text-ltv-generated-at">
          {data?.generatedAt
            ? `Sist oppdatert ${new Date(data.generatedAt).toLocaleString("nb-NO")} · vindu ${data.windowMonths ?? 12} mnd`
            : i18n.t("adminI18n.rabattLtvRapport.aggregatIkkeKjort", "Aggregat ikke kjørt enda — ny rapport kommer ved neste time-tick.")}
        </div>
        {q.isLoading ? (
          <div className="text-sm text-slate-500" data-testid="text-ltv-loading">Laster …</div>
        ) : rows.length === 0 ? (
          <div className="text-sm text-slate-500" data-testid="text-ltv-empty">{i18n.t("adminI18n.rabattLtvRapport.ingenInnlosninger", "Ingen innløsninger med kjent kunde-ID enda.")}</div>
        ) : (
          <div className="overflow-auto border border-slate-200 rounded">
            <table className="w-full text-xs" data-testid="table-ltv">
              <thead className="bg-slate-50">
                <tr>
                  <th className="text-left p-2">Kode</th>
                  <th className="text-right p-2">Kunder</th>
                  <th className="text-right p-2">Snitt-LTV (12 mnd)</th>
                  <th className="text-right p-2">Baseline</th>
                  <th className="text-right p-2">Uplift</th>
                  <th className="text-right p-2">Retention</th>
                  <th className="text-right p-2">Baseline retention</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.discountCodeId} className="border-t border-slate-100" data-testid={`row-ltv-${r.discountCodeId}`}>
                    <td className="p-2 font-mono">{r.code}</td>
                    <td className="p-2 text-right tabular-nums">{r.customers}</td>
                    <td className="p-2 text-right tabular-nums">{formatCurrency(r.avgLtvOre, "NOK")}</td>
                    <td className="p-2 text-right tabular-nums text-slate-500">{formatCurrency(r.baselineAvgLtvOre, "NOK")}</td>
                    <td className={`p-2 text-right tabular-nums font-medium ${r.upliftPct >= 0 ? "text-emerald-700" : "text-red-700"}`}>
                      {r.upliftPct >= 0 ? "+" : ""}{r.upliftPct} %
                    </td>
                    <td className="p-2 text-right tabular-nums" data-testid={`text-retention-${r.discountCodeId}`}>
                      {Math.round((r.retentionRate ?? 0) * 1000) / 10} %
                    </td>
                    <td className="p-2 text-right tabular-nums text-slate-500">
                      {Math.round((r.baselineRetentionRate ?? 0) * 1000) / 10} %
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </NerveShell>
  );
}
