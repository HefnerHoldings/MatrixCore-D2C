import { useState, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import {
  PHASE_INFO,
  PRESETS,
  type AutopilotStatus,
  type PipelineSettings,
  type Category,
  type ContentIntelligence,
  type TuningLogEntry,
} from "./ContentSettingsTab-types";
import {
  OverviewSection,
  TemplatesSection,
  ScheduleSection,
} from "./ContentSettingsTab-sections";
import {
  ContentSection,
  CategoriesSection,
  ReviewSection,
  StyleguideSection,
  FocusSection,
  ResearchSection,
  AutotuningSection,
} from "./ContentSettingsTab-forms";

export function ContentSettingsTab({ onNavigate, onOpenWizard }: { onNavigate?: (tab: string) => void; onOpenWizard?: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [activeSection, setActiveSection] = useState("overview");
  const [fixingType, setFixingType] = useState<string | null>(null);

  const [articlesPerWeek, setArticlesPerWeek] = useState(3);
  const [publishDays, setPublishDays] = useState<string[]>([]);
  const [daysBeforePublish, setDaysBeforePublish] = useState(3);
  const [generationHour, setGenerationHour] = useState(6);

  const [defaultTone, setDefaultTone] = useState("informativ");
  const [defaultAudience, setDefaultAudience] = useState(t("contentSettingsTab:norskeKvinner2555Aar"));
  const [defaultLength, setDefaultLength] = useState("medium");
  const [brandMentionLevel, setBrandMentionLevel] = useState("subtil");
  const [imagePreference, setImagePreference] = useState("stock");
  const [imageStyleDirective, setImageStyleDirective] = useState(t("contentSettingsTab:nordiskUtseendePersoneneIBildene"));

  const [categoryDistribution, setCategoryDistribution] = useState<Record<string, number>>({});

  const [reviewerEmail, setReviewerEmail] = useState("");
  const [reviewerName, setReviewerName] = useState("");
  const [maxRevisionRounds, setMaxRevisionRounds] = useState(3);

  const [styleGuide, setStyleGuide] = useState("");

  const [focusKeywords, setFocusKeywords] = useState("");
  const [focusTopics, setFocusTopics] = useState("");

  const [researchEnabled, setResearchEnabled] = useState(false);
  const [researchFrequency, setResearchFrequency] = useState(1);
  const [pillarFrequency, setPillarFrequency] = useState(2);
  const [autoApproveProposals, setAutoApproveProposals] = useState(false);

  const [useVisualEngineV2, setUseVisualEngineV2] = useState(false);
  const [visualEngineV2Variants, setVisualEngineV2Variants] = useState(3);
  const [visualEngineV2SimilarityThreshold, setVisualEngineV2SimilarityThreshold] = useState(0.85);

  const { data: settings, isLoading } = useQuery<PipelineSettings>({
    queryKey: ["pipeline-settings"],
    queryFn: () => apiRequest<PipelineSettings>("/api/admin/pipeline-settings"),
  });

  const { data: categories = [] } = useQuery<Category[]>({
    queryKey: ["categories"],
    queryFn: () => apiRequest<Category[]>("/api/categories"),
  });

  const { data: intelligence } = useQuery<ContentIntelligence>({
    queryKey: ["content-intelligence"],
    queryFn: () => apiRequest<ContentIntelligence>("/api/admin/pipeline/content-intelligence"),
    refetchInterval: 60000,
  });

  const { data: tuningLog = [] } = useQuery<TuningLogEntry[]>({
    queryKey: ["content-tuning-log"],
    queryFn: () => apiRequest<TuningLogEntry[]>("/api/admin/content-tuning-log?limit=20"),
  });

  useEffect(() => {
    if (settings) {
      setArticlesPerWeek(settings.articlesPerWeek);
      setPublishDays(settings.publishDays ? JSON.parse(settings.publishDays) : []);
      setDaysBeforePublish(settings.daysBeforePublish);
      setGenerationHour(settings.generationHour);
      setDefaultTone(settings.defaultTone);
      setDefaultAudience(settings.defaultAudience);
      setDefaultLength(settings.defaultLength);
      setBrandMentionLevel(settings.brandMentionLevel);
      setImagePreference(settings.imagePreference);
      setImageStyleDirective(settings.imageStyleDirective || "");
      setCategoryDistribution(settings.categoryDistribution ? JSON.parse(settings.categoryDistribution) : {});
      setReviewerEmail(settings.reviewerEmail || "");
      setReviewerName(settings.reviewerName || "");
      setMaxRevisionRounds(settings.maxRevisionRounds);
      setStyleGuide(settings.styleGuide || "");
      setFocusKeywords(settings.focusKeywords || "");
      setFocusTopics(settings.focusTopics || "");
      setResearchEnabled(settings.researchEnabled ?? false);
      setResearchFrequency(settings.researchFrequency ?? 1);
      setPillarFrequency(settings.pillarFrequency ?? 2);
      setAutoApproveProposals(settings.autoApproveProposals ?? false);
      setUseVisualEngineV2(settings.useVisualEngineV2 ?? false);
      setVisualEngineV2Variants(settings.visualEngineV2Variants ?? 3);
      setVisualEngineV2SimilarityThreshold(settings.visualEngineV2SimilarityThreshold ?? 0.85);
    }
  }, [settings]);

  const { data: autopilotStatus, isLoading: autopilotLoading } = useQuery<AutopilotStatus>({
    queryKey: ["autopilot-status"],
    queryFn: () => apiRequest<AutopilotStatus>("/api/admin/pipeline/autopilot-status"),
    refetchInterval: 30000,
  });

  const toggleAutopilotMutation = useMutation({
    mutationFn: () =>
      apiRequest("/api/admin/pipeline/autopilot/toggle", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["autopilot-status"] });
      queryClient.invalidateQueries({ queryKey: ["pipeline-settings"] });
      toast({ title: t("content.settings.toasts.autopilotUpdated", "Autopilot oppdatert") });
    },
  });

  const runNowMutation = useMutation({
    mutationFn: () =>
      apiRequest("/api/admin/pipeline/autopilot/run-now", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["autopilot-status"] });
      toast({
        title: t("content.settings.toasts.autopilotRanTitle", t("contentSettingsTab:autopilotKjoert")),
        description: t("content.settings.toasts.autopilotRanDesc", "Sjekk plan-elementer for resultater."),
      });
    },
    onError: (err: Error) => {
      toast({ title: t("content.settings.toasts.errorTitle", "Feil"), description: err.message, variant: "destructive" });
    },
  });

  const runResearchMutation = useMutation({
    mutationFn: () =>
      apiRequest("/api/admin/pipeline/research/discover", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["autopilot-status"] });
      toast({
        title: t("content.settings.toasts.researchDoneTitle", t("contentSettingsTab:researchFullfoert")),
        description: t("content.settings.toasts.researchDoneDesc", t("contentSettingsTab:nyeNoekkelordMuligheterErOppdaget")),
      });
    },
    onError: (err: Error) => {
      toast({ title: t("content.settings.toasts.researchFailed", "Research feilet"), description: err.message, variant: "destructive" });
    },
  });

  const saveMutation = useMutation({
    mutationFn: (data: Record<string, unknown>) =>
      apiRequest("/api/admin/pipeline-settings", {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pipeline-settings"] });
      toast({
        title: t("content.settings.toasts.savedTitle", "Innstillinger lagret"),
        description: t("content.settings.toasts.savedDesc", "Endringene er oppdatert."),
      });
    },
    onError: (err: Error) => {
      toast({
        title: t("content.settings.toasts.saveError", "Feil ved lagring"),
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const batchFixMutation = useMutation({
    mutationFn: (data: { type: string; articleIds: string[] }) =>
      apiRequest("/api/admin/pipeline/batch-fix", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    onSuccess: (result: { succeeded: number; total: number; failed: number }) => {
      queryClient.invalidateQueries({ queryKey: ["content-intelligence"] });
      setFixingType(null);
      toast({
        title: t("content.settings.toasts.fixDoneTitle", t("contentSettingsTab:fiksFullfoert")),
        description: t("content.settings.toasts.fixDoneDesc", "{{succeeded}} av {{total}} artikler ble fikset{{suffix}}", {
          succeeded: result.succeeded,
          total: result.total,
          suffix: result.failed > 0 ? t("content.settings.toasts.fixFailedSuffix", " ({{failed}} feilet)", { failed: result.failed }) : "",
        }),
      });
    },
    onError: (err: Error) => {
      setFixingType(null);
      toast({ title: t("content.settings.toasts.errorTitle", "Feil"), description: err.message, variant: "destructive" });
    },
  });

  const handleBatchFix = (type: string, articleIds: string[]) => {
    setFixingType(type);
    batchFixMutation.mutate({ type, articleIds });
  };

  const handleSave = () => {
    saveMutation.mutate({
      articlesPerWeek,
      publishDays: JSON.stringify(publishDays),
      daysBeforePublish,
      generationHour,
      defaultTone,
      defaultAudience,
      defaultLength,
      brandMentionLevel,
      imagePreference,
      imageStyleDirective: imageStyleDirective || null,
      categoryDistribution: JSON.stringify(categoryDistribution),
      reviewerEmail: reviewerEmail || null,
      reviewerName: reviewerName || null,
      maxRevisionRounds,
      styleGuide: styleGuide || null,
      focusKeywords: focusKeywords || null,
      focusTopics: focusTopics || null,
      researchEnabled,
      researchFrequency,
      pillarFrequency,
      autoApproveProposals,
      useVisualEngineV2,
      visualEngineV2Variants,
      visualEngineV2SimilarityThreshold,
    });
  };

  const applyPreset = (presetKey: string) => {
    const preset = PRESETS[presetKey];
    if (!preset) return;
    const v = preset.values;
    setArticlesPerWeek(v.articlesPerWeek);
    setDefaultTone(v.defaultTone);
    setDefaultLength(v.defaultLength);
    setBrandMentionLevel(v.brandMentionLevel);
    setResearchEnabled(v.researchEnabled);
    setResearchFrequency(v.researchFrequency);
    setPillarFrequency(v.pillarFrequency);
    setDaysBeforePublish(v.daysBeforePublish);
    toast({
      title: t("content.settings.toasts.presetApplied", "Preset «{{label}}» brukt", { label: preset.label }),
      description: t("content.settings.toasts.presetAppliedDesc", t("contentSettingsTab:huskAaLagreInnstillingene")),
    });
  };

  const toggleDay = (day: string) => {
    setPublishDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const categoryTotal = useMemo(
    () => Object.values(categoryDistribution).reduce((sum, v) => sum + v, 0),
    [categoryDistribution]
  );

  const updateCategoryPct = (slug: string, value: number) => {
    setCategoryDistribution((prev) => ({ ...prev, [slug]: Math.max(0, Math.min(100, value)) }));
  };

  const sections = [
    { id: "overview", label: t("content.settings.sections.overview", "Oversikt") },
    { id: "templates", label: t("content.settings.sections.templates", "Artikkelmaler") },
    { id: "schedule", label: t("content.settings.sections.schedule", "Publiseringsplan") },
    { id: "content", label: t("content.settings.sections.content", "Innholdsinnstillinger") },
    { id: "categories", label: t("content.settings.sections.categories", "Kategorifordeling") },
    { id: "review", label: t("content.settings.sections.review", "Gjennomgang") },
    { id: "styleguide", label: t("content.settings.sections.styleguide", "Stilguide") },
    { id: "focus", label: t("content.settings.sections.focus", t("contentSettingsTab:fokusomraader")) },
    { id: "research", label: t("content.settings.sections.research", "Research & Strategi") },
    { id: "autotuning", label: t("content.settings.sections.autotuning", "Auto-tuning") },
  ];

  if (isLoading) {
    return (
      <div className="bg-white border border-stone-200 p-6" data-testid="panel-content-settings-loading">
        <div className="animate-pulse space-y-4">
          <div className="h-7 w-48 bg-stone-200 rounded" />
          <div className="h-4 w-72 bg-stone-100 rounded" />
          <div className="h-64 bg-stone-50 rounded" />
        </div>
      </div>
    );
  }

  const autopilotActive = autopilotStatus?.active ?? false;
  const criticalMissing = (autopilotStatus?.missingRequirements ?? []).filter(r => !r.includes("valgfritt"));
  const isReady = autopilotActive && criticalMissing.length === 0;

  const currentPhase = intelligence?.phase || settings?.contentPhase || "mofu";

  return (
    <div data-testid="panel-content-settings">
      {!autopilotLoading && autopilotStatus && (
        <div
          className={`border p-4 mb-6 ${
            isReady
              ? "bg-stone-50 border-stone-200"
              : autopilotActive
              ? "bg-stone-50 border-stone-200"
              : "bg-stone-50 border-stone-200"
          }`}
          data-testid="panel-autopilot-status"
        >
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-3">
              <div
                className={`w-3 h-3 rounded-full ${
                  isReady ? "bg-[#D4AF37] animate-pulse" : autopilotActive ? "bg-stone-400" : "bg-stone-400"
                }`}
              />
              <div>
                <p className={`font-medium text-sm ${isReady ? "text-stone-800" : autopilotActive ? "text-stone-700" : "text-stone-700"}`}>
                  {isReady
                    ? t("content.settings.autopilot.active", "Automatisk produksjon er aktiv")
                    : autopilotActive
                    ? t("content.settings.autopilot.notReady", t("contentSettingsTab:automatikkenErPaaMenIkke"))
                    : t("content.settings.autopilot.disabled", "Automatisk produksjon er deaktivert")}
                </p>
                <p className="text-xs text-stone-500 mt-0.5" data-testid="text-autopilot-track-info">
                  {isReady && (
                    <>
                      {t("content.settings.autopilot.pillar", "Kjerneord:")} {autopilotStatus.pillarArticlesThisWeek ?? autopilotStatus.articlesThisWeek}/{autopilotStatus.pillarTargetPerWeek ?? autopilotStatus.targetPerWeek}/{t("content.settings.autopilot.perWeek", "uke")}
                      {autopilotStatus.researchEnabled
                        ? <> · {t("content.settings.autopilot.research", "Research:")} {autopilotStatus.researchArticlesThisWeek ?? 0}/{autopilotStatus.researchTargetPerWeek ?? 0}/{t("content.settings.autopilot.perWeek", "uke")}</>
                        : <> · {t("content.settings.autopilot.researchDisabled", "Research deaktivert")}</>
                      }
                      {autopilotStatus.nextPublishDate && (
                        <> · {t("content.settings.autopilot.next", "Neste:")} {new Date(autopilotStatus.nextPublishDate).toLocaleDateString("nb-NO", { weekday: "long", day: "numeric", month: "long" })}</>
                      )}
                      {autopilotStatus.hasImageKey && <> · {t("content.settings.autopilot.imagesEnabled", "Bilder aktivert")}</>}
                    </>
                  )}
                  {autopilotActive && criticalMissing.length > 0 && (
                    <>{t("content.settings.autopilot.missing", "Mangler:")} {criticalMissing.join(", ")}</>
                  )}
                  {!autopilotActive && t("content.settings.autopilot.configurePrompt", "Konfigurer innstillingene nedenfor og aktiver automatikken")}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {autopilotActive && (
                <button
                  onClick={() => runNowMutation.mutate()}
                  disabled={runNowMutation.isPending || criticalMissing.length > 0}
                  className="px-3 py-1.5 text-xs font-medium bg-white border border-stone-200 rounded-none hover:bg-stone-50 disabled:opacity-50 transition-colors"
                  data-testid="button-run-now"
                >
                  {runNowMutation.isPending ? t("content.settings.actions.running", t("contentSettingsTab:kjoerer")) : t("content.settings.actions.runNow", t("contentSettingsTab:kjoerNaa"))}
                </button>
              )}
              <button
                onClick={() => toggleAutopilotMutation.mutate()}
                disabled={toggleAutopilotMutation.isPending}
                className={`px-4 py-1.5 text-xs font-medium rounded-none transition-colors disabled:opacity-50 ${
                  autopilotActive
                    ? "bg-stone-50 text-stone-600 border border-stone-200 hover:bg-stone-100"
                    : "bg-[#C4A030] text-white hover:bg-stone-700"
                }`}
                data-testid="button-toggle-autopilot"
              >
                {toggleAutopilotMutation.isPending
                  ? "..."
                  : autopilotActive
                  ? t("content.settings.actions.stop", "Stopp automatikken")
                  : t("content.settings.actions.start", "Start automatikken")}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center gap-3 p-3 mb-6 bg-stone-50 border border-stone-200 text-sm" data-testid="panel-settings-crosslinks">
        <span className="text-stone-500">{t("content.settings.related", "Relatert:")}</span>
        <button
          onClick={() => onNavigate?.("content-plans")}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-none bg-white border border-stone-200 text-stone-700 hover:bg-stone-100 hover:border-stone-300 transition-colors"
          data-testid="link-to-content-plans"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
          {t("content.settings.links.plans", t("contentSettingsTab:planerSoekeord"))}
        </button>
        <button
          onClick={() => onNavigate?.("pipeline")}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-none bg-white border border-stone-200 text-stone-700 hover:bg-stone-100 hover:border-stone-300 transition-colors"
          data-testid="link-to-pipeline"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.287 1.288L3 12l5.8 1.9a2 2 0 0 1 1.288 1.287L12 21l1.9-5.8a2 2 0 0 1 1.287-1.288L21 12l-5.8-1.9a2 2 0 0 1-1.288-1.287Z"/></svg>
          {t("content.settings.links.production", "Innholdsproduksjon")}
        </button>
        <button
          onClick={() => onNavigate?.("content-analytics")}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-none bg-white border border-stone-200 text-stone-700 hover:bg-stone-100 hover:border-stone-300 transition-colors"
          data-testid="link-to-content-analytics"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/></svg>
          {t("content.settings.links.analytics", "Innholdsanalyse")}
        </button>
      </div>

      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-serif text-[#1C1C1C]">{t("content.settings.headerTitle", "Innholdsproduksjon – Innstillinger")}</h2>
          <p className="text-sm text-stone-500 mt-1">{t("content.settings.headerSubtitle", "Konfigurer pipeline for automatisert innholdsproduksjon")}</p>
        </div>
        <button
          onClick={handleSave}
          disabled={saveMutation.isPending}
          className="bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#c4a030] rounded-none px-4 py-2 text-sm font-medium disabled:opacity-50 transition-colors"
          data-testid="button-save-settings"
        >
          {saveMutation.isPending ? t("content.settings.actions.saving", "Lagrer...") : t("content.settings.actions.save", "Lagre innstillinger")}
        </button>
      </div>

      <div className="flex gap-2 mb-6 flex-wrap">
        {sections.map((s) => (
          <button
            key={s.id}
            onClick={() => setActiveSection(s.id)}
            className={`px-3 py-1.5 rounded-none text-sm font-medium transition-colors ${
              activeSection === s.id
                ? "bg-[#D4AF37] text-[#1C1C1C]"
                : "bg-stone-100 text-stone-600 hover:bg-stone-200"
            }`}
            data-testid={`button-section-${s.id}`}
          >
            {s.label}
          </button>
        ))}
      </div>

      <div className="bg-white border border-stone-200 p-6">
        {activeSection === "overview" && (
          <OverviewSection
            onOpenWizard={onOpenWizard}
            currentPhase={currentPhase}
            intelligence={intelligence}
            fixingType={fixingType}
            handleBatchFix={handleBatchFix}
            applyPreset={applyPreset}
          />
        )}

        {activeSection === "templates" && <TemplatesSection />}

        {activeSection === "schedule" && (
          <ScheduleSection
            articlesPerWeek={articlesPerWeek}
            setArticlesPerWeek={setArticlesPerWeek}
            daysBeforePublish={daysBeforePublish}
            setDaysBeforePublish={setDaysBeforePublish}
            generationHour={generationHour}
            setGenerationHour={setGenerationHour}
            publishDays={publishDays}
            toggleDay={toggleDay}
            autoApproveProposals={autoApproveProposals}
            setAutoApproveProposals={setAutoApproveProposals}
          />
        )}

        {activeSection === "content" && (
          <ContentSection
            defaultTone={defaultTone}
            setDefaultTone={setDefaultTone}
            defaultAudience={defaultAudience}
            setDefaultAudience={setDefaultAudience}
            defaultLength={defaultLength}
            setDefaultLength={setDefaultLength}
            brandMentionLevel={brandMentionLevel}
            setBrandMentionLevel={setBrandMentionLevel}
            imagePreference={imagePreference}
            setImagePreference={setImagePreference}
            imageStyleDirective={imageStyleDirective}
            setImageStyleDirective={setImageStyleDirective}
            useVisualEngineV2={useVisualEngineV2}
            setUseVisualEngineV2={setUseVisualEngineV2}
            visualEngineV2Variants={visualEngineV2Variants}
            setVisualEngineV2Variants={setVisualEngineV2Variants}
            visualEngineV2SimilarityThreshold={visualEngineV2SimilarityThreshold}
            setVisualEngineV2SimilarityThreshold={setVisualEngineV2SimilarityThreshold}
          />
        )}

        {activeSection === "categories" && (
          <CategoriesSection
            categories={categories}
            categoryDistribution={categoryDistribution}
            updateCategoryPct={updateCategoryPct}
            categoryTotal={categoryTotal}
          />
        )}

        {activeSection === "review" && (
          <ReviewSection
            reviewerEmail={reviewerEmail}
            setReviewerEmail={setReviewerEmail}
            reviewerName={reviewerName}
            setReviewerName={setReviewerName}
            maxRevisionRounds={maxRevisionRounds}
            setMaxRevisionRounds={setMaxRevisionRounds}
          />
        )}

        {activeSection === "styleguide" && (
          <StyleguideSection
            styleGuide={styleGuide}
            setStyleGuide={setStyleGuide}
          />
        )}

        {activeSection === "focus" && (
          <FocusSection
            focusKeywords={focusKeywords}
            setFocusKeywords={setFocusKeywords}
            focusTopics={focusTopics}
            setFocusTopics={setFocusTopics}
            onNavigate={onNavigate}
          />
        )}

        {activeSection === "research" && (
          <ResearchSection
            researchEnabled={researchEnabled}
            setResearchEnabled={setResearchEnabled}
            pillarFrequency={pillarFrequency}
            setPillarFrequency={setPillarFrequency}
            researchFrequency={researchFrequency}
            setResearchFrequency={setResearchFrequency}
            settings={settings}
            autopilotStatus={autopilotStatus}
            focusKeywords={focusKeywords}
            runResearchMutation={runResearchMutation}
            onNavigate={onNavigate}
          />
        )}

        {activeSection === "autotuning" && (
          <AutotuningSection
            currentPhase={currentPhase}
            tuningLog={tuningLog}
          />
        )}
      </div>

      <div className="mt-6 flex justify-end">
        <button
          onClick={handleSave}
          disabled={saveMutation.isPending}
          className="bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#c4a030] rounded-none px-6 py-2.5 text-sm font-medium disabled:opacity-50 transition-colors"
          data-testid="button-save-settings-bottom"
        >
          {saveMutation.isPending ? t("content.settings.actions.saving", "Lagrer...") : t("content.settings.actions.saveAll", "Lagre alle innstillinger")}
        </button>
      </div>
    </div>
  );
}
