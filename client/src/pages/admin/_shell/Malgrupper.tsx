import { useCallback, useMemo, useState } from "react";
import { NerveShell, KpiCard, AiInsightRow, Card, Donut, ACCENTS, markedNav } from "./_shell";
import { MalgruppeSegmentDetaljDrawerOverlay, MalgruppeSegmentRecord } from "./MalgruppeSegmentDetaljDrawer";
import { SegmentByggerOverlay } from "./SegmentBygger";
import { useOverlayParam } from "./useOverlayParam";
import { useCustomerStats, useCustomers, type CustomerStats } from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.pink;

interface RfmDef {
  id: string;
  navn: string;
  regel: string;
  beskr: string;
  farge: string;
  pickFromStats: (s: CustomerStats) => number;
}

const RFM_GRUPPER: RfmDef[] = [
  { id: "champions", navn: "Champions",         regel: t("malgrupper:rFMChampionsRecencyFrequencyMonetary"),         beskr: t("malgrupper:nyligOfteHoeytBeloep"), farge: "bg-emerald-500", pickFromStats: (s) => s.champions },
  { id: "loyal",     navn: t("malgrupper:lojaleKunder"),     regel: t("malgrupper:rFMLoyalGjentatteKjoepMiddels"),                   beskr: t("malgrupper:ofteMiddelsBeloep"),      farge: "bg-pink-500",    pickFromStats: (s) => s.loyal },
  { id: "atRisk",    navn: "I fare",            regel: "RFM = at-risk (lav recency, ikke nylig)",                       beskr: "Lav frekvens, ikke nylig",  farge: "bg-orange-500",  pickFromStats: (s) => s.atRisk },
  { id: "blocked",   navn: "Blokkerte / fraud", regel: "Blokkert eller fraud-score over terskel",                       beskr: "Sperret konto",             farge: "bg-rose-500",    pickFromStats: (s) => s.blocked },
];

export default function Malgrupper() {
  const customerStats = useCustomerStats();
  const customers = useCustomers({ limit: 500 });
  const [visBygger, setVisBygger] = useState(false);

  const segmenter = useMemo<MalgruppeSegmentRecord[]>(() => {
    if (!customerStats.data) return [];
    return RFM_GRUPPER
      .filter((g) => g.pickFromStats(customerStats.data!) > 0)
      .map((g) => ({
        id: g.id,
        navn: g.navn,
        regel: g.regel,
        antall: g.pickFromStats(customerStats.data!),
        plattformer: ["M", "K"],
        sist: "—",
      }));
  }, [customerStats.data]);

  const resolveSegment = useCallback((id: string): MalgruppeSegmentRecord | null => {
    return segmenter.find((s) => s.id === id) ?? null;
  }, [segmenter]);
  const [valgtSegment, setValgtSegment] = useOverlayParam<MalgruppeSegmentRecord>("segment", resolveSegment);

  const totals = customerStats.data ?? { total: 0, champions: 0, loyal: 0, atRisk: 0, blocked: 0 };
  const aktiveAndel = totals.total > 0 ? Math.round(((totals.champions + totals.loyal) / totals.total) * 100) : 0;

  const recencyAktive = useMemo(() => {
    if (!customers.data) return null;
    const ms30d = 30 * 24 * 60 * 60 * 1000;
    const now = Date.now();
    return customers.data.filter((c) => c.lastOrderAt && now - new Date(c.lastOrderAt).getTime() < ms30d).length;
  }, [customers.data]);

  const isLoading = customerStats.isLoading;
  const isError = customerStats.isError;
  const isReady = customerStats.isSuccess;

  const platformBg: Record<string, string> = { M: "#0668E1", G: "#4285F4", K: "#FF6900" };
  const platformLabel: Record<string, string> = { M: "Meta", G: "Google", K: "Klaviyo" };

  return (
    <>
    <NerveShell
      activeHub="marked"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={[t("malgrupper:markedsfoering"), t("malgrupper:maalgrupper")]}
      pageTitle={t("malgrupper:maalgrupper")}
      pageSubtitle={isReady ? t("malgrupper:segmenterLengthRfmSegmenterFraKundeStats", { count: segmenter.length, total: totals.total.toLocaleString("nb-NO") }) : t("malgrupper:rfmBaserteMaalgrupper")}
      nav={markedNav("malg")}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-sync-all">{t("malgrupper:syncAlleNaa")}</button>
          <button onClick={() => setVisBygger(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-segment">+ Nytt segment</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">{t("malgrupper:maalgrupperOgSegmentering")}</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-malg-summary">
          {isLoading && "Laster kunde-stats …"}
          {isError && "Kunne ikke hente kunde-stats."}
          {isReady && (
            <>
              {t("malgrupper:totalsKunderFordeltPaSegmenter", { total: totals.total.toLocaleString("nb-NO"), count: segmenter.length, champions: totals.champions, loyal: totals.loyal })}
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="SEGMENTER (RFM)"
          value={isReady ? String(segmenter.length) : isError ? "—" : "…"}
          sub={t("malgrupper:basertPaaKundeStats")}
          delta={isError ? "feil" : "live"} deltaTone={isError ? "down" : "up"} icon="◐" />
        <KpiCard accent={accent} label="CHAMPIONS"
          value={isReady ? totals.champions.toLocaleString("nb-NO") : isError ? "—" : "…"}
          sub={isReady ? `${totals.total > 0 ? Math.round((totals.champions / totals.total) * 100) : 0}% av base` : "henter …"}
          delta={isError ? "feil" : "live"} deltaTone="up" icon="◉" />
        <KpiCard accent={accent} label="LOJALE"
          value={isReady ? totals.loyal.toLocaleString("nb-NO") : isError ? "—" : "…"}
          sub={isReady ? `${totals.total > 0 ? Math.round((totals.loyal / totals.total) * 100) : 0}% av base` : "henter …"}
          delta={isError ? "feil" : "live"} deltaTone="up" icon="≈" />
        <KpiCard accent={accent} label="MED RECENCY <30d"
          value={recencyAktive != null ? recencyAktive.toLocaleString("nb-NO") : customers.isError ? "—" : "…"}
          sub={customers.isSuccess ? `av ${customers.data.length.toLocaleString("nb-NO")} hentet` : "henter …"}
          delta={customers.isError ? "feil" : "live"} deltaTone="up" icon="↗" />
      </div>

      {isReady ? (
        <AiInsightRow
          items={[
            { tone: totals.atRisk > 0 ? "advarsel" : "mulighet", label: "I FARE", text: t("malgrupper:totalsatRiskKunderErIRfm", { totalsatRisk: totals.atRisk }), sub: totals.atRisk > 0 ? t("malgrupper:vurderVinnTilbakeFlow") : t("malgrupper:ingenKunderIRisiko") },
            { tone: totals.blocked > 0 ? "kritisk" : "mulighet", label: "BLOKKERT", text: t("malgrupper:totalsblockedKunderErBlokkertEller", { totalsblocked: totals.blocked }), sub: totals.blocked > 0 ? t("malgrupper:maaHoldesUtenfor") : t("malgrupper:ingenBlokkerte") },
          ]}
        />
      ) : (
        <div className="text-[12px] text-slate-500" data-testid="text-malg-insights-pending">
          {isError ? "Insights ikke tilgjengelig — kunde-stats feilet." : t("malgrupper:insightsVenterPaaData")}
        </div>
      )}

      <div className="grid grid-cols-12 gap-4">
        <Card
          title="Segmenter"
          subtitle={isReady ? `${segmenter.length} RFM-grupper med kunder` : "Henter …"}
          className="col-span-8"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-all-segments">Se alle →</button>}
        >
          {isLoading && <div className="text-[12px] text-slate-500 py-12 text-center" data-testid="text-segments-loading">Henter segmenter …</div>}
          {isError && <div className="text-[12px] text-rose-600 py-12 text-center" data-testid="text-segments-error">Kunne ikke hente kunde-stats.</div>}
          {isReady && (
            segmenter.length === 0 ? (
              <div className="text-[12px] text-slate-500 py-12 text-center" data-testid="text-segments-empty">{t("malgrupper:ingenRfmSegmenterMedKunder")}</div>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                  <tr>
                    <th className="text-left py-2">Segment</th>
                    <th className="text-left">Regel</th>
                    <th className="text-right">Personer</th>
                    <th className="text-left pl-3">Plattformer</th>
                    <th className="text-right">Sist sync</th>
                  </tr>
                </thead>
                <tbody>
                  {segmenter.map((s, i) => (
                    <tr
                      key={s.id}
                      className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50 transition"
                      onClick={() => setValgtSegment(s, s.id)}
                      data-testid={`row-segment-${i}`}
                    >
                      <td className="py-2.5 font-medium text-slate-800">{s.navn}</td>
                      <td className="text-[11px] text-slate-500">{s.regel}</td>
                      <td className="text-right tabular-nums font-semibold text-slate-800">{s.antall.toLocaleString("nb-NO")}</td>
                      <td className="pl-3">
                        <div className="flex gap-1">
                          {s.plattformer.map((p) => (
                            <span
                              key={p}
                              className="w-5 h-5 rounded text-white text-[10px] grid place-items-center font-bold"
                              style={{ background: platformBg[p] }}
                              title={platformLabel[p]}
                            >
                              {p}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="text-right text-[11px] text-slate-500 tabular-nums">{s.sist}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}
        </Card>

        <Card
          title="Lookalike-modeller"
          subtitle="Avhenger av Meta- og Google-integrasjon"
          className="col-span-4"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-new-lal">+ Ny modell</button>}
        >
          <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-3 text-[12px] text-amber-800" data-testid="text-lookalike-disclaimer">
            <div className="font-semibold mb-1">{t("malgrupper:ikkeKobletEnnaa")}</div>
            Lookalike-modeller hentes fra Meta- og Google-annonsekontoer som ikke er synket inn i MATRIX-backend. Funksjonen aktiveres i en senere fase — bygges i N7-flyttingen.
          </div>
        </Card>
      </div>

      <Card
        title="RFM-fordeling"
        subtitle="Recency · Frequency · Monetary — fra kunde-stats"
        className="col-span-12"
      >
        {isLoading && <div className="text-[12px] text-slate-500 py-8 text-center">Henter …</div>}
        {isError && <div className="text-[12px] text-rose-600 py-8 text-center">Feil ved henting.</div>}
        {isReady && (
          totals.total === 0 ? (
            <div className="text-[12px] text-slate-500 py-8 text-center" data-testid="text-rfm-empty">{t("malgrupper:ingenKunderRegistrertEnnaa")}</div>
          ) : (
            <div className="grid grid-cols-12 gap-6 items-center">
              <div className="col-span-4 flex justify-center">
                <Donut value={aktiveAndel} label={`${aktiveAndel}%`} sub="AKTIVE GRUPPER" color={accent.hex} size={180} />
              </div>
              <div className="col-span-8">
                <ul className="space-y-2.5">
                  {RFM_GRUPPER.map((g, i) => {
                    const antall = g.pickFromStats(totals);
                    const andel = totals.total > 0 ? Math.round((antall / totals.total) * 100) : 0;
                    return (
                      <li key={g.id} className="flex items-center gap-3" data-testid={`row-rfm-${i}`}>
                        <span className={`w-2.5 h-2.5 rounded-full ${g.farge}`} />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-medium text-slate-800">{g.navn}</span>
                            <span className="text-sm font-semibold text-slate-700 tabular-nums">{andel}% · {antall.toLocaleString("nb-NO")}</span>
                          </div>
                          <div className="text-[11px] text-slate-500">{g.beskr}</div>
                          <div className="mt-1 h-1 bg-slate-100 rounded-full overflow-hidden">
                            <div className={`h-full ${g.farge}`} style={{ width: `${Math.min(andel * 2.5, 100)}%` }} />
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          )
        )}
      </Card>
    </NerveShell>
    {valgtSegment && <MalgruppeSegmentDetaljDrawerOverlay record={valgtSegment} onClose={() => setValgtSegment(null)} />}
    {visBygger && <SegmentByggerOverlay onClose={() => setVisBygger(false)} />}
    </>
  );
}
