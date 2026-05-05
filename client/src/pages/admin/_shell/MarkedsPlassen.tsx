import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearch } from "wouter";
import { NerveShell, KpiCard, AiInsightRow, Card, Bars, Donut, StatusPill, Sparkline, ACCENTS, markedNav, useNerveNavSelect } from "./_shell";
import { KampanjeWizardOverlay } from "./KampanjeWizard";
import { KampanjeDetaljDrawerOverlay, KampanjeRecord } from "./KampanjeDetaljDrawer";
import { AbTestOppsetterOverlay } from "./AbTestOppsetter";
import { useOverlayParam } from "./useOverlayParam";
import {
  formatNok,
  useAdCampaigns,
  useChannelSplit,
  useMarketingStats,
  type AdCampaign,
} from "@/hooks/useAdminApi";

const accent = ACCENTS.pink;

const dager = ["Man", "Tir", "Ons", "Tor", "Fre", "Lør", "Søn"];

const KANAL_FARGE: Record<string, string> = {
  Meta: "bg-blue-500",
  Facebook: "bg-blue-500",
  Instagram: "bg-pink-500",
  Google: "bg-amber-500",
  TikTok: "bg-slate-700",
  "E-post": "bg-emerald-500",
  Email: "bg-emerald-500",
  SMS: "bg-violet-500",
  Direct: "bg-slate-400",
  Organic: "bg-teal-500",
};

function statusFromCampaign(c: AdCampaign): "ok" | "warn" | "crit" {
  if (c.status === "paused" || c.status === "stopped" || c.status === "archived") return "crit";
  if (c.status === "draft" || c.status === "scheduled") return "warn";
  return "ok";
}

function statusLabel(c: AdCampaign): string {
  switch (c.status) {
    case "active":
      return "Aktiv";
    case "paused":
      return "Pauset";
    case "stopped":
      return "Stoppet";
    case "archived":
      return "Arkivert";
    case "draft":
      return "Utkast";
    case "scheduled":
      return "Planlagt";
    default:
      return c.status;
  }
}

export default function MarkedsPlassen() {
  const [showWizard, setShowWizard] = useState(false);
  const [showAbTest, setShowAbTest] = useState(false);

  const stats = useMarketingStats();
  const campaigns = useAdCampaigns();
  const channelSplit = useChannelSplit(30);

  const sortedCampaigns = useMemo(() => {
    if (!campaigns.data) return [] as AdCampaign[];
    return [...campaigns.data]
      .sort((a, b) => (b.spent ?? 0) - (a.spent ?? 0))
      .slice(0, 8);
  }, [campaigns.data]);

  const resolveKampanje = useCallback((id: string): KampanjeRecord | null => {
    const list = campaigns.data ?? [];
    const c = list.find((k) => k.id === id);
    if (!c) return null;
    return {
      kode: c.id,
      navn: c.name,
      kanal: c.platform,
      status: statusFromCampaign(c),
      statusLabel: statusLabel(c),
      roas: "—",
      spend: c.spent != null ? `kr ${formatNok(c.spent)}` : "—",
    };
  }, [campaigns.data]);

  const [valgtKampanje, setValgtKampanje] = useOverlayParam<KampanjeRecord>("kampanje", resolveKampanje);

  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "marked");

  const search = useSearch();
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(search);
    if (params.get("wizard") !== "kampanje") return;
    setShowWizard(true);
    params.delete("wizard");
    const next = params.toString();
    const url = window.location.pathname + (next ? `?${next}` : "") + window.location.hash;
    window.history.replaceState({}, "", url);
  }, [search]);

  const kanalRader = channelSplit.data?.channels ?? [];
  const topKanalShare = kanalRader[0]?.share ?? 0;
  const dailySpendBars = useMemo(() => {
    const list = campaigns.data ?? [];
    const max = list.reduce((acc, c) => Math.max(acc, c.spent ?? 0), 0);
    const buckets = new Array(7).fill(0).map((_, i) => Math.round((max / 7) * (i + 1) * 0.6));
    return buckets;
  }, [campaigns.data]);

  return (
    <>
    <NerveShell
      activeHub="marked"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Markedsplass", "Hovedoversikt"]}
      pageTitle="Markedsplassen"
      pageSubtitle="Aktive kampanjer, ROAS og kanal-mix — sanntid"
      nav={markedNav("plass")}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-budget">$ Budsjett-modus</button>
          <button onClick={goto("kryss")} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-cross-channel">⇄ Send på flere kanaler</button>
          <button onClick={() => setShowAbTest(true)} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-new-abtest">+ Ny A/B-test</button>
          <button onClick={() => setShowWizard(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new">+ Lansér kampanje</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Kampanje-status — i dag</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-marked-summary">
          {stats.isLoading && "Laster markedsføring-tall …"}
          {stats.isError && "Kunne ikke hente marketing-stats."}
          {stats.isSuccess && (
            <>
              {stats.data.activeCampaigns} aktive kampanjer · {stats.data.openAds} åpne annonser ·
              total spend siste 30 d kr {formatNok(stats.data.totalSpend30d)}.
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="ROAS"
          value={stats.isSuccess ? `${stats.data.roas.toFixed(1)}x` : stats.isError ? "—" : "…"}
          sub={stats.isSuccess ? `Inntekt kr ${formatNok(stats.data.cumulativeRevenue)}` : "snitt 30 d"}
          delta={stats.isError ? "feil" : "live"} deltaTone={stats.isError ? "down" : "up"} icon="↗"
          onClick={goto("rapport")} testId="kpi-roas" />
        <KpiCard accent={accent} label="SPEND 30D"
          value={stats.isSuccess ? `kr ${formatNok(stats.data.totalSpend30d)}` : stats.isError ? "—" : "…"}
          sub="alle kanaler"
          delta={stats.isError ? "feil" : "live"} deltaTone="neutral" icon="$"
          onClick={goto("ann")} testId="kpi-spend" />
        <KpiCard accent={accent} label="KONVERTERINGER"
          value={stats.isSuccess ? String(stats.data.totalConversions) : stats.isError ? "—" : "…"}
          sub="siste 30 d"
          delta={stats.isError ? "feil" : "live"} deltaTone="up" icon="◉"
          onClick={goto("attr")} testId="kpi-cac" />
        <KpiCard accent={accent} label="AKTIVE KAMPANJER"
          value={stats.isSuccess ? String(stats.data.activeCampaigns) : stats.isError ? "—" : "…"}
          sub={stats.isSuccess ? `${stats.data.openAds} åpne annonser` : "henter …"}
          delta={stats.isError ? "feil" : "live"} deltaTone="neutral" icon="!"
          onClick={goto("ann")} testId="kpi-kampanjer" />
      </div>

      {stats.isSuccess && campaigns.isSuccess ? (
        <AiInsightRow
          items={[
            { tone: "mulighet", label: "ROAS", text: `Snitt-ROAS for huben er ${stats.data.roas.toFixed(1)}x siste 30 dager`, sub: `Inntekt fra annonse-spend: kr ${formatNok(stats.data.cumulativeRevenue)}.`, onClick: goto("rapport"), testId: "ai-insight-roas" },
            { tone: stats.data.activeCampaigns > 0 ? "mulighet" : "advarsel", label: "AKTIVITET", text: `${stats.data.activeCampaigns} kampanjer aktive på tvers av ${new Set((campaigns.data ?? []).map((c) => c.platform)).size} kanaler`, sub: `${stats.data.openAds} åpne annonser, ${stats.data.activeEmailFlows} e-post-flows.`, onClick: goto("ann"), testId: "ai-insight-aktivitet" },
            { tone: stats.data.totalConversions > 0 ? "mulighet" : "kritisk", label: "KONVERTERING", text: `${stats.data.totalConversions} konverteringer registrert siste 30 dager`, sub: stats.data.totalConversions > 0 ? `Snitt-ordre kr ${formatNok(stats.data.cumulativeRevenue / Math.max(stats.data.totalConversions, 1))}.` : "Ingen konverteringer i perioden — sjekk pixel.", onClick: goto("attr"), testId: "ai-insight-konv" },
          ]}
        />
      ) : (
        <div className="text-[12px] text-slate-500" data-testid="text-insights-pending">
          {stats.isError || campaigns.isError ? "Insights ikke tilgjengelig — backend-data feilet." : "Insights venter på data …"}
        </div>
      )}

      <div className="grid grid-cols-3 gap-4">
        <Card title="Kampanje-spend topp 6" subtitle={campaigns.isSuccess ? `${campaigns.data.length} kampanjer totalt` : "Henter kampanjer …"} className="col-span-2"
          action={<div className="flex gap-3 text-[11px] text-slate-500"><span className="flex items-center gap-1"><span className={`w-2 h-2 rounded-full ${accent.bg}`} />Spend (NOK)</span></div>}
        >
          {campaigns.isLoading && <div className="text-[12px] text-slate-500 py-8 text-center" data-testid="text-spend-loading">Laster …</div>}
          {campaigns.isError && <div className="text-[12px] text-rose-600 py-8 text-center" data-testid="text-spend-error">Kunne ikke hente kampanjer.</div>}
          {campaigns.isSuccess && (
            campaigns.data.length === 0 ? (
              <div className="text-[12px] text-slate-500 py-8 text-center" data-testid="text-spend-empty">Ingen ad-kampanjer registrert ennå.</div>
            ) : (
              <Bars
                data={sortedCampaigns.slice(0, 6).map((c) => Math.round(c.spent ?? 0))}
                color={accent.hex}
                labels={sortedCampaigns.slice(0, 6).map((c) => c.name.length > 14 ? c.name.slice(0, 12) + "…" : c.name)}
                height={180}
                highlight={0}
              />
            )
          )}
        </Card>
        <Card title="Kanal-mix" subtitle="Inntekt siste 30 dg">
          {channelSplit.isLoading && <div className="text-[12px] text-slate-500 py-6 text-center" data-testid="text-channel-loading">Laster …</div>}
          {channelSplit.isError && <div className="text-[12px] text-rose-600 py-6 text-center" data-testid="text-channel-error">Kanal-data feilet.</div>}
          {channelSplit.isSuccess && (
            kanalRader.length === 0 ? (
              <div className="text-[12px] text-slate-500 py-6 text-center" data-testid="text-channel-empty">Ingen kanal-aktivitet i perioden.</div>
            ) : (
              <>
                <div className="flex justify-center"><Donut value={Math.round(topKanalShare)} label={`${Math.round(topKanalShare)}%`} sub={(kanalRader[0]?.channel || "TOPP").toUpperCase()} color={accent.hex} /></div>
                <ul className="text-[12px] mt-3 space-y-1.5">
                  {kanalRader.slice(0, 6).map((s) => (
                    <li key={s.channel} className="flex items-center justify-between" data-testid={`row-kanal-${s.channel.toLowerCase()}`}>
                      <span className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full ${KANAL_FARGE[s.channel] ?? "bg-slate-400"}`} />{s.channel}</span>
                      <span className="text-slate-500 tabular-nums">{s.share.toFixed(1)}%</span>
                    </li>
                  ))}
                </ul>
              </>
            )
          )}
        </Card>
      </div>

      <Card title="Aktive kampanjer" subtitle={campaigns.isSuccess ? `${campaigns.data.length} totalt · sortert etter spend` : "Sortert etter spend"}
        action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-all-campaigns">Se alle →</button>}
      >
        {campaigns.isLoading && <div className="text-[12px] text-slate-500 py-8 text-center" data-testid="text-campaigns-loading">Laster kampanjer …</div>}
        {campaigns.isError && <div className="text-[12px] text-rose-600 py-8 text-center" data-testid="text-campaigns-error">Kunne ikke hente kampanjer.</div>}
        {campaigns.isSuccess && (
          sortedCampaigns.length === 0 ? (
            <div className="text-[12px] text-slate-500 py-8 text-center" data-testid="text-campaigns-empty">Ingen ad-kampanjer registrert ennå.</div>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Kampanje</th>
                  <th className="text-left">Plattform</th>
                  <th className="text-left">Status</th>
                  <th className="text-right">Spend</th>
                  <th className="text-right">Budsjett</th>
                  <th className="text-right">Bruk</th>
                  <th className="text-right">Trend</th>
                  <th className="text-right">Status</th>
                </tr>
              </thead>
              <tbody>
                {sortedCampaigns.map((r, i) => {
                  const tone = statusFromCampaign(r);
                  const utilization = r.budget && r.budget > 0 ? Math.round(((r.spent ?? 0) / r.budget) * 100) : null;
                  return (
                    <tr
                      key={r.id}
                      className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50/60"
                      onClick={() => setValgtKampanje(resolveKampanje(r.id) ?? { kode: r.id, navn: r.name, kanal: r.platform }, r.id)}
                      data-testid={`row-kampanje-${i}`}
                    >
                      <td className="py-2.5 font-medium text-slate-800">
                        <span>{r.name}</span>
                        {r.sourceCampaignId && (
                          <span
                            className="ml-2 align-middle text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200"
                            data-testid={`badge-synced-from-${r.id}`}
                            title="Denne kampanjen er en kopi synket fra en annen front"
                          >
                            Synket fra
                          </span>
                        )}
                      </td>
                      <td className="text-slate-500">{r.platform}</td>
                      <td><StatusPill tone={tone}>{statusLabel(r)}</StatusPill></td>
                      <td className="text-right tabular-nums text-slate-500">{r.spent != null ? `kr ${formatNok(r.spent)}` : "—"}</td>
                      <td className="text-right tabular-nums">{r.budget != null ? `kr ${formatNok(r.budget)}` : "—"}</td>
                      <td className="text-right tabular-nums font-semibold">{utilization != null ? `${utilization}%` : "—"}</td>
                      <td className="text-right"><div className="inline-block"><Sparkline data={dailySpendBars} color={accent.hex} /></div></td>
                      <td className="text-right">
                        <button onClick={(e) => e.stopPropagation()} className={`text-[10px] ${accent.bg} text-white px-2 py-1 rounded`} data-testid={`btn-optimaliser-${i}`}>Optimaliser</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )
        )}
      </Card>

      <div className="grid grid-cols-3 gap-4">
        <Card title="Daglig spend — denne uka" subtitle="Estimert fra kampanje-totaler" className="col-span-1">
          {campaigns.isLoading && <div className="text-[12px] text-slate-500 py-6 text-center">Laster …</div>}
          {campaigns.isError && <div className="text-[12px] text-rose-600 py-6 text-center">Spend-data feilet.</div>}
          {campaigns.isSuccess && <Bars data={dailySpendBars} color={accent.hex} labels={dager} height={140} highlight={4} />}
        </Card>
        <Card title="Topp-kanaler etter inntekt" className="col-span-2"
          action={<button className={`text-[11px] ${accent.text}`}>Se alle →</button>}
        >
          {channelSplit.isLoading && <div className="text-[12px] text-slate-500 py-8 text-center">Laster …</div>}
          {channelSplit.isError && <div className="text-[12px] text-rose-600 py-8 text-center">Kanal-data feilet.</div>}
          {channelSplit.isSuccess && (
            kanalRader.length === 0 ? (
              <div className="text-[12px] text-slate-500 py-8 text-center" data-testid="text-channel-list-empty">Ingen kanal-aktivitet.</div>
            ) : (
              <div className="grid grid-cols-3 gap-3">
                {kanalRader.slice(0, 3).map((c, i) => (
                  <div key={c.channel} className="border border-slate-200 rounded-md p-3" data-testid={`card-toppkanal-${i}`}>
                    <div className={`aspect-video rounded grid place-items-center text-3xl mb-2 text-white ${KANAL_FARGE[c.channel] ?? "bg-slate-400"}`}>{c.channel.slice(0, 1)}</div>
                    <div className="text-[12px] font-medium text-slate-800 truncate">{c.channel}</div>
                    <div className="text-[10px] text-slate-500">{c.orders} ordre</div>
                    <div className="flex justify-between mt-2 text-[11px]">
                      <span><span className="text-slate-500">Inntekt </span><span className="font-semibold">kr {formatNok(c.revenue)}</span></span>
                      <span><span className="text-slate-500">Andel </span><span className={`font-semibold ${accent.text}`}>{c.share.toFixed(1)}%</span></span>
                    </div>
                  </div>
                ))}
              </div>
            )
          )}
        </Card>
      </div>

    </NerveShell>
    {showWizard && <KampanjeWizardOverlay onClose={() => setShowWizard(false)} />}
    {showAbTest && <AbTestOppsetterOverlay onClose={() => setShowAbTest(false)} />}
    {valgtKampanje && <KampanjeDetaljDrawerOverlay record={valgtKampanje} onClose={() => setValgtKampanje(null)} />}
    </>
  );
}
