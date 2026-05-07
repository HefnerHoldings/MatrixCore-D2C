import { useMemo, useState } from "react";
import { useEscClose, NerveShell, KpiCard, AiInsightRow, Card, ACCENTS, innholdNav, useNerveNavSelect } from "./_shell";
import { useExperiments, formatRelative, type MarketingExperiment } from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.violet;

function StateNote({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid={testId}>{children}</div>
  );
}

function statusLabel(status: string): string {
  switch (status) {
    case "running": return t("abTestOppsetter:kjoerer");
    case "active": return t("abTestOppsetter:kjoerer");
    case "completed": return "Avsluttet";
    case "concluded": return "Avsluttet";
    case "paused": return "Pauset";
    case "planned": return "Planlagt";
    case "draft": return "Utkast";
    default: return status;
  }
}

function isRunning(status: string): boolean {
  return status === "running" || status === "active";
}

function daysRunning(exp: MarketingExperiment): number {
  if (!exp.startDate) return 0;
  const start = new Date(exp.startDate).getTime();
  const end = exp.endDate ? new Date(exp.endDate).getTime() : Date.now();
  return Math.max(0, Math.round((end - start) / 86400000));
}

export function AbTestOppsetterOverlay({ onClose }: { onClose: () => void }) {
  useEscClose(onClose);
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-abtest-oppsetter">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-abtest-oppsetter" />
      <div className="relative z-10 min-h-screen grid place-items-center p-8 pointer-events-none">
        <div className="bg-white rounded-lg shadow-2xl w-full max-w-4xl border border-slate-200 pointer-events-auto" data-testid="modal-abtest-oppsetter">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <div>
              <div className="text-base font-semibold text-slate-900">{t("abTestOppsetter:opprettABTest")}</div>
              <div className="text-[12px] text-slate-500 mt-0.5">{t("abTestOppsetter:maalToVarianterMotHverandre")}</div>
            </div>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-modal">Lukk</button>
          </div>

          <div className="p-6 space-y-5">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Testnavn</label>
                <input
                  type="text"
                  defaultValue="VELKOMST20 vs FORSTE10"
                  className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
                  data-testid="input-testnavn"
                />
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Beskrivelse</label>
                <input
                  type="text"
                  defaultValue={t("abTestOppsetter:sammenligneToVelkomstRabatterFor")}
                  className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
                  data-testid="input-beskrivelse"
                />
              </div>
            </div>
            <div>
              <label className="text-[11px] tracking-wider text-slate-500 uppercase">Hypotese</label>
              <textarea
                rows={2}
                defaultValue=t("abTestOppsetter:enTydeligProduktFremhevetCta")
                className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
                data-testid="input-hypotese"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="border border-slate-200 rounded-lg p-3" data-testid="card-variant-a">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] tracking-wider font-semibold text-slate-700 uppercase">Variant A — original</span>
                  <span className="text-[11px] font-semibold text-slate-700 tabular-nums">50 %</span>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-md p-3 text-center">
                  <div className="h-10 bg-white border border-slate-200 rounded mb-2" />
                  <div className="text-[10px] text-slate-400">Self-Tan Mousse Light</div>
                  <div className="text-sm font-semibold text-slate-800 mt-0.5 tabular-nums">kr 690</div>
                  <button className="mt-2 bg-slate-900 text-white text-[12px] rounded-md px-4 py-1.5 w-full" data-testid="btn-cta-variant-a">{t("abTestOppsetter:kjoepNaa")}</button>
                </div>
              </div>
              <div className="border-2 border-emerald-300 rounded-lg p-3 bg-emerald-50/30" data-testid="card-variant-b">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] tracking-wider font-semibold text-emerald-700 uppercase">Variant B — ny CTA</span>
                  <span className="text-[11px] font-semibold text-emerald-700 tabular-nums">50 %</span>
                </div>
                <div className="bg-white border border-slate-200 rounded-md p-3 text-center">
                  <div className="h-10 bg-amber-100 border border-amber-200 rounded mb-2" />
                  <div className="text-[10px] text-slate-400">Self-Tan Mousse Light</div>
                  <div className="text-sm font-semibold text-slate-800 mt-0.5 tabular-nums">kr 552 <span className="text-[10px] text-slate-400 line-through">kr 690</span></div>
                  <button className="mt-2 bg-emerald-600 text-white text-[12px] rounded-md px-4 py-1.5 w-full" data-testid="btn-cta-variant-b">{t("abTestOppsetter:faaFoersteFlaske20")}</button>
                </div>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Trafikkfordeling</label>
                <span className="text-[11px] text-slate-700 tabular-nums">A 50 % — B 50 %</span>
              </div>
              <input type="range" min={0} max={100} defaultValue={50} className="w-full accent-slate-900" data-testid="slider-trafikk" />
            </div>

            <div className="grid grid-cols-4 gap-3">
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">{t("abTestOppsetter:maaling")}</label>
                <select className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white" data-testid="select-maling" defaultValue="Konverteringsrate">
                  <option>Konverteringsrate</option>
                  <option>Snittordre</option>
                  <option>{t("abTestOppsetter:inntektPerBesoek")}</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Min utvalg</label>
                <input type="text" defaultValue="1 200 sesjoner per variant" className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2" data-testid="input-utvalg" />
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">{t("abTestOppsetter:kjoeretid")}</label>
                <input type="text" defaultValue="14 dager" className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2" data-testid="input-kjoretid" />
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Signifikans</label>
                <input type="text" defaultValue="95 %" className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2" data-testid="input-signifikans" />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60 rounded-b-lg">
            <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-avbryt">{t("abTestOppsetter:avbryt")}<//button>
            <button className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5" data-testid="btn-start-test">Start test ●</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function AbTestOppsetter() {
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "innhold");
  const [showOverlay, setShowOverlay] = useState(false);
  const expQ = useExperiments();
  const all = useMemo(() => expQ.data ?? [], [expQ.data]);

  const stats = useMemo(() => {
    const running = all.filter((e) => isRunning(e.status));
    const completed = all.filter((e) => e.status === "completed" || e.status === "concluded");
    const planned = all.filter((e) => e.status === "planned");
    const avgDays = running.length > 0
      ? Math.round(running.reduce((s, e) => s + daysRunning(e), 0) / running.length)
      : null;
    return { running: running.length, completed: completed.length, planned: planned.length, avgDays };
  }, [all]);
  return (
    <>
      <NerveShell
        activeHub="innhold"
        brand="Royal Tan"
        productName="MATRIX"
        pageCrumbs={["Innhold & SEO", "A/B-test-oppsetter"]}
        pageTitle="A/B-test-oppsetter"
        pageSubtitle={expQ.isSuccess
          ? t("abTestOppsetter:statsRunningEksperimenterKjoererStats", { statsplanned: stats.planned })
          : "Henter eksperimenter…"}
        nav={innholdNav("abtest")}
        accent={accent}
        headerActions={
          <button onClick={() => setShowOverlay(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-abtest">+ Ny A/B-test</button>
        }
      >
        <div>
          <div className="text-[22px] font-semibold text-slate-900">Test varianter mot hverandre</div>
          <div className="text-sm text-slate-500 mt-0.5">{t("abTestOppsetter:velgEtEksperimentFraListen")}</div>
        </div>

        <div className="grid grid-cols-4 gap-4">
          <KpiCard accent={accent} label={t("abTestOppsetter:aKTIVEEksperimenter")} value={expQ.isSuccess ? String(stats.running) : "—"} sub={t("abTestOppsetter:kjoererNaa")} icon="◐" />
          <KpiCard accent={accent} label="AVSLUTTET" value={expQ.isSuccess ? String(stats.completed) : "—"} sub={t("abTestOppsetter:totalt")} icon="✓" />
          <KpiCard accent={accent} label={t("abTestOppsetter:snittKjoretid")} value={expQ.isSuccess && stats.avgDays !== null ? `${stats.avgDays} d` : "—"} sub={t("abTestOppsetter:forAktiveEksperimenter")} icon="↻" />
          <KpiCard accent={accent} label="PLANLAGT" value={expQ.isSuccess ? String(stats.planned) : "—"} sub={t("abTestOppsetter:venterPaaStart")} icon="◎" />
        </div>

        {expQ.isSuccess && stats.running === 0 && stats.completed === 0 && (
          <AiInsightRow
            items={[
              { tone: "mulighet", label: t("abTestOppsetter:iNGENEksperimenter"), text: t("abTestOppsetter:duHarIngenAktiveA"), sub: t("abTestOppsetter:startDittFoersteEksperimentFor"), onClick: () => setShowOverlay(true), testId: "ai-abtest-empty" },
            ]}
          />
        )}

        <Card
          title="Eksperimenter"
          subtitle={expQ.isSuccess ? `${all.length} eksperimenter totalt` : "Henter eksperimenter…"}
          action={<button onClick={() => setShowOverlay(true)} className={`text-[11px] ${accent.text}`} data-testid="btn-new-abtest-from-list">+ Start nytt eksperiment →</button>}
        >
          {expQ.isLoading && <StateNote testId="state-abtest-loading">Henter eksperimenter…</StateNote>}
          {expQ.isError && <StateNote testId="state-abtest-error">Kunne ikke hente eksperimenter: {String((expQ.error as Error).message)}</StateNote>}
          {expQ.isSuccess && all.length === 0 && (
            <StateNote testId="state-abtest-empty">{t("abTestOppsetter:ingenEksperimenterIDatabasenEnnaa")}</StateNote>
          )}
          {expQ.isSuccess && all.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Eksperiment</th>
                  <th className="text-left">Produkt</th>
                  <th className="text-left">Status</th>
                  <th className="text-right">Dager</th>
                  <th className="text-left">{t("abTestOppsetter:maal")}</th>
                  <th className="text-right">Sist endret</th>
                </tr>
              </thead>
              <tbody>
                {all.map((t) => {
                  const lab = statusLabel(t.status);
                  const running = isRunning(t.status);
                  return (
                    <tr key={t.id} className="border-b border-slate-50 last:border-0 hover:bg-slate-50" data-testid={`row-abtest-${t.id}`}>
                      <td className="py-2.5 text-slate-800 font-medium" data-testid={`text-abtest-navn-${t.id}`}>{t.name}</td>
                      <td className="text-slate-500 font-mono text-[11px]">{t.productSlug ?? "—"}</td>
                      <td>
                        <span className={`text-[10px] px-2 py-0.5 rounded ${running ? "bg-emerald-50 text-emerald-700" : t.status === "completed" || t.status === "concluded" ? "bg-slate-100 text-slate-700" : "bg-amber-50 text-amber-700"}`} data-testid={`text-abtest-status-${t.id}`}>{lab}</span>
                      </td>
                      <td className="text-right tabular-nums text-slate-600" data-testid={`text-abtest-dager-${t.id}`}>{daysRunning(t)}</td>
                      <td className="text-[12px] text-slate-700" data-testid={`text-abtest-mal-${t.id}`}>
                        {t.goalMetric ? <><span className="font-medium">{t.goalMetric}</span>{t.goalTarget !== null ? <span className="text-slate-500t("abTestOppsetter:maalTGoaltargetSpanNull")—"}
                      </td>
                      <td className="text-right tabular-nums text-slate-500 text-[11px]">{formatRelative(t.updatedAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
      </NerveShell>
      {showOverlay && <AbTestOppsetterOverlay onClose={() => setShowOverlay(false)} />}
    </>
  );
}
