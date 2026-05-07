import { useState, useEffect, useMemo, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import {
  Sparkles,
  Calendar,
  Layers,
  Zap,
  ChevronLeft,
  ChevronRight,
  Check,
  Rocket,
  ExternalLink,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { VisuallyHidden } from "@radix-ui/react-visually-hidden";

export type WizardMode = "weekly" | "campaign" | "single";

interface PipelineSettingsData {
  defaultTone?: string;
  defaultLength?: string;
  defaultAudience?: string;
  articlesPerWeek?: number;
  brandMentionLevel?: string;
  imagePreference?: string;
  styleGuide?: string;
  autoPublish?: boolean;
}

interface AiFeedbackRule {
  id: string;
  rule: string;
  ruleType?: string | null;
  category?: string | null;
  weight?: number | null;
  isActive: boolean;
}

interface ContentPlanItemLite {
  id: string;
  searchPhrase: string;
  categoryId?: string | null;
  status: string;
  publishDate?: string | null;
  estimatedVolume?: number | null;
}

interface TopicClusterLite {
  id: string;
  name: string;
  primaryKeyword: string;
}

interface AggregateResp {
  planItem: { id: string; searchPhrase: string };
  suggestions: { estimatedCostNok: number; estimatedTimeMinutes: number };
}

interface Suggestion {
  type: string;
  label: string;
  autoChecked: boolean;
  payload: Record<string, unknown>;
}

interface SuggestionsResp {
  scheduleRunIds: string[];
  suggestions: Suggestion[];
}

export interface AutomationWizardInitial {
  mode?: WizardMode;
  planItemId?: string;
  keyword?: string;
  clusterId?: string;
  month?: number;
  year?: number;
  step?: number;
  runDraftId?: string;
}

interface AutomationWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial?: AutomationWizardInitial;
}

const STEP_TITLES = [
  "Velg modus",
  "Brief og innstillinger",
  "Forslag fra forrige kjøring",
  "Bekreft og start",
];

function generateRunDraftId(): string {
  return `wd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function snapshotKey(runDraftId: string): string {
  return `wizardRunDraft:${runDraftId}`;
}

function blueprintKey(runDraftId: string): string {
  return `wizardRunDraft:${runDraftId}:blueprint`;
}

interface WizardSnapshot {
  mode: WizardMode;
  planItemId: string | null;
  keyword: string;
  clusterId: string | null;
  month: number;
  year: number;
  toneOverride: string;
  lengthOverride: string;
  audienceOverride: string;
  acceptedSuggestionTypes: string[];
}

export function AutomationWizard({ open, onOpenChange, initial }: AutomationWizardProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const STEP_TITLES_LOCAL = [
    t("workflow.wizard.stepTitles.mode", "Velg modus"),
    t("workflow.wizard.stepTitles.brief", "Brief og innstillinger"),
    t("workflow.wizard.stepTitles.suggestions", "Forslag fra forrige kjøring"),
    t("workflow.wizard.stepTitles.confirm", "Bekreft og start"),
  ];

  const [step, setStep] = useState<number>(initial?.step ?? 0);
  const [mode, setMode] = useState<WizardMode>(initial?.mode ?? "weekly");
  const [planItemId, setPlanItemId] = useState<string | null>(initial?.planItemId ?? null);
  const [keyword, setKeyword] = useState<string>(initial?.keyword ?? "");
  const [clusterId, setClusterId] = useState<string | null>(initial?.clusterId ?? null);
  const now = new Date();
  const [month, setMonth] = useState<number>(initial?.month ?? now.getMonth() + 1);
  const [year, setYear] = useState<number>(initial?.year ?? now.getFullYear());

  const [toneOverride, setToneOverride] = useState<string>("");
  const [lengthOverride, setLengthOverride] = useState<string>("");
  const [audienceOverride, setAudienceOverride] = useState<string>("");
  const [accepted, setAccepted] = useState<Record<number, boolean>>({});
  const [scheduledFor, setScheduledFor] = useState<string>(""); // ISO datetime-local
  const [submitting, setSubmitting] = useState<boolean>(false);

  const [runDraftId, setRunDraftId] = useState<string>(initial?.runDraftId ?? "");
  const [blueprintSnapshotApplied, setBlueprintSnapshotApplied] = useState<boolean>(false);

  // ----- Reset/rehydrate when opening -----
  useEffect(() => {
    if (!open) return;
    // Use existing runDraftId from initial (e.g. coming back from blueprint editor)
    let nextRunDraftId = initial?.runDraftId ?? "";
    if (!nextRunDraftId) nextRunDraftId = generateRunDraftId();
    setRunDraftId(nextRunDraftId);

    // If initial.runDraftId exists, try to rehydrate snapshot
    if (initial?.runDraftId) {
      try {
        const raw = sessionStorage.getItem(snapshotKey(initial.runDraftId));
        if (raw) {
          const snap = JSON.parse(raw) as WizardSnapshot;
          setMode(snap.mode);
          setPlanItemId(snap.planItemId);
          setKeyword(snap.keyword);
          setClusterId(snap.clusterId);
          setMonth(snap.month);
          setYear(snap.year);
          setToneOverride(snap.toneOverride);
          setLengthOverride(snap.lengthOverride);
          setAudienceOverride(snap.audienceOverride);
          // accepted suggestions restored once suggestions are fetched (see below)
        }
      } catch {
        // ignore malformed snapshot
      }
      setStep(initial?.step ?? 3);
      setBlueprintSnapshotApplied(true);
    } else {
      setStep(initial?.step ?? 0);
      if (initial?.mode) setMode(initial.mode);
      setPlanItemId(initial?.planItemId ?? null);
      setKeyword(initial?.keyword ?? "");
      setClusterId(initial?.clusterId ?? null);
      if (initial?.month) setMonth(initial.month);
      if (initial?.year) setYear(initial.year);
      setToneOverride("");
      setLengthOverride("");
      setAudienceOverride("");
      setAccepted({});
      setScheduledFor("");
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // ----- Persist snapshot to sessionStorage on change -----
  useEffect(() => {
    if (!runDraftId || !open) return;
    const snap: WizardSnapshot = {
      mode,
      planItemId,
      keyword,
      clusterId,
      month,
      year,
      toneOverride,
      lengthOverride,
      audienceOverride,
      acceptedSuggestionTypes: Object.keys(accepted)
        .filter(k => accepted[Number(k)])
        .map(String),
    };
    try {
      sessionStorage.setItem(snapshotKey(runDraftId), JSON.stringify(snap));
    } catch {
      // ignore storage failure
    }
  }, [runDraftId, open, mode, planItemId, keyword, clusterId, month, year, toneOverride, lengthOverride, audienceOverride, accepted]);

  // ----- Data: pipeline settings (for prefill) -----
  const { data: pipelineSettings } = useQuery<PipelineSettingsData>({
    queryKey: ["pipeline-settings"],
    queryFn: () => apiRequest<PipelineSettingsData>("/api/admin/pipeline-settings"),
    enabled: open,
  });

  // ----- Data: active ai_feedback_rules -----
  const { data: feedbackRules = [] } = useQuery<AiFeedbackRule[]>({
    queryKey: ["ai-memory-rules"],
    queryFn: () => apiRequest<AiFeedbackRule[]>("/api/admin/ai-memory/rules"),
    enabled: open,
  });
  const activeRules = useMemo(() => feedbackRules.filter(r => r.isActive), [feedbackRules]);

  // ----- Data: plan items (for single mode picker) -----
  const { data: planItems = [] } = useQuery<ContentPlanItemLite[]>({
    queryKey: ["admin-content-plan-items"],
    queryFn: () => apiRequest<ContentPlanItemLite[]>("/api/admin/content-plan-items"),
    enabled: open && (mode === "single" || mode === "campaign"),
  });

  // ----- Data: topic clusters (for campaign mode picker) -----
  const { data: clusters = [] } = useQuery<TopicClusterLite[]>({
    queryKey: ["admin-topic-clusters"],
    queryFn: () => apiRequest<TopicClusterLite[]>("/api/admin/topic-clusters"),
    enabled: open && mode === "campaign",
  });

  // ----- Data: blueprint aggregate for selected plan item (single mode) -----
  const { data: aggregateData } = useQuery<AggregateResp>({
    queryKey: ["blueprint-aggregate-wizard", planItemId],
    queryFn: () => apiRequest<AggregateResp>(`/api/admin/blueprints/aggregate/${planItemId}`),
    enabled: open && mode === "single" && !!planItemId,
  });

  // ----- Data: suggestions (step 3) -----
  const suggestionsQuery = useQuery<SuggestionsResp>({
    queryKey: ["automation-suggestions", mode, planItemId, clusterId],
    queryFn: () => {
      const params = new URLSearchParams();
      params.set("mode", mode);
      if (mode === "campaign" && clusterId) params.set("context", clusterId);
      if (mode === "single" && planItemId) params.set("context", planItemId);
      return apiRequest<SuggestionsResp>(`/api/admin/automation/suggestions?${params.toString()}`);
    },
    enabled: open && step >= 2,
    staleTime: 30_000,
  });

  // Pre-check default suggestions on first load
  useEffect(() => {
    if (!suggestionsQuery.data) return;
    setAccepted(prev => {
      // If returning from blueprint editor with snapshot, restore from snap
      if (blueprintSnapshotApplied && runDraftId) {
        try {
          const raw = sessionStorage.getItem(snapshotKey(runDraftId));
          if (raw) {
            const snap = JSON.parse(raw) as WizardSnapshot;
            const map: Record<number, boolean> = {};
            suggestionsQuery.data!.suggestions.forEach((s, idx) => {
              map[idx] = snap.acceptedSuggestionTypes.includes(String(idx)) || s.autoChecked;
            });
            return map;
          }
        } catch {
          // ignore
        }
      }
      // Default: pre-check if autoChecked
      const map: Record<number, boolean> = { ...prev };
      suggestionsQuery.data!.suggestions.forEach((s, idx) => {
        if (map[idx] === undefined) map[idx] = s.autoChecked;
      });
      return map;
    });
  }, [suggestionsQuery.data, blueprintSnapshotApplied, runDraftId]);

  // ----- Cost estimation -----
  const costEstimate = useMemo<number>(() => {
    if (mode === "single") {
      return aggregateData?.suggestions?.estimatedCostNok ?? 12;
    }
    if (mode === "weekly") {
      const perWeek = pipelineSettings?.articlesPerWeek ?? 3;
      return perWeek * 12;
    }
    // campaign: assume 5 articles per cluster as a default estimate
    return 5 * 12;
  }, [mode, aggregateData, pipelineSettings]);

  const settingsSnapshot = useMemo<Record<string, unknown>>(() => ({
    tone: toneOverride || pipelineSettings?.defaultTone || "informativ",
    length: lengthOverride || pipelineSettings?.defaultLength || "medium",
    audience: audienceOverride || pipelineSettings?.defaultAudience || "",
    articlesPerWeek: pipelineSettings?.articlesPerWeek ?? 3,
    brandMentionLevel: pipelineSettings?.brandMentionLevel ?? "subtil",
    imagePreference: pipelineSettings?.imagePreference ?? "stock",
    autoPublish: pipelineSettings?.autoPublish ?? false,
    activeRuleIds: activeRules.map(r => r.id),
    activeRuleCount: activeRules.length,
    capturedAt: new Date().toISOString(),
    // Dispatch context — needed by background scheduler when "Planlegg til" is set
    // so it can call the right generate endpoint(s) without further user input.
    dispatch: {
      mode,
      planItemId: mode === "single" ? planItemId : null,
      clusterId: mode === "campaign" ? clusterId : null,
      keyword: mode === "single" ? (keyword || null) : null,
    },
  }), [toneOverride, lengthOverride, audienceOverride, pipelineSettings, activeRules, mode, planItemId, clusterId, keyword]);

  // ----- Validation -----
  const canAdvanceStep1 = useMemo(() => {
    if (mode === "weekly") return true;
    if (mode === "single") return Boolean(planItemId) || keyword.trim().length > 0;
    if (mode === "campaign") return Boolean(clusterId);
    return false;
  }, [mode, planItemId, keyword, clusterId]);

  // ----- Submit handler -----
  const submit = useCallback(async () => {
    setSubmitting(true);
    try {
      // 1. Create schedule_runs row
      const acceptedSuggestions: Suggestion[] = suggestionsQuery.data
        ? suggestionsQuery.data.suggestions.filter((_, idx) => accepted[idx])
        : [];

      const runRes = await apiRequest<{ id: string }>("/api/admin/schedule-runs", {
        method: "POST",
        body: JSON.stringify({
          mode,
          status: scheduledFor ? "scheduled" : "queued",
          keyword: mode === "single" ? (keyword || aggregateData?.planItem?.searchPhrase || null) : null,
          costEstimatedNok: costEstimate,
          settingsSnapshot,
          // <input type="datetime-local"> returns "YYYY-MM-DDTHH:mm" in the user's
          // local time. Convert via the browser's Date to a fully-qualified UTC ISO
          // string so the server stores an unambiguous instant.
          scheduledFor: scheduledFor ? new Date(scheduledFor).toISOString() : null,
        }),
        headers: { "Content-Type": "application/json" },
      });
      const scheduleRunId = runRes.id;

      // 2. Persist accepted suggestions — Task #637: send også de
      // ANALYSERTE kjørings-id-ene som forslagene ble beregnet fra slik at
      // backend kan persistere aksept både på den nye og de tidligere
      // kjøringene (bevare semantikken kjøring-som-leverte-data → akseptert).
      if (acceptedSuggestions.length > 0) {
        await apiRequest("/api/admin/automation/suggestions/accept", {
          method: "POST",
          body: JSON.stringify({
            scheduleRunId,
            analyzedRunIds: suggestionsQuery.data?.scheduleRunIds ?? [],
            suggestions: acceptedSuggestions,
          }),
          headers: { "Content-Type": "application/json" },
        });
      }

      // 3. Dispatch to existing generate endpoint(s)
      if (!scheduledFor) {
        if (mode === "weekly") {
          await apiRequest("/api/admin/content-plan/generate-week", { method: "POST" });
        } else if (mode === "single") {
          if (planItemId) {
            await apiRequest(`/api/admin/content-plan-items/${planItemId}/generate-now`, { method: "POST" });
          }
        } else if (mode === "campaign") {
          // Loop over cluster members (plan items in same category as cluster)
          const clusterItems = clusterId
            ? planItems.filter(p => p.status === "approved" || p.status === "planned")
            : [];
          for (const item of clusterItems.slice(0, 6)) {
            try {
              await apiRequest(`/api/admin/content-plan-items/${item.id}/generate-now`, { method: "POST" });
            } catch {
              // continue on error
            }
          }
        }
      }

      // Cleanup snapshot on success
      try {
        sessionStorage.removeItem(snapshotKey(runDraftId));
        sessionStorage.removeItem(blueprintKey(runDraftId));
      } catch {
        // ignore
      }

      queryClient.invalidateQueries({ queryKey: ["unified-pipeline-status"] });
      queryClient.invalidateQueries({ queryKey: ["autopilot-stats"] });
      queryClient.invalidateQueries({ queryKey: ["admin-content-plans"] });

      const toastMsg = scheduledFor
        ? t("workflow.wizard.toasts.scheduled", "Automatisering planlagt til {{when}}", { when: new Date(scheduledFor).toLocaleString("nb-NO") })
        : t("workflow.wizard.toasts.started", "Automatisering startet — sjekk pipelinen for fremdrift");
      toast({ title: toastMsg });
      onOpenChange(false);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : t("workflow.wizard.toasts.startFailed", "Kunne ikke starte automatisering");
      toast({ title: t("workflow.wizard.toasts.startFailed", "Kunne ikke starte automatisering"), description: msg, variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  }, [mode, scheduledFor, keyword, planItemId, clusterId, planItems, accepted, suggestionsQuery.data, costEstimate, settingsSnapshot, runDraftId, aggregateData, queryClient, toast, onOpenChange]);

  const goToBlueprint = useCallback(() => {
    if (!planItemId) {
      toast({ title: t("workflow.wizard.toasts.missingPlanItem", "Velg et planpunkt først"), variant: "destructive" });
      return;
    }
    // Ensure snapshot is saved before navigating
    const snap: WizardSnapshot = {
      mode,
      planItemId,
      keyword,
      clusterId,
      month,
      year,
      toneOverride,
      lengthOverride,
      audienceOverride,
      acceptedSuggestionTypes: Object.keys(accepted).filter(k => accepted[Number(k)]),
    };
    try {
      sessionStorage.setItem(snapshotKey(runDraftId), JSON.stringify(snap));
    } catch {
      // ignore
    }
    onOpenChange(false);
    navigate(`/admin/blueprint/${planItemId}?from=wizard&runDraftId=${runDraftId}`);
  }, [mode, planItemId, keyword, clusterId, month, year, toneOverride, lengthOverride, audienceOverride, accepted, runDraftId, onOpenChange, navigate, toast]);

  // ----- Render helpers -----
  const next = () => setStep(s => Math.min(3, s + 1));
  const prev = () => setStep(s => Math.max(0, s - 1));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-3xl max-h-[92vh] p-0 border-0 rounded-none overflow-hidden bg-white flex flex-col"
        data-testid="dialog-automation-wizard"
        aria-describedby={undefined}
      >
        <VisuallyHidden><DialogTitle>{t("workflow.wizard.dialogTitle", "Automatiseringswizard")}</DialogTitle></VisuallyHidden>

        {/* Header */}
        <div className="px-6 py-4 border-b border-stone-200 bg-stone-50 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-[#D4AF37] flex items-center justify-center">
              <Sparkles size={16} className="text-white" />
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wide text-stone-500">{t("workflow.wizard.headerLabel", "Automatisering")}</div>
              <div className="text-sm font-medium text-stone-900">{STEP_TITLES_LOCAL[step]}</div>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs text-stone-500" data-testid="text-wizard-step">
            {t("workflow.wizard.stepCount", "Steg {{current}} av {{total}}", { current: step + 1, total: 4 })}
          </div>
        </div>

        {/* Progress */}
        <div className="px-6 py-2 border-b border-stone-200 bg-white">
          <div className="flex gap-1">
            {STEP_TITLES_LOCAL.map((label, idx) => (
              <div
                key={label}
                className={`flex-1 h-1 ${idx <= step ? "bg-[#D4AF37]" : "bg-stone-200"}`}
                data-testid={`progress-step-${idx}`}
              />
            ))}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto px-6 py-5">
          {step === 0 && (
            <Step1Mode
              mode={mode}
              onChange={setMode}
              planItemId={planItemId}
              setPlanItemId={setPlanItemId}
              keyword={keyword}
              setKeyword={setKeyword}
              clusterId={clusterId}
              setClusterId={setClusterId}
              month={month}
              setMonth={setMonth}
              year={year}
              setYear={setYear}
              planItems={planItems}
              clusters={clusters}
            />
          )}
          {step === 1 && (
            <Step2Brief
              mode={mode}
              pipelineSettings={pipelineSettings}
              activeRules={activeRules}
              toneOverride={toneOverride}
              setToneOverride={setToneOverride}
              lengthOverride={lengthOverride}
              setLengthOverride={setLengthOverride}
              audienceOverride={audienceOverride}
              setAudienceOverride={setAudienceOverride}
              costEstimate={costEstimate}
              planItemId={planItemId}
              keyword={keyword}
              clusterId={clusterId}
              aggregateData={aggregateData}
              onOpenBlueprint={goToBlueprint}
            />
          )}
          {step === 2 && (
            <Step3Suggestions
              data={suggestionsQuery.data}
              isLoading={suggestionsQuery.isLoading}
              accepted={accepted}
              setAccepted={setAccepted}
            />
          )}
          {step === 3 && (
            <Step4Confirm
              mode={mode}
              keyword={keyword}
              planItemId={planItemId}
              planItems={planItems}
              clusterId={clusterId}
              clusters={clusters}
              month={month}
              year={year}
              toneOverride={toneOverride}
              lengthOverride={lengthOverride}
              audienceOverride={audienceOverride}
              pipelineSettings={pipelineSettings}
              activeRules={activeRules}
              acceptedSuggestions={
                suggestionsQuery.data
                  ? suggestionsQuery.data.suggestions.filter((_, idx) => accepted[idx])
                  : []
              }
              costEstimate={costEstimate}
              scheduledFor={scheduledFor}
              setScheduledFor={setScheduledFor}
            />
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-stone-200 bg-stone-50 flex items-center justify-between">
          <button
            onClick={prev}
            disabled={step === 0 || submitting}
            className="flex items-center gap-1 px-3 py-1.5 text-xs text-stone-700 border border-stone-300 hover:bg-white disabled:opacity-40"
            data-testid="button-wizard-prev"
          >
            <ChevronLeft size={13} /> {t("workflow.wizard.footer.back", "Tilbake")}
          </button>
          <div className="flex items-center gap-2">
            <button
              onClick={() => onOpenChange(false)}
              disabled={submitting}
              className="px-3 py-1.5 text-xs text-stone-600 hover:text-stone-900 disabled:opacity-40"
              data-testid="button-wizard-cancel"
            >
              {t("workflow.wizard.footer.cancel", "Avbryt")}
            </button>
            {step < 3 ? (
              <button
                onClick={next}
                disabled={(step === 0 && !canAdvanceStep1) || submitting}
                className="flex items-center gap-1 px-4 py-1.5 text-xs font-medium text-white bg-stone-900 hover:bg-stone-800 disabled:opacity-40"
                data-testid="button-wizard-next"
              >
                {t("workflow.wizard.footer.next", "Neste")} <ChevronRight size={13} />
              </button>
            ) : (
              <button
                onClick={submit}
                disabled={submitting}
                className="flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium text-white bg-[#D4AF37] hover:bg-[#C4A030] disabled:opacity-40"
                data-testid="button-wizard-confirm"
              >
                {submitting ? <Loader2 size={13} className="animate-spin" /> : <Rocket size={13} />}
                {scheduledFor ? t("workflow.wizard.footer.schedule", "Planlegg") : t("workflow.wizard.footer.startNow", "Start nå")}
              </button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ============================================================
// Step 1: Mode picker
// ============================================================

interface Step1Props {
  mode: WizardMode;
  onChange: (m: WizardMode) => void;
  planItemId: string | null;
  setPlanItemId: (id: string | null) => void;
  keyword: string;
  setKeyword: (k: string) => void;
  clusterId: string | null;
  setClusterId: (id: string | null) => void;
  month: number;
  setMonth: (m: number) => void;
  year: number;
  setYear: (y: number) => void;
  planItems: ContentPlanItemLite[];
  clusters: TopicClusterLite[];
}

function Step1Mode({
  mode, onChange, planItemId, setPlanItemId, keyword, setKeyword,
  clusterId, setClusterId, month, setMonth, year, setYear, planItems, clusters,
}: Step1Props) {
  const { t } = useTranslation();
  const monthNames = [
    t("workflow.wizard.step1.monthNames.1", "Januar"),
    t("workflow.wizard.step1.monthNames.2", "Februar"),
    t("workflow.wizard.step1.monthNames.3", "Mars"),
    t("workflow.wizard.step1.monthNames.4", "April"),
    t("workflow.wizard.step1.monthNames.5", "Mai"),
    t("workflow.wizard.step1.monthNames.6", "Juni"),
    t("workflow.wizard.step1.monthNames.7", "Juli"),
    t("workflow.wizard.step1.monthNames.8", "August"),
    t("workflow.wizard.step1.monthNames.9", "September"),
    t("workflow.wizard.step1.monthNames.10", "Oktober"),
    t("workflow.wizard.step1.monthNames.11", "November"),
    t("workflow.wizard.step1.monthNames.12", "Desember"),
  ];
  return (
    <div className="space-y-5" data-testid="step-1-mode">
      <p className="text-sm text-stone-600">{t("workflow.wizard.step1.intro", "Velg hvor stort omfang av automatisering du vil starte.")}</p>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <ModeCard
          icon={<Calendar size={18} />}
          label={t("workflow.wizard.step1.modes.weeklyLabel", "Ukentlig batch")}
          description={t("workflow.wizard.step1.modes.weeklyDesc", "Generer alle planlagte artikler for denne uken etter pipeline-innstillinger.")}
          active={mode === "weekly"}
          onClick={() => onChange("weekly")}
          testId="card-mode-weekly"
        />
        <ModeCard
          icon={<Layers size={18} />}
          label={t("workflow.wizard.step1.modes.campaignLabel", "Kampanje-serie")}
          description={t("workflow.wizard.step1.modes.campaignDesc", "Generer en topic-cluster (pillar + spokes) i serie.")}
          active={mode === "campaign"}
          onClick={() => onChange("campaign")}
          testId="card-mode-campaign"
        />
        <ModeCard
          icon={<Zap size={18} />}
          label={t("workflow.wizard.step1.modes.singleLabel", "Én artikkel")}
          description={t("workflow.wizard.step1.modes.singleDesc", "Generer en enkelt artikkel fra et planpunkt eller fritekst-keyword.")}
          active={mode === "single"}
          onClick={() => onChange("single")}
          testId="card-mode-single"
        />
      </div>

      {mode === "weekly" && (
        <div className="border border-stone-200 p-4 bg-stone-50">
          <div className="text-xs font-medium text-stone-700 mb-2">{t("workflow.wizard.step1.weekly.monthLabel", "Måned (for plan-generering, valgfritt)")}</div>
          <div className="flex gap-2">
            <select
              value={month}
              onChange={e => setMonth(parseInt(e.target.value))}
              className="px-3 py-1.5 border border-stone-300 text-sm bg-white"
              data-testid="select-wizard-month"
            >
              {monthNames.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
            <input
              type="number"
              value={year}
              onChange={e => setYear(parseInt(e.target.value))}
              className="px-3 py-1.5 border border-stone-300 text-sm bg-white w-24"
              data-testid="input-wizard-year"
            />
          </div>
        </div>
      )}

      {mode === "single" && (
        <div className="border border-stone-200 p-4 bg-stone-50 space-y-3">
          <div>
            <label className="block text-xs font-medium text-stone-700 mb-1">{t("workflow.wizard.step1.single.planItemLabel", "Velg planpunkt")}</label>
            <select
              value={planItemId ?? ""}
              onChange={e => setPlanItemId(e.target.value || null)}
              className="w-full px-3 py-1.5 border border-stone-300 text-sm bg-white"
              data-testid="select-wizard-plan-item"
            >
              <option value="">{"{t(\"workflow.wizard.step1.single.planItemPlaceholder\", \"— Velg fra plan —\")}"}</option>
              {planItems
                .filter(p => p.status === "approved" || p.status === "planned")
                .slice(0, 50)
                .map(p => <option key={p.id} value={p.id}>{p.searchPhrase}</option>)}
            </select>
          </div>
          <div className="text-[11px] text-stone-500">{t("workflow.wizard.step1.single.or", "— eller —")}</div>
          <div>
            <label className="block text-xs font-medium text-stone-700 mb-1">{t("workflow.wizard.step1.single.keywordLabel", "Fritekst-keyword")}</label>
            <input
              type="text"
              value={keyword}
              onChange={e => setKeyword(e.target.value)}
              placeholder={t("workflow.wizard.step1.single.keywordPlaceholder", "f.eks. solbrun uten sol naturlig")}
              className="w-full px-3 py-1.5 border border-stone-300 text-sm bg-white"
              data-testid="input-wizard-keyword"
            />
          </div>
        </div>
      )}

      {mode === "campaign" && (
        <div className="border border-stone-200 p-4 bg-stone-50">
          <label className="block text-xs font-medium text-stone-700 mb-1">{t("workflow.wizard.step1.campaign.clusterLabel", "Velg topic-cluster")}</label>
          <select
            value={clusterId ?? ""}
            onChange={e => setClusterId(e.target.value || null)}
            className="w-full px-3 py-1.5 border border-stone-300 text-sm bg-white"
            data-testid="select-wizard-cluster"
          >
            <option value="">{"{t(\"workflow.wizard.step1.campaign.clusterPlaceholder\", \"— Velg cluster —\")}"}</option>
            {clusters.map(c => <option key={c.id} value={c.id}>{c.name} ({c.primaryKeyword})</option>)}
          </select>
          <div className="text-[11px] text-stone-500 mt-2">{t("workflow.wizard.step1.campaign.note", "Vi løper gjennom cluster-medlemmene og genererer hver artikkel via eksisterende generer-endepunkt.")}</div>
        </div>
      )}
    </div>
  );
}

function ModeCard({ icon, label, description, active, onClick, testId }: {
  icon: React.ReactNode;
  label: string;
  description: string;
  active: boolean;
  onClick: () => void;
  testId: string;
}) {
  return (
    <button
      onClick={onClick}
      className={`text-left p-4 border transition-all ${
        active ? "border-[#D4AF37] bg-amber-50 ring-2 ring-[#D4AF37] ring-offset-1" : "border-stone-200 bg-white hover:border-stone-300"
      }`}
      data-testid={testId}
    >
      <div className="flex items-center gap-2 mb-2">
        <div className={`w-8 h-8 flex items-center justify-center ${active ? "bg-[#D4AF37] text-white" : "bg-stone-100 text-stone-600"}`}>{icon}</div>
        <div className="text-sm font-medium text-stone-900">{label}</div>
        {active && <Check size={14} className="text-[#D4AF37] ml-auto" />}
      </div>
      <div className="text-[12px] text-stone-600 leading-snug">{description}</div>
    </button>
  );
}

// ============================================================
// Step 2: Brief
// ============================================================

interface Step2Props {
  mode: WizardMode;
  pipelineSettings: PipelineSettingsData | undefined;
  activeRules: AiFeedbackRule[];
  toneOverride: string;
  setToneOverride: (s: string) => void;
  lengthOverride: string;
  setLengthOverride: (s: string) => void;
  audienceOverride: string;
  setAudienceOverride: (s: string) => void;
  costEstimate: number;
  planItemId: string | null;
  keyword: string;
  clusterId: string | null;
  aggregateData?: AggregateResp;
  onOpenBlueprint: () => void;
}

function Step2Brief({
  mode, pipelineSettings, activeRules, toneOverride, setToneOverride,
  lengthOverride, setLengthOverride, audienceOverride, setAudienceOverride,
  costEstimate, planItemId, keyword, clusterId, aggregateData, onOpenBlueprint,
}: Step2Props) {
  const { t } = useTranslation();
  // Task #637 — hent blueprint og novelty-rapport hvis vi har planItemId
  const [showNeighbors, setShowNeighbors] = useState(false);
  const { data: blueprint } = useQuery<{ id: string }>({
    queryKey: ["bp-by-plan", planItemId],
    queryFn: () => apiRequest(`/api/admin/blueprints/by-plan-item/${planItemId}`),
    enabled: mode === "single" && !!planItemId,
    retry: false,
  });
  const { data: noveltyReport } = useQuery<{
    score: number;
    status: "green" | "yellow" | "red";
    suggestion: string | null;
    nearestNeighbors?: Array<{ id: string; title: string; similarity: number; slug?: string | null }>;
  }>({
    queryKey: ["bp-novelty", blueprint?.id],
    queryFn: () => apiRequest(`/api/admin/blueprints/${blueprint?.id}/novelty`),
    enabled: !!blueprint?.id,
  });
  // Aggregert novelty for weekly/campaign-modus
  const { data: aggregateNovelty } = useQuery<{
    total: number; green: number; yellow: number; red: number;
    items: Array<{ planItemId: string; searchPhrase: string; angleTitle: string | null; status: "green" | "yellow" | "red" | null; score: number | null }>;
  }>({
    queryKey: ["bp-novelty-aggregate", mode, clusterId, pipelineSettings?.articlesPerWeek],
    queryFn: () => {
      const params = new URLSearchParams();
      params.set("limit", String(mode === "campaign" ? 8 : (pipelineSettings?.articlesPerWeek ?? 5)));
      if (mode === "campaign" && clusterId) params.set("clusterId", clusterId);
      return apiRequest(`/api/admin/blueprints/aggregate-novelty?${params.toString()}`);
    },
    enabled: mode === "weekly" || (mode === "campaign" && !!clusterId),
  });

  return (
    <div className="space-y-5" data-testid="step-2-brief">
      <div>
        <h3 className="text-sm font-semibold text-stone-900 mb-1">{t("workflow.wizard.step2.title", "Brief auto-utfylt fra pipeline")}</h3>
        <p className="text-xs text-stone-500">{t("workflow.wizard.step2.description", "Endringer her gjelder kun denne kjøringen — globale standarder ligger i Innstillinger.")}</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label className="block text-[11px] text-stone-600 mb-1">{t("workflow.wizard.step2.tone", "Tone")}</label>
          <input
            value={toneOverride || pipelineSettings?.defaultTone || ""}
            onChange={e => setToneOverride(e.target.value)}
            className="w-full px-2 py-1.5 text-sm border border-stone-300"
            data-testid="input-wizard-tone"
          />
        </div>
        <div>
          <label className="block text-[11px] text-stone-600 mb-1">{t("workflow.wizard.step2.length", "Lengde")}</label>
          <select
            value={lengthOverride || pipelineSettings?.defaultLength || "medium"}
            onChange={e => setLengthOverride(e.target.value)}
            className="w-full px-2 py-1.5 text-sm border border-stone-300 bg-white"
            data-testid="select-wizard-length"
          >
            <option value="short">{t("workflow.wizard.step2.lengthShort", "Kort (~600 ord)")}</option>
            <option value="medium">{t("workflow.wizard.step2.lengthMedium", "Medium (~1200 ord)")}</option>
            <option value="long">{t("workflow.wizard.step2.lengthLong", "Lang (~2000 ord)")}</option>
          </select>
        </div>
        <div className="md:col-span-2">
          <label className="block text-[11px] text-stone-600 mb-1">{t("workflow.wizard.step2.audience", "Målgruppe")}</label>
          <textarea
            value={audienceOverride || pipelineSettings?.defaultAudience || ""}
            onChange={e => setAudienceOverride(e.target.value)}
            rows={2}
            className="w-full px-2 py-1.5 text-sm border border-stone-300"
            data-testid="input-wizard-audience"
          />
        </div>
      </div>

      <div className="border border-stone-200 bg-stone-50 p-3">
        <div className="text-[11px] uppercase tracking-wide text-stone-500 mb-2">{t("workflow.wizard.step2.rulesLabel", "Disse reglene følges ({{count}})", { count: activeRules.length })}</div>
        {activeRules.length === 0 ? (
          <div className="text-xs text-stone-400 italic">{t("workflow.wizard.step2.noRules", "Ingen aktive AI-regler.")}</div>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {activeRules.slice(0, 12).map(r => (
              <span
                key={r.id}
                className="px-2 py-0.5 text-[11px] border border-stone-300 bg-white text-stone-700"
                title={r.rule}
                data-testid={`badge-rule-${r.id}`}
              >
                {r.rule.length > 60 ? r.rule.slice(0, 57) + "…" : r.rule}
              </span>
            ))}
            {activeRules.length > 12 && (
              <span className="px-2 py-0.5 text-[11px] text-stone-500">{t("workflow.wizard.step2.moreRules", "+{{count}} flere", { count: activeRules.length - 12 })}</span>
            )}
          </div>
        )}
      </div>

      {noveltyReport && (
        <div
          className={`border ${
            noveltyReport.status === "green"
              ? "border-emerald-200 bg-emerald-50"
              : noveltyReport.status === "yellow"
              ? "border-amber-200 bg-amber-50"
              : "border-rose-200 bg-rose-50"
          }`}
          data-testid={`badge-novelty-${noveltyReport.status}`}
        >
          <button
            type="button"
            className="w-full text-left p-3 flex items-center justify-between hover:bg-black/5"
            onClick={() => setShowNeighbors(v => !v)}
            data-testid="button-toggle-novelty-neighbors"
            aria-expanded={showNeighbors}
          >
            <div className="text-xs font-medium text-stone-900">
              {t("workflow.wizard.step2.novelty.label", "Tekstnovelty:")}{" "}
              {noveltyReport.status === "green"
                ? t("workflow.wizard.step2.novelty.green", "Unik vinkel")
                : noveltyReport.status === "yellow"
                ? t("workflow.wizard.step2.novelty.yellow", "Noe overlapp med tidligere artikler")
                : t("workflow.wizard.step2.novelty.red", "Høy likhet — vurder ny vinkel")}
              <span className="ml-2 text-[11px] text-stone-500 font-normal">
                {showNeighbors ? t("workflow.wizard.step2.novelty.hide", "(skjul detaljer)") : t("workflow.wizard.step2.novelty.show", "(vis lignende artikler)")}
              </span>
            </div>
            <div className="text-xs tabular-nums text-stone-600">
              {t("workflow.wizard.step2.novelty.similarity", "{{pct}}% likhet", { pct: (noveltyReport.score * 100).toFixed(0) })}
            </div>
          </button>
          {showNeighbors && (
            <div className="px-3 pb-3 space-y-2 border-t border-black/5" data-testid="novelty-neighbors-detail">
              {noveltyReport.suggestion && (
                <div className="text-[11px] text-stone-700 italic">{noveltyReport.suggestion}</div>
              )}
              {noveltyReport.nearestNeighbors && noveltyReport.nearestNeighbors.length > 0 ? (
                <ul className="space-y-1.5">
                  {noveltyReport.nearestNeighbors.slice(0, 3).map((n) => (
                    <li
                      key={n.id}
                      className="flex items-start justify-between gap-3 text-[11px]"
                      data-testid={`novelty-neighbor-${n.id}`}
                    >
                      <span className="text-stone-800 flex-1 min-w-0 truncate">
                        {n.slug ? (
                          <a href={`/${n.slug}`} target="_blank" rel="noopener noreferrer" className="underline hover:text-stone-900">
                            {n.title}
                          </a>
                        ) : (
                          n.title
                        )}
                      </span>
                      <span className="tabular-nums text-stone-500 shrink-0">
                        {(n.similarity * 100).toFixed(0)}%
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="text-[11px] text-stone-500">{t("workflow.wizard.step2.novelty.noNeighbors", "Ingen nære naboer funnet.")}</div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Task #637 — aggregert novelty for weekly/campaign-modus */}
      {(mode === "weekly" || mode === "campaign") && aggregateNovelty && aggregateNovelty.total > 0 && (
        <div
          className="border border-stone-200 bg-white p-3"
          data-testid="badge-novelty-aggregate"
        >
          <div className="flex items-center justify-between">
            <div className="text-xs font-medium text-stone-900">
              {t("workflow.wizard.step2.aggregate.title", "Novelty for serien")}
            </div>
            <div className="text-xs tabular-nums text-stone-700">
              {t("workflow.wizard.step2.aggregate.unique", "{{green}} av {{total}} unike vinkler", { green: aggregateNovelty.green, total: aggregateNovelty.total })}
            </div>
          </div>
          <div className="flex h-1.5 mt-2 overflow-hidden bg-stone-100">
            {aggregateNovelty.green > 0 && (
              <div className="bg-emerald-400" style={{ width: `${(aggregateNovelty.green / aggregateNovelty.total) * 100}%` }} />
            )}
            {aggregateNovelty.yellow > 0 && (
              <div className="bg-amber-400" style={{ width: `${(aggregateNovelty.yellow / aggregateNovelty.total) * 100}%` }} />
            )}
            {aggregateNovelty.red > 0 && (
              <div className="bg-rose-400" style={{ width: `${(aggregateNovelty.red / aggregateNovelty.total) * 100}%` }} />
            )}
          </div>
          <div className="text-[11px] text-stone-500 mt-1.5">
            {t("workflow.wizard.step2.aggregate.breakdown", "{{green}} grønn · {{yellow}} gul · {{red}} rød", { green: aggregateNovelty.green, yellow: aggregateNovelty.yellow, red: aggregateNovelty.red })}
            {aggregateNovelty.total > aggregateNovelty.green + aggregateNovelty.yellow + aggregateNovelty.red && (
              <> · {t("workflow.wizard.step2.aggregate.missing", "{{count}} mangler rapport", { count: aggregateNovelty.total - aggregateNovelty.green - aggregateNovelty.yellow - aggregateNovelty.red })}</>
            )}
          </div>
        </div>
      )}

      <div className="flex items-center justify-between border border-stone-200 p-3 bg-white">
        <div>
          <div className="text-xs font-medium text-stone-700">{t("workflow.wizard.step2.cost.label", "Estimert kostnad")}</div>
          <div className="text-lg font-semibold text-stone-900" data-testid="text-wizard-cost">{t("workflow.wizard.step2.cost.value", "~{{amount}} kr", { amount: costEstimate })}</div>
          <div className="text-[11px] text-stone-500">
            {mode === "weekly" && t("workflow.wizard.step2.cost.weekly", "{{count}} artikler × ~12 kr", { count: pipelineSettings?.articlesPerWeek ?? 3 })}
            {mode === "single" && (planItemId || keyword ? t("workflow.wizard.step2.cost.singleArticle", "Én artikkel") : t("workflow.wizard.step2.cost.singleNeed", "Velg planpunkt eller keyword"))}
            {mode === "campaign" && t("workflow.wizard.step2.cost.campaign", "Ca. 5 artikler i serie")}
          </div>
        </div>
        {mode === "single" && planItemId && (
          <button
            onClick={onOpenBlueprint}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-stone-700 border border-stone-300 hover:bg-stone-50"
            data-testid="button-open-blueprint"
          >
            {t("workflow.wizard.step2.openBlueprint", "Tilpass detaljert")} <ExternalLink size={12} />
          </button>
        )}
      </div>
    </div>
  );
}

// ============================================================
// Step 3: Suggestions
// ============================================================

function Step3Suggestions({ data, isLoading, accepted, setAccepted }: {
  data: SuggestionsResp | undefined;
  isLoading: boolean;
  accepted: Record<number, boolean>;
  setAccepted: React.Dispatch<React.SetStateAction<Record<number, boolean>>>;
}) {
  const { t } = useTranslation();
  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-sm text-stone-500" data-testid="step-3-loading">
        <RefreshCw size={14} className="animate-spin" /> {t("workflow.wizard.step3.loading", "Henter forslag fra forrige kjøring...")}
      </div>
    );
  }
  const list = data?.suggestions ?? [];
  return (
    <div className="space-y-4" data-testid="step-3-suggestions">
      <div>
        <h3 className="text-sm font-semibold text-stone-900 mb-1">{t("workflow.wizard.step3.title", "Forslag fra forrige kjøring")}</h3>
        <p className="text-xs text-stone-500">{t("workflow.wizard.step3.description", "Forslag merket på forhånd er det vi anbefaler basert på siste kjøringer. Du kan velge bort.")}</p>
      </div>
      {list.length === 0 ? (
        <div className="border border-stone-200 bg-stone-50 p-4 text-center text-sm text-stone-500" data-testid="text-no-suggestions">
          {t("workflow.wizard.step3.empty", "Ingen forslag denne gangen — pipelinen ser bra ut.")}
        </div>
      ) : (
        <div className="space-y-2">
          {list.map((s, idx) => (
            <label
              key={idx}
              className={`flex items-start gap-3 p-3 border cursor-pointer transition-colors ${
                accepted[idx] ? "border-[#D4AF37] bg-amber-50" : "border-stone-200 hover:bg-stone-50"
              }`}
              data-testid={`row-suggestion-${idx}`}
            >
              <input
                type="checkbox"
                checked={Boolean(accepted[idx])}
                onChange={e => setAccepted(prev => ({ ...prev, [idx]: e.target.checked }))}
                className="mt-0.5"
                data-testid={`checkbox-suggestion-${idx}`}
              />
              <div className="flex-1">
                <div className="text-sm text-stone-800">{s.label}</div>
                <div className="text-[11px] text-stone-500 mt-0.5 uppercase tracking-wide">{s.type}</div>
              </div>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

// ============================================================
// Step 4: Confirm
// ============================================================

interface Step4Props {
  mode: WizardMode;
  keyword: string;
  planItemId: string | null;
  planItems: ContentPlanItemLite[];
  clusterId: string | null;
  clusters: TopicClusterLite[];
  month: number;
  year: number;
  toneOverride: string;
  lengthOverride: string;
  audienceOverride: string;
  pipelineSettings: PipelineSettingsData | undefined;
  activeRules: AiFeedbackRule[];
  acceptedSuggestions: Suggestion[];
  costEstimate: number;
  scheduledFor: string;
  setScheduledFor: (s: string) => void;
}

function Step4Confirm({
  mode, keyword, planItemId, planItems, clusterId, clusters, month, year,
  toneOverride, lengthOverride, audienceOverride, pipelineSettings,
  activeRules, acceptedSuggestions, costEstimate, scheduledFor, setScheduledFor,
}: Step4Props) {
  const { t } = useTranslation();
  const monthNames = [
    t("workflow.wizard.step1.monthNames.1", "Januar"),
    t("workflow.wizard.step1.monthNames.2", "Februar"),
    t("workflow.wizard.step1.monthNames.3", "Mars"),
    t("workflow.wizard.step1.monthNames.4", "April"),
    t("workflow.wizard.step1.monthNames.5", "Mai"),
    t("workflow.wizard.step1.monthNames.6", "Juni"),
    t("workflow.wizard.step1.monthNames.7", "Juli"),
    t("workflow.wizard.step1.monthNames.8", "August"),
    t("workflow.wizard.step1.monthNames.9", "September"),
    t("workflow.wizard.step1.monthNames.10", "Oktober"),
    t("workflow.wizard.step1.monthNames.11", "November"),
    t("workflow.wizard.step1.monthNames.12", "Desember"),
  ];
  const planItem = planItems.find(p => p.id === planItemId);
  const cluster = clusters.find(c => c.id === clusterId);
  return (
    <div className="space-y-4" data-testid="step-4-confirm">
      <div>
        <h3 className="text-sm font-semibold text-stone-900 mb-1">{t("workflow.wizard.step4.title", "Sammendrag")}</h3>
        <p className="text-xs text-stone-500">{t("workflow.wizard.step4.description", "Sjekk at alt stemmer før du starter.")}</p>
      </div>

      <div className="border border-stone-200 divide-y divide-stone-200">
        <SummaryRow label={t("workflow.wizard.step4.fields.mode", "Modus")} value={
          mode === "weekly" ? t("workflow.wizard.step4.modeWeekly", "Ukentlig batch") :
          mode === "campaign" ? t("workflow.wizard.step4.modeCampaign", "Kampanje-serie") : t("workflow.wizard.step4.modeSingle", "Én artikkel")
        } />
        {mode === "weekly" && (
          <SummaryRow label={t("workflow.wizard.step4.fields.period", "Periode")} value={`${monthNames[month - 1]} ${year}`} />
        )}
        {mode === "single" && (
          <SummaryRow label={t("workflow.wizard.step4.fields.keyword", "Keyword")} value={planItem?.searchPhrase || keyword || "—"} />
        )}
        {mode === "campaign" && (
          <SummaryRow label={t("workflow.wizard.step4.fields.cluster", "Cluster")} value={cluster ? `${cluster.name} (${cluster.primaryKeyword})` : "—"} />
        )}
        <SummaryRow label={t("workflow.wizard.step4.fields.tone", "Tone")} value={toneOverride || pipelineSettings?.defaultTone || "—"} />
        <SummaryRow label={t("workflow.wizard.step4.fields.length", "Lengde")} value={lengthOverride || pipelineSettings?.defaultLength || "—"} />
        <SummaryRow label={t("workflow.wizard.step4.fields.activeRules", "Aktive regler")} value={`${activeRules.length}`} />
        <SummaryRow label={t("workflow.wizard.step4.fields.acceptedSuggestions", "Aksepterte forslag")} value={`${acceptedSuggestions.length}`} />
        <SummaryRow label={t("workflow.wizard.step4.fields.cost", "Estimert kostnad")} value={t("workflow.wizard.step2.cost.value", "~{{amount}} kr", { amount: costEstimate })} highlight />
      </div>

      {acceptedSuggestions.length > 0 && (
        <div className="border border-stone-200 p-3 bg-stone-50">
          <div className="text-[11px] uppercase tracking-wide text-stone-500 mb-2">{t("workflow.wizard.step4.acceptedTitle", "Aksepterte forslag")}</div>
          <ul className="space-y-1">
            {acceptedSuggestions.map((s, i) => (
              <li key={i} className="text-xs text-stone-700 flex items-start gap-1.5">
                <Check size={12} className="text-[#D4AF37] mt-0.5 flex-shrink-0" />
                <span>{s.label}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="border border-stone-200 p-3 bg-white">
        <div className="text-[11px] text-stone-500 mb-1">{t("workflow.wizard.step4.scheduleLabel", "Planlegg til (valgfritt)")}</div>
        <input
          type="datetime-local"
          value={scheduledFor}
          onChange={e => setScheduledFor(e.target.value)}
          className="px-2 py-1.5 text-sm border border-stone-300"
          data-testid="input-wizard-scheduled-for"
        />
        <div className="text-[11px] text-stone-500 mt-1">{t("workflow.wizard.step4.scheduleHint", "La feltet stå tomt for å starte umiddelbart.")}</div>
      </div>
    </div>
  );
}

function SummaryRow({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className="px-3 py-2 flex items-center justify-between text-sm">
      <span className="text-stone-500">{label}</span>
      <span className={`text-right ${highlight ? "font-semibold text-stone-900" : "text-stone-800"}`}>{value}</span>
    </div>
  );
}
