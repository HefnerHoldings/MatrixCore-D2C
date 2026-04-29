import { useCallback, useMemo } from "react";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, LineChart, Bars, Donut, Sparkline, ACCENTS, useNerveNavSelect } from "./_shell";
import { ChurnRisikoDetaljDrawerOverlay, ChurnRisikoRecord } from "./ChurnRisikoDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";
import {
  useCustomerStats,
  useMonthlyRevenue,
  useSubscriptionStats,
  useAtRiskSubscriptions,
  formatNok,
  type AtRiskSubscriptionRow,
} from "@/hooks/useAdminApi";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("abo");

function StateNote({ children, testId, tone = "info" }: { children: React.ReactNode; testId: string; tone?: "info" | "warn" }) {
  const cls = tone === "warn"
    ? "bg-amber-50 border-amber-200 text-amber-800"
    : "bg-slate-50 border-slate-100 text-slate-500";
  return (
    <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>{children}</div>
  );
}

function subName(s: AtRiskSubscriptionRow): string {
  const fn = (s.firstName || "").trim();
  const ln = (s.lastName || "").trim();
  const full = `${fn} ${ln}`.trim();
  if (full) return full;
  if (s.email) return s.email;
  if (s.phone) return s.phone;
  return "Ukjent kunde";
}

function subInitials(s: AtRiskSubscriptionRow): string {
  const fn = (s.firstName || "").trim();
  const ln = (s.lastName || "").trim();
  const a = fn.charAt(0).toUpperCase();
  const b = ln.charAt(0).toUpperCase();
  if (a || b) return `${a}${b}`;
  if (s.email) return s.email.charAt(0).toUpperCase();
  if (s.phone) return s.phone.slice(-2);
  return "??";
}

function subToChurn(s: AtRiskSubscriptionRow): ChurnRisikoRecord {
  const daysSinceCancel = s.cancelledDate ? Math.floor((Date.now() - new Date(s.cancelledDate).getTime()) / 86400000) : null;
  const score = s.status === "on-hold" ? 90
    : s.cancelAtPeriodEnd ? 75
    : s.status === "paused" ? 55
    : s.status === "pending-cancel" ? 80
    : daysSinceCancel != null && daysSinceCancel <= 7 ? 70
    : 45;
  const tone: ChurnRisikoRecord["tone"] = score >= 75 ? "crit" : score >= 55 ? "warn" : "info";
  const arsak = s.status === "on-hold" ? "Mislykket fornying — fakturahold"
    : s.cancelAtPeriodEnd ? "Sagt opp — løper ut etter neste periode"
    : s.status === "paused" ? "Pauset av kunden"
    : s.status === "pending-cancel" ? "Avventer kansellering"
    : daysSinceCancel != null ? `Kansellert for ${daysSinceCancel} dager siden`
    : "Avvik i abonnement";
  const periode = s.billingPeriod === "month" ? "Mnd" : s.billingPeriod === "year" ? "År" : s.billingPeriod === "week" ? "Uke" : "—";
  const nokVal = s.recurringAmount != null ? Math.round(s.recurringAmount / 100) : 0;
  const grep = s.status === "on-hold" ? "Manuell betalingsforsøk"
    : s.cancelAtPeriodEnd ? "Win-back: 15 % rabatt"
    : s.status === "paused" ? "Fornyings-påminnelse"
    : "Personlig oppfølging";
  return {
    id: s.id,
    navn: subName(s),
    initialer: subInitials(s),
    plan: s.planId ? `Plan ${s.planId.slice(0, 6)}` : `${periode} · ${formatNok(nokVal)} kr`,
    siden: s.cancelledDate
      ? new Date(s.cancelledDate).toLocaleDateString("nb-NO")
      : s.nextBillingAt
        ? `Neste: ${new Date(s.nextBillingAt).toLocaleDateString("nb-NO")}`
        : s.startDate
          ? `Start: ${new Date(s.startDate).toLocaleDateString("nb-NO")}`
          : "—",
    risiko: score,
    tone,
    arsak,
    trend: [10, 8, 6, 4, 4, 3, 2],
    grep,
  };
}

function statusLabel(s: string): string {
  switch (s) {
    case "active": return "Aktiv";
    case "on-hold": return "Fakturahold";
    case "paused": return "Pauset";
    case "pending-cancel": return "Avventer oppsigelse";
    case "cancelled": return "Kansellert";
    case "expired": return "Utløpt";
    default: return s;
  }
}

function oreToK(ore: number): number {
  return Math.round(ore / 100 / 1000);
}

export default function AbonnementsMotoren() {
  const subStatsQ = useSubscriptionStats();
  const customerStatsQ = useCustomerStats();
  const revenueQ = useMonthlyRevenue(12);
  const atRiskQ = useAtRiskSubscriptions(10);

  const churnRows = useMemo(() => (atRiskQ.data || []).map((s) => subToChurn(s)), [atRiskQ.data]);

  const resolveChurn = useCallback((id: string): ChurnRisikoRecord | null => {
    return churnRows.find((r) => r.id === id) ?? null;
  }, [churnRows]);
  const [valgtChurn, setValgtChurn] = useOverlayParam<ChurnRisikoRecord>("churn", resolveChurn);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

  const subs = subStatsQ.data;
  const customerStats = customerStatsQ.data;
  const revenue = revenueQ.data;

  const mrrK = subs ? oreToK(subs.mrrOre) : 0;
  const arrK = subs ? oreToK(subs.arrOre) : 0;
  const expectedK = subs ? oreToK(subs.expectedNext30DaysOre) : 0;
  const champions = customerStats?.champions ?? 0;
  const loyal = customerStats?.loyal ?? 0;

  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Abo-motor", "Hovedoversikt"]}
      pageTitle="Abonnements-motoren"
      pageSubtitle="MRR, fornying og at-risk — sanntid fra abonnement-tabellen"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-export">↧ Eksporter</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-plan">+ Ny abo-plan</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Abonnement-status</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-page-subtitle">
          {subs
            ? `${subs.active} aktive · ${subs.paused} pauset · ${subs.onHold} fakturahold · ${subs.churned30d} churn (30 d)`
            : "Henter abonnement-statistikk…"}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard
          accent={accent}
          label="MRR"
          value={subs ? `${formatNok(mrrK)}k` : "—"}
          sub="NOK månedlig (aktive)"
          delta={subs ? `${subs.active} abo` : "henter…"}
          deltaTone={subs && subs.mrrOre > 0 ? "up" : "flat"}
          icon="$"
          onClick={goto("rapport")}
          testId="kpi-mrr"
        />
        <KpiCard
          accent={accent}
          label="ARR"
          value={subs ? `${formatNok(arrK)}k` : "—"}
          sub="NOK årlig (MRR × 12)"
          delta={subs && subs.expectedNext30DaysOre > 0 ? `${formatNok(expectedK)}k neste 30 d` : "ingen forventede"}
          deltaTone="up"
          icon="∑"
          onClick={goto("rapport")}
          testId="kpi-arr"
        />
        <KpiCard
          accent={accent}
          label="AKTIVE ABO"
          value={subs ? String(subs.active) : "—"}
          sub={subs ? `${subs.cancelAtPeriodEnd} oppsagt v/period-slutt` : "—"}
          delta={subs && subs.avgRecurringAmount > 0 ? `Snitt ${formatNok(Math.round(subs.avgRecurringAmount / 100))} kr` : "henter…"}
          deltaTone="up"
          icon="◉"
          onClick={goto("kunder")}
          testId="kpi-aktive-abo"
        />
        <KpiCard
          accent={accent}
          label="CHURN 30 D"
          value={subs ? String(subs.churned30d) : "—"}
          sub={subs ? `${subs.churnRate30d}% rate` : "—"}
          delta={subs ? `${subs.onHold} fakturahold` : "henter…"}
          deltaTone={subs && subs.churned30d > 0 ? "down" : "flat"}
          icon="↘"
          onClick={goto("kunder")}
          testId="kpi-churn"
        />
      </div>

      <AiInsightRow
        items={[
          { tone: subs && subs.mrrOre > 0 ? "mulighet" : "advarsel", label: "MRR",
            text: subs ? `${formatNok(Math.round(subs.mrrOre / 100))} kr aktiv MRR` : "Henter MRR…",
            sub: !subs
              ? "Henter abonnement-statistikk…"
              : subs.mrrOre === 0
                ? "Ingen aktive abonnementer. Lansér første abo-plan for å starte gjenkjøp."
                : `Forventet ${formatNok(Math.round(subs.expectedNext30DaysOre / 100))} kr i fornying neste 30 dager.`,
            onClick: goto("rapport"), testId: "ai-insight-mrr" },
          { tone: subs && subs.renewalsLast30Days > 0 ? "mulighet" : "advarsel", label: "FORNYING",
            text: subs ? `${subs.renewalsLast30Days} fornyings-ordre siste 30 d` : "Henter…",
            sub: subs && subs.renewalsLast30Days > 0
              ? `${subs.renewalSuccessRate}% suksess-rate på fornyings-betalinger.`
              : "Ingen fornyings-ordre ennå. Følg opp første abo-syklus.",
            onClick: goto("rapport"), testId: "ai-insight-fornying" },
          { tone: subs && subs.onHold > 0 ? "advarsel" : (subs && subs.cancelAtPeriodEnd > 0 ? "advarsel" : "mulighet"), label: "RISIKO",
            text: subs ? `${subs.onHold + subs.cancelAtPeriodEnd + subs.paused} risiko-abo` : "Henter…",
            sub: subs && subs.onHold > 0
              ? `${subs.onHold} kunder har mislykket betaling — krever manuell oppfølging.`
              : "Hold øye med fakturahold og oppsigelser.",
            onClick: goto("kunder"), testId: "ai-insight-risiko" },
        ]}
      />

      <div className="grid grid-cols-3 gap-4">
        <Card title="Omsetning siste 12 mnd" subtitle="kNOK · alle ordre (inkl. abo-fornying)" className="col-span-2"
          action={<div className="flex gap-3 text-[11px] text-slate-500"><span className="flex items-center gap-1"><span className={`w-2 h-2 rounded-full ${accent.bg}`} />Inneværende</span><span className="flex items-center gap-1"><span className="w-2 h-2 bg-slate-300 rounded-full" />Forrige</span></div>}
        >
          {revenueQ.isLoading && <StateNote testId="state-rev-loading">Henter omsetning…</StateNote>}
          {revenueQ.isError && <StateNote testId="state-rev-error" tone="warn">Feil: {(revenueQ.error as Error).message}</StateNote>}
          {revenue && (
            <LineChart series={revenue.current.map((v) => Math.round(v / 1000))} color={accent.hex} labels={revenue.labels.map((l) => l.slice(0, 3))} />
          )}
        </Card>
        <Card title="Status-fordeling" subtitle={subs ? `${subs.total} abonnementer totalt` : "—"}>
          {subStatsQ.isLoading && <StateNote testId="state-substats-loading">Henter…</StateNote>}
          {subStatsQ.isError && <StateNote testId="state-substats-error" tone="warn">Feil: {(subStatsQ.error as Error).message}</StateNote>}
          {subs && (
            <>
              <div className="flex justify-center">
                <Donut
                  value={subs.total > 0 ? Math.round((subs.active / subs.total) * 100) : 0}
                  label={`${subs.total > 0 ? Math.round((subs.active / subs.total) * 100) : 0}%`}
                  sub="AKTIVE"
                  color={accent.hex}
                />
              </div>
              <ul className="text-[12px] mt-3 space-y-1.5" data-testid="list-status-fordeling">
                {[
                  { c: "bg-emerald-700", l: "Aktive", v: subs.active, key: "aktive" },
                  { c: "bg-amber-500", l: "Pauset", v: subs.paused, key: "pauset" },
                  { c: "bg-rose-500", l: "Fakturahold", v: subs.onHold, key: "on-hold" },
                  { c: "bg-slate-400", l: "Kansellert", v: subs.cancelled, key: "kansellert" },
                ].map((s) => (
                  <li key={s.key} className="flex items-center justify-between" data-testid={`status-${s.key}`}>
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
          {revenue && <Bars data={revenue.current.map((v) => Math.round(v / 1000))} color={accent.hex} labels={revenue.labels.map((l) => l.slice(0, 1))} highlight={revenue.current.length - 1} height={140} />}
          {revenue && <div className="text-[11px] text-slate-500 text-center mt-2">Siste mnd: <span className="font-semibold text-slate-800" data-testid="text-last-month-revenue">{Math.round(revenue.current[revenue.current.length - 1] / 1000)}k</span></div>}
        </Card>
        <Card title="Ordre-tilvekst" subtitle="Siste 12 mnd" className="col-span-1">
          {revenue && <Bars data={revenue.currentOrders} color={accent.hex} labels={revenue.labels.map((l) => l.slice(0, 1))} highlight={revenue.currentOrders.length - 1} height={140} />}
          {revenue && <div className="text-[11px] text-slate-500 text-center mt-2">Siste mnd: <span className="font-semibold text-slate-800" data-testid="text-last-month-orders">{revenue.currentOrders[revenue.currentOrders.length - 1]}</span> ordre</div>}
        </Card>
        <Card title="Pipeline-helse" subtitle="Abonnement-motor sanntid">
          {subStatsQ.isLoading && <StateNote testId="state-pipeline-loading">Henter…</StateNote>}
          {subs && (
            <>
              <ul className="space-y-2 text-[12px] text-slate-600" data-testid="list-pipeline-status">
                <li className="flex items-center justify-between">
                  <span>Forventet inn (30 d)</span>
                  <span className="text-slate-800 font-semibold tabular-nums" data-testid="text-expected-30d">{formatNok(Math.round(subs.expectedNext30DaysOre / 100))} kr</span>
                </li>
                <li className="flex items-center justify-between">
                  <span>Fornyings-ordre (30 d)</span>
                  <span className="text-slate-800 font-semibold tabular-nums" data-testid="text-renewals-30d">{subs.renewalsLast30Days}</span>
                </li>
                <li className="flex items-center justify-between">
                  <span>Suksess-rate fornying</span>
                  <span className={`font-semibold tabular-nums ${subs.renewalSuccessRate >= 90 ? "text-emerald-600" : subs.renewalSuccessRate >= 70 ? "text-amber-600" : "text-rose-600"}`} data-testid="text-renewal-success">{subs.renewalSuccessRate}%</span>
                </li>
                <li className="flex items-center justify-between">
                  <span>Snitt fornyinger / abo</span>
                  <span className="text-slate-800 font-semibold tabular-nums" data-testid="text-avg-renewals">{subs.avgRenewals}</span>
                </li>
                <li className="flex items-center justify-between">
                  <span>Snitt levetid (dager)</span>
                  <span className="text-slate-800 font-semibold tabular-nums" data-testid="text-avg-duration">{subs.avgDurationDays}</span>
                </li>
                <li className="flex items-center justify-between">
                  <span>Snitt CLV (abo-kunder)</span>
                  <span className="text-slate-800 font-semibold tabular-nums" data-testid="text-avg-clv">{formatNok(Math.round(subs.avgClv / 100))} kr</span>
                </li>
              </ul>
              <div className="text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">
                {subs.active === 0
                  ? "Ingen aktive abonnementer ennå. Tall fylles inn etter første abo-ordre."
                  : `${champions} champions og ${loyal} loyal-kunder klare for abo-utrulling.`}
              </div>
            </>
          )}
        </Card>
      </div>

      <Card title="At-risk-abonnementer — prioritert oppfølging"
        subtitle={atRiskQ.isSuccess ? `${churnRows.length} abo som krever handling` : "Henter…"}
        action={<button className={`text-[11px] ${accent.text}`} onClick={goto("kunder")} data-testid="link-all-customers">Se alle kunder →</button>}
      >
        {atRiskQ.isLoading && <StateNote testId="state-churn-loading">Henter…</StateNote>}
        {atRiskQ.isError && <StateNote testId="state-churn-error" tone="warn">Feil: {(atRiskQ.error as Error).message}</StateNote>}
        {atRiskQ.isSuccess && churnRows.length === 0 && (
          <StateNote testId="state-churn-empty">
            Ingen abonnementer i risiko-sone. Alt løper som det skal.
          </StateNote>
        )}
        {churnRows.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Kunde</th>
                <th className="text-left">Status</th>
                <th className="text-right">Sist hendelse</th>
                <th className="text-right">Risiko-score</th>
                <th className="text-right">Hovedårsak</th>
                <th className="text-right">Trend</th>
                <th className="text-right">Anbefalt grep</th>
              </tr>
            </thead>
            <tbody>
              {(atRiskQ.data || []).map((s, idx) => {
                const r = churnRows[idx];
                if (!r) return null;
                return (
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
                    <td className="text-slate-500" data-testid={`text-status-${r.id}`}>{statusLabel(s.status)}</td>
                    <td className="text-right text-slate-500">{r.siden}</td>
                    <td className="text-right">
                      <span className={`font-semibold tabular-nums ${r.tone === "crit" ? "text-rose-600" : r.tone === "warn" ? "text-amber-600" : "text-blue-600"}`} data-testid={`text-risk-${r.id}`}>{r.risiko}</span>
                    </td>
                    <td className="text-right text-[11px] text-slate-600">{r.arsak}</td>
                    <td className="text-right"><div className="inline-block"><Sparkline data={r.trend} color="#F43F5E" /></div></td>
                    <td className="text-right text-[11px]">{r.grep}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </NerveShell>
    {valgtChurn && <ChurnRisikoDetaljDrawerOverlay record={valgtChurn} onClose={() => setValgtChurn(null)} />}
    </>
  );
}
