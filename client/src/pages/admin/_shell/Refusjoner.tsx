import { useCallback, useMemo } from "react";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, Bars, Donut, StatusPill, ACCENTS, useNerveNavSelect } from "./_shell";
import { HubTabs, ORDRE_HUB_TABS } from "./HubTabs";
import { RefusjonsWizardOverlay, RefusjonRecord } from "./RefusjonsWizard";
import { useOverlayParam } from "./useOverlayParam";
import { useOrders, useOrderStats, formatNok, type OrderRow } from "@/hooks/useAdminApi";

const accent = ACCENTS.blue;
// Task #966 — Refusjoner er nå en fane i Ordre-hub-en. Sidebaren highlighter
// "Ordre" når brukeren er her, men URL-en /admin/nettbutikk/ref består.
const nav = nettbutikkNav("ordre");

const statusTone: Record<string, "info" | "warn" | "ok" | "neutral" | "crit"> = {
  cancelled:  "neutral",
  refunded:   "ok",
  failed:     "crit",
  fraud_held: "warn",
  woo_failed: "crit",
};

function StateNote({ children, testId, tone = "info" }: { children: React.ReactNode; testId: string; tone?: "info" | "warn" }) {
  const cls = tone === "warn"
    ? "bg-amber-50 border-amber-200 text-amber-800"
    : "bg-slate-50 border-slate-100 text-slate-500";
  return <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>{children}</div>;
}

function ordreLabel(o: OrderRow): string {
  const fn = (o.firstName || "").trim();
  const ln = (o.lastName || "").trim();
  return `${fn} ${ln}`.trim() || o.phone;
}

export default function Refusjoner() {
  const ordersQ = useOrders({ limit: 200 });
  const statsQ = useOrderStats(30);

  const all = ordersQ.data || [];
  const stats = statsQ.data;

  const refunds = useMemo(
    () => all.filter((o) => ["cancelled", "refunded", "failed", "fraud_held"].includes(o.status)),
    [all],
  );

  const statusBreakdown = useMemo(() => {
    const m = new Map<string, number>();
    for (const o of refunds) m.set(o.status, (m.get(o.status) || 0) + 1);
    return Array.from(m.entries());
  }, [refunds]);

  const channelBars = useMemo(() => {
    const m = new Map<string, number>();
    for (const o of refunds) {
      const k = o.source || "ukjent";
      m.set(k, (m.get(k) || 0) + 1);
    }
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [refunds]);

  const totalRefunded = refunds.reduce((s, o) => s + Number(o.orderValue || 0), 0);

  const resolveRefusjon = useCallback((id: string): RefusjonRecord | null => {
    if (id === "Ny") return { id: "Ny", ordre: "—", kunde: "Ikke valgt", belop: "kr 0" };
    const o = refunds.find((x) => x.id === id);
    if (!o) return null;
    return { id: o.id, ordre: o.orderNumber || o.id.slice(0, 8), kunde: ordreLabel(o), belop: `kr ${formatNok(Number(o.orderValue || 0))}` };
  }, [refunds]);

  const [valgtRefusjon, setValgtRefusjon] = useOverlayParam<RefusjonRecord>("refusjon", resolveRefusjon);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Ordre", "Refusjoner & returer"]}
      pageTitle="Refusjoner & returer"
      pageSubtitle="Behandle refusjons-saker og hold oversikt over returrater per produkt"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-export-csv">↧ Eksporter CSV</button>
          <button onClick={() => setValgtRefusjon({ id: "Ny", ordre: "—", kunde: "Ikke valgt", belop: "kr 0" }, "Ny")} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-manual-refund">+ Manuell refusjon</button>
        </>
      }
    >
      <HubTabs activeId="ref" tabs={ORDRE_HUB_TABS} />
      <StateNote tone="warn" testId="state-disclaimer-ref">
        Backend har ingen refusjoner-/RMA-tabell — siden viser kansellerte/refunderte/feilede ordre fra orders-tabellen som proxy for refusjons-volum.
      </StateNote>

      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Refusjons-saker</div>
        <div className="text-sm text-slate-500 mt-0.5">
          {ordersQ.isSuccess
            ? `${refunds.length} saker i utvalget · totalt ${formatNok(totalRefunded)} kr.`
            : "Henter ordre…"}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="ÅPNE"                    value={String(refunds.filter((o) => o.status !== "refunded").length)} sub="venter behandling" delta={`${refunds.filter((o) => o.status === "refunded").length} ferdig`} deltaTone="up" icon="↶" />
        <KpiCard accent={accent} label="UTVALG TOTALT"           value={String(refunds.length)} sub={`av ${all.length} hentet`} delta={stats ? `${stats.cancelledOrders} 30d` : "—"} deltaTone="neutral" icon="✓" />
        <KpiCard accent={accent} label="REFUNDERT-BELØP"         value={`${Math.round(totalRefunded / 1000)}k`} sub="NOK · sum utvalg" delta={stats && stats.totalRevenue > 0 ? `${((totalRefunded / stats.totalRevenue) * 100).toFixed(1)} %` : "—"} deltaTone="down" icon="$" />
        <KpiCard accent={accent} label="FEILEDE ORDRE"           value={stats ? String(stats.failedOrders) : "—"} sub="status: failed" delta="ref" deltaTone="neutral" icon="◔" />
      </div>

      <AiInsightRow
        items={[
          { tone: refunds.length > 0 ? "advarsel" : "advarsel", label: "VOLUM",
            text: `${refunds.length} refusjons-saker i utvalg`,
            sub: ordersQ.isError ? `Feil: ${(ordersQ.error as Error).message}` : "Bygg refunds-tabell for å skille mellom kunde-angre og betalings-feil.",
            onClick: goto("rapport"), testId: "ai-ref-0" },
          { tone: stats && stats.failedOrders > 0 ? "kritisk" : "advarsel", label: "FEILEDE",
            text: stats ? `${stats.failedOrders} feilede betalinger 30d` : "Henter…",
            sub: "Sjekk Vipps/Klarna-webhook-logs.",
            onClick: goto("svindel"), testId: "ai-ref-1" },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Refusjons-saker" subtitle={`${refunds.length} i utvalg`} className="col-span-12">
          {ordersQ.isLoading && <StateNote testId="state-ref-loading">Henter ordre…</StateNote>}
          {ordersQ.isError && <StateNote testId="state-ref-error" tone="warn">Feil: {(ordersQ.error as Error).message}</StateNote>}
          {ordersQ.isSuccess && refunds.length === 0 && <StateNote testId="state-ref-empty">Ingen avbrutte/refunderte ordre i utvalget.</StateNote>}
          {refunds.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Ordre</th>
                  <th className="text-left">Kunde</th>
                  <th className="text-left">Kanal</th>
                  <th className="text-right">Beløp</th>
                  <th className="text-left pl-4">Status</th>
                  <th className="text-right">Handling</th>
                </tr>
              </thead>
              <tbody>
                {refunds.slice(0, 20).map((o) => (
                  <tr key={o.id} className="border-b border-slate-50 last:border-0" data-testid={`row-refusjon-${o.id}`}>
                    <td className="py-2.5 font-mono text-[12px] text-slate-700">{o.orderNumber || o.id.slice(0, 8)}</td>
                    <td className="text-slate-800">{ordreLabel(o)}</td>
                    <td className="text-slate-600 text-[12px]">{o.source || "—"}</td>
                    <td className="text-right font-semibold tabular-nums">{formatNok(Number(o.orderValue || 0))}</td>
                    <td className="pl-4"><StatusPill tone={statusTone[o.status] || "neutral"}>{o.status}</StatusPill></td>
                    <td className="text-right">
                      <button onClick={() => setValgtRefusjon({ id: o.id, ordre: o.orderNumber || o.id.slice(0, 8), kunde: ordreLabel(o), belop: `kr ${formatNok(Number(o.orderValue || 0))}` }, o.id)} className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-vis-${o.id}`}>Vis →</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Status-fordeling" subtitle={`${refunds.length} saker`} className="col-span-6">
          {statusBreakdown.length === 0 ? (
            <StateNote testId="state-status-empty">Ingen data.</StateNote>
          ) : (
            <div className="flex items-center gap-6">
              <Donut value={refunds.length > 0 ? Math.round(((statusBreakdown.find((x) => x[0] === "refunded")?.[1] || 0) / refunds.length) * 100) : 0} label={String(refunds.length)} sub="SAKER" color={accent.hex} />
              <ul className="flex-1 text-[12px] space-y-2">
                {statusBreakdown.map(([s, n], i) => (
                  <li key={s} className="flex items-center justify-between" data-testid={`legend-arsak-${i}`}>
                    <span className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full ${accent.bg}`} />{s}</span>
                    <span className="text-slate-500 tabular-nums">{n}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>

        <Card title="Refusjoner per kanal" subtitle="Fordeling i utvalget" className="col-span-6">
          {channelBars.length === 0 ? (
            <StateNote testId="state-channel-empty">Ingen data.</StateNote>
          ) : (
            <>
              <Bars data={channelBars.map(([, n]) => n)} color={accent.hex} labels={channelBars.map(([k]) => k)} height={160} highlight={0} />
              <div className="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-500">
                Topp-kanal: <span className="font-semibold text-slate-800">{channelBars[0][0]} — {channelBars[0][1]} saker</span>
              </div>
            </>
          )}
        </Card>
      </div>
    </NerveShell>
    {valgtRefusjon && <RefusjonsWizardOverlay record={valgtRefusjon} onClose={() => setValgtRefusjon(null)} />}
    </>
  );
}
