// Task #2007 (RR-5) — Returrate-rapport. Viser returrate per
// type/årsak/front med tids-vindu. Henter fra
// /api/admin/reports/return-rate. Bruker NerveShell + nettbutikk-nav.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, Card, ACCENTS, KpiCard } from "../shared/_shell";
import { fetchJson, formatCurrency } from "@/hooks/useAdminApi";
import i18n from "@/i18n";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("rma");

type ReportResponse = {
  days: number;
  groupBy: string;
  totals: { totalOrders: number; totalReturns: number; returnRate: number };
  buckets: Array<{
    bucket: string;
    totalCases: number;
    refundedCases: number;
    rejectedCases: number;
    refundedAmountOre: number;
    proposedAmountOre: number;
  }>;
};

export default function Returrate() {
  const [days, setDays] = useState(90);
  const [groupBy, setGroupBy] = useState<"request_type" | "reason" | "front">("request_type");

  const q = useQuery<ReportResponse>({
    queryKey: ["/api/admin/reports/return-rate", days, groupBy],
    queryFn: () => fetchJson<ReportResponse>(`/api/admin/reports/return-rate?days=${days}&groupBy=${groupBy}`),
    staleTime: 60_000,
  });

  const data = q.data;
  const ratePct = data ? (data.totals.returnRate * 100).toFixed(2) : "0.00";

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Returer", "Innsikt"]}
      pageTitle="Returrate"
      pageSubtitle={i18n.t("adminI18n.returrate.pageSubtitle", "Returrate per type, årsak og front siste tids-vindu.")}
      nav={nav}
      accent={accent}
    >
      <div className="flex items-center gap-3" data-testid="returrate-controls">
        <label className="text-[12px] text-slate-600">
          Vindu:
          <select
            className="ml-2 border border-slate-200 rounded px-2 py-1 text-[12px]"
            value={days}
            onChange={(e) => setDays(parseInt(e.target.value, 10))}
            data-testid="select-window-days"
          >
            <option value={30}>30 dager</option>
            <option value={60}>60 dager</option>
            <option value={90}>90 dager</option>
            <option value={180}>180 dager</option>
            <option value={365}>365 dager</option>
          </select>
        </label>
        <label className="text-[12px] text-slate-600">
          {i18n.t("adminI18n.returrate.grupperPa", "Grupper på:")}
          <select
            className="ml-2 border border-slate-200 rounded px-2 py-1 text-[12px]"
            value={groupBy}
            onChange={(e) => setGroupBy(e.target.value as typeof groupBy)}
            data-testid="select-group-by"
          >
            <option value="request_type">Sak-type</option>
            <option value="reason">{i18n.t("adminI18n.returrate.arsakskode", "Årsakskode")}</option>
            <option value="front">Front</option>
          </select>
        </label>
      </div>

      <div className="grid grid-cols-3 gap-4 mt-4">
        <KpiCard
          accent={accent}
          label="Returrate"
          value={`${ratePct} %`}
          sub="Returnerte saker / nye ordre i vinduet"
          delta=""
          deltaTone="neutral"
          icon="↩"
        />
        <KpiCard
          accent={accent}
          label="Totalt antall returer"
          value={String(data?.totals.totalReturns ?? 0)}
          sub="i valgt vindu"
          delta=""
          deltaTone="neutral"
          icon="#"
        />
        <KpiCard
          accent={accent}
          label="Totalt antall ordre"
          value={String(data?.totals.totalOrders ?? 0)}
          sub="ekskl. cancelled/failed"
          delta=""
          deltaTone="neutral"
          icon="$"
        />
      </div>

      <Card title={i18n.t("adminI18n.returrate.perGruppe", "Per gruppe")} subtitle={`${i18n.t("adminI18n.returrate.gruppertPa", "Gruppert på")} ${groupBy}`}>
        {q.isLoading && <div className="text-[12px] text-slate-500" data-testid="state-loading">Laster…</div>}
        {q.isError && <div className="text-[12px] text-rose-600" data-testid="state-error">Feil ved henting.</div>}
        {data && data.buckets.length === 0 && (
          <div className="text-[12px] text-slate-500" data-testid="state-empty">Ingen data i vinduet.</div>
        )}
        {data && data.buckets.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Gruppe</th>
                <th className="text-right">Totalt</th>
                <th className="text-right">Refundert</th>
                <th className="text-right">Avvist</th>
                <th className="text-right">{i18n.t("adminI18n.returrate.refundertBelop", "Refundert beløp")}</th>
              </tr>
            </thead>
            <tbody>
              {data.buckets.map((b) => (
                <tr key={b.bucket} className="border-b border-slate-50" data-testid={`row-bucket-${b.bucket}`}>
                  <td className="py-2 text-slate-800">{b.bucket}</td>
                  <td className="text-right">{b.totalCases}</td>
                  <td className="text-right text-emerald-700">{b.refundedCases}</td>
                  <td className="text-right text-rose-700">{b.rejectedCases}</td>
                  <td className="text-right">{formatCurrency(b.refundedAmountOre)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </NerveShell>
  );
}
