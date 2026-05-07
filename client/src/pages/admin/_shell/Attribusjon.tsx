import { useMemo } from "react";
import { NerveShell, KpiCard, AiInsightRow, Card, ACCENTS, markedNav } from "./_shell";
import { useAdminNavSelect } from "../navBridge";
import { formatNok, formatOreAsKr, useAttribution } from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.pink;

const KANAL_STIL: Record<string, { bg: string; text: string; border: string }> = {
  meta:        { bg: "bg-blue-50",    text: "text-blue-700",    border: "border-blue-200" },
  facebook:    { bg: "bg-blue-50",    text: "text-blue-700",    border: "border-blue-200" },
  instagram:   { bg: "bg-pink-50",    text: "text-pink-700",    border: "border-pink-200" },
  google:      { bg: "bg-amber-50",   text: "text-amber-700",   border: "border-amber-200" },
  organic:     { bg: "bg-emerald-50", text: "text-emerald-700", border: "border-emerald-200" },
  email:       { bg: "bg-violet-50",  text: "text-violet-700",  border: "border-violet-200" },
  sms:         { bg: "bg-cyan-50",    text: "text-cyan-700",    border: "border-cyan-200" },
  direct:      { bg: "bg-slate-100",  text: "text-slate-700",   border: "border-slate-200" },
  tiktok:      { bg: "bg-stone-100",  text: "text-stone-700",   border: "border-stone-200" },
  unknown:     { bg: "bg-slate-50",   text: "text-slate-600",   border: "border-slate-200" },
};

function stilFor(source: string) {
  const key = (source || "unknown").toLowerCase();
  return KANAL_STIL[key] ?? KANAL_STIL.unknown;
}

function formatVarighet(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "—";
  if (sec < 60) return `${Math.round(sec)} s`;
  if (sec < 3600) return `${Math.round(sec / 60)} min`;
  if (sec < 86400) return `${(sec / 3600).toFixed(1)} t`;
  return `${(sec / 86400).toFixed(1)} d`;
}

export default function Attribusjon() {
  const attribution = useAttribution(30);
  const navAdmin = useAdminNavSelect();

  const totalLastTouchOrders = useMemo(() => (attribution.data?.lastTouch ?? []).reduce((s, r) => s + r.orders, 0), [attribution.data]);
  const totalLastTouchRevenue = useMemo(() => (attribution.data?.lastTouch ?? []).reduce((s, r) => s + r.revenue, 0), [attribution.data]);
  const totalFirstTouchOrders = useMemo(() => (attribution.data?.firstTouch ?? []).reduce((s, r) => s + r.orders, 0), [attribution.data]);

  const topLastTouch = (attribution.data?.lastTouch ?? [])[0];
  const topFirstTouch = (attribution.data?.firstTouch ?? [])[0];

  const lastTouchSorted = useMemo(() => [...(attribution.data?.lastTouch ?? [])].sort((a, b) => b.revenue - a.revenue), [attribution.data]);
  const firstTouchSorted = useMemo(() => [...(attribution.data?.firstTouch ?? [])].sort((a, b) => b.revenue - a.revenue), [attribution.data]);
  const timeRows = attribution.data?.timeToConvert ?? [];
  const returnRows = attribution.data?.returnRate ?? [];

  return (
    <NerveShell
      activeHub="marked"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={[t("attribusjon:markedsfoering"), "Attribusjon"]}
      pageTitle="Attribusjon"
      pageSubtitle={t("attribusjon:hvilkeKanalerFaarKredittFor")}
      nav={markedNav("attr")}
      accent={accent}
      headerActions={
        <>
          <button
            onClick={() => navAdmin("trafikk-konvertering", "marked")}
            className="text-sm border border-violet-200 text-violet-700 rounded-md px-3 py-1.5 hover:bg-violet-50"
            data-testid="link-til-trafikk-konvertering"
          >
            ◉ SEO + LLM-konvertering →
          </button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-compare-models">≡ Sammenlign modeller</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-export-report">{t("attribusjon:eksporterRapport")}</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Attribusjon — siste 30 dager</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-attr-summary">
          {attribution.isLoading && "Henter attribusjons-data …"}
          {attribution.isError && "Kunne ikke hente attribusjons-data."}
          {attribution.isSuccess && (
            <>
              {t("attribusjon:konverteringerFordeltPaaKanaler", { orders: totalLastTouchOrders, channels: (attribution.data!.lastTouch ?? []).length })}
              {" · "}kr {formatNok(totalLastTouchRevenue)} {t("attribusjon:attribuertOmsetning")}
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="ATTRIBUERT-OMS-30D"
          value={attribution.isSuccess ? `kr ${formatOreAsKr(totalLastTouchRevenue)}` : attribution.isError ? "—" : "…"}
          sub="siste-klikk-modell"
          delta={attribution.isError ? "feil" : "live"} deltaTone={attribution.isError ? "down" : "up"} icon="$" />
        <KpiCard accent={accent} label="KONVERSJONER"
          value={attribution.isSuccess ? String(totalLastTouchOrders) : attribution.isError ? "—" : "…"}
          sub="siste-klikk"
          delta={attribution.isError ? "feil" : "live"} deltaTone="up" icon="◉" />
        <KpiCard accent={accent} label="TOPP-KANAL"
          value={attribution.isSuccess && topLastTouch ? topLastTouch.source : attribution.isError ? "—" : "…"}
          sub={attribution.isSuccess && topLastTouch ? `${topLastTouch.orders} ordre · kr ${formatOreAsKr(topLastTouch.revenue)}` : "henter …"}
          delta={attribution.isError ? "feil" : "live"} deltaTone="neutral" icon="◎" />
        <KpiCard accent={accent} label={t("attribusjon:foeRSTEKlikkTopp")}
          value={attribution.isSuccess && topFirstTouch ? topFirstTouch.source : attribution.isError ? "—" : "…"}
          sub={attribution.isSuccess && topFirstTouch ? `${topFirstTouch.orders} av ${totalFirstTouchOrders} ordre` : "henter …"}
          delta={attribution.isError ? "feil" : "live"} deltaTone="up" icon="◇" />
      </div>

      {attribution.isSuccess ? (
        <AiInsightRow
          items={[
            { tone: "mulighet", label: "INNSIKT", text: topLastTouch ? `${topLastTouch.source} dominerer siste-klikk med ${totalLastTouchRevenue > 0 ? Math.round((topLastTouch.revenue / totalLastTouchRevenue) * 100) : 0}% av omsetningen` : "Ingen siste-klikk-konverteringer i perioden", sub: topLastTouch ? `Total siste-klikk-omsetning kr ${formatNok(totalLastTouchRevenue)}.` : "Sjekk at konverteringssporing er aktiv." },
            { tone: "advarsel", label: t("attribusjon:foersteVsSiste"), text: topFirstTouch && topLastTouch && topFirstTouch.source !== topLastTouch.source ? t("attribusjon:foersteVsSisteKlikk", { first: topFirstTouch.source, last: topLastTouch.source }) : t("attribusjon:foersteOgSisteKlikkLike"), sub: timeRows[0] ? t("attribusjon:snittTidTilKonvertering", { source: timeRows[0].source, varighet: formatVarighet(timeRows[0].avgSeconds) }) : t("attribusjon:ikkeNokDataForTidsanalyse") },
          ]}
        />
      ) : (
        <div className="text-[12px] text-slate-500" data-testid="text-attr-insights-pending">
          {attribution.isError ? "Insights ikke tilgjengelig — backend-data feilet." : t("attribusjon:insightsVenterPaaData")}
        </div>
      )}

      <div className="grid grid-cols-12 gap-4">
        <Card title="Konvertering-baner — siste 30 dager" subtitle={t("attribusjon:foersteBeroeringSisteBeroering")} className="col-span-8">
          {attribution.isLoading && <div className="text-[12px] text-slate-500 py-12 text-center" data-testid="text-paths-loading">Henter baner …</div>}
          {attribution.isError && <div className="text-[12px] text-rose-600 py-12 text-center" data-testid="text-paths-error">Banedata feilet.</div>}
          {attribution.isSuccess && (
            firstTouchSorted.length === 0 && lastTouchSorted.length === 0 ? (
              <div className="text-[12px] text-slate-500 py-12 text-center" data-testid="text-paths-empty">Ingen attribuerte konverteringer i perioden.</div>
            ) : (
              <div className="grid grid-cols-12 gap-4 items-center">
                <div className="col-span-4 space-y-2">
                  <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">{t("attribusjon:foersteBeroering")}</div>
                  {firstTouchSorted.slice(0, 6).map((c) => {
                    const stil = stilFor(c.source);
                    const andel = totalFirstTouchOrders > 0 ? Math.round((c.orders / totalFirstTouchOrders) * 100) : 0;
                    return (
                      <div key={`f-${c.source}`} className={`${stil.bg} rounded px-2.5 py-2 border border-slate-100 flex items-center justify-between`} data-testid={`source-${c.source.toLowerCase()}`}>
                        <span className={`text-[12px] font-semibold ${stil.text}`}>{c.source}</span>
                        <span className="text-[11px] tabular-nums text-slate-600">{andel}% · {c.orders}</span>
                      </div>
                    );
                  })}
                </div>

                <div className="col-span-1 flex flex-col items-center text-slate-300 text-lg">
                  <span>→</span><span>→</span><span>→</span>
                </div>

                <div className="col-span-3 space-y-2">
                  <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">{t("attribusjon:sisteBeroering")}</div>
                  {lastTouchSorted.slice(0, 6).map((c) => {
                    const stil = stilFor(c.source);
                    const andel = totalLastTouchOrders > 0 ? Math.round((c.orders / totalLastTouchOrders) * 100) : 0;
                    return (
                      <div key={`l-${c.source}`} className={`${stil.bg} ${stil.border} border rounded px-2.5 py-2 flex items-center justify-between`} data-testid={`mid-${c.source.toLowerCase()}`}>
                        <span className={`text-[12px] font-semibold ${stil.text}`}>{c.source}</span>
                        <span className="text-[11px] tabular-nums text-slate-600">{andel}%</span>
                      </div>
                    );
                  })}
                </div>

                <div className="col-span-1 flex flex-col items-center text-slate-300 text-lg">
                  <span>→</span><span>→</span><span>→</span>
                </div>

                <div className="col-span-3 space-y-3">
                  <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">Konvertering</div>
                  <div className={`${accent.bg} text-white rounded-md p-4`} data-testid="conv-total">
                    <div className="text-[10px] tracking-wider uppercase opacity-80">Konv. siste 30 d</div>
                    <div className="text-3xl font-semibold mt-1 tabular-nums">{totalLastTouchOrders}</div>
                    <div className="text-[11px] mt-1 opacity-90">Snitt-ordre kr {totalLastTouchOrders > 0 ? formatOreAsKr(totalLastTouchRevenue / totalLastTouchOrders) : "—"} · kr {formatOreAsKr(totalLastTouchRevenue)} total</div>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
                    <div className="text-[10px] tracking-wider text-slate-500 uppercase">Returnerende kanaler</div>
                    <div className="text-xl font-semibold text-slate-900 mt-0.5 tabular-nums">{returnRows.length}</div>
                    <div className="text-[11px] text-slate-500">{t("attribusjon:maaltUtFraUnikeBesoekende")}</div>
                  </div>
                </div>
              </div>
            )
          )}
        </Card>

        <Card
          title="Snitt-tid til konvertering"
          subtitle="Per innkommende kanal"
          className="col-span-4"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-pick-model">{t("attribusjon:velgModell")}</button>}
        >
          {attribution.isLoading && <div className="text-[12px] text-slate-500 py-6 text-center">Henter …</div>}
          {attribution.isError && <div className="text-[12px] text-rose-600 py-6 text-center">Feil ved henting.</div>}
          {attribution.isSuccess && (
            timeRows.length === 0 ? (
              <div className="text-[12px] text-slate-500 py-6 text-center" data-testid="text-time-empty">Ingen tids-data registrert.</div>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-[9px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                  <tr>
                    <th className="text-left py-2 font-medium">Kanal</th>
                    <th className="text-right py-2 font-medium">Snitt-tid</th>
                    <th className="text-right py-2 font-medium">Konv.</th>
                  </tr>
                </thead>
                <tbody>
                  {timeRows.map((t) => (
                    <tr key={t.source} className="border-b border-slate-50 last:border-0" data-testid={`row-time-${t.source.toLowerCase()}`}>
                      <td className="py-2 font-medium text-slate-700">{t.source}</td>
                      <td className="py-2 text-right tabular-nums text-slate-600">{formatVarighet(t.avgSeconds)}</td>
                      <td className="py-2 text-right tabular-nums text-slate-600">{t.conversions}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}
          <div className="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-500">
            {t("attribusjon:beregnetFraFoerstePageviewTil")}
          </div>
        </Card>

        <Card
          title="Topp-veier"
          subtitle="Kanaler etter siste-klikk-omsetning"
          className="col-span-12"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-show-all-paths">Se alle baner →</button>}
        >
          {attribution.isLoading && <div className="text-[12px] text-slate-500 py-8 text-center">Henter …</div>}
          {attribution.isError && <div className="text-[12px] text-rose-600 py-8 text-center">Feil ved henting.</div>}
          {attribution.isSuccess && (
            lastTouchSorted.length === 0 ? (
              <div className="text-[12px] text-slate-500 py-8 text-center" data-testid="text-toppveier-empty">Ingen baner i perioden.</div>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                  <tr>
                    <th className="text-left py-2">Bane</th>
                    <th className="text-right">Konverteringer</th>
                    <th className="text-right">Andel</th>
                    <th className="text-right">Omsetning</th>
                  </tr>
                </thead>
                <tbody>
                  {lastTouchSorted.map((p, i) => {
                    const andel = totalLastTouchOrders > 0 ? ((p.orders / totalLastTouchOrders) * 100).toFixed(1) : "0.0";
                    const stil = stilFor(p.source);
                    return (
                      <tr key={p.source} className="border-b border-slate-50 last:border-0" data-testid={`row-path-${i}`}>
                        <td className="py-3">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className={`text-[11px] font-medium px-2 py-0.5 rounded ${stil.bg} ${stil.text}`}>{p.source}</span>
                            <span className="text-slate-300">→</span>
                            <span className="text-[11px] font-mono tracking-wider px-2 py-0.5 rounded bg-emerald-50 text-emerald-700">{t("attribusjon:kJoeP")}</span>
                          </div>
                        </td>
                        <td className="text-right tabular-nums font-semibold text-slate-800">{p.orders}</td>
                        <td className="text-right tabular-nums text-slate-600">{andel}%</td>
                        <td className="text-right tabular-nums font-semibold text-slate-800">kr {formatOreAsKr(p.revenue)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )
          )}
        </Card>
      </div>
    </NerveShell>
  );
}
