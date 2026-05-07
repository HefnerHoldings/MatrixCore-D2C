import {
  TrendingUp,
  BarChart3,
  Target,
  Users,
  Zap,
  Shield,
  AlertTriangle,
  Search,
  Calendar,
  Settings,
  Layers,
  Plus,
  Check,
  X,
  CheckCircle2,
  XCircle,
  Sparkles,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";

import type { WizardRecommendations, WizardState } from "./ProductionWizard-types";
import {
  DAYS_OF_WEEK,
  DAY_LABELS,
  STEP_LABELS,
  TONE_OPTIONS,
  LENGTH_OPTIONS,
  BRAND_LEVELS,
  ARTICLE_TYPES,
  PHASE_LABELS,
  PHASE_DESCRIPTIONS,
  getDifficultyBadge,
} from "./ProductionWizard-types";
import { StepHeader, RecommendationCard, EmptyRecsPanel, SummaryCard } from "./ProductionWizard-helpers";

import { useTranslation } from "react-i18next";
export function StepKeywords({
  state,
  recs,
  update,
  addKeyword,
  onWand,
  wandApplied,
}: {
  state: WizardState;
  recs?: WizardRecommendations;
  update: <K extends keyof WizardState>(key: K, val: WizardState[K]) => void;
  addKeyword: (kw: string) => void;
  onWand: () => void;
  wandApplied: boolean;
}) {
  const keywordCount = state.focusKeywords.split(",").filter(k => k.trim()).length;

  return (
    <div>
      <StepHeader title="Kjerneord" description=t("productionWizardSteps:definerHvilkeSoekeordOgEmner") onWand={onWand} wandApplied={wandApplied} />

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div className="lg:col-span-3 space-y-4">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-stone-600">{t("productionWizardSteps:fokusSoekeord")}</label>
              {keywordCount > 0 && <span className="text-[10px] text-stone-400">{keywordCount} {t("productionWizardSteps:soekeord")}</span>}
            </div>
            <Textarea
              value={state.focusKeywords}
              onChange={(e) => update("focusKeywords", e.target.value)}
              placeholder="f.eks. betakaroten, kollagen kosttilskudd, hudpleie innenfra"
              className="border-stone-200 rounded-none text-sm min-h-[80px] focus:border-[#D4AF37] focus:ring-[#D4AF37]/20 text-stone-900 bg-white"
              data-testid="input-focus-keywords"
            />
            <p className="text-[10px] text-stone-400 mt-1">{t("productionWizardSteps:separerSoekeordMedKommaKlikk")}</p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-1.5">Fokus-emner</label>
            <Textarea
              value={state.focusTopics}
              onChange={(e) => update("focusTopics", e.target.value)}
              placeholder={t("productionWizardSteps:fEksKosttilskuddHudOg")}
              className="border-stone-200 rounded-none text-sm min-h-[60px] focus:border-[#D4AF37] focus:ring-[#D4AF37]/20 text-stone-900 bg-white"
              data-testid="input-focus-topics"
            />
          </div>
        </div>

        <div className="lg:col-span-2 space-y-3">
          {recs && recs.keywords.topUnused.length > 0 ? (
            <RecommendationCard title={t("productionWizardSteps:soekeordMedHoeyestPotensial")} icon={Search} highlight>
              <div className="space-y-0.5">
                {recs.keywords.topUnused.slice(0, 6).map((k) => (
                  <button
                    key={k.id}
                    onClick={() => addKeyword(k.keyword)}
                    className="w-full flex items-center justify-between text-xs hover:bg-[#D4AF37]/5 px-2 py-1.5 transition-colors text-left group"
                    data-testid={`button-add-keyword-${k.id}`}
                  >
                    <span className="text-stone-800 font-medium group-hover:text-[#B8965A] transition-colors flex items-center gap-1.5">
                      <Plus size={10} className="text-stone-300 group-hover:text-[#D4AF37]" />
                      {k.keyword}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      {k.searchVolume && <span className="text-stone-400">{k.searchVolume}/mnd</span>}
                      {getDifficultyBadge(k.difficulty)}
                      {k.estimatedTraffic && <span className="text-[#B8965A] font-medium">~{k.estimatedTraffic}</span>}
                    </div>
                  </button>
                ))}
              </div>
            </RecommendationCard>
          ) : (
            <EmptyRecsPanel message=t("productionWizardSteps:ingenUbrukteSoekeordFunnetKjoer") />
          )}

          {recs && recs.keywords.convertingArticles.length > 0 && (
            <RecommendationCard title="Best-konverterende innhold" icon={TrendingUp}>
              <div className="space-y-1.5">
                {recs.keywords.convertingArticles.map((a, i) => (
                  <div key={i} className="flex items-center justify-between text-xs">
                    <span className="text-stone-600 truncate flex-1 mr-2">{a.page?.split("/").pop()?.replace(/-/g, " ")}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-stone-400">{a.conversions} konv.</span>
                      <span className="font-semibold text-[#B8965A]">{a.revenue} kr</span>
                    </div>
                  </div>
                ))}
              </div>
            </RecommendationCard>
          )}

          {recs && recs.keywords.rising.length > 0 && (
            <RecommendationCard title="Stiger i ranking" icon={TrendingUp}>
              <div className="space-y-0.5">
                {recs.keywords.rising.slice(0, 4).map((k, i) => (
                  <button
                    key={i}
                    onClick={() => addKeyword(k.keyword)}
                    className="w-full flex items-center justify-between text-xs hover:bg-[#D4AF37]/5 px-2 py-1 transition-colors text-left group"
                    data-testid={`button-add-rising-${i}`}
                  >
                    <span className="text-stone-700 font-medium group-hover:text-[#B8965A] flex items-center gap-1.5">
                      <Plus size={10} className="text-stone-300 group-hover:text-[#D4AF37]" />
                      {k.keyword}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-stone-400">#{k.position}</span>
                      <span className="text-[#D4AF37] font-semibold">+{k.improvement}</span>
                    </div>
                  </button>
                ))}
              </div>
            </RecommendationCard>
          )}
        </div>
      </div>
    </div>
  );
}

export function StepSchedule({
  state,
  recs,
  update,
  toggleDay,
  onWand,
  wandApplied,
}: {
  state: WizardState;
  recs?: WizardRecommendations;
  update: <K extends keyof WizardState>(key: K, val: WizardState[K]) => void;
  toggleDay: (day: string) => void;
  onWand: () => void;
  wandApplied: boolean;
}) {
  const recommendedDays = recs?.schedule.recommendedDays || [];

  return (
    <div>
      <StepHeader title="Publiseringsplan" description=t("productionWizardSteps:velgNaarOgHvorOfte") onWand={onWand} wandApplied={wandApplied} />

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div className="lg:col-span-3 space-y-5">
          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-2">Publiseringsdager</label>
            <div className="grid grid-cols-7 gap-1.5">
              {DAYS_OF_WEEK.map(d => {
                const isSelected = state.publishDays.includes(d.key);
                const isRecommended = recommendedDays.includes(d.key);
                return (
                  <button
                    key={d.key}
                    onClick={() => toggleDay(d.key)}
                    className={`relative py-3 text-xs font-medium border transition-all ${
                      isSelected
                        ? "bg-stone-800 text-white border-stone-800"
                        : "bg-white text-stone-600 border-stone-200 hover:border-stone-300"
                    }`}
                    data-testid={`button-day-${d.key}`}
                  >
                    {d.label}
                    {isRecommended && !isSelected && (
                      <span className="absolute -top-1 -right-1 w-2 h-2 bg-[#D4AF37]" title="Anbefalt av AI" />
                    )}
                  </button>
                );
              })}
            </div>
            {recommendedDays.length > 0 && (
              <p className="text-[10px] text-stone-400 mt-1.5 flex items-center gap-1">
                <span className="inline-block w-2 h-2 bg-[#D4AF37]" />
                {t("productionWizardSteps:anbefaltBasertPaaTrafikkdata")}
              </p>
            )}
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1.5">Artikler per uke</label>
              <Input
                type="number"
                min={1}
                max={14}
                value={state.articlesPerWeek}
                onChange={(e) => update("articlesPerWeek", Number(e.target.value))}
                className="border-stone-200 rounded-none focus:border-[#D4AF37] focus:ring-[#D4AF37]/20 text-stone-900 bg-white"
                data-testid="input-articles-per-week"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1.5">Genereringstime</label>
              <Select value={String(state.generationHour)} onValueChange={(v) => update("generationHour", Number(v))}>
                <SelectTrigger className="border-stone-200 rounded-none text-stone-900 bg-white" data-testid="select-generation-hour">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Array.from({ length: 24 }, (_, i) => (
                    <SelectItem key={i} value={String(i)}>{String(i).padStart(2, "0")}:00</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1.5">{t("productionWizardSteps:dagerFoerPublisering")}</label>
              <Input
                type="number"
                min={0}
                max={14}
                value={state.daysBeforePublish}
                onChange={(e) => update("daysBeforePublish", Number(e.target.value))}
                className="border-stone-200 rounded-none focus:border-[#D4AF37] focus:ring-[#D4AF37]/20 text-stone-900 bg-white"
                data-testid="input-days-before-publish"
              />
            </div>
          </div>
        </div>

        <div className="lg:col-span-2 space-y-3">
          {recs && recs.schedule.trafficByDay.length > 0 ? (
            <RecommendationCard title="Trafikk per dag" icon={BarChart3} highlight>
              <div className="space-y-1.5">
                {recs.schedule.trafficByDay.map((d, i) => {
                  const maxViews = recs.schedule.trafficByDay[0]?.views || 1;
                  const isRecommended = recommendedDays.includes(d.day);
                  return (
                    <div key={i} className="flex items-center gap-2 text-xs">
                      <span className={`w-14 ${isRecommended ? "text-[#B8965A] font-semibold" : "text-stone-500"}`}>
                        {DAY_LABELS[d.day] || d.day}
                      </span>
                      <div className="flex-1 h-3.5 bg-stone-100 relative overflow-hidden">
                        <div
                          className={`absolute left-0 top-0 h-full transition-all ${isRecommended ? "bg-[#D4AF37]/60" : "bg-stone-300"}`}
                          style={{ width: `${(d.views / maxViews) * 100}%` }}
                        />
                      </div>
                      <span className="text-stone-400 w-10 text-right font-mono text-[10px]">{d.views}</span>
                    </div>
                  );
                })}
              </div>
            </RecommendationCard>
          ) : (
            <EmptyRecsPanel message=t("productionWizardSteps:ingenTrafikkdataEnnaaPubliserNoen") />
          )}

          {recs && recs.schedule.conversionsByDay.length > 0 && (
            <RecommendationCard title="Konverteringer per dag" icon={Target}>
              <div className="space-y-1">
                {recs.schedule.conversionsByDay.slice(0, 5).map((d, i) => (
                  <div key={i} className="flex items-center justify-between text-xs">
                    <span className="text-stone-500">{DAY_LABELS[d.day] || d.day}</span>
                    <div className="flex items-center gap-3">
                      <span className="text-stone-400">{d.conversions} konv.</span>
                      <span className="font-semibold text-[#B8965A]">{d.revenue} kr</span>
                    </div>
                  </div>
                ))}
              </div>
            </RecommendationCard>
          )}

          {recs && (
            <RecommendationCard title="AI-anbefaling" icon={Sparkles}>
              <div className="text-xs text-stone-600 space-y-1.5">
                <p>
                  <span className="font-semibold text-stone-800">{recs.schedule.recommendedFrequency} artikler/uke</span>
                  {" "}— {recs.strategy.contentPhase === "cold_start" ? "oppstartsfase, bygg indeks raskt" : t("productionWizardSteps:basertPaaRecsstrategytotalartPubliserteArtikler", { recsstrategytotalArt: recs.strategy.totalArticles })}
                </p>
                {recs.schedule.peakHours.length > 0 && (
                  <p className="text-stone-500">
                    Topptime: {recs.schedule.peakHours.slice(0, 3).map(h => `${String(h.hour).padStart(2, "0")}:00`).join(", ")}
                  </p>
                )}
              </div>
            </RecommendationCard>
          )}
        </div>
      </div>
    </div>
  );
}

export function StepStrategy({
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
  const articleTypeTotal = Object.values(state.articleTypeDistribution).reduce((s, v) => s + v, 0);

  return (
    <div>
      <StepHeader title="Innholdsstrategi" description="Definer tone, publikum og stil for AI-generert innhold" onWand={onWand} wandApplied={wandApplied} />

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div className="lg:col-span-3 space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1.5">Tone</label>
              <Select value={state.defaultTone} onValueChange={(v) => update("defaultTone", v)}>
                <SelectTrigger className="border-stone-200 rounded-none text-stone-900 bg-white" data-testid="select-tone">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TONE_OPTIONS.map(t => (
                    <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1.5">Artikkellengde</label>
              <Select value={state.defaultLength} onValueChange={(v) => update("defaultLength", v)}>
                <SelectTrigger className="border-stone-200 rounded-none text-stone-900 bg-white" data-testid="select-length">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LENGTH_OPTIONS.map(l => (
                    <SelectItem key={l.value} value={l.value}>{l.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-1.5">{t("productionWizardSteps:maalgruppe")}</label>
            <Textarea
              value={state.defaultAudience}
              onChange={(e) => update("defaultAudience", e.target.value)}
              placeholder={t("productionWizardSteps:beskrivMaalgruppenDin")}
              className="border-stone-200 rounded-none text-sm min-h-[60px] focus:border-[#D4AF37] focus:ring-[#D4AF37]/20 text-stone-900 bg-white"
              data-testid="input-audience"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-1.5">{t("productionWizardSteps:merkevarenivaa")}</label>
            <Select value={state.brandMentionLevel} onValueChange={(v) => update("brandMentionLevel", v)}>
              <SelectTrigger className="border-stone-200 rounded-none text-stone-900 bg-white" data-testid="select-brand-level">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {BRAND_LEVELS.map(b => (
                  <SelectItem key={b.value} value={b.value}>{b.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-1.5">Stilguide (valgfritt)</label>
            <Textarea
              value={state.styleGuide}
              onChange={(e) => update("styleGuide", e.target.value)}
              placeholder="Spesielle retningslinjer for innholdet..."
              className="border-stone-200 rounded-none text-sm min-h-[60px] focus:border-[#D4AF37] focus:ring-[#D4AF37]/20 text-stone-900 bg-white"
              data-testid="input-style-guide"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-semibold text-stone-600">Artikkeltype-fordeling</label>
              <span className={`text-[10px] font-medium ${
                articleTypeTotal === 100 ? "text-stone-400" : "text-[#B8965A]"
              }`}>
                {articleTypeTotal}%{articleTypeTotal !== 100 && t("productionWizardSteps:boerVaere100")}
              </span>
            </div>
            <div className="space-y-1">
              {ARTICLE_TYPES.map(at => {
                const pct = state.articleTypeDistribution[at.key] || 0;
                return (
                  <div key={at.key} className="flex items-center gap-2.5 border border-stone-200 px-3 py-2 hover:bg-stone-50/50 transition-colors" data-testid={`type-row-${at.key}`}>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-stone-800">{at.label}</p>
                      <p className="text-[10px] text-stone-400 truncate">{at.desc}</p>
                    </div>
                    <div className="w-20 h-2 bg-stone-100 relative overflow-hidden shrink-0">
                      <div
                        className="absolute left-0 top-0 h-full bg-[#D4AF37] transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        value={pct}
                        onChange={(e) => {
                          const val = Math.max(0, Math.min(100, Number(e.target.value)));
                          update("articleTypeDistribution", { ...state.articleTypeDistribution, [at.key]: val });
                        }}
                        className="w-14 text-center border-stone-200 rounded-none text-sm h-7 text-stone-900 bg-white"
                        data-testid={`input-type-${at.key}`}
                      />
                      <span className="text-[10px] text-stone-400">%</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Task #637 — novelty-terskler for auto-publisering */}
          <div className="border border-stone-200 p-3 bg-stone-50/40 space-y-3">
            <div>
              <div className="text-xs font-semibold text-stone-700 mb-0.5">Novelty-terskler (auto-publisering)</div>
              <p className="text-[11px] text-stone-500">{t("productionWizardSteps:hoeyereTerskelStrengereKravTil")}</p>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-medium text-stone-600">Brief / vinkel</label>
                <span className="text-[11px] tabular-nums text-stone-700">
                  {(state.promptNoveltyThreshold * 100).toFixed(0)}%
                </span>
              </div>
              <input
                type="range"
                min={50}
                max={99}
                value={Math.round(state.promptNoveltyThreshold * 100)}
                onChange={(e) => update("promptNoveltyThreshold", Number(e.target.value) / 100)}
                className="w-full accent-[#D4AF37]"
                data-testid="slider-prompt-novelty-threshold"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-medium text-stone-600">Ferdig artikkel</label>
                <span className="text-[11px] tabular-nums text-stone-700">
                  {(state.articleNoveltyThreshold * 100).toFixed(0)}%
                </span>
              </div>
              <input
                type="range"
                min={50}
                max={99}
                value={Math.round(state.articleNoveltyThreshold * 100)}
                onChange={(e) => update("articleNoveltyThreshold", Number(e.target.value) / 100)}
                className="w-full accent-[#D4AF37]"
                data-testid="slider-article-novelty-threshold"
              />
            </div>
          </div>
        </div>

        <div className="lg:col-span-2 space-y-3">
          {recs && (
            <RecommendationCard title="Engasjement" icon={BarChart3} highlight>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { value: `${recs.strategy.engagement.avgScrollDepth}%`, label: t("productionWizardSteps:scrollDybde") },
                  { value: `${recs.strategy.engagement.avgTimeOnPageSec}s`, label: t("productionWizardSteps:tidPaaSide") },
                  { value: `${recs.strategy.engagement.bounceRate}%`, label: t("productionWizardSteps:fluktrate") },
                  { value: recs.strategy.engagement.avgCtaClicks, label: t("productionWizardSteps:ctaKlikk") },
                ].map((metric, i) => (
                  <div key={i} className="text-center p-2 bg-stone-50 border border-stone-100">
                    <p className="text-base font-bold text-stone-800">{metric.value}</p>
                    <p className="text-[10px] text-stone-400">{metric.label}</p>
                  </div>
                ))}
              </div>
            </RecommendationCard>
          )}

          {recs && Object.keys(recs.strategy.lengthPerformance).length > 0 && (
            <RecommendationCard title="Lengde-ytelse" icon={BarChart3}>
              <div className="space-y-1.5">
                {Object.entries(recs.strategy.lengthPerformance).map(([bucket, stats]) => {
                  const isRecommended = bucket === recs.strategy.recommendedLength;
                  return (
                    <div key={bucket} className={`flex items-center justify-between text-xs px-1.5 py-1 ${isRecommended ? "bg-[#D4AF37]/5 border border-[#D4AF37]/20" : ""}`}>
                      <span className={`font-medium capitalize ${isRecommended ? "text-[#B8965A]" : "text-stone-600"}`}>
                        {bucket}
                        {isRecommended && <span className="ml-1 text-[9px]">ANBEFALT</span>}
                      </span>
                      <div className="flex items-center gap-3">
                        <span className="text-stone-400">{stats.count} art.</span>
                        <span className="text-stone-400">SEO: {stats.avgSeo}</span>
                        <span className="text-[#B8965A] font-medium">{stats.totalViews} visn.</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </RecommendationCard>
          )}

          {recs && (recs.strategy.devices.length > 0 || recs.strategy.countries.length > 0) && (
            <RecommendationCard title="Publikum" icon={Users}>
              <div className="space-y-2.5">
                {recs.strategy.devices.length > 0 && (
                  <div>
                    <p className="text-[10px] font-semibold text-stone-400 uppercase mb-1">Enheter</p>
                    <div className="flex flex-wrap gap-1">
                      {recs.strategy.devices.map((d, i) => (
                        <span key={i} className="px-2 py-0.5 text-[10px] bg-stone-50 border border-stone-100 text-stone-600">
                          {d.type || "Ukjent"} ({d.count})
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {recs.strategy.countries.length > 0 && (
                  <div>
                    <p className="text-[10px] font-semibold text-stone-400 uppercase mb-1">Land</p>
                    <div className="flex flex-wrap gap-1">
                      {recs.strategy.countries.slice(0, 5).map((c, i) => (
                        <span key={i} className="px-2 py-0.5 text-[10px] bg-stone-50 border border-stone-100 text-stone-600">
                          {c.country || "Ukjent"} ({c.count})
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </RecommendationCard>
          )}

          {recs && (
            <RecommendationCard title="AI-anbefaling" icon={Sparkles}>
              <p className="text-xs text-stone-600">
                Anbefalt tone: <span className="font-semibold text-stone-800">{recs.strategy.recommendedTone}</span>
              </p>
              <p className="text-[10px] text-stone-400 mt-1">{t("productionWizardSteps:basertPaaAnalyseAvEksisterende")}</p>
            </RecommendationCard>
          )}
        </div>
      </div>
    </div>
  );
}

export { StepCategories, StepAutomation, StepSummary } from "./ProductionWizard-steps2";
