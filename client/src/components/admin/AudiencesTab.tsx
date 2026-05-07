import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import { UsersRound, Plus, Trash2, Play, RefreshCw, Brain, Target, Zap, MessageSquare, Layers } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Checkbox } from "@/components/ui/checkbox";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { FullScreenHeader } from "@/components/admin/shared/FullScreenHeader";
import { DashboardSection } from "@/components/admin/shared/DashboardSection";
import type { Rule, Segment, SyncRun, AudiencesTabProps, PreviewData, PreviewItem, ModelStatus, FeatureImportanceData, ClusterData, HypothesisPerformance, HypothesisMatrix, TriggerData, TimelineEntry, ChatStats, ClusterDetail } from "./AudiencesTab-types";
import { fieldGroups, operatorOptions, platformOptions } from "./AudiencesTab-types";
import { ModelStatusSection, ClusterSection, HypothesisSection } from "./AudiencesTab-sections";
import { TriggerSection, AudienceSegmentsSection, ExitChatSection } from "./AudiencesTab-audiences";

export function AudiencesTab({ prefillSegment, onBack }: AudiencesTabProps = {}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [createOpen, setCreateOpen] = useState(false);
  const [previewSegmentId, setPreviewSegmentId] = useState<string | null>(null);
  const [syncSegmentId, setSyncSegmentId] = useState<string | null>(null);
  const [syncPlatform, setSyncPlatform] = useState("meta");
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [selectedClusterId, setSelectedClusterId] = useState<number | null>(null);

  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newMatch, setNewMatch] = useState<"all" | "any">("all");
  const [newConditions, setNewConditions] = useState<Rule[]>([
    { field: "city", operator: "equals", value: "" },
  ]);
  const [newPlatforms, setNewPlatforms] = useState<string[]>(["meta"]);
  const [newFrequency, setNewFrequency] = useState("daily");
  const [newSegmentType, setNewSegmentType] = useState<"custom_audience" | "lookalike_seed">("custom_audience");
  const [newLookalikePercentage, setNewLookalikePercentage] = useState(1);
  const [newIncludeCustomerValue, setNewIncludeCustomerValue] = useState(false);
  const [segmentFilter, setSegmentFilter] = useState<"all" | "direct" | "lookalike" | "smart">("all");
  const [prefillApplied, setPrefillApplied] = useState(false);
  React.useEffect(() => {
    if (prefillSegment && !prefillApplied) {
      setPrefillApplied(true);
      if (prefillSegment.name) setNewName(prefillSegment.name);
      if (prefillSegment.description) setNewDescription(prefillSegment.description);
      if (prefillSegment.conditions) setNewConditions(prefillSegment.conditions);
      if (prefillSegment.segmentType) setNewSegmentType(prefillSegment.segmentType);
      if (prefillSegment.includeCustomerValue !== undefined) setNewIncludeCustomerValue(prefillSegment.includeCustomerValue);
      setCreateOpen(true);
    }
  }, [prefillSegment, prefillApplied]);
  const { data: segments, isLoading, isError: segmentsError } = useQuery<Segment[]>({
    queryKey: ["segments"],
    queryFn: () => apiRequest<Segment[]>("/api/admin/segments"),
    retry: 1,
  });

  const { data: syncRuns, isError: syncRunsError } = useQuery<SyncRun[]>({
    queryKey: ["sync-runs"],
    queryFn: () => apiRequest<SyncRun[]>("/api/admin/sync-runs"),
    retry: 1,
  });

  const { data: preview, isLoading: previewLoading, isError: previewError } = useQuery<PreviewData>({
    queryKey: ["segment-preview", previewSegmentId],
    queryFn: () => apiRequest<PreviewData>(`/api/admin/segments/${previewSegmentId}/preview`),
    enabled: !!previewSegmentId,
    retry: 1,
  });

  const { data: modelStatus } = useQuery<{ status: ModelStatus }>({
    queryKey: ["prediction-model-status"],
    queryFn: () => apiRequest<{ status: ModelStatus }>("/api/admin/prediction/model-status"),
    retry: 1,
  });

  const { data: featureData } = useQuery<FeatureImportanceData>({
    queryKey: ["prediction-feature-importance"],
    queryFn: () => apiRequest<FeatureImportanceData>("/api/admin/prediction/feature-importance"),
    retry: 1,
  });

  const { data: clustersData } = useQuery<{ clusters: ClusterData[] }>({
    queryKey: ["prediction-clusters"],
    queryFn: () => apiRequest<{ clusters: ClusterData[] }>("/api/admin/prediction/clusters"),
    retry: 1,
  });

  const { data: hypothesisPerf } = useQuery<HypothesisPerformance[]>({
    queryKey: ["hypothesis-performance"],
    queryFn: () => apiRequest<HypothesisPerformance[]>("/api/admin/hypothesis/performance"),
    retry: 1,
  });

  const { data: hypothesisMatrix } = useQuery<HypothesisMatrix>({
    queryKey: ["hypothesis-matrix"],
    queryFn: () => apiRequest<HypothesisMatrix>("/api/admin/hypothesis/matrix"),
    retry: 1,
  });

  const { data: triggersData } = useQuery<TriggerData[]>({
    queryKey: ["hypothesis-triggers"],
    queryFn: () => apiRequest<TriggerData[]>("/api/admin/hypothesis/triggers"),
    retry: 1,
  });

  const { data: timelineData } = useQuery<TimelineEntry[]>({
    queryKey: ["hypothesis-timeline"],
    queryFn: () => apiRequest<TimelineEntry[]>("/api/admin/hypothesis/timeline?days=30"),
    retry: 1,
  });

  const { data: chatStats } = useQuery<{ stats: ChatStats }>({
    queryKey: ["chat-stats"],
    queryFn: () => apiRequest<{ stats: ChatStats }>("/api/admin/chat/stats"),
    retry: 1,
  });

  const { data: clusterDetail } = useQuery<ClusterDetail>({
    queryKey: ["hypothesis-cluster", selectedClusterId],
    queryFn: () => apiRequest<ClusterDetail>(`/api/admin/hypothesis/by-cluster/${selectedClusterId}`),
    enabled: selectedClusterId !== null,
    retry: 1,
  });

  const retrainMutation = useMutation({
    mutationFn: () => apiRequest<Record<string, string>>("/api/admin/prediction/retrain", { method: "POST" }),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["prediction-model-status"] });
      queryClient.invalidateQueries({ queryKey: ["prediction-clusters"] });
      queryClient.invalidateQueries({ queryKey: ["prediction-feature-importance"] });
      toast({ title: data.message || t("audiences.model.retrained", "Modell re-trent") });
    },
    onError: () => {
      toast({ title: t("audiences.model.retrainFailed", "Kunne ikke re-trene modell"), variant: "destructive" });
    },
  });

  const createMutation = useMutation({
    mutationFn: (data: Record<string, unknown>) => apiRequest("/api/admin/segments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["segments"] });
      setCreateOpen(false);
      resetForm();
      toast({ title: t("audiences.create.toasts.created", "Segment opprettet") });
    },
    onError: () => {
      toast({ title: t("audiences.create.toasts.createFailed", "Kunne ikke opprette segment"), variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/admin/segments/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["segments"] });
      setDeleteConfirmId(null);
      toast({ title: t("audiences.create.toasts.deleted", "Segment slettet") });
    },
    onError: () => {
      toast({ title: t("audiences.create.toasts.deleteFailed", "Kunne ikke slette segment"), variant: "destructive" });
    },
  });

  const syncMutation = useMutation({
    mutationFn: ({ id, platform }: { id: string; platform: string }) =>
      apiRequest(`/api/admin/segments/${id}/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["segments"] });
      queryClient.invalidateQueries({ queryKey: ["sync-runs"] });
      setSyncSegmentId(null);
      toast({ title: t("audiences.create.toasts.syncStarted", "Eksport startet") });
    },
    onError: () => {
      toast({ title: t("audiences.create.toasts.syncFailed", "Eksport feilet"), variant: "destructive" });
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiRequest(`/api/admin/segments/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive }),
      }),
    onSuccess: (_data: unknown, vars: { id: string; isActive: boolean }) => {
      queryClient.invalidateQueries({ queryKey: ["segments"] });
      toast({ title: vars.isActive ? t("audiences.create.toasts.activated", "Segment aktivert") : t("audiences.create.toasts.deactivated", "Segment deaktivert") });
    },
    onError: () => {
      toast({ title: t("audiences.create.toasts.updateFailed", "Kunne ikke oppdatere segment"), variant: "destructive" });
    },
  });

  const seedMutation = useMutation({
    mutationFn: () => apiRequest("/api/admin/segments/seed-defaults", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["segments"] });
      toast({ title: t("audiences.create.toasts.defaultsCreated", "Standard-segmenter opprettet") });
    },
    onError: () => {
      toast({ title: t("audiences.create.toasts.defaultsFailed", "Kunne ikke opprette standard-segmenter"), variant: "destructive" });
    },
  });

  const resetForm = () => {
    setNewName("");
    setNewDescription("");
    setNewMatch("all");
    setNewConditions([{ field: "city", operator: "equals", value: "" }]);
    setNewPlatforms(["meta"]);
    setNewFrequency("daily");
    setNewSegmentType("custom_audience");
    setNewLookalikePercentage(1);
    setNewIncludeCustomerValue(false);
  };

  const addCondition = () => {
    setNewConditions([...newConditions, { field: "city", operator: "equals", value: "" }]);
  };

  const removeCondition = (idx: number) => {
    setNewConditions(newConditions.filter((_, i) => i !== idx));
  };

  const updateCondition = (idx: number, key: keyof Rule, value: string) => {
    const updated = [...newConditions];
    updated[idx] = { ...updated[idx], [key]: value };
    setNewConditions(updated);
  };

  const handleCreate = () => {
    createMutation.mutate({
      name: newName,
      description: newDescription || null,
      rules: { match: newMatch, conditions: newConditions },
      platforms: newPlatforms,
      syncFrequency: newFrequency,
      segmentType: newSegmentType,
      lookalikePercentage: newSegmentType === "lookalike_seed" ? newLookalikePercentage : 1,
      includeCustomerValue: newIncludeCustomerValue,
    });
  };

  const model = modelStatus?.status;
  const features = featureData?.featureImportance;
  const clusters = clustersData?.clusters || [];
  const stats = chatStats?.stats;
  return (
    <div className="space-y-0" data-testid="audiences-tab">
      {onBack && (
        <FullScreenHeader
          title={t("audiences.title", "Prediksjoner, Hypoteser & Audiences")}
          icon={<UsersRound size={16} />}
          onBack={onBack}
        />
      )}
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-lg font-semibold text-stone-900" data-testid="text-audiences-title">{t("audiences.title", "Prediksjoner, Hypoteser & Audiences")}</h2>
          <p className="text-sm text-stone-500">{t("audiences.subtitle", "Komplett oversikt over prediktiv segmentering, hypoteser og retargeting")}</p>
        </div>
      </div>

      <DashboardSection title={t("audiences.sections.model", "Prediktiv modell")} icon={<Brain size={16} />} delay={0} testId="section-model">
        <ModelStatusSection
          model={model}
          features={features}
          retrainMutation={retrainMutation}
        />
      </DashboardSection>

      <DashboardSection title={t("audiences.sections.clusters", "Klustere")} icon={<Layers size={16} />} delay={0.05} testId="section-clusters">
        <ClusterSection
          clusters={clusters}
          selectedClusterId={selectedClusterId}
          setSelectedClusterId={setSelectedClusterId}
          clusterDetail={clusterDetail}
        />
      </DashboardSection>

      <DashboardSection title={t("audiences.sections.hypotheses", "Hypoteser")} icon={<Target size={16} />} delay={0.1} testId="section-hypotheses">
        <HypothesisSection
          performance={hypothesisPerf}
          matrix={hypothesisMatrix}
          timeline={timelineData}
        />
      </DashboardSection>

      <DashboardSection title={t("audiences.sections.triggers", "Triggere")} icon={<Zap size={16} />} delay={0.15} testId="section-triggers">
        <TriggerSection triggers={triggersData} />
      </DashboardSection>

      <DashboardSection title={t("audiences.sections.audiences", "Audiences")} icon={<UsersRound size={16} />} delay={0.2} testId="section-audiences">
        <AudienceSegmentsSection
          segments={segments}
          isLoading={isLoading}
          segmentsError={segmentsError}
          syncRuns={syncRuns}
          syncRunsError={syncRunsError}
          setCreateOpen={setCreateOpen}
          setPreviewSegmentId={setPreviewSegmentId}
          setSyncSegmentId={setSyncSegmentId}
          setDeleteConfirmId={setDeleteConfirmId}
          toggleMutation={toggleMutation}
          seedMutation={seedMutation}
          segmentFilter={segmentFilter}
          setSegmentFilter={setSegmentFilter}
        />
      </DashboardSection>

      <DashboardSection title="Exit-chat & Landingssider" icon={<MessageSquare size={16} />} delay={0.25} testId="section-exitchat">
        <ExitChatSection stats={stats} />
      </DashboardSection>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">{t("audiences.create.title", "Nytt segment")}</DialogTitle>
            <DialogDescription className="text-[11px] text-stone-500">{t("audiences.create.description", t("audiencesTab:definerReglerForAaBygge"))}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-3">
            <div>
              <label className="text-[11px] font-medium text-stone-600 block mb-1">{t("audiences.create.name", "Navn")}</label>
              <Input value={newName} onChange={e => setNewName(e.target.value)} placeholder={t("audiences.create.namePlaceholder", "F.eks. Oslo-kunder siste 30 dager")} className="text-sm h-8" data-testid="input-segment-name" />
            </div>
            <div>
              <label className="text-[11px] font-medium text-stone-600 block mb-1">{t("audiences.create.desc", "Beskrivelse")}</label>
              <Input value={newDescription} onChange={e => setNewDescription(e.target.value)} placeholder={t("audiences.create.descPlaceholder", "Valgfri beskrivelse")} className="text-sm h-8" data-testid="input-segment-desc" />
            </div>
            <div>
              <label className="text-[11px] font-medium text-stone-600 block mb-1">{t("audiences.create.matching", "Matching")}</label>
              <Select value={newMatch} onValueChange={(v: "all" | "any") => setNewMatch(v)}>
                <SelectTrigger className="h-8 text-xs" data-testid="select-match-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("audiences.create.matchAll", "Alle regler (OG)")}</SelectItem>
                  <SelectItem value="any">{t("audiences.create.matchAny", "Minst én regel (ELLER)")}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <label className="text-[11px] font-medium text-stone-600 block mb-2">{t("audiences.create.rules", "Regler")}</label>
              <div className="space-y-2">
                {newConditions.map((cond, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <Select value={cond.field} onValueChange={v => updateCondition(idx, "field", v)}>
                      <SelectTrigger className="h-8 text-xs w-40" data-testid={`select-field-${idx}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {fieldGroups.map(group => (
                          <SelectGroup key={group.label}>
                            <SelectLabel className="text-[10px] font-bold text-stone-900 uppercase tracking-wider">{group.label}</SelectLabel>
                            {group.fields.map(f => <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>)}
                          </SelectGroup>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select value={cond.operator} onValueChange={v => updateCondition(idx, "operator", v)}>
                      <SelectTrigger className="h-8 text-xs w-28" data-testid={`select-operator-${idx}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {operatorOptions.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    {cond.operator !== "is_not_null" && (
                      <Input
                        value={cond.value}
                        onChange={e => updateCondition(idx, "value", e.target.value)}
                        placeholder={cond.operator === "in_list" ? t("audiences.create.valueListPlaceholder", "verdi1, verdi2, ...") : t("audiences.create.value", "Verdi")}
                        className="h-8 text-xs flex-1"
                        data-testid={`input-value-${idx}`}
                      />
                    )}
                    {newConditions.length > 1 && (
                      <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => removeCondition(idx)} data-testid={`button-remove-rule-${idx}`}>
                        <Trash2 size={12} className="text-stone-500" />
                      </Button>
                    )}
                  </div>
                ))}
                <Button variant="outline" size="sm" onClick={addCondition} className="text-xs h-7" data-testid="button-add-rule">
                  <Plus size={12} className="mr-1" /> {t("audiences.create.addRule", "Legg til regel")}
                </Button>
              </div>
            </div>

            <div>
              <label className="text-[11px] font-medium text-stone-600 block mb-2">{t("audiences.create.platforms", "Plattformer")}</label>
              <div className="flex flex-wrap gap-2">
                {platformOptions.map(p => (
                  <button
                    key={p.value}
                    onClick={() => {
                      setNewPlatforms(prev =>
                        prev.includes(p.value) ? prev.filter(x => x !== p.value) : [...prev, p.value]
                      );
                    }}
                    className={`px-3 py-1.5 text-[11px] rounded border transition-colors ${
                      newPlatforms.includes(p.value) ? "bg-stone-900 text-white border-stone-900" : "bg-white text-stone-600 border-stone-200 hover:bg-stone-50"
                    }`}
                    data-testid={`button-platform-${p.value}`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-[11px] font-medium text-stone-600 block mb-1">{t("audiences.create.segmentType", "Segmenttype")}</label>
              <Select value={newSegmentType} onValueChange={(v: "custom_audience" | "lookalike_seed") => setNewSegmentType(v)}>
                <SelectTrigger className="h-8 text-xs" data-testid="select-segment-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="custom_audience">{t("audiences.create.typeCustom", t("audiencesTab:direkteMaalgruppe"))}</SelectItem>
                  <SelectItem value="lookalike_seed">{t("audiences.create.typeLookalike", "Lookalike-seed")}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {newSegmentType === "lookalike_seed" && (
              <div>
                <label className="text-[11px] font-medium text-stone-600 block mb-2">{t("audiences.create.lookalikePct", "Lookalike-prosent: {{pct}}%", { pct: newLookalikePercentage })}</label>
                <Slider
                  value={[newLookalikePercentage]}
                  onValueChange={([v]) => setNewLookalikePercentage(v)}
                  min={1}
                  max={10}
                  step={1}
                  className="w-full"
                  data-testid="slider-lookalike-pct"
                />
                <p className="text-[10px] text-stone-400 mt-1">{t("audiences.create.lookalikeHint", t("audiencesTab:lavereMerLikKildepublikummet1"))}</p>
              </div>
            )}

            <div className="flex items-center gap-2">
              <Checkbox
                id="include-clv"
                checked={newIncludeCustomerValue}
                onCheckedChange={(checked) => setNewIncludeCustomerValue(checked === true)}
                data-testid="checkbox-include-clv"
              />
              <label htmlFor="include-clv" className="text-[11px] font-medium text-stone-600 cursor-pointer">{t("audiences.create.includeLtv", "Inkluder kundeverdi (LTV)")}</label>
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-stone-200 text-stone-500 text-[9px] font-bold cursor-help">?</span>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="max-w-[200px] text-xs">
                    {t("audiences.create.ltvTooltip", "Sender kundenes LTV-verdi til annonseplattformen for verdibasert optimalisering og smartere budgivning.")}
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </div>

            <div>
              <label className="text-[11px] font-medium text-stone-600 block mb-1">{t("audiences.create.syncFrequency", "Synkfrekvens")}</label>
              <Select value={newFrequency} onValueChange={setNewFrequency}>
                <SelectTrigger className="h-8 text-xs" data-testid="select-frequency">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="daily">{t("audiences.create.frequency.daily", "Daglig")}</SelectItem>
                  <SelectItem value="weekly">{t("audiences.create.frequency.weekly", "Ukentlig")}</SelectItem>
                  <SelectItem value="monthly">{t("audiences.create.frequency.monthly", t("audiencesTab:maanedlig"))}</SelectItem>
                  <SelectItem value="manual">{t("audiences.create.frequency.manual", "Manuell")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setCreateOpen(false)}>{t("audiences.common.cancel", "Avbryt")}</Button>
            <Button size="sm" disabled={!newName.trim() || createMutation.isPending} onClick={handleCreate} data-testid="button-save-segment">
              {createMutation.isPending ? <RefreshCw size={12} className="animate-spin mr-1" /> : null}
              {t("audiences.create.createButton", "Opprett segment")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!previewSegmentId} onOpenChange={() => setPreviewSegmentId(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">{t("audiences.preview.title", t("audiencesTab:forhaandsvisning"))}</DialogTitle>
            <DialogDescription className="text-[11px] text-stone-500">{t("audiences.preview.subtitle", t("audiencesTab:sHA256HashetForhaandsvisningAvMatchede"))}</DialogDescription>
          </DialogHeader>
          {previewLoading ? (
            <div className="h-24 bg-stone-50 animate-pulse rounded" />
          ) : previewError ? (
            <p className="text-sm text-stone-400 text-center py-4">{t("audiences.preview.loadFailed", t("audiencesTab:kunneIkkeLasteForhaandsvisning"))}</p>
          ) : preview ? (
            <div className="space-y-3 py-2">
              <div className="flex items-center justify-between bg-stone-50 border border-stone-200 rounded p-3">
                <span className="text-sm text-stone-600">{t("audiences.preview.totalMatched", "Totalt matchet")}</span>
                <span className="text-lg font-bold text-stone-900 tabular-nums">{preview.totalMatched}</span>
              </div>
              {preview.preview?.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px]">
                    <thead>
                      <tr className="border-b border-stone-200">
                        <th className="text-left py-1.5 text-stone-500">{t("audiences.preview.phoneMasked", "Telefon (maskert)")}</th>
                        <th className="text-left py-1.5 text-stone-500">{t("audiences.preview.hash", "Hash (10 tegn)")}</th>
                        <th className="text-right py-1.5 text-stone-500">{t("audiences.preview.orders", "Ordre")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.preview.map((p: PreviewItem, i: number) => (
                        <tr key={i} className="border-b border-stone-100">
                          <td className="py-1.5 text-stone-600">{p.phoneMasked || "–"}</td>
                          <td className="py-1.5 text-stone-500 font-mono">{p.phoneHash?.slice(0, 10) || "–"}…</td>
                          <td className="text-right py-1.5 tabular-nums text-stone-600">{p.orders}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-stone-500 text-center py-4">{t("audiences.preview.noData", "Ingen data")}</p>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!syncSegmentId} onOpenChange={() => setSyncSegmentId(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">{t("audiences.sync.title", "Eksporter segment")}</DialogTitle>
            <DialogDescription className="text-[11px] text-stone-500">{t("audiences.sync.description", "Velg plattform for eksport. PII hashes med SHA256.")}</DialogDescription>
          </DialogHeader>
          <div className="py-3">
            <Select value={syncPlatform} onValueChange={setSyncPlatform}>
              <SelectTrigger className="h-8 text-xs" data-testid="select-sync-platform">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {platformOptions.map(p => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setSyncSegmentId(null)}>{t("audiences.common.cancel", "Avbryt")}</Button>
            <Button
              size="sm"
              disabled={syncMutation.isPending}
              onClick={() => syncSegmentId && syncMutation.mutate({ id: syncSegmentId, platform: syncPlatform })}
              data-testid="button-confirm-sync"
            >
              {syncMutation.isPending ? <RefreshCw size={12} className="animate-spin mr-1" /> : <Play size={12} className="mr-1" />}
              {t("audiences.sync.exportNow", t("audiencesTab:eksporterNaa"))}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleteConfirmId} onOpenChange={() => setDeleteConfirmId(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">{t("audiences.delete.title", "Slett segment")}</DialogTitle>
            <DialogDescription className="text-[11px] text-stone-500">
              {t("audiences.delete.confirm", t("audiencesTab:erDuSikkerPaaAt"))}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setDeleteConfirmId(null)}>{t("audiences.common.cancel", "Avbryt")}</Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => deleteConfirmId && deleteMutation.mutate(deleteConfirmId)}
              data-testid="button-confirm-delete"
            >
              {deleteMutation.isPending ? <RefreshCw size={12} className="animate-spin mr-1" /> : <Trash2 size={12} className="mr-1" />}
              {t("audiences.delete.confirmButton", "Slett")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
