import { useCallback, useMemo } from "react";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, LineChart, Bars, Donut, Sparkline, ACCENTS, useNerveNavSelect } from "./_shell";
import { ChurnRisikoDetaljDrawerOverlay, ChurnRisikoRecord } from "./ChurnRisikoDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";
import {
  useCustomerStats,
  useCustomers,
  useMonthlyRevenue,
  formatNok,
  customerName,
  customerInitials,
  type CustomerRow,
} from "../../../hooks/useAdminApi";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("abo");

const MND_KORT = ["jan", "feb", "mar", "apr", "mai", "jun", "jul", "aug", "sep", "okt", "nov", "des"];

function StateNote({ children, testId, tone = "info" }: { children: React.ReactNode; testId: string; tone?: "info" | "warn" }) {
  const cls = tone === "warn"
    ? "bg-amber-50 border-amber-200 text-amber-800"
    : "bg-slate-50 border-slate-100 text-slate-500";
  return (
    <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>{children}</div>
  );
}

function customerToChurn(c: CustomerRow, idx: number): ChurnRisikoRecord {
  const score = Math.min(100, Math.round((c.fraudScore || 0) + (c.cancelledOrders || 0) * 12 + (c.rfmRecency != null && c.rfmRecency <= 1 ? 30 : 0)));
  const tone: ChurnRisikoRecord["tone"] = score >= 75 ? "crit" : score >= 55 ? "warn" : "info";
  const arsak = c.cancelledOrders > 0
    ? `${c.cancelledOrders} kansellert ordre`
    : c.rfmSegment === "at_risk"
      ? "RFM at_risk"
      : c.rfmSegment === "hibernating"
        ? "RFM hibernating"
        : "Lav aktivitet";
  return {
    id: c.id,
    navn: customerName(c),
    initialer: customerInitials(c),
    plan: c.rfmSegment || "—",
    siden: c.lastOrderAt ? new Date(c.lastOrderAt).toLocaleDateString("nb-NO") : "ukjent",
    risiko: score,
    tone,
    arsak,
    trend: [10, 8, 6, 4, 4, 3, 2],
    grep: tone === "crit" ? "Personlig oppfølging" : tone === "warn" ? "E-post + 10 % rabatt" : "Reaktiverings-flow",
  };
}

export default function AdminNerveVariantsCopy6efx0pQK() {
  const statsQ = useCustomerStats();
  const revenueQ = useMonthlyRevenue(12);
  const atRiskQ = useCustomers({ rfmSegment: "at_risk", limit: 10 });

  const churnRows = useMemo(() => (atRiskQ.data || []).map((c, i) => customerToChurn(c, i)), [atRiskQ.data]);

  const resolveChurn = useCallback((id: string): ChurnRisikoRecord | null => {
    return churnRows.find((r) => r.id === id) ?? null;
  }, [churnRows]);
  const [valgtChurn, setValgtChurn] = useOverlayParam<ChurnRisikoRecord>("churn", resolveChurn);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

  const stats = statsQ.data;
  const revenue = revenueQ.data;
  const totalActive = stats ? stats.total - stats.blocked : 0;
  const champions = stats?.champions ?? 0;
  const loyal = stats?.loyal ?? 0;
  const atRisk = stats?.atRisk ?? 0;

  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Abo-motor", "Hovedoversikt"]}
      pageTitle="Abonnements-motoren"
      pageSubtitle="MRR, kohort og fornyelsesstrøm — sanntid"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-export">↧ Eksporter</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-plan">+ Ny abo-plan</button>
        </>
      }
    >
      <StateNote tone="warn" testId="state-disclaimer-abo">
        Backend har ingen abonnement-tabell ennå — siden viser kunde-RFM som proxy. MRR/ARR-tall hentes fra månedlig omsetning og er ikke abonnement-spesifikk.
      </StateNote>

      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Kunde-status</div>
        <div className="text-sm text-slate-500 mt-0.5">
          {stats ? `${totalActive} aktive kunder · ${champions} champions · ${atRisk} at-risk` : "Henter kunde-statistikk…"}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="OMSETNING (MND)" value={revenue ? `${Math.round(revenue.current[revenue.current.length - 1] / 1000)}k` : "—"} sub="NOK siste fulle mnd" delta={revenue ? `${revenue.currentOrders[revenue.currentOrders.length - 1]} ordre` : "henter…"} deltaTone="up" icon="$" onClick={goto("rapport")} testId="kpi-mrr" />
        <KpiCard accent={accent} label="OMSETNING 12MND" value={revenue ? `${Math.round(revenue.current.reduce((s, n) => s + n, 0) / 1000)}k` : "—"} sub="NOK rullerende" delta={revenue ? `${revenue.currentOrders.reduce((s, n) => s + n, 0)} ordre` : "henter…"} deltaTone="up" icon="∑" onClick={goto("rapport")} testId="kpi-arr" />
        <KpiCard accent={accent} label="AKTIVE KUNDER" value={stats ? String(totalActive) : "—"} sub={stats ? `${stats.blocked} blokkert` : "—"} delta={stats ? `${champions} champions` : "henter…"} deltaTone="up" icon="◉" onClick={goto("kunder")} testId="kpi-aktive-abo" />
        <KpiCard accent={accent} label="AT-RISK" value={stats ? String(atRisk) : "—"} sub="RFM at_risk" delta={stats && totalActive > 0 ? `${Math.round((atRisk / totalActive) * 100)}%` : "—"} deltaTone="down" icon="↘" onClick={goto("kunder")} testId="kpi-churn" />
      </div>

      <AiInsightRow
        items={[
          { tone: revenue && revenue.current[revenue.current.length - 1] > revenue.previous[revenue.previous.length - 1] ? "mulighet" : "advarsel", label: "OMSETNING",
            text: revenue ? `${Math.round(revenue.current.reduce((s, n) => s + n, 0) / 1000)}k NOK siste 12 mnd` : "Henter omsetning…",
            sub: revenueQ.isError ? `Feil: ${(revenueQ.error as Error).message}` : "Bygg abonnement-pipeline for å øke gjenkjøp.",
            onClick: goto("rapport"), testId: "ai-insight-mrr" },
          { tone: champions > 0 ? "mulighet" : "advarsel", label: "CHAMPIONS",
            text: stats ? `${champions} champions kan flyttes til abo-pilot` : "Henter…",
            sub: "Champions har høy RFM-score — perfekt for første abo-utrulling.",
            onClick: goto("kunder"), testId: "ai-insight-oppgradering" },
          { tone: atRisk > 0 ? "advarsel" : "advarsel", label: "RISIKO",
            text: stats ? `${atRisk} kunder i at_risk-segment` : "Henter…",
            sub: "Send «Vi savner deg»-flow før vinduet lukkes.",
            onClick: goto("kunder"), testId: "ai-insight-risiko" },
        ]}
      />

      <div className="grid grid-cols-3 gap-4">
        <Card title="Omsetning siste 12 mnd" subtitle="kNOK · forrige år som referanse" className="col-span-2"
          action={<div className="flex gap-3 text-[11px] text-slate-500"><span className="flex items-center gap-1"><span className={`w-2 h-2 rounded-full ${accent.bg}`} />Inneværende</span><span className="flex items-center gap-1"><span className="w-2 h-2 bg-slate-300 rounded-full" />Forrige</span></div>}
        >
          {revenueQ.isLoading && <StateNote testId="state-rev-loading">Henter omsetning…</StateNote>}
          {revenueQ.isError && <StateNote testId="state-rev-error" tone="warn">Feil: {(revenueQ.error as Error).message}</StateNote>}
          {revenue && (
            <LineChart series={(revenue.current ?? []).map((v) => Math.round(v / 1000))} color={accent.hex} labels={(revenue.labels ?? []).map((l) => l.slice(0, 3))} />
          )}
        </Card>
        <Card title="RFM-fordeling" subtitle={stats ? `${totalActive} aktive` : "—"}>
          {statsQ.isLoading && <StateNote testId="state-rfm-loading">Henter…</StateNote>}
          {statsQ.isError && <StateNote testId="state-rfm-error" tone="warn">Feil: {(statsQ.error as Error).message}</StateNote>}
          {stats && (
            <>
              <div className="flex justify-center"><Donut value={totalActive > 0 ? Math.round((champions / totalActive) * 100) : 0} label={`${totalActive > 0 ? Math.round((champions / totalActive) * 100) : 0}%`} sub="CHAMPIONS" color={accent.hex} /></div>
              <ul className="text-[12px] mt-3 space-y-1.5">
                {[
                  { c: "bg-emerald-700", l: "Champions", v: champions },
                  { c: accent.bg, l: "Loyal", v: loyal },
                  { c: "bg-amber-500", l: "At-risk", v: atRisk },
                  { c: "bg-slate-400", l: "Blokkert", v: stats.blocked },
                ].map((s, i) => (
                  <li key={i} className="flex items-center justify-between">
                    <span className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full ${s.c}`} />{s.l}</span>
                    <span className="text-slate-500 tabular-nums">{s.v}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <Card title="Omsetnings-trend" subtitle="Siste 12 mnd (kNOK)" className="col-span-1">
          {revenue && <Bars data={(revenue.current ?? []).map((v) => Math.round(v / 1000))} color={accent.hex} labels={(revenue.labels ?? []).map((l) => l.slice(0, 1))} highlight={revenue.current.length - 1} height={140} />}
          {revenue && <div className="text-[11px] text-slate-500 text-center mt-2">Siste mnd: <span className="font-semibold text-slate-800">{Math.round(revenue.current[revenue.current.length - 1] / 1000)}k</span></div>}
        </Card>
        <Card title="Ordre-tilvekst" subtitle="Siste 12 mnd" className="col-span-1">
          {revenue && <Bars data={revenue.currentOrders} color={accent.hex} labels={(revenue.labels ?? []).map((l) => l.slice(0, 1))} highlight={revenue.currentOrders.length - 1} height={140} />}
          {revenue && <div className="text-[11px] text-slate-500 text-center mt-2">Siste mnd: <span className="font-semibold text-slate-800">{revenue.currentOrders[revenue.currentOrders.length - 1]}</span> ordre</div>}
        </Card>
        <Card title="Backend-status" subtitle="Abonnement-pipeline">
          <ul className="space-y-2 text-[12px] text-slate-600">
            <li className="flex items-center justify-between"><span>Subscription-tabell</span><span className="text-rose-600 font-semibold">Mangler</span></li>
            <li className="flex items-center justify-between"><span>MRR-beregning</span><span className="text-rose-600 font-semibold">Mangler</span></li>
            <li className="flex items-center justify-between"><span>Auto-fornying</span><span className="text-rose-600 font-semibold">Mangler</span></li>
            <li className="flex items-center justify-between"><span>Kunde-RFM</span><span className="text-emerald-600 font-semibold">OK</span></li>
            <li className="flex items-center justify-between"><span>Månedlig omsetning</span><span className="text-emerald-600 font-semibold">OK</span></li>
          </ul>
          <div className="text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">Bygg subscription-tabell for full MRR-funksjonalitet.</div>
        </Card>
      </div>

      <Card title="At-risk-kunder — prioritert oppfølging" subtitle={atRiskQ.isSuccess ? `${churnRows.length} kunder fra RFM at_risk` : "Henter…"}
        action={<button className={`text-[11px] ${accent.text}`} onClick={goto("kunder")}>Se alle kunder →</button>}
      >
        {atRiskQ.isLoading && <StateNote testId="state-churn-loading">Henter…</StateNote>}
        {atRiskQ.isError && <StateNote testId="state-churn-error" tone="warn">Feil: {(atRiskQ.error as Error).message}</StateNote>}
        {atRiskQ.isSuccess && churnRows.length === 0 && <StateNote testId="state-churn-empty">Ingen kunder i at_risk-segment.</StateNote>}
        {churnRows.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Kunde</th>
                <th className="text-left">RFM-segment</th>
                <th className="text-right">Sist ordre</th>
                <th className="text-right">Risiko-score</th>
                <th className="text-right">Hovedårsak</th>
                <th className="text-right">Bruks-trend</th>
                <th className="text-right">Anbefalt grep</th>
              </tr>
            </thead>
            <tbody>
              {(churnRows ?? []).map((r) => (
                <tr
                  key={r.id}
                  className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50 focus:outline-none focus:bg-slate-100 transition"
                  onClick={() => setValgtChurn(r, r.id)}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setValgtChurn(r, r.id); } }}
                  role="button"
                  tabIndex={0}
                  aria-label={`Åpne risiko-detaljer for ${r.navn}`}
                  data-testid={`row-churn-${r.id}`}
                >
                  <td className="py-2.5">
                    <div className="flex items-center gap-2">
                      <div className={`w-7 h-7 rounded-full ${accent.bg} text-white text-[10px] grid place-items-center font-semibold`}>{r.initialer}</div>
                      <span className="font-medium text-slate-800">{r.navn}</span>
                    </div>
                  </td>
                  <td className="text-slate-500">{r.plan}</td>
                  <td className="text-right text-slate-500">{r.siden}</td>
                  <td className="text-right">
                    <span className={`font-semibold tabular-nums ${r.tone === "crit" ? "text-rose-600" : r.tone === "warn" ? "text-amber-600" : "text-blue-600"}`}>{r.risiko}</span>
                  </td>
                  <td className="text-right text-[11px] text-slate-600">{r.arsak}</td>
                  <td className="text-right"><div className="inline-block"><Sparkline data={r.trend} color="#F43F5E" /></div></td>
                  <td className="text-right text-[11px]">{r.grep}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </NerveShell>
    {valgtChurn && <ChurnRisikoDetaljDrawerOverlay record={valgtChurn} onClose={() => setValgtChurn(null)} />}
    </>
  );
}
