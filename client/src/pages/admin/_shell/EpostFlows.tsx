import { useCallback, useMemo, useState } from "react";
import { NerveShell, KpiCard, AiInsightRow, Card, Bars, StatusPill, ACCENTS, markedNav } from "./_shell";
import { EpostForhaandsvisningModalOverlay } from "./EpostForhaandsvisningModal";
import { EpostFlowDetaljDrawerOverlay, EpostFlowRecord } from "./EpostFlowDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";
import { formatNok, useEmailTemplates, useMarketingStats, type EmailTemplateRow } from "@/hooks/useAdminApi";
import { AdminEmptyState } from "./_states";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.pink;

const TYPE_LABEL: Record<string, string> = {
  welcome: "Velkomst-serie",
  abandoned_cart: "Forlatt handlevogn",
  password_reset: "Passord-tilbakestilling",
  order_confirmation: "Ordrebekreftelse",
  shipping_notification: "Forsendelse",
  delivery_confirmation: "Levering",
  review_request: "Anmeldelse",
  birthday: t("epostFlows:vIPFoedselsdag"),
  winback: t("epostFlows:vinnTilbake"),
  vip: "VIP-segment",
  newsletter: "Nyhetsbrev",
  marketing: t("epostFlows:markedsfoering"),
};

function flowSteps(t: EmailTemplateRow): string[] {
  const v = (t.variables ?? []).slice(0, 4);
  if (v.length > 0) return v;
  return [t.subject || t.name];
}

function statusFor(t: EmailTemplateRow): { tone: "ok" | "warn" | "neutral"; label: string } {
  if (!t.isActive) return { tone: "neutral", label: "Pauset" };
  if (!t.isCustomized) return { tone: "warn", label: "Standard-mal" };
  return { tone: "ok", label: "Aktiv" };
}

export default function EpostFlows() {
  const [showForhaandsvisning, setShowForhaandsvisning] = useState(false);
  const templates = useEmailTemplates();
  const stats = useMarketingStats();

  const flows = useMemo(() => templates.data ?? [], [templates.data]);

  const buildFlow = useCallback((idx: number): EpostFlowRecord | null => {
    const t = flows[idx];
    if (!t) return null;
    const s = statusFor(t);
    return {
      id: String(idx),
      navn: TYPE_LABEL[t.type] ?? t.name,
      steps: flowSteps(t),
      antall: 0,
      inntekt: "—",
      status: s.tone,
      statusLabel: s.label,
    };
  }, [flows]);

  const resolveFlow = useCallback((id: string): EpostFlowRecord | null => {
    const idx = parseInt(id, 10);
    if (isNaN(idx) || idx < 0 || idx >= flows.length) return null;
    return buildFlow(idx);
  }, [flows, buildFlow]);
  const [valgtFlow, setValgtFlow] = useOverlayParam<EpostFlowRecord>("flow", resolveFlow);

  const aktiveCount = flows.filter((t) => t.isActive).length;
  const tilpassedeCount = flows.filter((t) => t.isCustomized).length;

  const variableCounts = flows.map((t) => (t.variables ?? []).length);
  const topByVariables = useMemo(() => {
    return [...flows].sort((a, b) => (b.variables?.length ?? 0) - (a.variables?.length ?? 0)).slice(0, 7);
  }, [flows]);

  const isLoading = templates.isLoading;
  const isError = templates.isError;
  const isReady = templates.isSuccess;

  return (
    <>
    <NerveShell
      activeHub="marked"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={[t("epostFlows:markedsfoering"), "E-post & flows"]}
      pageTitle="E-post & flows"
      pageSubtitle="Maler og automatiseringer fra e-post-mal-katalogen"
      nav={markedNav("epost")}
      accent={accent}
      headerActions={
        <>
          <button onClick={() => setShowForhaandsvisning(true)} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-templates">▤ Maler</button>
          <button onClick={() => setShowForhaandsvisning(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-flow">+ Ny flow</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Flows og automatiseringer</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-flows-summary">
          {isLoading && "Laster e-post-maler …"}
          {isError && "Kunne ikke hente e-post-maler."}
          {isReady && (
            <>
              {flows.length} maler tilgjengelig — {aktiveCount} aktive, {tilpassedeCount} tilpasset.
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label={t("epostFlows:aKTIVEFlows")}
          value={isReady ? String(aktiveCount) : isError ? "—" : "…"}
          sub={isReady ? `${flows.length - aktiveCount} pauset` : "henter …"}
          delta={isError ? "feil" : "live"} deltaTone={isError ? "down" : "up"} icon="↻" />
        <KpiCard accent={accent} label="TILPASSEDE MALER"
          value={isReady ? String(tilpassedeCount) : isError ? "—" : "…"}
          sub={isReady ? `${flows.length - tilpassedeCount} bruker standard` : "henter …"}
          delta={isError ? "feil" : "live"} deltaTone="up" icon="✎" />
        <KpiCard accent={accent} label="MAL-TYPER"
          value={isReady ? String(new Set(flows.map((t) => t.type)).size) : isError ? "—" : "…"}
          sub="unike kategorier"
          delta={isError ? "feil" : "live"} deltaTone="neutral" icon="◉" />
        <KpiCard accent={accent} label={t("epostFlows:aKTIVEFlowsStats")}
          value={stats.isSuccess ? String(stats.data.activeEmailFlows) : stats.isError ? "—" : "…"}
          sub="iflg. marketing-stats"
          delta={stats.isError ? "feil" : "live"} deltaTone="neutral" icon="✉" />
      </div>

      {isReady ? (
        <AiInsightRow
          items={[
            { tone: tilpassedeCount > 0 ? "mulighet" : "advarsel", label: "TILPASNING", text: tilpassedeCount > 0 ? t("epostFlows:tilpassedeCountAvFlowsLengthMalerErTilpasset", { count: tilpassedeCount, total: flows.length }) : t("epostFlows:ingenMalerErTilpassetEnnaa"), sub: tilpassedeCount > 0 ? t("epostFlows:tilpassedeMalerHarHistorisk") : t("epostFlows:tilpassMinst") },
            { tone: aktiveCount > 0 ? "mulighet" : "kritisk", label: "AKTIVITET", text: aktiveCount > 0 ? t("epostFlows:aktiveCountMalerErAktive", { count: aktiveCount }) : t("epostFlows:ingenAktiveMalerKunderFaarIngen"), sub: stats.isSuccess ? t("epostFlows:marketingStatsRapporterer", { count: stats.data.activeEmailFlows }) : t("epostFlows:sjekk") },
          ]}
        />
      ) : (
        <div className="text-[12px] text-slate-500" data-testid="text-flows-insights-pending">
          {isError ? "Insights ikke tilgjengelig — mal-data feilet." : t("epostFlows:insightsVenterPaaData")}
        </div>
      )}

      <Card
        title="Flows"
        subtitle={isReady ? `${flows.length} maler totalt` : "Henter …"}
        action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-all-flows">Se alle →</button>}
      >
        {isLoading && <div className="text-[12px] text-slate-500 py-12 text-center" data-testid="text-flows-loading">Henter maler …</div>}
        {isError && <div className="text-[12px] text-rose-600 py-12 text-center" data-testid="text-flows-error">Kunne ikke hente maler.</div>}
        {isReady && (
          flows.length === 0 ? (
            <AdminEmptyState />
          ) : (
            <ul className="divide-y divide-slate-100">
              {flows.map((t, i) => {
                const s = statusFor(t);
                const navn = TYPE_LABEL[t.type] ?? t.name;
                const steps = flowSteps(t);
                return (
                  <li
                    key={`${t.type}-${i}`}
                    className="py-3.5 flex items-center gap-4 cursor-pointer hover:bg-slate-50 -mx-3 px-3 rounded transition"
                    onClick={() => {
                      const rec = buildFlow(i);
                      if (rec) setValgtFlow(rec, String(i));
                    }}
                    data-testid={`row-flow-${i}`}
                  >
                    <div className="w-9 h-9 rounded-md bg-pink-50 text-pink-600 grid place-items-center text-sm shrink-0">↻</div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-slate-800">{navn}</span>
                        <StatusPill tone={s.tone}>{s.label}</StatusPill>
                      </div>
                      <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                        {steps.slice(0, 6).map((st, si) => (
                          <span key={si} className="flex items-center gap-1.5">
                            <span className="text-[10px] px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200">{st}</span>
                            {si < Math.min(steps.length, 6) - 1 && <span className="text-slate-300 text-[10px]">→</span>}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="text-right shrink-0 w-32">
                      <div className="text-[11px] text-slate-500">Variabler</div>
                      <div className="text-sm font-semibold text-slate-800 tabular-nums">{(t.variables ?? []).length}</div>
                    </div>
                    <div className="text-right shrink-0 w-32">
                      <div className="text-[11px] text-slate-500">Sist endret</div>
                      <div className={`text-sm font-semibold ${accent.text} tabular-nums`}>{t.updatedAt ? new Date(t.updatedAt).toLocaleDateString("nb-NO") : "—"}</div>
                    </div>
                    <button onClick={(e) => { e.stopPropagation(); setShowForhaandsvisning(true); }} className="text-[11px] border border-slate-200 rounded-md px-2.5 py-1 hover:bg-slate-50 text-slate-700 shrink-0" data-testid={`btn-edit-flow-${i}`}>{t("epostFlows:redigerPil")}</button>
                  </li>
                );
              })}
            </ul>
          )
        )}
      </Card>

      <div className="grid grid-cols-12 gap-4">
        <Card
          title="Topp 7 maler — antall variabler"
          subtitle="Maler med mest tilpasning"
          className="col-span-6"
        >
          {isLoading && <div className="text-[12px] text-slate-500 py-8 text-center">Henter …</div>}
          {isError && <div className="text-[12px] text-rose-600 py-8 text-center">Feil ved henting.</div>}
          {isReady && (
            topByVariables.length === 0 ? (
              <div className="text-[12px] text-slate-500 py-8 text-center" data-testid="text-vars-empty">Ingen maler.</div>
            ) : (
              <>
                <Bars
                  data={topByVariables.map((t) => (t.variables ?? []).length)}
                  color={accent.hex}
                  labels={topByVariables.map((t) => (TYPE_LABEL[t.type] ?? t.name).slice(0, 8))}
                  height={160}
                  highlight={0}
                />
                <div className="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-500">
                  Mest tilpasset: <span className="font-semibold text-slate-800">{TYPE_LABEL[topByVariables[0].type] ?? topByVariables[0].name}</span> · {(topByVariables[0].variables ?? []).length} variabler.
                </div>
              </>
            )
          )}
        </Card>

        <Card
          title="Status per mal"
          subtitle="Aktiv / pauset / standard / tilpasset"
          className="col-span-6"
        >
          {isLoading && <div className="text-[12px] text-slate-500 py-8 text-center">Henter …</div>}
          {isError && <div className="text-[12px] text-rose-600 py-8 text-center">Feil ved henting.</div>}
          {isReady && (
            flows.length === 0 ? (
              <div className="text-[12px] text-slate-500 py-8 text-center" data-testid="text-status-empty">Ingen maler.</div>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                  <tr>
                    <th className="text-left py-2">Mal</th>
                    <th className="text-left">Type</th>
                    <th className="text-right">Variabler</th>
                    <th className="text-right">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {flows.slice(0, 8).map((t, i) => {
                    const s = statusFor(t);
                    return (
                      <tr key={i} className="border-b border-slate-50 last:border-0" data-testid={`row-flow-perf-${i}`}>
                        <td className="py-2 text-slate-800 font-medium truncate" title={t.name}>{t.name}</td>
                        <td className="text-slate-500">{TYPE_LABEL[t.type] ?? t.type}</td>
                        <td className="text-right tabular-nums">{(t.variables ?? []).length}</td>
                        <td className="text-right"><StatusPill tone={s.tone}>{s.label}</StatusPill></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )
          )}
          <div className="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-500">
            {t("epostFlows:totaltFlowsLengthMalerVariablerPaaTvers", { total: flows.length, vars: variableCounts.reduce((s, n) => s + n, 0) })}
          </div>
        </Card>
      </div>
    </NerveShell>
    {showForhaandsvisning && <EpostForhaandsvisningModalOverlay onClose={() => setShowForhaandsvisning(false)} />}
    {valgtFlow && <EpostFlowDetaljDrawerOverlay record={valgtFlow} onClose={() => setValgtFlow(null)} />}
    </>
  );
}
