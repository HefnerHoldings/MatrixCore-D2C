import {
  TrendingUp,
  BarChart3,
  Layers,
  Zap,
  Shield,
  AlertTriangle,
  Search,
  Calendar,
  Settings,
  Check,
  X,
  CheckCircle2,
  XCircle,
  Sparkles,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

import type { WizardRecommendations, WizardState } from "./ProductionWizard-types";
import {
  DAYS_OF_WEEK,
  DAY_LABELS,
  STEP_LABELS,
  ARTICLE_TYPES,
  PHASE_LABELS,
  PHASE_DESCRIPTIONS,
} from "./ProductionWizard-types";
import { StepHeader, RecommendationCard, SummaryCard } from "./ProductionWizard-helpers";

import { useTranslation } from "react-i18next";
export function StepCategories({
  state,
  recs,
  update,
  categoryTotal,
  onWand,
  wandApplied,
}: {
  state: WizardState;
  recs?: WizardRecommendations;
  update: <K extends keyof WizardState>(key: K, val: WizardState[K]) => void;
  categoryTotal: number;
  onWand: () => void;
  wandApplied: boolean;
}) {
  const updateCat = (slug: string, value: number) => {
    update("categoryDistribution", {
      ...state.categoryDistribution,
      [slug]: Math.max(0, Math.min(100, value)),
    });
  };

  return (
    <div>
      <StepHeader title="Kategorier" description="Fordel innholdsproduksjonen mellom kategorier" onWand={onWand} wandApplied={wandApplied} />

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div className="lg:col-span-3 space-y-4">
          {recs && recs.categories.performance.length > 0 ? (
            <div className="space-y-1">
              {recs.categories.performance.map(cat => {
                const pct = state.categoryDistribution[cat.slug] || 0;
                return (
                  <div key={cat.id} className="flex items-center gap-3 border border-stone-200 px-3 py-2.5 hover:bg-stone-50/50 transition-colors" data-testid={`cat-row-${cat.slug}`}>
                    <span className="text-sm font-medium text-stone-800 w-36 truncate">{cat.name}</span>
                    <div className="flex-1 h-2.5 bg-stone-100 relative overflow-hidden">
                      <div
                        className="absolute left-0 top-0 h-full bg-[#D4AF37] transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex items-center gap-1">
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        value={pct}
                        onChange={(e) => updateCat(cat.slug, Number(e.target.value))}
                        className="w-14 text-center border-stone-200 rounded-none text-sm h-7 text-stone-900 bg-white"
                        data-testid={`input-cat-${cat.slug}`}
                      />
                      <span className="text-[10px] text-stone-400">%</span>
                    </div>
                  </div>
                );
              })}

              <div className={`flex items-center justify-between px-3 py-2 border transition-colors ${
                categoryTotal === 100 ? "border-stone-200 bg-stone-50" : "border-[#D4AF37]/40 bg-[#D4AF37]/5"
              }`}>
                <span className="text-xs font-medium text-stone-600">Totalt</span>
                <span className={`text-sm font-bold ${categoryTotal === 100 ? "text-stone-800" : "text-[#B8965A]"}`}>
                  {categoryTotal}%
                  {categoryTotal !== 100 && <span className="text-[10px] font-normal text-stone-400 ml-1">{t("productionWizardSteps2:boerVaere100")}</span>}
                </span>
              </div>
            </div>
          ) : (
            <div className="text-sm text-stone-500 py-10 text-center border border-dashed border-stone-200">
              <Layers size={24} className="mx-auto text-stone-300 mb-2" />
              {t("productionWizardSteps2:ingenKategorierFunnetOpprettKategorier")}
            </div>
          )}
        </div>

        <div className="lg:col-span-2 space-y-3">
          {recs && recs.categories.performance.filter(c => c.conversions > 0).length > 0 && (
            <RecommendationCard title="Topp-konverterende" icon={TrendingUp} highlight>
              <div className="space-y-1.5">
                {recs.categories.performance
                  .filter(c => c.conversions > 0)
                  .sort((a, b) => b.revenue - a.revenue)
                  .slice(0, 5)
                  .map(c => (
                    <div key={c.id} className="flex items-center justify-between text-xs">
                      <span className="text-stone-700 font-medium">{c.name}</span>
                      <div className="flex items-center gap-2">
                        <span className="text-stone-400">{c.conversions} konv.</span>
                        <span className="text-[#B8965A] font-semibold">{c.revenue} kr</span>
                      </div>
                    </div>
                  ))}
              </div>
            </RecommendationCard>
          )}

          {recs && recs.categories.performance.length > 0 && (
            <RecommendationCard title={t("productionWizardSteps2:kategoriOversikt")} icon={BarChart3}>
              <div className="space-y-1.5">
                {recs.categories.performance.map(c => (
                  <div key={c.id} className="flex items-center justify-between text-xs">
                    <span className="text-stone-600">{c.name}</span>
                    <div className="flex items-center gap-2 text-stone-400">
                      <span>{c.articleCount} art.</span>
                      <span>SEO: {c.avgSeoScore}</span>
                      <span>{c.totalViews} visn.</span>
                    </div>
                  </div>
                ))}
              </div>
            </RecommendationCard>
          )}

          {recs && recs.categories.performance.filter(c => c.articleCount === 0).length > 0 && (
            <RecommendationCard title="Udekkede kategorier" icon={AlertTriangle}>
              <div className="space-y-1">
                {recs.categories.performance
                  .filter(c => c.articleCount === 0)
                  .map(c => (
                    <p key={c.id} className="text-xs text-stone-500 flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 bg-[#D4AF37]" />
                      {c.name} — {t("productionWizardSteps2:ingenArtiklerEnnaa")}
                    </p>
                  ))}
              </div>
            </RecommendationCard>
          )}
        </div>
      </div>
    </div>
  );
}

export function StepAutomation({
  state,
  recs,
  update,
  onWand,
  wandApplied,
}: {
  state: WizardState;
  recs?: WizardRecommendations;
  update: <K extends keyof WizardState>(key: K, val: WizardState[K]) => void;
  onWand: () => void;
  wandApplied: boolean;
}) {
  return (
    <div>
      <StepHeader title="Automatikk" description="Konfigurer automatisk innholdsgenerering og publisering" onWand={onWand} wandApplied={wandApplied} />

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div className="lg:col-span-3 space-y-4">
          <div className="space-y-2">
            {[
              {
                key: "autoGenerateProposals" as const,
                label: "Automatisk forslagsgenerering",
                desc: t("productionWizardSteps2:aILagerArtikkelforslagBasertPaa"),
                value: state.autoGenerateProposals,
              },
              {
                key: "autoPublish" as const,
                label: "Automatisk publisering",
                desc: "Artikler publiseres uten manuell godkjenning",
                value: state.autoPublish,
              },
              {
                key: "researchEnabled" as const,
                label: "Research-modus",
                desc: t("productionWizardSteps2:aIOppdagerNyeNoekkelordMuligheter"),
                value: state.researchEnabled,
              },
            ].map((toggle) => (
              <div
                key={toggle.key}
                className={`flex items-center justify-between border px-4 py-3.5 transition-colors ${
                  toggle.value ? "border-[#D4AF37]/30 bg-[#D4AF37]/5" : "border-stone-200"
                }`}
                data-testid={`toggle-${toggle.key}`}
              >
                <div className="flex items-center gap-3">
                  <div className={`w-6 h-6 flex items-center justify-center ${toggle.value ? "bg-[#D4AF37]/20 text-[#D4AF37]" : "bg-stone-100 text-stone-400"}`}>
                    {toggle.value ? <Check size={12} /> : <X size={12} />}
                  </div>
                  <div>
                    <p className="text-sm font-medium text-stone-800">{toggle.label}</p>
                    <p className="text-[11px] text-stone-400">{toggle.desc}</p>
                  </div>
                </div>
                <Switch
                  checked={toggle.value}
                  onCheckedChange={(v) => update(toggle.key, v)}
                  data-testid={`switch-${toggle.key}`}
                />
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1.5">Pillar-frekvens (per uke)</label>
              <Input
                type="number"
                min={0}
                max={7}
                value={state.pillarFrequency}
                onChange={(e) => update("pillarFrequency", Number(e.target.value))}
                className="border-stone-200 rounded-none focus:border-[#D4AF37] focus:ring-[#D4AF37]/20 text-stone-900 bg-white"
                data-testid="input-pillar-frequency"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1.5">Research-frekvens (per uke)</label>
              <Input
                type="number"
                min={0}
                max={7}
                value={state.researchFrequency}
                onChange={(e) => update("researchFrequency", Number(e.target.value))}
                className="border-stone-200 rounded-none focus:border-[#D4AF37] focus:ring-[#D4AF37]/20 text-stone-900 bg-white"
                data-testid="input-research-frequency"
              />
            </div>
          </div>

          {/* Task #665 — kvalitets-varsel-terskler for daglig novelty-jobb */}
          <div className="border border-stone-200 p-3 bg-stone-50/40 space-y-3">
            <div>
              <div className="text-xs font-semibold text-stone-700 mb-0.5">Kvalitets-varsel (daglig jobb)</div>
              <p className="text-[11px] text-stone-500">{t("productionWizardSteps2:naarAndelenRoedeNoveltyRapporter")}</p>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-medium text-stone-600">{t("productionWizardSteps2:roedAndelTerskel")}</label>
                <span className="text-[11px] tabular-nums text-stone-700">
                  {(state.noveltyRedAlertPct * 100).toFixed(0)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(state.noveltyRedAlertPct * 100)}
                onChange={(e) => update("noveltyRedAlertPct", Number(e.target.value) / 100)}
                className="w-full accent-[#D4AF37]"
                data-testid="slider-novelty-red-alert-pct"
              />
              <p className="text-[10px] text-stone-400 mt-0.5">{t("productionWizardSteps2:varselNaarMerEnnSaa")}</p>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-medium text-stone-600">Auto-regen min. suksessrate</label>
                <span className="text-[11px] tabular-nums text-stone-700">
                  {(state.autoRegenSuccessFloor * 100).toFixed(0)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(state.autoRegenSuccessFloor * 100)}
                onChange={(e) => update("autoRegenSuccessFloor", Number(e.target.value) / 100)}
                className="w-full accent-[#D4AF37]"
                data-testid="slider-auto-regen-success-floor"
              />
              <p className="text-[10px] text-stone-400 mt-0.5">{t("productionWizardSteps2:varselNaarSuksessratenPaaAuto")}</p>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-medium text-stone-600">Cooldown (timer)</label>
                <span className="text-[11px] tabular-nums text-stone-700">
                  {state.noveltyAlertCooldownHours}t
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={168}
                value={state.noveltyAlertCooldownHours}
                onChange={(e) => update("noveltyAlertCooldownHours", Number(e.target.value))}
                className="w-full accent-[#D4AF37]"
                data-testid="slider-novelty-alert-cooldown-hours"
              />
              <p className="text-[10px] text-stone-400 mt-0.5">Minste tid mellom varsler per terskel (1–168 timer).</p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-2 space-y-3">
          {recs && (
            <RecommendationCard title="Innholdsfase" icon={Zap} highlight>
              <div className="text-xs text-stone-600 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 text-[10px] font-bold bg-[#D4AF37]/10 text-[#B8965A] border border-[#D4AF37]/20">
                    {PHASE_LABELS[recs.automation.contentPhase] || recs.automation.contentPhase}
                  </span>
                  <span className="text-stone-400">{recs.strategy.totalArticles} artikler · {recs.strategy.weeksActive} uker</span>
                </div>
                {PHASE_DESCRIPTIONS[recs.automation.contentPhase] && (
                  <p className="text-stone-500 leading-relaxed">{PHASE_DESCRIPTIONS[recs.automation.contentPhase]}</p>
                )}
              </div>
            </RecommendationCard>
          )}

          {recs && (
            <RecommendationCard title="AI-anbefalinger" icon={Sparkles}>
              <div className="text-xs space-y-2">
                {[
                  { label: "Auto-publisering", value: recs.automation.recommendAutoPublish, yes: "Anbefalt", no: t("productionWizardSteps2:ikkeAnbefaltEnnaa") },
                  { label: "Research", value: recs.automation.recommendResearch, yes: "Anbefalt", no: t("productionWizardSteps2:ikkeNoedvendig") },
                ].map((item, i) => (
                  <div key={i} className="flex items-center justify-between">
                    <span className="text-stone-500">{item.label}</span>
                    <span className={`font-semibold ${item.value ? "text-stone-800" : "text-stone-400"}`}>
                      {item.value ? item.yes : item.no}
                    </span>
                  </div>
                ))}
                <div className="flex items-center justify-between pt-1 border-t border-stone-100">
                  <span className="text-stone-500">Pillar-frekvens</span>
                  <span className="font-semibold text-stone-800">{recs.automation.recommendedPillarFrequency}/uke</span>
                </div>
              </div>
            </RecommendationCard>
          )}

          {recs && (
            <RecommendationCard title="Kvalitets-sjekk" icon={Shield}>
              <div className="text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-stone-500">SEO-score (30 dager)</span>
                  <span className={`font-bold ${
                    recs.automation.avgRecentSeoScore >= 70 ? "text-stone-800"
                    : recs.automation.avgRecentSeoScore >= 50 ? "text-[#B8965A]"
                    : "text-stone-500"
                  }`}>
                    {recs.automation.avgRecentSeoScore}/100
                  </span>
                </div>
                {recs.automation.avgRecentSeoScore >= 70 && (
                  <p className="text-stone-500">God kvalitet — auto-publisering er trygt.</p>
                )}
                {recs.automation.avgRecentSeoScore > 0 && recs.automation.avgRecentSeoScore < 70 && (
                  <p className="text-[#B8965A]">{t("productionWizardSteps2:kvalitetenBoerForbedresFoerAuto")}</p>
                )}
                {recs.automation.missingRequirements.length > 0 && (
                  <div className="mt-1 p-2 bg-stone-50 border border-stone-200">
                    <p className="font-semibold text-stone-600 mb-1">Mangler:</p>
                    {recs.automation.missingRequirements.map((r, i) => (
                      <p key={i} className="text-stone-500">• {r}</p>
                    ))}
                  </div>
                )}
              </div>
            </RecommendationCard>
          )}
        </div>
      </div>
    </div>
  );
}

export function StepSummary({
  state,
  recs,
  stepChecks,
}: {
  state: WizardState;
  recs?: WizardRecommendations;
  stepChecks: boolean[];
}) {
  const allComplete = stepChecks.slice(0, 5).every(Boolean);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <h3 className="text-base font-bold text-stone-900">Oppsummering</h3>
          <p className="text-sm text-stone-500 mt-0.5">{t("productionWizardSteps2:gjennomgaaInnstillingeneDineFoerAktiveri")}</p>
        </div>
        {allComplete && (
          <span className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold bg-[#D4AF37]/10 text-[#B8965A] border border-[#D4AF37]/20">
            <CheckCircle2 size={12} />
            Klar til aktivering
          </span>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {STEP_LABELS.slice(0, 5).map((label, i) => (
          <div key={i} className={`flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium border ${
            stepChecks[i]
              ? "bg-stone-50 border-stone-200 text-stone-700"
              : "bg-[#D4AF37]/5 border-[#D4AF37]/30 text-[#B8965A]"
          }`} data-testid={`check-step-${i}`}>
            {stepChecks[i] ? <Check size={10} className="text-[#D4AF37]" /> : <XCircle size={10} />}
            {label}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <SummaryCard icon={Search} title="Kjerneord">
          <p className="text-sm text-stone-800">{state.focusKeywords || "—"}</p>
          {state.focusTopics && <p className="text-[11px] text-stone-400 mt-1">Emner: {state.focusTopics}</p>}
        </SummaryCard>

        <SummaryCard icon={Calendar} title="Publiseringsplan">
          <p className="text-sm text-stone-800">
            {state.publishDays.map(d => DAY_LABELS[d] || d).join(", ") || "—"}
          </p>
          <p className="text-[11px] text-stone-400 mt-1">
            {state.articlesPerWeek} artikler/uke · Kl. {String(state.generationHour).padStart(2, "0")}:00 · {state.daysBeforePublish}d buffer
          </p>
        </SummaryCard>

        <SummaryCard icon={Settings} title="Strategi">
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            <span className="px-1.5 py-0.5 bg-stone-100 border border-stone-200 text-stone-700">{state.defaultTone}</span>
            <span className="px-1.5 py-0.5 bg-stone-100 border border-stone-200 text-stone-700">{state.defaultLength}</span>
            <span className="px-1.5 py-0.5 bg-stone-100 border border-stone-200 text-stone-700">{state.brandMentionLevel}</span>
          </div>
          <p className="text-[11px] text-stone-400 mt-1.5">{t("productionWizardSteps2:maalgruppe")}: {state.defaultAudience}</p>
          {Object.keys(state.articleTypeDistribution).length > 0 && (
            <div className="flex flex-wrap gap-1 text-[10px] mt-1.5">
              {Object.entries(state.articleTypeDistribution)
                .filter(([, v]) => v > 0)
                .sort(([, a], [, b]) => b - a)
                .map(([key, pct]) => {
                  const label = ARTICLE_TYPES.find(t => t.key === key)?.label.split(" / ")[0] || key;
                  return <span key={key} className="px-1.5 py-0.5 bg-[#D4AF37]/5 border border-[#D4AF37]/15 text-[#B8965A]">{label}: {pct}%</span>;
                })}
            </div>
          )}
        </SummaryCard>

        <SummaryCard icon={Layers} title="Kategorier">
          <div className="flex flex-wrap gap-1 text-[11px]">
            {Object.entries(state.categoryDistribution)
              .filter(([, v]) => v > 0)
              .sort(([, a], [, b]) => b - a)
              .map(([slug, pct]) => (
                <span key={slug} className="px-1.5 py-0.5 bg-stone-100 border border-stone-200 text-stone-700">{slug}: {pct}%</span>
              ))}
            {Object.keys(state.categoryDistribution).length === 0 && <span className="text-stone-400">—</span>}
          </div>
        </SummaryCard>

        <div className="md:col-span-2">
          <SummaryCard icon={Zap} title="Automatikk">
            <div className="flex flex-wrap gap-2 text-[11px]">
              {[
                { label: "Forslag", active: state.autoGenerateProposals },
                { label: "Auto-publisering", active: state.autoPublish },
                { label: "Research", active: state.researchEnabled },
              ].map((toggle, i) => (
                <span key={i} className={`px-2 py-1 border font-medium ${
                  toggle.active
                    ? "bg-[#D4AF37]/10 border-[#D4AF37]/30 text-[#B8965A]"
                    : "bg-stone-50 border-stone-200 text-stone-400"
                }`}>
                  {toggle.active ? "●" : "○"} {toggle.label}: {toggle.active ? t("productionWizardSteps2:paa") : "AV"}
                </span>
              ))}
              <span className="px-2 py-1 border border-stone-200 bg-stone-50 text-stone-600">
                Pillar: {state.pillarFrequency}/uke
              </span>
              <span className="px-2 py-1 border border-stone-200 bg-stone-50 text-stone-600">
                Research: {state.researchFrequency}/uke
              </span>
              {/* Task #665 — vis kvalitets-varsel-tersklene i oppsummeringen. */}
              <span className="px-2 py-1 border border-stone-200 bg-stone-50 text-stone-600" data-testid="summary-novelty-red-alert-pct">
                {t("productionWizardSteps2:rodVarsel")}: {(state.noveltyRedAlertPct * 100).toFixed(0)}%
              </span>
              <span className="px-2 py-1 border border-stone-200 bg-stone-50 text-stone-600" data-testid="summary-auto-regen-success-floor">
                Auto-regen min: {(state.autoRegenSuccessFloor * 100).toFixed(0)}%
              </span>
              <span className="px-2 py-1 border border-stone-200 bg-stone-50 text-stone-600" data-testid="summary-novelty-alert-cooldown-hours">
                Cooldown: {state.noveltyAlertCooldownHours}t
              </span>
            </div>
          </SummaryCard>
        </div>
      </div>

      {recs && recs.automation.missingRequirements.length > 0 && (
        <div className="border border-[#D4AF37]/30 bg-[#D4AF37]/5 p-4 flex items-start gap-3" data-testid="panel-warnings">
          <AlertTriangle size={16} className="text-[#B8965A] shrink-0 mt-0.5" />
          <div>
            <p className="text-xs font-semibold text-stone-700">Valgfrie advarsler</p>
            {recs.automation.missingRequirements.map((r, i) => (
              <p key={i} className="text-[11px] text-stone-500 mt-0.5">• {r}</p>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
