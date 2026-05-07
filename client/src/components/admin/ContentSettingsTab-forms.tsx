import {
  PHASE_INFO,
  type AutopilotStatus,
  type PipelineSettings,
  type Category,
  type TuningLogEntry,
} from "./ContentSettingsTab-types";

import { useTranslation } from "react-i18next";
interface ContentSectionProps {
  defaultTone: string;
  setDefaultTone: (v: string) => void;
  defaultAudience: string;
  setDefaultAudience: (v: string) => void;
  defaultLength: string;
  setDefaultLength: (v: string) => void;
  brandMentionLevel: string;
  setBrandMentionLevel: (v: string) => void;
  imagePreference: string;
  setImagePreference: (v: string) => void;
  imageStyleDirective: string;
  setImageStyleDirective: (v: string) => void;
  useVisualEngineV2: boolean;
  setUseVisualEngineV2: (v: boolean) => void;
  visualEngineV2Variants: number;
  setVisualEngineV2Variants: (v: number) => void;
  visualEngineV2SimilarityThreshold: number;
  setVisualEngineV2SimilarityThreshold: (v: number) => void;
}

export function ContentSection({
  defaultTone, setDefaultTone,
  defaultAudience, setDefaultAudience,
  defaultLength, setDefaultLength,
  brandMentionLevel, setBrandMentionLevel,
  imagePreference, setImagePreference,
  imageStyleDirective, setImageStyleDirective,
  useVisualEngineV2, setUseVisualEngineV2,
  visualEngineV2Variants, setVisualEngineV2Variants,
  visualEngineV2SimilarityThreshold, setVisualEngineV2SimilarityThreshold,
}: ContentSectionProps) {
  return (
    <div data-testid="section-content">
      <h3 className="text-lg font-serif text-[#1C1C1C] mb-4">Innholdsinnstillinger</h3>

      <div className="grid md:grid-cols-2 gap-6">
        <div>
          <label className="text-sm font-medium text-stone-700 block mb-1.5">Standard tone</label>
          <input
            type="text"
            value={defaultTone}
            onChange={(e) => setDefaultTone(e.target.value)}
            placeholder="informativ"
            className="border border-stone-200 rounded-none px-3 py-2 text-sm w-full"
            data-testid="input-default-tone"
          />
        </div>

        <div>
          <label className="text-sm font-medium text-stone-700 block mb-1.5">{"Standard målgruppe"}</label>
          <input
            type="text"
            value={defaultAudience}
            onChange={(e) => setDefaultAudience(e.target.value)}
            placeholder={"Norske kvinner 25-55 år"}
            className="border border-stone-200 rounded-none px-3 py-2 text-sm w-full"
            data-testid="input-default-audience"
          />
        </div>

        <div>
          <label className="text-sm font-medium text-stone-700 block mb-1.5">Standard lengde</label>
          <select
            value={defaultLength}
            onChange={(e) => setDefaultLength(e.target.value)}
            className="border border-stone-200 rounded-none px-3 py-2 text-sm w-full"
            data-testid="select-default-length"
          >
            <option value="short">Kort</option>
            <option value="medium">Medium</option>
            <option value="long">Lang</option>
          </select>
        </div>

        <div>
          <label className="text-sm font-medium text-stone-700 block mb-1.5">{"Merkevarenivå"}</label>
          <select
            value={brandMentionLevel}
            onChange={(e) => setBrandMentionLevel(e.target.value)}
            className="border border-stone-200 rounded-none px-3 py-2 text-sm w-full"
            data-testid="select-brand-mention-level"
          >
            <option value="ingen">Ingen</option>
            <option value="subtil">Subtil</option>
            <option value="moderat">Moderat</option>
            <option value="fremtredende">Fremtredende</option>
          </select>
        </div>

        <div>
          <label className="text-sm font-medium text-stone-700 block mb-1.5">Bildepreferanse</label>
          <select
            value={imagePreference}
            onChange={(e) => setImagePreference(e.target.value)}
            className="border border-stone-200 rounded-none px-3 py-2 text-sm w-full"
            data-testid="select-image-preference"
          >
            <option value="stock">Stockbilder</option>
            <option value="ai">AI-genererte</option>
            <option value="none">Ingen</option>
          </select>
        </div>
      </div>

      <div className="mt-6">
        <label className="text-sm font-medium text-stone-700 block mb-1.5">Bildestil-direktiv</label>
        <p className="text-xs text-stone-500 mb-2">{"Dette direktivet legges til alle AI-bildeprompts. Bruk det til å styre utseende, stil og estetikk for genererte bilder."}</p>
        <textarea
          value={imageStyleDirective}
          onChange={(e) => setImageStyleDirective(e.target.value)}
          rows={4}
          placeholder={"F.eks: Nordisk utseende med lyst hår, lys hud. Skandinavisk estetikk."}
          className="border border-stone-200 rounded-none px-3 py-2 text-sm w-full resize-y"
          data-testid="textarea-image-style-directive"
        />
      </div>

      <div className="mt-8 border border-stone-200 bg-stone-50 p-5" data-testid="panel-visual-engine-v2">
        <div className="flex items-start justify-between gap-4 mb-3">
          <div>
            <div className="flex items-center gap-2">
              <h4 className="text-sm font-semibold text-stone-900">Bilde-AI 2.0</h4>
              <span className="text-[10px] uppercase tracking-wider text-[#D4AF37] border border-[#D4AF37]/40 px-1.5 py-0.5">Pilot</span>
            </div>
            <p className="text-xs text-stone-500 mt-1 leading-relaxed">
              {"Generer flere bildevarianter per H2-seksjon, automatisk vurdert på relevans, brand-fit og autentisitet. Sjekker også similaritet mot tidligere publiserte bilder. Bruk «Regenerer alle» i Bilder-panelet på hver artikkel for å teste på pilot-artikler."}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setUseVisualEngineV2(!useVisualEngineV2)}
            className={`shrink-0 relative inline-flex h-6 w-11 items-center transition-colors ${
              useVisualEngineV2 ? "bg-[#D4AF37]" : "bg-stone-300"
            }`}
            role="switch"
            aria-checked={useVisualEngineV2}
            data-testid="toggle-visual-engine-v2"
          >
            <span
              className={`inline-block h-5 w-5 transform bg-white transition-transform ${
                useVisualEngineV2 ? "translate-x-5" : "translate-x-0.5"
              }`}
            />
          </button>
        </div>

        <div className={`grid md:grid-cols-2 gap-4 mt-4 ${useVisualEngineV2 ? "" : "opacity-50 pointer-events-none"}`}>
          <div>
            <label className="text-xs font-medium text-stone-700 block mb-1.5">
              Antall varianter per seksjon
            </label>
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={1}
                max={5}
                step={1}
                value={visualEngineV2Variants}
                onChange={(e) => setVisualEngineV2Variants(parseInt(e.target.value))}
                disabled={!useVisualEngineV2}
                className="flex-1 accent-[#D4AF37]"
                data-testid="slider-visual-engine-v2-variants"
              />
              <span
                className="text-sm font-medium text-stone-800 w-8 text-right"
                data-testid="text-visual-engine-v2-variants"
              >
                {visualEngineV2Variants}
              </span>
            </div>
            <p className="text-[11px] text-stone-500 mt-1">
              Flere varianter gir bedre utvalg, men koster mer per artikkel.
            </p>
          </div>

          <div>
            <label className="text-xs font-medium text-stone-700 block mb-1.5">
              Similaritetsterskel
            </label>
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={0.5}
                max={0.99}
                step={0.01}
                value={visualEngineV2SimilarityThreshold}
                onChange={(e) => setVisualEngineV2SimilarityThreshold(parseFloat(e.target.value))}
                disabled={!useVisualEngineV2}
                className="flex-1 accent-[#D4AF37]"
                data-testid="slider-visual-engine-v2-similarity"
              />
              <span
                className="text-sm font-medium text-stone-800 w-12 text-right"
                data-testid="text-visual-engine-v2-similarity"
              >
                {visualEngineV2SimilarityThreshold.toFixed(2)}
              </span>
            </div>
            <p className="text-[11px] text-stone-500 mt-1">
              Varianter med cosine-similaritet over denne terskelen mot de 50 siste publiserte bildene markeres med varselsymbol.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

interface CategoriesSectionProps {
  categories: Category[];
  categoryDistribution: Record<string, number>;
  updateCategoryPct: (slug: string, value: number) => void;
  categoryTotal: number;
}

export function CategoriesSection({ categories, categoryDistribution, updateCategoryPct, categoryTotal }: CategoriesSectionProps) {
  const { t } = useTranslation();
  return (
    <div data-testid="section-categories">
      <h3 className="text-lg font-serif text-[#1C1C1C] mb-2">Kategorifordeling</h3>
      <p className="text-sm text-stone-500 mb-4">Angi hvor stor andel av artiklene som skal fordeles til hver kategori.</p>

      {categories.length === 0 ? (
        <p className="text-sm text-stone-500 italic">{"Ingen kategorier funnet. Opprett kategorier først."}</p>
      ) : (
        <div className="space-y-4">
          {categories.map((cat) => (
            <div key={cat.id} className="flex items-center gap-4">
              <span className="text-sm text-stone-700 w-40 truncate">{cat.name}</span>
              <input
                type="range"
                min={0}
                max={100}
                value={categoryDistribution[cat.slug] || 0}
                onChange={(e) => updateCategoryPct(cat.slug, parseInt(e.target.value))}
                className="flex-1 accent-[#D4AF37]"
                data-testid={`slider-category-${cat.slug}`}
              />
              <input
                type="number"
                min={0}
                max={100}
                value={categoryDistribution[cat.slug] || 0}
                onChange={(e) => updateCategoryPct(cat.slug, parseInt(e.target.value) || 0)}
                className="border border-stone-200 rounded-none px-2 py-1 text-sm w-16 text-center"
                data-testid={`input-category-${cat.slug}`}
              />
              <span className="text-sm text-stone-500">%</span>
            </div>
          ))}

          <div className="border-t border-stone-100 pt-4 mt-4 flex items-center justify-between">
            <span className="text-sm font-medium text-stone-700">Totalt</span>
            <span
              className={`text-sm font-bold ${categoryTotal === 100 ? "text-[#D4AF37]" : "text-stone-500"}`}
              data-testid="text-category-total"
            >
              {categoryTotal}%
            </span>
          </div>
          {categoryTotal !== 100 && categoryTotal > 0 && (
            <p className="text-xs text-stone-500" data-testid="text-category-warning">
              {t("contentSettingsTabForms:summenBoerVaere100NaavaaerendeSumEr", { total: categoryTotal })}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

interface ReviewSectionProps {
  reviewerEmail: string;
  setReviewerEmail: (v: string) => void;
  reviewerName: string;
  setReviewerName: (v: string) => void;
  maxRevisionRounds: number;
  setMaxRevisionRounds: (v: number) => void;
}

export function ReviewSection({ reviewerEmail, setReviewerEmail, reviewerName, setReviewerName, maxRevisionRounds, setMaxRevisionRounds }: ReviewSectionProps) {
  return (
    <div data-testid="section-review">
      <h3 className="text-lg font-serif text-[#1C1C1C] mb-4">Gjennomgangsinnstillinger</h3>

      <div className="grid md:grid-cols-2 gap-6">
        <div>
          <label className="text-sm font-medium text-stone-700 block mb-1.5">Anmelders e-post</label>
          <input
            type="email"
            value={reviewerEmail}
            onChange={(e) => setReviewerEmail(e.target.value)}
            placeholder="redaktor@eksempel.no"
            className="border border-stone-200 rounded-none px-3 py-2 text-sm w-full"
            data-testid="input-reviewer-email"
          />
        </div>

        <div>
          <label className="text-sm font-medium text-stone-700 block mb-1.5">Anmelders navn</label>
          <input
            type="text"
            value={reviewerName}
            onChange={(e) => setReviewerName(e.target.value)}
            placeholder="Navn Navnesen"
            className="border border-stone-200 rounded-none px-3 py-2 text-sm w-full"
            data-testid="input-reviewer-name"
          />
        </div>

        <div>
          <label className="text-sm font-medium text-stone-700 block mb-1.5">Maks revisjonsrunder</label>
          <input
            type="number"
            min={1}
            max={10}
            value={maxRevisionRounds}
            onChange={(e) => setMaxRevisionRounds(Math.max(1, Math.min(10, parseInt(e.target.value) || 3)))}
            className="border border-stone-200 rounded-none px-3 py-2 text-sm w-full"
            data-testid="input-max-revision-rounds"
          />
        </div>
      </div>
    </div>
  );
}

interface StyleguideSectionProps {
  styleGuide: string;
  setStyleGuide: (v: string) => void;
}

export function StyleguideSection({ styleGuide, setStyleGuide }: StyleguideSectionProps) {
  return (
    <div data-testid="section-styleguide">
      <h3 className="text-lg font-serif text-[#1C1C1C] mb-4">Redaksjonell stilguide</h3>

      <textarea
        value={styleGuide}
        onChange={(e) => setStyleGuide(e.target.value)}
        rows={10}
        placeholder={"Skriv din redaksjonelle stilguide her. Inkluder: Tone of voice, ordvalg, merkevareregler, EFSA-kompatible helsepåstander, strukturkrav..."}
        className="border border-stone-200 rounded-none px-3 py-2 text-sm w-full resize-y"
        data-testid="textarea-style-guide"
      />
      <p className="text-xs text-stone-500 mt-2">
        Denne guiden inkluderes i alle AI-genererte artikler som kontekst
      </p>
    </div>
  );
}

interface FocusSectionProps {
  focusKeywords: string;
  setFocusKeywords: (v: string) => void;
  focusTopics: string;
  setFocusTopics: (v: string) => void;
  onNavigate?: (tab: string) => void;
}

export function FocusSection({ focusKeywords, setFocusKeywords, focusTopics, setFocusTopics, onNavigate }: FocusSectionProps) {
  return (
    <div data-testid="section-focus">
      <h3 className="text-lg font-serif text-[#1C1C1C] mb-2">{"Fokusområder"}</h3>
      <p className="text-sm text-stone-500 mb-4">
        {"Definer kjerneord her. For detaljert søkeordadministrasjon, bruk"}{" "}
        <button
          onClick={() => onNavigate?.("content-plans")}
          className="text-[#D4AF37] hover:underline font-medium"
          data-testid="link-focus-to-plans"
        >
          {"Planer & Søkeord"}
        </button>.
      </p>

      <div className="space-y-6">
        <div>
          <label className="text-sm font-medium text-stone-700 block mb-1.5">Kjerneord (Pillar) — kommaseparert</label>
          <p className="text-xs text-stone-500 mb-2">{"Disse er dine viktigste søkeord som systemet kontinuerlig produserer innhold for"}</p>
          <input
            type="text"
            value={focusKeywords}
            onChange={(e) => setFocusKeywords(e.target.value)}
            placeholder="betakaroten, hudpleie, solbeskyttelse, kosttilskudd"
            className="border border-stone-200 rounded-none px-3 py-2 text-sm w-full"
            data-testid="input-focus-keywords"
          />
        </div>

        <div>
          <label className="text-sm font-medium text-stone-700 block mb-1.5">Fokus-temaer (kommaseparert)</label>
          <input
            type="text"
            value={focusTopics}
            onChange={(e) => setFocusTopics(e.target.value)}
            placeholder="naturlig brunfarge, hudpleierutiner, sunn livsstil"
            className="border border-stone-200 rounded-none px-3 py-2 text-sm w-full"
            data-testid="input-focus-topics"
          />
        </div>
      </div>
    </div>
  );
}

interface ResearchSectionProps {
  researchEnabled: boolean;
  setResearchEnabled: (v: boolean) => void;
  pillarFrequency: number;
  setPillarFrequency: (v: number) => void;
  researchFrequency: number;
  setResearchFrequency: (v: number) => void;
  settings: PipelineSettings | undefined;
  autopilotStatus: AutopilotStatus | undefined;
  focusKeywords: string;
  runResearchMutation: { mutate: () => void; isPending: boolean };
  onNavigate?: (tab: string) => void;
}

export function ResearchSection({
  researchEnabled, setResearchEnabled,
  pillarFrequency, setPillarFrequency,
  researchFrequency, setResearchFrequency,
  settings, autopilotStatus, focusKeywords,
  runResearchMutation, onNavigate,
}: ResearchSectionProps) {
  const { t } = useTranslation();
  return (
    <div data-testid="section-research">
      <h3 className="text-lg font-serif text-[#1C1C1C] mb-2">{"Research & Nøkkelord-strategi"}</h3>
      <p className="text-sm text-stone-500 mb-6">
        {"Systemet har to spor for innholdsproduksjon:"} <strong>Kjerneord (Pillar)</strong> {"produserer artikler for dine viktigste søkeord, mens"} <strong>Research</strong> {"automatisk oppdager nye muligheter med høyt potensial og lav konkurranse."}
        {" "}{"}Se oppdagede søkeord i{"}
        <button
          onClick={() => onNavigate?.("content-plans")}
          className="text-[#D4AF37] hover:underline font-medium"
          data-testid="link-research-to-plans"
        >
          {"Planer & Søkeord"}
        </button>.
      </p>

      <div className="space-y-6">
        <div className="flex items-center justify-between p-4 bg-stone-50 rounded-none border border-stone-200">
          <div>
            <label className="text-sm font-medium text-stone-700 block">{"Aktiver automatisk nøkkelord-research"}</label>
            <p className="text-xs text-stone-500 mt-0.5">{"Systemet vil automatisk oppdage nye søkeord-muligheter og lage artikler basert på dem"}</p>
          </div>
          <button
            onClick={() => setResearchEnabled(!researchEnabled)}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
              researchEnabled ? "bg-[#D4AF37]" : "bg-stone-300"
            }`}
            data-testid="toggle-research-enabled"
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                researchEnabled ? "translate-x-6" : "translate-x-1"
              }`}
            />
          </button>
        </div>

        <div className="grid md:grid-cols-2 gap-6">
          <div>
            <label className="text-sm font-medium text-stone-700 block mb-1.5">Kjerneord-artikler per uke</label>
            <p className="text-xs text-stone-500 mb-2">{"Antall artikler basert på dine kjerneord (pillar-søkeord)"}</p>
            <input
              type="number"
              min={0}
              max={10}
              value={pillarFrequency}
              onChange={(e) => setPillarFrequency(Math.max(0, Math.min(10, parseInt(e.target.value) || 0)))}
              className="border border-stone-200 rounded-none px-3 py-2 text-sm w-full"
              data-testid="input-pillar-frequency"
            />
          </div>

          <div>
            <label className="text-sm font-medium text-stone-700 block mb-1.5">Research-artikler per uke</label>
            <p className="text-xs text-stone-500 mb-2">{"Antall artikler basert på automatisk oppdagede søkeord"}</p>
            <input
              type="number"
              min={0}
              max={10}
              value={researchFrequency}
              onChange={(e) => setResearchFrequency(Math.max(0, Math.min(10, parseInt(e.target.value) || 0)))}
              disabled={!researchEnabled}
              className="border border-stone-200 rounded-none px-3 py-2 text-sm w-full disabled:opacity-50 disabled:bg-stone-50"
              data-testid="input-research-frequency"
            />
          </div>
        </div>

        <div className="border-t border-stone-100 pt-6">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-sm font-medium text-stone-700">Manuell research</h4>
              <p className="text-xs text-stone-500 mt-0.5">
                {settings?.lastResearchRunAt
                  ? `Siste research: ${new Date(settings.lastResearchRunAt).toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })}`
                  : "Ingen research kjørt ennå"}
                {autopilotStatus?.discoveredKeywordsCount != null && (
                  <> · {t("contentSettingsTabForms:discoveredKeywordsCountOppdagedeNoekkelord", { count: autopilotStatus.discoveredKeywordsCount })}</>
                )}
              </p>
            </div>
            <button
              onClick={() => runResearchMutation.mutate()}
              disabled={runResearchMutation.isPending || !focusKeywords}
              className="px-4 py-2 text-sm font-medium bg-[#1C1C1C] text-white rounded-none hover:bg-stone-800 disabled:opacity-50 transition-colors"
              data-testid="button-run-research"
            >
              {runResearchMutation.isPending ? "Søker..." : "Kjør research nå"}
            </button>
          </div>
          {!focusKeywords && (
            <p className="text-xs text-stone-500 mt-2">{"Legg inn kjerneord under «Fokusområder» for å kunne kjøre research"}</p>
          )}
        </div>
      </div>
    </div>
  );
}

interface AutotuningSectionProps {
  currentPhase: string;
  tuningLog: TuningLogEntry[];
}

export function AutotuningSection({ currentPhase, tuningLog }: AutotuningSectionProps) {
  const { t } = useTranslation();
  const phaseInfo = PHASE_INFO[currentPhase] || PHASE_INFO.mofu;

  return (
    <div data-testid="section-autotuning" className="space-y-6">
      <div>
        <h3 className="text-lg font-serif text-[#1C1C1C] mb-1">Auto-tuning</h3>
        <p className="text-sm text-stone-500 mb-4">
          {"Ukentlig automatisk justering av innholdsstrategi basert på ytelsesdata. Aktiveres i Fase 3 (datadrevet) eller manuelt."}
        </p>
      </div>

      <div className="p-4 border border-stone-200 bg-stone-50">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-stone-800">Auto-tuning status</p>
            <p className="text-xs text-stone-500 mt-0.5">
              {currentPhase === "data_driven" || currentPhase === "optimizing"
                ? "Aktiv — systemet justerer automatisk basert på data"
                : t("contentSettingsTabForms:tilgjengeligIFase3Naavaerende", { phaseInfoname: phaseInfo.name })}
            </p>
          </div>
          <div className={`px-3 py-1 text-xs font-medium ${
            currentPhase === "data_driven" || currentPhase === "optimizing"
              ? "bg-stone-100 text-stone-700"
              : "bg-stone-200 text-stone-600"
          }`} data-testid="badge-autotuning-status">
            {currentPhase === "data_driven" || currentPhase === "optimizing" ? "Aktiv" : "Venter"}
          </div>
        </div>
      </div>

      <div data-testid="panel-tuning-history">
        <h4 className="text-sm font-medium text-stone-700 mb-3">Justeringshistorikk</h4>
        {tuningLog.length === 0 ? (
          <div className="text-center py-8 text-stone-400">
            <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="mx-auto mb-2"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
            <p className="text-sm">{"Ingen justeringer ennå"}</p>
            <p className="text-xs mt-1">{"Auto-tuning-loggen vises her når systemet gjør justeringer"}</p>
          </div>
        ) : (
          <div className="space-y-3">
            {tuningLog.map((entry) => (
              <div key={entry.id} className="p-4 border border-stone-200 bg-white" data-testid={`tuning-log-${entry.id}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs font-semibold text-stone-700 uppercase tracking-wide">{entry.adjustmentType}</span>
                      <span className="text-xs text-stone-400">·</span>
                      <span className="text-xs text-stone-500">{entry.field}</span>
                      {entry.confidence != null && (
                        <>
                          <span className="text-xs text-stone-400">·</span>
                          <span className={`text-xs font-medium ${entry.confidence >= 0.7 ? "text-[#D4AF37]" : entry.confidence >= 0.4 ? "text-stone-500" : "text-stone-500"}`}>
                            {Math.round(entry.confidence * 100)}% konfidens
                          </span>
                        </>
                      )}
                    </div>
                    {entry.reason && (
                      <p className="text-xs text-stone-600">{entry.reason}</p>
                    )}
                    <div className="flex items-center gap-2 mt-2 text-xs text-stone-500">
                      {entry.oldValue && <span className="line-through">{entry.oldValue}</span>}
                      {entry.oldValue && entry.newValue && <span>→</span>}
                      {entry.newValue && <span className="font-medium text-stone-700">{entry.newValue}</span>}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs text-stone-400">
                      {new Date(entry.appliedAt).toLocaleDateString("nb-NO", { day: "numeric", month: "short" })}
                    </p>
                    <p className="text-[10px] text-stone-400 mt-0.5">
                      {entry.dataPoints} datapunkter
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
