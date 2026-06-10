// Task #1976 — Bundles B-3: Innsikts-side.
//
// Kannibaliserings-rapport (bundle-salg vs. enkeltkomponent-salg) +
// funnel-attribusjon (komponent-klikk → cart_add → kjøp via session_id).
// Periode-velger 7/30/90 dager. Front-velger styres av session-fronten
// (super-admin ser alle fronter; vanlig admin scoper automatisk).

import { Fragment, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS } from "../shared/_shell";
import { AdminEmptyState } from "../shared/_states";
import i18n from "@/i18n";

const accent = ACCENTS.violet;
const nav = nettbutikkNav("bundles");

interface CannibalizationRow {
  bundleId: string;
  bundleSku: string;
  name: string;
  bundleOrders: number;
  bundleUnits: number;
  bundleRevenueOre: number;
  standaloneOrders: number;
  standaloneUnits: number;
  standaloneRevenueOre: number;
  cannibalizationRate: number;
  netContributionOre: number;
}
interface CannibalizationResponse {
  windowDays: number;
  since: string;
  frontId: string | null;
  rows: CannibalizationRow[];
}

interface FunnelComponentRow {
  componentSku: string;
  productId: string | null;
  clicks: number;
  uniqueClickSessions: number;
  cartSessions: number;
  purchaseSessions: number;
  cartRate: number;
  purchaseRate: number;
  overallRate: number;
}
interface FunnelResponse {
  bundleId: string;
  bundleSku: string;
  windowDays: number;
  totalClicks: number;
  totalUniqueSessions: number;
  totalCartSessions: number;
  totalPurchaseSessions: number;
  components: FunnelComponentRow[];
}

function formatKr(ore: number): string {
  return `${(ore / 100).toLocaleString("nb-NO", { maximumFractionDigits: 0 })} kr`;
}
function formatPct(rate: number): string {
  return `${(rate * 100).toFixed(1)} %`;
}

function FunnelPanel({ bundleId, days }: { bundleId: string; days: number }) {
  const q = useQuery<FunnelResponse>({
    queryKey: [`/api/admin/bundles/${bundleId}/funnel`, days],
    queryFn: async () => {
      const r = await fetch(`/api/admin/bundles/${bundleId}/funnel?days=${days}`, { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });
  if (q.isLoading) {
    return <div className="text-xs text-slate-500 px-3 py-3" data-testid={`state-funnel-loading-${bundleId}`}>Henter funnel…</div>;
  }
  if (q.error || !q.data) {
    return <div className="text-xs text-rose-700 px-3 py-3" data-testid={`state-funnel-error-${bundleId}`}>Kunne ikke hente funnel</div>;
  }
  const data = q.data;
  return (
    <div className="px-3 py-3 bg-slate-50 border-t border-slate-100" data-testid={`panel-funnel-${data.bundleSku}`}>
      <div className="grid grid-cols-4 gap-3 mb-3">
        <div className="text-xs"><div className="text-slate-500">Klikk</div><div className="text-base tabular-nums" data-testid={`text-funnel-clicks-${data.bundleSku}`}>{data.totalClicks}</div></div>
        <div className="text-xs"><div className="text-slate-500">Unike sesjoner</div><div className="text-base tabular-nums">{data.totalUniqueSessions}</div></div>
        <div className="text-xs"><div className="text-slate-500">Add-to-cart sesjoner</div><div className="text-base tabular-nums">{data.totalCartSessions}</div></div>
        <div className="text-xs"><div className="text-slate-500">{i18n.t("adminI18n.bundlesInnsikt.kjopSesjoner", "Kjøp sesjoner")}</div><div className="text-base tabular-nums" data-testid={`text-funnel-purchases-${data.bundleSku}`}>{data.totalPurchaseSessions}</div></div>
      </div>
      {data.components.length === 0 ? (
        <div className="text-xs text-slate-500">Ingen klikk i perioden.</div>
      ) : (
        <table className="w-full text-xs">
          <thead className="text-[10px] uppercase tracking-wider text-slate-500">
            <tr>
              <th className="text-left">Komponent</th>
              <th className="text-right">Klikk</th>
              <th className="text-right">Sesjoner</th>
              <th className="text-right">→ Cart</th>
              <th className="text-right">CTR</th>
              <th className="text-right">{i18n.t("adminI18n.bundlesInnsikt.kjopHeader", "→ Kjøp")}</th>
              <th className="text-right">CR</th>
              <th className="text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {data.components.map((c) => (
              <tr key={c.componentSku} className="border-b border-slate-50" data-testid={`row-funnel-${c.componentSku}`}>
                <td className="py-1.5 font-mono">{c.componentSku}</td>
                <td className="text-right tabular-nums">{c.clicks}</td>
                <td className="text-right tabular-nums">{c.uniqueClickSessions}</td>
                <td className="text-right tabular-nums">{c.cartSessions}</td>
                <td className="text-right tabular-nums">{formatPct(c.cartRate)}</td>
                <td className="text-right tabular-nums">{c.purchaseSessions}</td>
                <td className="text-right tabular-nums">{formatPct(c.purchaseRate)}</td>
                <td className="text-right tabular-nums font-semibold">{formatPct(c.overallRate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

interface FrontRow { id: string; name: string }

export default function BundlesInnsikt() {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [expanded, setExpanded] = useState<string | null>(null);
  // Task #1976 — front-velger. "" = alle fronter (kun super-admin ser
  // mer enn én — vanlig admin scopes automatisk på server-siden).
  const [frontId, setFrontId] = useState<string>("");

  const frontsQ = useQuery<FrontRow[]>({
    queryKey: ["/api/admin/fronts"],
    queryFn: async () => {
      const r = await fetch("/api/admin/fronts", { credentials: "include" });
      if (!r.ok) return [];
      return r.json();
    },
  });
  const fronts = frontsQ.data ?? [];

  const cannQ = useQuery<CannibalizationResponse>({
    queryKey: ["/api/admin/bundles/insights/cannibalization", days, frontId],
    queryFn: async () => {
      const qs = new URLSearchParams({ days: String(days) });
      if (frontId) qs.set("frontId", frontId);
      const r = await fetch(`/api/admin/bundles/insights/cannibalization?${qs.toString()}`, { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });

  const rows = cannQ.data?.rows ?? [];
  const totals = rows.reduce(
    (acc, r) => ({
      bundleRevenue: acc.bundleRevenue + r.bundleRevenueOre,
      standaloneRevenue: acc.standaloneRevenue + r.standaloneRevenueOre,
      bundleUnits: acc.bundleUnits + r.bundleUnits,
      standaloneUnits: acc.standaloneUnits + r.standaloneUnits,
    }),
    { bundleRevenue: 0, standaloneRevenue: 0, bundleUnits: 0, standaloneUnits: 0 },
  );
  const overallRate = totals.bundleUnits + totals.standaloneUnits > 0
    ? totals.bundleUnits / (totals.bundleUnits + totals.standaloneUnits)
    : 0;

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Bundles & kit", "Innsikt"]}
      pageTitle="Bundle-innsikt"
      pageSubtitle="Kannibalisering og funnel-attribusjon"
      nav={nav}
      accent={accent}
      headerActions={
        <div className="flex gap-2 items-center">
          {fronts.length > 1 && (
            <select
              className="text-xs border border-slate-200 px-2 py-1.5"
              value={frontId}
              onChange={(e) => setFrontId(e.target.value)}
              data-testid="select-front"
            >
              <option value="">Alle fronter</option>
              {fronts.map((f) => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
            </select>
          )}
          <div className="flex gap-1">
            {[7, 30, 90].map((d) => (
              <button
                key={d}
                className={`text-xs px-3 py-1.5 border ${days === d ? `${accent.bg} text-white border-transparent` : "border-slate-200 hover:bg-slate-50"}`}
                onClick={() => setDays(d as 7 | 30 | 90)}
                data-testid={`btn-period-${d}`}
              >{d} dg</button>
            ))}
          </div>
        </div>
      }
    >
      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="BUNDLE-OMSETNING" value={formatKr(totals.bundleRevenue)} sub={`${totals.bundleUnits} enheter`} delta="" deltaTone="up" icon="◇" />
        <KpiCard accent={accent} label="STANDALONE" value={formatKr(totals.standaloneRevenue)} sub={`${totals.standaloneUnits} enheter`} delta="" deltaTone="neutral" icon="≡" />
        <KpiCard accent={accent} label="KANNIBALISERING" value={formatPct(overallRate)} sub="andel av enheter solgt som bundle" delta="" deltaTone="neutral" icon="◐" />
        <KpiCard accent={accent} label="NETTO-BIDRAG" value={formatKr(totals.bundleRevenue - totals.standaloneRevenue)} sub="bundle − standalone" delta="" deltaTone={totals.bundleRevenue >= totals.standaloneRevenue ? "up" : "down"} icon="∑" />
      </div>

      <Card title="Kannibaliserings-rapport" subtitle={`Bundle-salg vs. enkeltkomponent-salg, siste ${days} dager`} className="col-span-12">
        {cannQ.isLoading && <div className="text-sm text-slate-500 px-3 py-2" data-testid="state-cann-loading">Henter…</div>}
        {cannQ.error && <div className="text-sm text-rose-700 px-3 py-2" data-testid="state-cann-error">Kunne ikke hente: {(cannQ.error as Error).message}</div>}
        {!cannQ.isLoading && rows.length === 0 && <AdminEmptyState />}
        {rows.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Bundle</th>
                <th className="text-right">Bundle-ordrer</th>
                <th className="text-right">Bundle-omsetning</th>
                <th className="text-right">Standalone-ordrer</th>
                <th className="text-right">Standalone-omsetning</th>
                <th className="text-right">Kanniba %</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const isOpen = expanded === r.bundleId;
                return (
                  <Fragment key={r.bundleId}>
                    <tr className="border-b border-slate-50" data-testid={`row-cann-${r.bundleSku}`}>
                      <td className="py-2.5">
                        <div className="font-medium text-slate-800">{r.name}</div>
                        <div className="font-mono text-[11px] text-slate-500">{r.bundleSku}</div>
                      </td>
                      <td className="text-right tabular-nums">{r.bundleOrders}</td>
                      <td className="text-right tabular-nums" data-testid={`text-bundle-rev-${r.bundleSku}`}>{formatKr(r.bundleRevenueOre)}</td>
                      <td className="text-right tabular-nums">{r.standaloneOrders}</td>
                      <td className="text-right tabular-nums">{formatKr(r.standaloneRevenueOre)}</td>
                      <td className="text-right tabular-nums font-semibold" data-testid={`text-cann-rate-${r.bundleSku}`}>{formatPct(r.cannibalizationRate)}</td>
                      <td className="text-right whitespace-nowrap">
                        <button
                          className={`text-xs ${accent.text} hover:underline`}
                          onClick={() => setExpanded(isOpen ? null : r.bundleId)}
                          data-testid={`btn-funnel-${r.bundleSku}`}
                        >{isOpen ? "Skjul funnel" : "Vis funnel"}</button>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr>
                        <td colSpan={7} className="p-0">
                          <FunnelPanel bundleId={r.bundleId} days={days} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </NerveShell>
  );
}
