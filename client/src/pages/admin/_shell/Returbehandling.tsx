import { useMemo } from "react";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, Donut, Sparkline, StatusPill, ACCENTS, useNerveNavSelect } from "./_shell";
import { useOrders, useOrderStats, useWithdrawals, formatNok, formatRelative, type OrderRow } from "@/hooks/useAdminApi";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("rma");

const cancelStatusTone: Record<string, "info" | "warn" | "ok" | "neutral" | "crit"> = {
  cancelled:  "neutral",
  refunded:   "ok",
  failed:     "crit",
  fraud_held: "warn",
};

function StateNote({ children, testId, tone = "info" }: { children: React.ReactNode; testId: string; tone?: "info" | "warn" }) {
  const cls = tone === "warn"
    ? "bg-amber-50 border-amber-200 text-amber-800"
    : "bg-slate-50 border-slate-100 text-slate-500";
  return <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>{children}</div>;
}

const policyToggles = [
  { label: "Auto-godkjenn under kr 500",          paa: true,  desc: "Lave-risiko refusjoner ferdigbehandles uten manuell sjekk." },
  { label: "Krev bilde-bevis for defekt",         paa: true,  desc: "Kunde må laste opp minst ett bilde før RMA-saken kan opprettes." },
  { label: "Auto-send retur-etikett (PostNord)",  paa: true,  desc: "PostNord-etikett genereres og sendes på e-post når RMA godkjennes." },
  { label: "Refunder ved mottak",                 paa: false, desc: "Pengene returneres så snart pakken er skannet inn på lager." },
  { label: "Bytte-kupong i stedet for refusjon",  paa: false, desc: "Tilby kupong med +10% bonus før refusjon utbetales." },
  { label: "Begrens til 30 dager fra kjøp",       paa: true,  desc: "Hindrer at gamle ordre åpner nye RMA-saker." },
];

function ordreLabel(o: OrderRow): string {
  const fn = (o.firstName || "").trim();
  const ln = (o.lastName || "").trim();
  return `${fn} ${ln}`.trim() || o.phone;
}

const withdrawalStatusTone: Record<string, "info" | "warn" | "ok" | "neutral" | "crit"> = {
  pending:  "warn",
  approved: "info",
  rejected: "neutral",
  refunded: "ok",
};

const withdrawalStatusLabel: Record<string, string> = {
  pending:  "Mottatt",
  approved: "Godkjent",
  rejected: "Avvist",
  refunded: "Refundert",
};

export default function Returbehandling() {
  const ordersQ = useOrders({ limit: 100 });
  const statsQ = useOrderStats(30);
  const withdrawalsQ = useWithdrawals({ limit: 50 });

  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

  const all = ordersQ.data || [];
  const stats = statsQ.data;
  const withdrawals = withdrawalsQ.data?.withdrawals || [];
  const pendingWithdrawals = withdrawals.filter((w) => w.withdrawal.status === "pending");
  const refundedWithdrawals = withdrawals.filter((w) => w.withdrawal.status === "refunded");
  const totalRefundedBelop = refundedWithdrawals.reduce((s, w) => s + Number(w.withdrawal.refundAmount || 0), 0);

  const cancelled = useMemo(
    () => all.filter((o) => ["cancelled", "refunded", "failed", "fraud_held"].includes(o.status)),
    [all],
  );

  const cancelByStatus = useMemo(() => {
    const m = new Map<string, number>();
    for (const o of cancelled) m.set(o.status, (m.get(o.status) || 0) + 1);
    return Array.from(m.entries());
  }, [cancelled]);

  const cancelByCustomer = useMemo(() => {
    const m = new Map<string, number>();
    for (const o of cancelled) {
      const k = ordreLabel(o);
      m.set(k, (m.get(k) || 0) + 1);
    }
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [cancelled]);

  const totalAvbruttBelop = cancelled.reduce((s, o) => s + Number(o.orderValue || 0), 0);

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Returbehandling"]}
      pageTitle="Returbehandling"
      pageSubtitle="RMA-flow fra forespørsel til refusjon — Vipps og Klarna"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-eksporter-rma">↗ Eksporter</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-ny-rma">+ Ny RMA-sak</button>
        </>
      }
    >
      <StateNote tone="warn" testId="state-disclaimer-rma">
        Angrerett-saker (under) kommer fra withdrawal_requests-tabellen og er koblet til kunde-portalen. Avbrutte ordre (lenger ned) er proxy for retur-volum inntil RMA-tabellen finnes.
      </StateNote>

      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-section-title-angrerett">Angrerett-saker</div>
        <div className="text-sm text-slate-500 mt-0.5">
          {withdrawalsQ.isSuccess
            ? `${pendingWithdrawals.length} ubehandlede · ${refundedWithdrawals.length} refundert · totalt ${formatNok(totalRefundedBelop)} kr utbetalt.`
            : "Henter angrerett-saker…"}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="UBEHANDLEDE" value={String(pendingWithdrawals.length)} sub="status: pending" delta={`${withdrawals.length} totalt`} deltaTone="neutral" icon="⏳" />
        <KpiCard accent={accent} label="GODKJENT" value={String(withdrawals.filter((w) => w.withdrawal.status === "approved").length)} sub="venter på refusjon" delta="—" deltaTone="neutral" icon="✓" />
        <KpiCard accent={accent} label="REFUNDERT" value={String(refundedWithdrawals.length)} sub="ferdig utbetalt" delta={`${formatNok(totalRefundedBelop)} kr`} deltaTone="up" icon="$" />
        <KpiCard accent={accent} label="AVVIST" value={String(withdrawals.filter((w) => w.withdrawal.status === "rejected").length)} sub="status: rejected" delta="—" deltaTone="neutral" icon="×" />
      </div>

      <Card title="Angrerett-saker — kunde-initiert" subtitle={`Forbrukertilsynet 14-dagers skjema · ${withdrawals.length} saker hentet`}>
        {withdrawalsQ.isLoading && <StateNote testId="state-withdrawal-loading">Henter angrerett-saker…</StateNote>}
        {withdrawalsQ.isError && <StateNote testId="state-withdrawal-error" tone="warn">Feil: {(withdrawalsQ.error as Error).message}</StateNote>}
        {withdrawalsQ.isSuccess && withdrawals.length === 0 && <StateNote testId="state-withdrawal-empty">Ingen angrerett-saker registrert ennå.</StateNote>}
        {withdrawals.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Mottatt</th>
                <th className="text-left">Kunde</th>
                <th className="text-left">Front</th>
                <th className="text-left">Ordre</th>
                <th className="text-right">Beløp</th>
                <th className="text-left pl-4">Status</th>
                <th className="text-left">Begrunnelse</th>
                <th className="text-right">Handling</th>
              </tr>
            </thead>
            <tbody>
              {withdrawals.slice(0, 30).map(({ withdrawal: w, order, customer, front }) => {
                const navn = customer ? `${customer.firstName || ""} ${customer.lastName || ""}`.trim() || (customer.email || "—") : (order ? `${order.firstName || ""} ${order.lastName || ""}`.trim() : "—");
                const belop = w.refundAmount != null ? Number(w.refundAmount) : Number(order?.orderValue || 0);
                return (
                  <tr key={w.id} className="border-b border-slate-50 last:border-0" data-testid={`row-withdrawal-${w.id}`}>
                    <td className="py-2.5 text-[11px] text-slate-500">{formatRelative(w.requestedAt)}</td>
                    <td className="text-slate-800 text-[13px]">{navn || "—"}</td>
                    <td className="text-slate-600 text-[12px]">{front?.name || "—"}</td>
                    <td className="font-mono text-[12px] text-slate-700">{order?.wooOrderId || w.orderId.slice(0, 8)}</td>
                    <td className="text-right font-semibold tabular-nums">{formatNok(belop)}</td>
                    <td className="pl-4"><StatusPill tone={withdrawalStatusTone[w.status] || "neutral"}>{withdrawalStatusLabel[w.status] || w.status}</StatusPill></td>
                    <td className="text-slate-600 text-[12px] max-w-[260px] truncate" title={w.reason || ""}>{w.reason || "—"}</td>
                    <td className="text-right">
                      <button className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-behandle-withdrawal-${w.id}`}>Åpne →</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Avbrutte ordre-saker</div>
        <div className="text-sm text-slate-500 mt-0.5">
          {ordersQ.isSuccess
            ? `${cancelled.length} avbrutte ordre i nyeste ${all.length} · totalt ${formatNok(totalAvbruttBelop)} kr.`
            : "Henter ordre…"}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="AVBRUTTE ORDRE"  value={String(cancelled.length)} sub={`av ${all.length} hentet`} delta={stats ? `${stats.cancelledOrders} totalt 30d` : "—"} deltaTone="down" icon="↶" />
        <KpiCard accent={accent} label="AVBRUTT-BELØP"   value={`${Math.round(totalAvbruttBelop / 1000)}k`} sub="NOK · sum"             delta="utvalg-data" deltaTone="neutral" icon="$" />
        <KpiCard accent={accent} label="FEILEDE ORDRE"   value={stats ? String(stats.failedOrders) : "—"} sub="status: failed"          delta={stats && stats.totalOrders > 0 ? `${Math.round((stats.failedOrders / stats.totalOrders) * 100)}%` : "—"} deltaTone="down" icon="!" />
        <KpiCard accent={accent} label="GJ.SNITT-ORDREVERDI" value={stats ? formatNok(stats.averageOrderValue) : "—"} sub="snitt 30 d" delta="ref" deltaTone="neutral" icon="◔" />
      </div>

      <AiInsightRow
        items={[
          { tone: cancelled.length > 0 ? "advarsel" : "advarsel", label: "AVBRUDD",
            text: `${cancelled.length} avbrutte ordre i utvalget`,
            sub: ordersQ.isError ? `Feil: ${(ordersQ.error as Error).message}` : "Bygg returer-tabell for å skille mellom kunde-angre og leverings-feil.",
            onClick: goto("ordre"), testId: "ai-rma-0" },
          { tone: stats && stats.failedOrders > 0 ? "kritisk" : "advarsel", label: "FEILEDE",
            text: stats ? `${stats.failedOrders} feilede ordre siste 30d` : "Henter…",
            sub: "Sjekk Vipps/Klarna-webhooks om feilraten øker.",
            onClick: goto("svindel"), testId: "ai-rma-1" },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Avbrutte ordre" subtitle={`${cancelled.length} saker — sortert nyeste først`} className="col-span-7">
          {ordersQ.isLoading && <StateNote testId="state-rma-loading">Henter ordre…</StateNote>}
          {ordersQ.isError && <StateNote testId="state-rma-error" tone="warn">Feil: {(ordersQ.error as Error).message}</StateNote>}
          {ordersQ.isSuccess && cancelled.length === 0 && <StateNote testId="state-rma-empty">Ingen avbrutte ordre i utvalget.</StateNote>}
          {cancelled.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Ordre</th>
                  <th className="text-left">Kunde</th>
                  <th className="text-left">Kanal</th>
                  <th className="text-right">Beløp</th>
                  <th className="text-left pl-4">Status</th>
                  <th className="text-right">Tid</th>
                  <th className="text-right">Handling</th>
                </tr>
              </thead>
              <tbody>
                {cancelled.slice(0, 20).map((o) => (
                  <tr key={o.id} className="border-b border-slate-50 last:border-0" data-testid={`row-rma-${o.id}`}>
                    <td className="py-2.5 font-mono text-[12px] text-slate-700">{o.orderNumber || o.id.slice(0, 8)}</td>
                    <td className="text-slate-800 text-[13px]">{ordreLabel(o)}</td>
                    <td className="text-slate-600 text-[12px]">{o.source || "—"}</td>
                    <td className="text-right font-semibold tabular-nums">{formatNok(Number(o.orderValue || 0))}</td>
                    <td className="pl-4"><StatusPill tone={cancelStatusTone[o.status] || "neutral"}>{o.status}</StatusPill></td>
                    <td className="text-right text-[11px] text-slate-500">{formatRelative(o.createdAt)}</td>
                    <td className="text-right">
                      <button className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-behandle-${o.id}`}>Behandle →</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card title="Status-fordeling" subtitle={`${cancelled.length} avbrutte i utvalget`} className="col-span-5">
          {cancelByStatus.length === 0 ? (
            <StateNote testId="state-status-empty">Ingen data.</StateNote>
          ) : (
            <div className="flex items-center gap-6">
              <Donut value={cancelled.length > 0 ? Math.round(((cancelByStatus.find((x) => x[0] === "cancelled")?.[1] || 0) / cancelled.length) * 100) : 0} label={String(cancelled.length)} sub="AVBRUTT" color={accent.hex} />
              <ul className="flex-1 text-[12px] space-y-2">
                {cancelByStatus.map(([s, n], i) => (
                  <li key={s} className="flex items-center justify-between" data-testid={`legend-status-${i}`}>
                    <span className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full ${accent.bg}`} />{s}</span>
                    <span className="text-slate-500 tabular-nums">{n}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Topp-kunder etter avbrudd" subtitle="I utvalget" className="col-span-7">
          {cancelByCustomer.length === 0 ? (
            <StateNote testId="state-cust-empty">Ingen avbrudd å fordele.</StateNote>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Kunde</th>
                  <th className="text-right">Avbrudd</th>
                  <th className="text-right">Andel</th>
                  <th className="text-right">Trend (visualisering)</th>
                </tr>
              </thead>
              <tbody>
                {cancelByCustomer.map(([navn, n]) => (
                  <tr key={navn} className="border-b border-slate-50 last:border-0" data-testid={`row-customer-${navn.replace(/\s+/g, "-").toLowerCase()}`}>
                    <td className="py-2.5 font-medium text-slate-800 text-[13px]">{navn}</td>
                    <td className="text-right tabular-nums">{n}</td>
                    <td className="text-right tabular-nums text-slate-600">{cancelled.length > 0 ? `${Math.round((n / cancelled.length) * 100)}%` : "—"}</td>
                    <td className="text-right"><div className="inline-block"><Sparkline data={[1, 1, n - 1, n, n]} color={accent.hex} /></div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card title="RMA-policy (ikke koblet)" subtitle="Visuell — backend mangler" className="col-span-5">
          <ul className="divide-y divide-slate-100">
            {policyToggles.map((p, i) => (
              <li key={i} className="py-3 flex items-start gap-3 first:pt-0 last:pb-0">
                <button
                  className={`relative w-9 h-5 rounded-full shrink-0 transition ${p.paa ? accent.bg : "bg-slate-200"}`}
                  data-testid={`toggle-policy-${i}`}
                  aria-pressed={p.paa}
                >
                  <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition ${p.paa ? "left-[18px]" : "left-0.5"}`} />
                </button>
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] font-medium text-slate-800">{p.label}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{p.desc}</div>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </NerveShell>
  );
}
