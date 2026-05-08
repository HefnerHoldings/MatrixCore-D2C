import {
  DAYS_OF_WEEK,
  PHASE_INFO,
  ARTICLE_TEMPLATES,
  PRESETS,
  SEV_COLORS,
  type ContentIntelligence,
} from "./ContentSettingsTab-types";

import { useTranslation } from "react-i18next";
interface OverviewSectionProps {
  onOpenWizard?: () => void;
  currentPhase: string;
  intelligence: ContentIntelligence | undefined;
  fixingType: string | null;
  handleBatchFix: (type: string, articleIds: string[]) => void;
  applyPreset: (key: string) => void;
}

export function OverviewSection({ onOpenWizard, currentPhase, intelligence, fixingType, handleBatchFix, applyPreset }: OverviewSectionProps) {
  const { t } = useTranslation();
  const phaseInfo = PHASE_INFO[currentPhase] || PHASE_INFO.mofu;

  return (
    <div data-testid="section-overview" className="space-y-6">
      {onOpenWizard && (
        <div className="border border-[#D4AF37]/30 bg-[#D4AF37]/5 p-4" data-testid="wizard-strategy-cta">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-sm font-semibold text-stone-900">Produksjonsveiviser</h4>
              <p className="text-xs text-stone-500 mt-0.5">{"Konfigurer alle innstillinger med AI-anbefalinger basert på dine data"}</p>
            </div>
            <button
              onClick={onOpenWizard}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[#D4AF37] text-white text-xs font-semibold hover:bg-[#C4A030] transition-colors"
              data-testid="button-strategy-wizard"
            >
              {"Åpne veiviser"}
            </button>
          </div>
        </div>
      )}
      <div className={`border p-5 ${phaseInfo.bgColor} ${phaseInfo.borderColor}`} data-testid="panel-phase-indicator">
        <div className="flex items-start gap-4">
          <span className="text-3xl">{phaseInfo.icon}</span>
          <div className="flex-1">
            <h3 className={`text-lg font-serif font-semibold ${phaseInfo.color}`} data-testid="text-current-phase">{phaseInfo.name}</h3>
            <p className={`text-sm mt-1 ${phaseInfo.color} opacity-80`}>{phaseInfo.description}</p>
            <div className="flex items-center gap-6 mt-3 text-sm">
              <span className={phaseInfo.color}>
                <strong>{intelligence?.publishedCount ?? 0}</strong> publiserte artikler
              </span>
              <span className={phaseInfo.color}>
                <strong>{intelligence?.weeksActive ?? 0}</strong> uker aktiv
              </span>
              <span className={phaseInfo.color}>
                <strong>{intelligence?.totalArticles ?? 0}</strong> totalt
              </span>
            </div>
          </div>
        </div>
        <div className="mt-4 flex gap-2">
          {["mofu", "tofu", "data_driven"].map((p, i) => {
            const isActive = currentPhase === p || (currentPhase === "cold_start" && p === "mofu") || (currentPhase === "learning" && p === "tofu") || (currentPhase === "optimizing" && p === "data_driven");
            const isPast = (p === "mofu" && (["tofu", "data_driven", "learning", "optimizing"].includes(currentPhase))) ||
              (p === "tofu" && (["data_driven", "optimizing"].includes(currentPhase)));
            return (
              <div key={p} className="flex-1 flex items-center gap-2">
                <div className={`w-full h-2 ${isActive ? "bg-[#D4AF37]" : isPast ? "bg-[#D4AF37]/40" : "bg-stone-200"}`} />
                <span className={`text-xs whitespace-nowrap ${isActive ? "font-semibold text-stone-800" : "text-stone-400"}`}>
                  {i + 1}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div data-testid="panel-presets">
        <h3 className="text-lg font-serif text-[#1C1C1C] mb-3">Hurtig-presets</h3>
        <div className="grid md:grid-cols-3 gap-4">
          {Object.entries(PRESETS).map(([key, preset]) => (
            <button
              key={key}
              onClick={() => applyPreset(key)}
              className="text-left p-4 border border-stone-200 hover:border-[#D4AF37] hover:bg-stone-50/30 transition-all group"
              data-testid={`button-preset-${key}`}
            >
              <h4 className="text-sm font-semibold text-stone-800 group-hover:text-[#D4AF37] transition-colors">{preset.label}</h4>
              <p className="text-xs text-stone-500 mt-1">{preset.description}</p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <span className="text-[10px] px-2 py-0.5 bg-stone-100 text-stone-600">{preset.values.articlesPerWeek}/uke</span>
                <span className="text-[10px] px-2 py-0.5 bg-stone-100 text-stone-600">{preset.values.defaultTone}</span>
                <span className="text-[10px] px-2 py-0.5 bg-stone-100 text-stone-600">{preset.values.brandMentionLevel}</span>
              </div>
            </button>
          ))}
        </div>
      </div>

      {intelligence && intelligence.weaknesses.length > 0 && (
        <div data-testid="panel-ai-insights">
          <h3 className="text-lg font-serif text-[#1C1C1C] mb-3">AI-innsikt</h3>
          <div className="space-y-3">
            {intelligence.weaknesses.map((w, i) => (
              <div key={i} className={`p-4 border ${SEV_COLORS[w.severity]}`} data-testid={`insight-weakness-${i}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs font-bold uppercase tracking-wide">
                        {w.severity === "critical" ? "Kritisk" : w.severity === "high" ? "Viktig" : w.severity === "medium" ? "Moderat" : "Lav"}
                      </span>
                      <span className="text-xs opacity-60">· {w.affectedArticles} artikler</span>
                    </div>
                    <p className="text-sm font-medium">{w.description}</p>
                    <p className="text-xs mt-1 opacity-75">{w.suggestion}</p>
                  </div>
                  <button
                    onClick={() => handleBatchFix(w.type, w.affectedArticleIds || [])}
                    disabled={fixingType !== null}
                    className="shrink-0 px-3 py-1.5 text-xs font-medium border border-[#D4AF37] text-[#D4AF37] hover:bg-[#D4AF37]/10 transition-colors disabled:opacity-50"
                    data-testid={`button-fix-${w.type}`}
                  >
                    {fixingType === w.type ? t("contentSettingsTabSections.fikserArtikler", { count: w.affectedArticles }) : t("contentSettingsTabSections.fiksNaa")}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {intelligence && intelligence.topicInsights.length > 0 && (
        <div data-testid="panel-topic-insights">
          <h3 className="text-lg font-serif text-[#1C1C1C] mb-3">Ytelse per kategori</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-stone-200 text-left">
                  <th className="pb-2 font-medium text-stone-500">Kategori</th>
                  <th className="pb-2 font-medium text-stone-500 text-center">Artikler</th>
                  <th className="pb-2 font-medium text-stone-500 text-center">SEO</th>
                  <th className="pb-2 font-medium text-stone-500 text-center">LLM</th>
                  <th className="pb-2 font-medium text-stone-500 text-center">Visninger</th>
                  <th className="pb-2 font-medium text-stone-500 text-center">Konv. %</th>
                </tr>
              </thead>
              <tbody>
                {intelligence.topicInsights.map((t, i) => (
                  <tr key={i} className="border-b border-stone-50" data-testid={`row-topic-${i}`}>
                    <td className="py-2.5 font-medium text-stone-800">{t.category}</td>
                    <td className="py-2.5 text-center text-stone-600">{t.articleCount}</td>
                    <td className="py-2.5 text-center">
                      <span className={`text-xs font-medium px-2 py-0.5 ${t.avgSeoScore >= 70 ? "bg-stone-100 text-stone-700" : t.avgSeoScore >= 50 ? "bg-stone-100 text-stone-600" : "bg-stone-100 text-stone-600"}`}>
                        {t.avgSeoScore}
                      </span>
                    </td>
                    <td className="py-2.5 text-center">
                      <span className={`text-xs font-medium px-2 py-0.5 ${t.avgLlmScore >= 70 ? "bg-stone-100 text-stone-700" : t.avgLlmScore >= 50 ? "bg-stone-100 text-stone-600" : "bg-stone-100 text-stone-600"}`}>
                        {t.avgLlmScore}
                      </span>
                    </td>
                    <td className="py-2.5 text-center text-stone-600">{t.totalViews.toLocaleString("nb-NO")}</td>
                    <td className="py-2.5 text-center font-medium text-stone-800">{t.avgConversion}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {intelligence && intelligence.structureInsights.length > 0 && (
        <div data-testid="panel-structure-insights">
          <h3 className="text-lg font-serif text-[#1C1C1C] mb-3">Strukturanalyse</h3>
          <div className="grid md:grid-cols-2 gap-3">
            {intelligence.structureInsights.map((s, i) => (
              <div key={i} className="p-4 border border-stone-200 bg-stone-50" data-testid={`structure-insight-${i}`}>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-sm font-medium text-stone-800">{s.pattern}</span>
                  <span className="text-xs font-semibold text-[#D4AF37]">{s.avgConversionRate}% konv.</span>
                </div>
                <p className="text-xs text-stone-500">{s.articleCount} artikler</p>
                <p className="text-xs text-stone-600 mt-2">{s.recommendation}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function TemplatesSection() {
  return (
    <div data-testid="section-templates" className="space-y-6">
      <div>
        <h3 className="text-lg font-serif text-[#1C1C1C] mb-1">Intent-baserte artikkelmaler</h3>
        <p className="text-sm text-stone-500 mb-4">
          {"Systemet velger automatisk mal basert på søkeintensjon og gjeldende fase. Malene sikrer konsistent kvalitet og optimal CTA-plassering."}
        </p>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        {ARTICLE_TEMPLATES.map((tpl) => (
          <div key={tpl.id} className={`border p-5 ${tpl.color}`} data-testid={`template-card-${tpl.id}`}>
            <div className="flex items-start justify-between mb-3">
              <div>
                <h4 className="text-sm font-semibold text-stone-800">{tpl.name}</h4>
                <span className={`text-xs font-medium ${tpl.iconColor}`}>{tpl.intent} intent</span>
              </div>
              <div className="text-right">
                <p className="text-xs font-medium text-stone-600">{tpl.wordRange}</p>
                <p className="text-xs text-stone-500">{tpl.h2Count}</p>
              </div>
            </div>
            <div className="space-y-1.5 mb-3">
              {tpl.elements.map((el, i) => (
                <div key={i} className="flex items-center gap-2 text-xs text-stone-600">
                  <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={tpl.iconColor}><polyline points="20 6 9 17 4 12"/></svg>
                  {el}
                </div>
              ))}
            </div>
            <div className="border-t border-stone-200/50 pt-2">
              <p className="text-xs text-stone-500">CTA-stil: <strong>{tpl.ctaStyle}</strong></p>
            </div>
          </div>
        ))}
      </div>

      <div className="p-4 border border-stone-200 bg-stone-50">
        <h4 className="text-sm font-medium text-stone-700 mb-2">Malfordeling per fase</h4>
        <div className="grid md:grid-cols-3 gap-4 text-xs">
          <div>
            <p className="font-semibold text-stone-600 mb-1">MOFU (Fase 1)</p>
            <p className="text-stone-600">{"Sammenligning: 40% · Problem→Løsning: 40%"}</p>
            <p className="text-stone-600">Dybdeguide: 10% · E-E-A-T: 10%</p>
          </div>
          <div>
            <p className="font-semibold text-stone-700 mb-1">TOFU (Fase 2)</p>
            <p className="text-stone-600">Dybdeguide: 40% · E-E-A-T: 25%</p>
            <p className="text-stone-600">{"Problem→Løsning: 20% · Sammenligning: 15%"}</p>
          </div>
          <div>
            <p className="font-semibold text-stone-700 mb-1">Datadrevet (Fase 3)</p>
            <p className="text-stone-600">Jevnt fordelt: 25% per mal</p>
            <p className="text-stone-600">Justeres automatisk av auto-tuning</p>
          </div>
        </div>
      </div>
    </div>
  );
}

interface ScheduleSectionProps {
  articlesPerWeek: number;
  setArticlesPerWeek: (v: number) => void;
  daysBeforePublish: number;
  setDaysBeforePublish: (v: number) => void;
  generationHour: number;
  setGenerationHour: (v: number) => void;
  publishDays: string[];
  toggleDay: (day: string) => void;
  autoApproveProposals: boolean;
  setAutoApproveProposals: (v: boolean) => void;
}

export function ScheduleSection({
  articlesPerWeek, setArticlesPerWeek,
  daysBeforePublish, setDaysBeforePublish,
  generationHour, setGenerationHour,
  publishDays, toggleDay,
  autoApproveProposals, setAutoApproveProposals,
}: ScheduleSectionProps) {
  const { t } = useTranslation();
  return (
    <div data-testid="section-schedule">
      <h3 className="text-lg font-serif text-[#1C1C1C] mb-4">Publiseringsplan</h3>

      <div className="grid md:grid-cols-2 gap-6">
        <div>
          <label className="text-sm font-medium text-stone-700 block mb-1.5">Artikler per uke</label>
          <input
            type="number"
            min={1}
            max={10}
            value={articlesPerWeek}
            onChange={(e) => setArticlesPerWeek(Math.max(1, Math.min(10, parseInt(e.target.value) || 1)))}
            className="border border-stone-200 rounded-none px-3 py-2 text-sm w-full"
            data-testid="input-articles-per-week"
          />
        </div>

        <div>
          <label className="text-sm font-medium text-stone-700 block mb-1.5">{"Dager før publisering for generering"}</label>
          <input
            type="number"
            min={1}
            max={7}
            value={daysBeforePublish}
            onChange={(e) => setDaysBeforePublish(Math.max(1, Math.min(7, parseInt(e.target.value) || 3)))}
            className="border border-stone-200 rounded-none px-3 py-2 text-sm w-full"
            data-testid="input-days-before-publish"
          />
        </div>

        <div>
          <label className="text-sm font-medium text-stone-700 block mb-1.5">Generer artikler klokken</label>
          <select
            value={generationHour}
            onChange={(e) => setGenerationHour(parseInt(e.target.value))}
            className="border border-stone-200 rounded-none px-3 py-2 text-sm w-full"
            data-testid="select-generation-hour"
          >
            {[5, 6, 7, 8, 9].map((h) => (
              <option key={h} value={h}>
                {String(h).padStart(2, "0")}:00
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="border-t border-stone-100 pt-6 mt-6">
        <label className="text-sm font-medium text-stone-700 block mb-3">Publiseringsdager</label>
        <div className="flex flex-wrap gap-3">
          {DAYS_OF_WEEK.map((day) => (
            <label
              key={day.key}
              className="flex items-center gap-2 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={publishDays.includes(day.key)}
                onChange={() => toggleDay(day.key)}
                className="rounded border-stone-300 text-[#D4AF37] focus:ring-[#D4AF37]"
                data-testid={`checkbox-day-${day.key}`}
              />
              <span className="text-sm text-stone-700">{day.label}</span>
            </label>
          ))}
        </div>
      </div>

      <div className="border-t border-stone-100 pt-6 mt-6">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-stone-700">Auto-godkjenn nye planforslag</p>
            <p className="text-xs text-stone-500 mt-0.5">{"Nye plan-elementer opprettes direkte som godkjent og går rett til generering"}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoApproveProposals}
            onClick={() => setAutoApproveProposals(!autoApproveProposals)}
            data-testid="toggle-auto-approve-proposals"
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-[#D4AF37] focus:ring-offset-2 ${autoApproveProposals ? "bg-stone-400" : "bg-stone-300"}`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${autoApproveProposals ? "translate-x-6" : "translate-x-1"}`}
            />
          </button>
        </div>
        {autoApproveProposals && (
          <div className="mt-3 bg-stone-50 border border-stone-200 rounded-none p-3 flex gap-2" data-testid="warning-auto-approve">
            <span className="text-stone-400 text-sm">⚠</span>
            <p className="text-xs text-stone-700">
              <strong>{t("contentSettingsTabSections.advarsel")}:</strong> {t("contentSettingsTabSections.autoApproveAdvarsel")}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

