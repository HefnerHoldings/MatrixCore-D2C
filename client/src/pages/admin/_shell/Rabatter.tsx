import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, ACCENTS, useNerveNavSelect } from "./_shell";
import { HubTabs, RABATT_HUB_TABS } from "./HubTabs";
import { RabattSkaperOverlay } from "./RabattSkaper";
import { RabattKodeDetaljDrawerOverlay } from "./RabattKodeDetaljDrawer";
import { useDiscountCodes, useOrderStats, type DiscountCodeRow } from "@/hooks/useAdminApi";
import { AdminEmptyState } from "./_states";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.blue;
const nav = nettbutikkNav("rabatt");

const TYPE_LABEL: Record<DiscountCodeRow["discountType"], string> = {
  percentage: "%",
  fixed_amount: "kr",
  free_shipping: "Frakt-fri",
};

const TYPE_CHIP: Record<DiscountCodeRow["discountType"], string> = {
  percentage: "bg-blue-50 text-blue-700",
  fixed_amount: "bg-emerald-50 text-emerald-700",
  free_shipping: "bg-cyan-50 text-cyan-700",
};

function statusFor(r: DiscountCodeRow): { label: string; tone: string; bg: string } {
  const now = Date.now();
  if (!r.isActive) return { label: "Pauset", tone: "text-amber-700", bg: "bg-amber-50" };
  if (r.expiresAt && new Date(r.expiresAt).getTime() < now) return { label: "Utløpt", tone: "text-slate-500", bg: "bg-slate-100" };
  if (r.startsAt && new Date(r.startsAt).getTime() > now) return { label: "Planlagt", tone: "text-blue-700", bg: "bg-blue-50" };
  return { label: "Aktiv", tone: "text-emerald-700", bg: "bg-emerald-50" };
}

function formatVerdi(r: DiscountCodeRow): string {
  if (r.discountType === "percentage") return `${r.discountValue} %`;
  if (r.discountType === "fixed_amount") return `kr ${r.discountValue}`;
  return "Frakt gratis";
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("nb-NO", { day: "numeric", month: "short" });
}

export default function Rabatter() {
  const { t } = useTranslation();
  const [visSkaper, setVisSkaper] = useState(false);
  const [valgtId, setValgtId] = useState<string | null>(null);
  const codesQuery = useDiscountCodes();
  const statsQ = useOrderStats(30);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");
  const stats = statsQ.data;
  const queryClient = useQueryClient();

  // Direkte aktiver/pause-toggle for rabatt-koder rett i tabellraden.
  const toggleMutation = useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
      const res = await fetch(`/api/admin/discount-codes/${id}`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive }),
      });
      if (!res.ok) throw new Error("Kunne ikke oppdatere status");
      return res.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/admin/discount-codes"] }),
  });

  const codes = codesQuery.data ?? [];
  const valgt = codes.find((c) => c.id === valgtId) ?? null;

  const aktiveAntall = useMemo(() => codes.filter((c) => statusFor(c).label === "Aktiv").length, [codes]);
  const totalBruk = useMemo(() => codes.reduce((sum, c) => sum + c.usesCount, 0), [codes]);

  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Rabatter & gavekort", "Rabatt-koder"]}
      pageTitle="Rabatt-koder"
      pageSubtitle={"Administrer rabatt-koder, mål konverterings-løft og overvåk misbruk"}
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-import-codes">↥ Importer fra fil</button>
          <button onClick={() => setVisSkaper(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-code">+ Ny kode</button>
        </>
      }
    >
      <HubTabs activeId="rabatt" tabs={RABATT_HUB_TABS} />
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Rabatt-koder</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-rabatt-summary">
          {codesQuery.isLoading ? "Henter rabatt-koder …" : t("rabatter:codeslengthKoderAktiveantallAktiveTotalbruk", { codeslength: codes.length, aktiveAntall: aktiveAntall, totalBruk: totalBruk })}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="AKTIVE KODER"          value={String(aktiveAntall)} sub={t("rabatter:avCodesLengthTotalt", { total: codes.length })} delta={codesQuery.isLoading ? "henter…" : "live"} deltaTone="neutral" icon="%" />
        <KpiCard accent={accent} label="ORDRE 30d"             value={stats ? String(stats.totalOrders) : "—"} sub={t("rabatter:basisForMaaling")} delta={stats ? t("rabatter:completedFullfoert", { count: stats.completedOrders }) : t("rabatter:henter")} deltaTone="up" icon="◎" />
        <KpiCard accent={accent} label="OMSETNING 30d"         value={stats ? `${Math.round(stats.totalRevenue / 1000)}k` : "—"} sub="NOK · alle ordre" delta="ref-tall" deltaTone="neutral" icon="$" />
        <KpiCard accent={accent} label={"INNLØSNINGER"}          value={String(totalBruk)} sub={"alle koder · all-time"} delta="rå-tall" deltaTone="neutral" icon="↗" />
      </div>

      <AiInsightRow
        items={[
          { tone: "advarsel", label: "STATUS",
            text: codesQuery.isLoading ? "Henter rabatt-koder …" : t("rabatter:aktiveAntallAktiveKoderKlareFor", { aktiveAntall: aktiveAntall }),
            sub: "Bruk «+ Ny kode» for å sette opp en ny kupong.",
            onClick: () => setVisSkaper(true), testId: "ai-rabatt-0" },
          { tone: "mulighet", label: "POTENSIAL",
            text: stats ? `${stats.totalOrders} ordre / 30d kan måles for kampanje-effekt` : "Henter ordre …",
            sub: "Knytt rabatt-bruk til ordre for å fordele AOV-løft per kode.",
            onClick: goto("rapport"), testId: "ai-rabatt-1" },
        ]}
      />

      <Card title="Rabatt-koder" subtitle={codes.length > 0 ? `${codes.length} koder` : "Ingen koder enda"} className="col-span-12">
        {codesQuery.isLoading && (
          <div className="text-[12px] text-slate-500 py-6 text-center" data-testid="text-rabatt-loading">Henter rabatt-koder …</div>
        )}
        {codesQuery.isError && (
          <div className="text-[12px] text-rose-600 py-6 text-center" data-testid="text-rabatt-error">Kunne ikke hente rabatt-koder.</div>
        )}
        {!codesQuery.isLoading && !codesQuery.isError && codes.length === 0 && (
          <AdminEmptyState />
        )}
        {!codesQuery.isLoading && !codesQuery.isError && codes.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Kode</th>
                <th className="text-left">Type</th>
                <th className="text-left">Verdi</th>
                <th className="text-left">Bruk</th>
                <th className="text-left">Gyldig til</th>
                <th className="text-left">Status</th>
                <th className="text-right">Handling</th>
              </tr>
            </thead>
            <tbody>
              {codes.map((c) => {
                const status = statusFor(c);
                const usesLabel = c.maxUses != null ? `${c.usesCount} / ${c.maxUses}` : `${c.usesCount}`;
                return (
                  <tr key={c.id} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/60" data-testid={`row-rabatt-${c.id}`}>
                    <td className="py-2.5">
                      <div className="font-mono text-slate-900 font-semibold" data-testid={`text-rabatt-code-${c.id}`}>{c.code}</div>
                      {c.description && <div className="text-[11px] text-slate-500 truncate max-w-xs">{c.description}</div>}
                    </td>
                    <td>
                      <span className={`text-[11px] font-medium px-2 py-0.5 rounded ${TYPE_CHIP[c.discountType]}`}>{TYPE_LABEL[c.discountType]}</span>
                    </td>
                    <td className="tabular-nums text-slate-800">{formatVerdi(c)}</td>
                    <td className="tabular-nums text-slate-700">{usesLabel}</td>
                    <td className="text-[12px] text-slate-600">{formatDate(c.expiresAt)}</td>
                    <td>
                      <span className={`text-[11px] font-medium px-2 py-0.5 rounded ${status.bg} ${status.tone}`} data-testid={`text-rabatt-status-${c.id}`}>{status.label}</span>
                    </td>
                    <td className="text-right">
                      <div className="inline-flex gap-1">
                        <button
                          onClick={(e) => { e.stopPropagation(); toggleMutation.mutate({ id: c.id, isActive: !c.isActive }); }}
                          disabled={toggleMutation.isPending}
                          className={`text-[11px] rounded-md px-2.5 py-1 border disabled:opacity-50 ${c.isActive ? "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100" : "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"}`}
                          data-testid={`btn-rabatt-toggle-${c.id}`}
                          aria-pressed={c.isActive}
                        >{c.isActive ? "Pause" : "Aktiver"}</button>
                        <button
                          onClick={() => setValgtId(c.id)}
                          className="text-[11px] border border-slate-200 rounded-md px-2.5 py-1 hover:bg-slate-50 text-slate-700"
                          data-testid={`btn-rabatt-aapne-${c.id}`}
                        >{"Åpne →"}</button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </NerveShell>
    {visSkaper && <RabattSkaperOverlay onClose={() => setVisSkaper(false)} />}
    {valgt && <RabattKodeDetaljDrawerOverlay record={valgt} onClose={() => setValgtId(null)} />}
    </>
  );
}
