import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import { motion } from "framer-motion";
import {
  UsersRound,
  Plus,
  Trash2,
  Play,
  Eye,
  RefreshCw,
  CheckCircle,
  XCircle,
  Clock,
  Settings2,
  Brain,
  BarChart3,
  Target,
  Zap,
  MessageSquare,
  TrendingUp,
  Activity,
  Layers,
  ChevronRight,
  AlertTriangle,
  Sparkles,
  Download,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Checkbox } from "@/components/ui/checkbox";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { FullScreenHeader } from "@/components/admin/shared/FullScreenHeader";
import { DashboardSection } from "@/components/admin/shared/DashboardSection";

interface Rule {
  field: string;
  operator: string;
  value: string;
}

interface SegmentRules {
  match: "all" | "any";
  conditions: Rule[];
}

interface Segment {
  id: string;
  name: string;
  description: string | null;
  rules: SegmentRules;
  estimatedSize: number;
  platforms: string[];
  syncFrequency: string;
  isActive: boolean;
  segmentType: string;
  lookalikePercentage: number;
  includeCustomerValue: boolean;
  lastSyncAt: string | null;
  createdAt: string;
}

interface SyncRun {
  id: string;
  segmentId: string;
  platform: string;
  status: string;
  audienceName: string | null;
  matchedUsers: number;
  exportedUsers: number;
  errorMessage: string | null;
  startedAt: string;
  completedAt: string | null;
}

const fieldGroups = [
  {
    label: "Ordre",
    fields: [
      { value: "city", label: "By" },
      { value: "utm_source", label: "UTM-kilde" },
      { value: "utm_medium", label: "UTM-medium" },
      { value: "utm_campaign", label: "UTM-kampanje" },
      { value: "order_value", label: "Ordreverdi (kr)" },
      { value: "created_at", label: "Bestillingsdato" },
      { value: "status", label: "Ordrestatus" },
      { value: "fraud_score", label: "Svindelscore" },
    ],
  },
  {
    label: "Abonnement",
    fields: [
      { value: "subscription_status", label: "Abo-status" },
      { value: "subscription_duration_days", label: "Varighet (dager)" },
      { value: "total_renewals", label: "Antall fornyelser" },
      { value: "clv", label: "LTV (kr)" },
    ],
  },
  {
    label: "Kunde",
    fields: [
      { value: "rfm_segment", label: "RFM-segment" },
      { value: "total_orders", label: "Antall ordrer" },
      { value: "total_revenue", label: "Total omsetning" },
      { value: "first_utm_source", label: "Første UTM-kilde" },
    ],
  },
  {
    label: "Atferd",
    fields: [
      { value: "max_scroll_depth", label: "Maks scroll-dybde" },
      { value: "cta_click_count", label: "CTA-klikk" },
      { value: "visit_count", label: "Besøksfrekvens" },
      { value: "funnel_step", label: "Traktsteg" },
    ],
  },
  {
    label: "AI/ML",
    fields: [
      { value: "visitor_cluster", label: "Besøkerklynge" },
      { value: "conversion_probability", label: "Konverteringssannsynlighet" },
    ],
  },
];

const allFieldOptions = fieldGroups.flatMap(g => g.fields);

const operatorOptions = [
  { value: "equals", label: "er lik" },
  { value: "not_equals", label: "er ikke lik" },
  { value: "contains", label: "inneholder" },
  { value: "greater_than", label: "større enn" },
  { value: "less_than", label: "mindre enn" },
  { value: "in_last_days", label: "siste X dager" },
  { value: "is_not_null", label: "har verdi" },
  { value: "in_list", label: "er en av" },
];

const platformOptions = [
  { value: "meta", label: "Meta (Facebook/Instagram)" },
  { value: "google", label: "Google Ads" },
  { value: "tiktok", label: "TikTok" },
  { value: "snapchat", label: "Snapchat" },
];

const hypothesisCategoryLabels: Record<string, string> = {
  sosial_bevis: "Sosial bevis",
  pris_usikkerhet: "Pris-usikkerhet",
  troverdighet: "Troverdighet",
  resultat_tvil: "Resultat-tvil",
  praktisk_info: "Praktisk info",
  generell: "Generell",
};

const featureLabels: Record<string, string> = {
  total_pages: "Sider besøkt",
  total_time_s: "Total tid",
  max_scroll_depth: "Maks scroll",
  avg_scroll_depth: "Gj.snitt scroll",
  cta_click_count: "CTA-klikk",
  exit_intent_count: "Exit-intent",
  form_interactions: "Skjema-interaksjoner",
  pages_before_checkout: "Sider før kasse",
  content_depth: "Innholdsdybde",
  device_mobile: "Mobil",
  traffic_source_paid: "Betalt trafikk",
  visit_count: "Antall besøk",
  time_of_day: "Tid på døgnet",
  funnel_depth: "Funneldybde",
};

interface AudiencesTabProps {
  prefillSegment?: {
    name?: string;
    description?: string;
    conditions?: Rule[];
    segmentType?: "custom_audience" | "lookalike_seed";
    includeCustomerValue?: boolean;
  };
  onBack?: () => void;
}

export function AudiencesTab({ prefillSegment, onBack }: AudiencesTabProps = {}) {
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

  const { data: preview, isLoading: previewLoading, isError: previewError } = useQuery({
    queryKey: ["segment-preview", previewSegmentId],
    queryFn: () => apiRequest<any>(`/api/admin/segments/${previewSegmentId}/preview`),
    enabled: !!previewSegmentId,
    retry: 1,
  });

  const { data: modelStatus } = useQuery<{ status: any }>({
    queryKey: ["prediction-model-status"],
    queryFn: () => apiRequest<{ status: any }>("/api/admin/prediction/model-status"),
    retry: 1,
  });

  const { data: featureData } = useQuery<{ featureImportance: any }>({
    queryKey: ["prediction-feature-importance"],
    queryFn: () => apiRequest<{ featureImportance: any }>("/api/admin/prediction/feature-importance"),
    retry: 1,
  });

  const { data: clustersData } = useQuery<{ clusters: any[] }>({
    queryKey: ["prediction-clusters"],
    queryFn: () => apiRequest<{ clusters: any[] }>("/api/admin/prediction/clusters"),
    retry: 1,
  });

  const { data: hypothesisPerf } = useQuery<any[]>({
    queryKey: ["hypothesis-performance"],
    queryFn: () => apiRequest<any[]>("/api/admin/hypothesis/performance"),
    retry: 1,
  });

  const { data: hypothesisMatrix } = useQuery<any>({
    queryKey: ["hypothesis-matrix"],
    queryFn: () => apiRequest<any>("/api/admin/hypothesis/matrix"),
    retry: 1,
  });

  const { data: triggersData } = useQuery<any[]>({
    queryKey: ["hypothesis-triggers"],
    queryFn: () => apiRequest<any[]>("/api/admin/hypothesis/triggers"),
    retry: 1,
  });

  const { data: timelineData } = useQuery<any[]>({
    queryKey: ["hypothesis-timeline"],
    queryFn: () => apiRequest<any[]>("/api/admin/hypothesis/timeline?days=30"),
    retry: 1,
  });

  const { data: chatStats } = useQuery<{ stats: any }>({
    queryKey: ["chat-stats"],
    queryFn: () => apiRequest<{ stats: any }>("/api/admin/chat/stats"),
    retry: 1,
  });

  const { data: clusterDetail } = useQuery<any>({
    queryKey: ["hypothesis-cluster", selectedClusterId],
    queryFn: () => apiRequest<any>(`/api/admin/hypothesis/by-cluster/${selectedClusterId}`),
    enabled: selectedClusterId !== null,
    retry: 1,
  });

  const retrainMutation = useMutation({
    mutationFn: () => apiRequest("/api/admin/prediction/retrain", { method: "POST" }),
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["prediction-model-status"] });
      queryClient.invalidateQueries({ queryKey: ["prediction-clusters"] });
      queryClient.invalidateQueries({ queryKey: ["prediction-feature-importance"] });
      toast({ title: data.message || "Modell re-trent" });
    },
    onError: () => {
      toast({ title: "Kunne ikke re-trene modell", variant: "destructive" });
    },
  });

  const createMutation = useMutation({
    mutationFn: (data: any) => apiRequest("/api/admin/segments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["segments"] });
      setCreateOpen(false);
      resetForm();
      toast({ title: "Segment opprettet" });
    },
    onError: () => {
      toast({ title: "Kunne ikke opprette segment", variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/admin/segments/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["segments"] });
      setDeleteConfirmId(null);
      toast({ title: "Segment slettet" });
    },
    onError: () => {
      toast({ title: "Kunne ikke slette segment", variant: "destructive" });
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
      toast({ title: "Eksport startet" });
    },
    onError: () => {
      toast({ title: "Eksport feilet", variant: "destructive" });
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiRequest(`/api/admin/segments/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive }),
      }),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ["segments"] });
      toast({ title: vars.isActive ? "Segment aktivert" : "Segment deaktivert" });
    },
    onError: () => {
      toast({ title: "Kunne ikke oppdatere segment", variant: "destructive" });
    },
  });

  const seedMutation = useMutation({
    mutationFn: () => apiRequest("/api/admin/segments/seed-defaults", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["segments"] });
      toast({ title: "Standard-segmenter opprettet" });
    },
    onError: () => {
      toast({ title: "Kunne ikke opprette standard-segmenter", variant: "destructive" });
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
          title="Prediksjoner, Hypoteser & Audiences"
          icon={<UsersRound size={16} />}
          onBack={onBack}
        />
      )}
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-lg font-semibold text-stone-900" data-testid="text-audiences-title">Prediksjoner, Hypoteser & Audiences</h2>
          <p className="text-sm text-stone-500">Komplett oversikt over prediktiv segmentering, hypoteser og retargeting</p>
        </div>
      </div>

      <DashboardSection title="Prediktiv modell" icon={<Brain size={16} />} delay={0} testId="section-model">
        <ModelStatusSection
          model={model}
          features={features}
          retrainMutation={retrainMutation}
        />
      </DashboardSection>

      <DashboardSection title="Klustere" icon={<Layers size={16} />} delay={0.05} testId="section-clusters">
        <ClusterSection
          clusters={clusters}
          selectedClusterId={selectedClusterId}
          setSelectedClusterId={setSelectedClusterId}
          clusterDetail={clusterDetail}
        />
      </DashboardSection>

      <DashboardSection title="Hypoteser" icon={<Target size={16} />} delay={0.1} testId="section-hypotheses">
        <HypothesisSection
          performance={hypothesisPerf}
          matrix={hypothesisMatrix}
          timeline={timelineData}
        />
      </DashboardSection>

      <DashboardSection title="Triggere" icon={<Zap size={16} />} delay={0.15} testId="section-triggers">
        <TriggerSection triggers={triggersData} />
      </DashboardSection>

      <DashboardSection title="Audiences" icon={<UsersRound size={16} />} delay={0.2} testId="section-audiences">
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
            <DialogTitle className="text-sm font-semibold">Nytt segment</DialogTitle>
            <DialogDescription className="text-[11px] text-stone-500">Definer regler for å bygge en målgruppe</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-3">
            <div>
              <label className="text-[11px] font-medium text-stone-600 block mb-1">Navn</label>
              <Input value={newName} onChange={e => setNewName(e.target.value)} placeholder="F.eks. Oslo-kunder siste 30 dager" className="text-sm h-8" data-testid="input-segment-name" />
            </div>
            <div>
              <label className="text-[11px] font-medium text-stone-600 block mb-1">Beskrivelse</label>
              <Input value={newDescription} onChange={e => setNewDescription(e.target.value)} placeholder="Valgfri beskrivelse" className="text-sm h-8" data-testid="input-segment-desc" />
            </div>
            <div>
              <label className="text-[11px] font-medium text-stone-600 block mb-1">Matching</label>
              <Select value={newMatch} onValueChange={(v: "all" | "any") => setNewMatch(v)}>
                <SelectTrigger className="h-8 text-xs" data-testid="select-match-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Alle regler (OG)</SelectItem>
                  <SelectItem value="any">Minst én regel (ELLER)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <label className="text-[11px] font-medium text-stone-600 block mb-2">Regler</label>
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
                        placeholder={cond.operator === "in_list" ? "verdi1, verdi2, ..." : "Verdi"}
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
                  <Plus size={12} className="mr-1" /> Legg til regel
                </Button>
              </div>
            </div>

            <div>
              <label className="text-[11px] font-medium text-stone-600 block mb-2">Plattformer</label>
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
              <label className="text-[11px] font-medium text-stone-600 block mb-1">Segmenttype</label>
              <Select value={newSegmentType} onValueChange={(v: "custom_audience" | "lookalike_seed") => setNewSegmentType(v)}>
                <SelectTrigger className="h-8 text-xs" data-testid="select-segment-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="custom_audience">Direkte målgruppe</SelectItem>
                  <SelectItem value="lookalike_seed">Lookalike-seed</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {newSegmentType === "lookalike_seed" && (
              <div>
                <label className="text-[11px] font-medium text-stone-600 block mb-2">Lookalike-prosent: {newLookalikePercentage}%</label>
                <Slider
                  value={[newLookalikePercentage]}
                  onValueChange={([v]) => setNewLookalikePercentage(v)}
                  min={1}
                  max={10}
                  step={1}
                  className="w-full"
                  data-testid="slider-lookalike-pct"
                />
                <p className="text-[10px] text-stone-400 mt-1">Lavere % = mer lik kildepublikummet. 1-3% anbefales for høy presisjon.</p>
              </div>
            )}

            <div className="flex items-center gap-2">
              <Checkbox
                id="include-clv"
                checked={newIncludeCustomerValue}
                onCheckedChange={(checked) => setNewIncludeCustomerValue(checked === true)}
                data-testid="checkbox-include-clv"
              />
              <label htmlFor="include-clv" className="text-[11px] font-medium text-stone-600 cursor-pointer">Inkluder kundeverdi (LTV)</label>
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-stone-200 text-stone-500 text-[9px] font-bold cursor-help">?</span>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="max-w-[200px] text-xs">
                    Sender kundenes LTV-verdi til annonseplattformen for verdibasert optimalisering og smartere budgivning.
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </div>

            <div>
              <label className="text-[11px] font-medium text-stone-600 block mb-1">Synkfrekvens</label>
              <Select value={newFrequency} onValueChange={setNewFrequency}>
                <SelectTrigger className="h-8 text-xs" data-testid="select-frequency">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="daily">Daglig</SelectItem>
                  <SelectItem value="weekly">Ukentlig</SelectItem>
                  <SelectItem value="monthly">Månedlig</SelectItem>
                  <SelectItem value="manual">Manuell</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setCreateOpen(false)}>Avbryt</Button>
            <Button size="sm" disabled={!newName.trim() || createMutation.isPending} onClick={handleCreate} data-testid="button-save-segment">
              {createMutation.isPending ? <RefreshCw size={12} className="animate-spin mr-1" /> : null}
              Opprett segment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!previewSegmentId} onOpenChange={() => setPreviewSegmentId(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">Forhåndsvisning</DialogTitle>
            <DialogDescription className="text-[11px] text-stone-500">SHA256-hashet forhåndsvisning av matchede kunder</DialogDescription>
          </DialogHeader>
          {previewLoading ? (
            <div className="h-24 bg-stone-50 animate-pulse rounded" />
          ) : previewError ? (
            <p className="text-sm text-red-400 text-center py-4">Kunne ikke laste forhåndsvisning.</p>
          ) : preview ? (
            <div className="space-y-3 py-2">
              <div className="flex items-center justify-between bg-stone-50 border border-stone-200 rounded p-3">
                <span className="text-sm text-stone-600">Totalt matchet</span>
                <span className="text-lg font-bold text-stone-900 tabular-nums">{preview.totalMatched}</span>
              </div>
              {preview.preview?.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px]">
                    <thead>
                      <tr className="border-b border-stone-200">
                        <th className="text-left py-1.5 text-stone-500">Telefon (maskert)</th>
                        <th className="text-left py-1.5 text-stone-500">Hash (10 tegn)</th>
                        <th className="text-right py-1.5 text-stone-500">Ordre</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.preview.map((p: any, i: number) => (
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
            <p className="text-sm text-stone-500 text-center py-4">Ingen data</p>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!syncSegmentId} onOpenChange={() => setSyncSegmentId(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">Eksporter segment</DialogTitle>
            <DialogDescription className="text-[11px] text-stone-500">Velg plattform for eksport. PII hashes med SHA256.</DialogDescription>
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
            <Button variant="outline" size="sm" onClick={() => setSyncSegmentId(null)}>Avbryt</Button>
            <Button
              size="sm"
              disabled={syncMutation.isPending}
              onClick={() => syncSegmentId && syncMutation.mutate({ id: syncSegmentId, platform: syncPlatform })}
              data-testid="button-confirm-sync"
            >
              {syncMutation.isPending ? <RefreshCw size={12} className="animate-spin mr-1" /> : <Play size={12} className="mr-1" />}
              Eksporter nå
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleteConfirmId} onOpenChange={() => setDeleteConfirmId(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">Slett segment</DialogTitle>
            <DialogDescription className="text-[11px] text-stone-500">
              Er du sikker på at du vil slette dette segmentet? Handlingen kan ikke angres.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setDeleteConfirmId(null)}>Avbryt</Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => deleteConfirmId && deleteMutation.mutate(deleteConfirmId)}
              data-testid="button-confirm-delete"
            >
              {deleteMutation.isPending ? <RefreshCw size={12} className="animate-spin mr-1" /> : <Trash2 size={12} className="mr-1" />}
              Slett
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ModelStatusSection({ model, features, retrainMutation }: { model: any; features: any; retrainMutation: any }) {
  const sortedFeatures = features
    ? Object.entries(features as Record<string, number>)
        .sort(([, a], [, b]) => (b as number) - (a as number))
    : [];
  const maxImportance = sortedFeatures.length > 0 ? (sortedFeatures[0][1] as number) : 1;

  return (
    <div className="space-y-4" data-testid="section-model-status">
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <StatCard
          label="Modellversjon"
          value={model?.version ? `v${model.version}` : "–"}
          icon={Brain}
          testId="stat-model-version"
        />
        <StatCard
          label="Accuracy"
          value={model?.accuracy ? `${(model.accuracy * 100).toFixed(1)}%` : "–"}
          icon={Target}
          testId="stat-model-accuracy"
        />
        <StatCard
          label="Treningssett"
          value={model?.samplesTrained?.toLocaleString("nb-NO") || "–"}
          icon={BarChart3}
          testId="stat-model-samples"
        />
        <StatCard
          label="Siste trening"
          value={model?.trainedAt ? new Date(model.trainedAt).toLocaleDateString("nb-NO") : "–"}
          icon={Clock}
          testId="stat-model-trained"
        />
      </div>

      <div className="border border-stone-200 rounded-lg p-4 bg-white">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-stone-900">Feature Importance</h3>
          <Button
            size="sm"
            variant="outline"
            className="text-xs h-7"
            disabled={retrainMutation.isPending}
            onClick={() => retrainMutation.mutate()}
            data-testid="button-retrain"
          >
            {retrainMutation.isPending ? (
              <RefreshCw size={12} className="animate-spin mr-1" />
            ) : (
              <Sparkles size={12} className="mr-1" />
            )}
            Re-tren modell
          </Button>
        </div>

        {sortedFeatures.length > 0 ? (
          <div className="space-y-2">
            {sortedFeatures.map(([key, value]) => {
              const pct = ((value as number) / maxImportance) * 100;
              return (
                <div key={key} className="flex items-center gap-3" data-testid={`feature-bar-${key}`}>
                  <span className="text-[11px] text-stone-600 w-36 shrink-0 text-right">
                    {featureLabels[key] || key}
                  </span>
                  <div className="flex-1 h-5 bg-stone-100 rounded overflow-hidden">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${pct}%` }}
                      transition={{ duration: 0.6, ease: "easeOut" }}
                      className="h-full bg-gradient-to-r from-amber-400 to-amber-600 rounded"
                    />
                  </div>
                  <span className="text-[11px] font-semibold text-stone-700 w-12 tabular-nums">
                    {((value as number) * 100).toFixed(0)}%
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="text-center py-8 text-stone-400">
            <Brain size={28} className="mx-auto mb-2 opacity-50" />
            <p className="text-sm">Ingen trent modell ennå</p>
            <p className="text-[11px] mt-1">Klikk «Re-tren modell» for å starte</p>
          </div>
        )}
      </div>
    </div>
  );
}

function ClusterSection({ clusters, selectedClusterId, setSelectedClusterId, clusterDetail }: {
  clusters: any[];
  selectedClusterId: number | null;
  setSelectedClusterId: (id: number | null) => void;
  clusterDetail: any;
}) {
  return (
    <div className="space-y-4" data-testid="section-clusters">
      {clusters.length === 0 ? (
        <div className="text-center py-12 bg-stone-50 border border-stone-200 rounded-lg">
          <Layers size={32} className="mx-auto text-stone-400 mb-3" />
          <p className="text-sm text-stone-500">Ingen klustere oppdaget ennå</p>
          <p className="text-[11px] text-stone-400 mt-1">Klustere oppdages automatisk ved modell-trening</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {clusters.map((c: any) => (
              <motion.div
                key={c.id || c.clusterId}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className={`border p-4 bg-white cursor-pointer transition-all hover:bg-stone-50 ${
                  selectedClusterId === c.clusterId ? "border-amber-400 ring-1 ring-amber-200" : "border-stone-200"
                }`}
                onClick={() => setSelectedClusterId(selectedClusterId === c.clusterId ? null : c.clusterId)}
                data-testid={`card-cluster-${c.clusterId}`}
              >
                <div className="flex items-start justify-between mb-2">
                  <div>
                    <h4 className="text-sm font-semibold text-stone-900">{c.clusterName || `Kluster ${c.clusterId}`}</h4>
                    {c.description && <p className="text-[11px] text-stone-500 mt-0.5 line-clamp-2">{c.description}</p>}
                  </div>
                  <ChevronRight
                    size={14}
                    className={`text-stone-400 transition-transform ${selectedClusterId === c.clusterId ? "rotate-90" : ""}`}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2 mt-3">
                  <MiniStat label="Størrelse" value={c.size?.toLocaleString("nb-NO") || "0"} />
                  <MiniStat label="Conv.rate" value={c.conversionRate ? `${(c.conversionRate * 100).toFixed(1)}%` : "–"} />
                  <MiniStat label="Gj.snitt prob." value={c.avgConversionProbability ? `${(c.avgConversionProbability * 100).toFixed(0)}%` : "–"} />
                  <MiniStat label="Vanligste mangel" value={hypothesisCategoryLabels[c.dominantHypothesis] || c.dominantHypothesis || "–"} />
                </div>
                {c.bestTreatment && (
                  <div className="mt-2 pt-2 border-t border-stone-100">
                    <span className="text-[10px] text-stone-400">Beste behandling:</span>
                    <p className="text-[11px] text-stone-700 font-medium">{c.bestTreatment} via {c.bestPlatform || "–"}</p>
                  </div>
                )}
              </motion.div>
            ))}
          </div>

          {selectedClusterId !== null && clusterDetail && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              className="border border-amber-200 rounded-lg p-4 bg-amber-50/30"
              data-testid="cluster-detail-panel"
            >
              <h4 className="text-sm font-semibold text-stone-900 mb-3">
                Detaljer: {clusterDetail.cluster?.clusterName || `Kluster ${selectedClusterId}`}
              </h4>
              {clusterDetail.distribution?.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-stone-200">
                        <th className="text-left py-2 text-[11px] font-semibold text-stone-500 uppercase">Kategori</th>
                        <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase">Totalt</th>
                        <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase">Behandlet</th>
                        <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase">Returnert</th>
                        <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase">Konvertert</th>
                        <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase">Bekreftet</th>
                      </tr>
                    </thead>
                    <tbody>
                      {clusterDetail.distribution.map((d: any, i: number) => (
                        <tr key={i} className="border-b border-stone-100">
                          <td className="py-2 text-stone-700">{hypothesisCategoryLabels[d.category] || d.category}</td>
                          <td className="text-right py-2 tabular-nums text-stone-600">{d.total}</td>
                          <td className="text-right py-2 tabular-nums text-stone-600">{d.treated}</td>
                          <td className="text-right py-2 tabular-nums text-stone-600">{d.returned}</td>
                          <td className="text-right py-2 tabular-nums text-emerald-600 font-semibold">{d.converted}</td>
                          <td className="text-right py-2 tabular-nums text-stone-600">{d.confirmed}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-stone-500">Ingen hypotesedata for denne kluster.</p>
              )}
            </motion.div>
          )}
        </>
      )}
    </div>
  );
}

function HypothesisSection({ performance, matrix, timeline }: { performance: any[] | undefined; matrix: any; timeline: any[] | undefined }) {
  return (
    <div className="space-y-4" data-testid="section-hypotheses">
      <div className="border border-stone-200 rounded-lg p-4 bg-white">
        <h3 className="text-sm font-semibold text-stone-900 mb-3">Hypotese-resultater per kategori</h3>
        {performance && performance.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-stone-200">
                  <th className="text-left py-2 text-[11px] font-semibold text-stone-500 uppercase">Kategori</th>
                  <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase">Hypoteser</th>
                  <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase">Behandlet</th>
                  <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase">Returnert</th>
                  <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase">Konvertert</th>
                  <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase">Conv.rate</th>
                  <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase">Bekreftet</th>
                  <th className="text-left py-2 text-[11px] font-semibold text-stone-500 uppercase">Beste beh.</th>
                </tr>
              </thead>
              <tbody>
                {performance.map((p: any, i: number) => (
                  <tr key={i} className="border-b border-stone-100" data-testid={`row-hypothesis-${i}`}>
                    <td className="py-2 text-stone-700 font-medium">
                      {hypothesisCategoryLabels[p.hypothesisCategory] || p.hypothesisCategory}
                    </td>
                    <td className="text-right py-2 tabular-nums text-stone-600">{p.totalHypotheses}</td>
                    <td className="text-right py-2 tabular-nums text-stone-600">{p.treatmentsDelivered}</td>
                    <td className="text-right py-2 tabular-nums text-stone-600">{p.returned}</td>
                    <td className="text-right py-2 tabular-nums text-emerald-600 font-semibold">{p.converted}</td>
                    <td className="text-right py-2 tabular-nums">
                      <ConversionBadge rate={p.conversionRate} />
                    </td>
                    <td className="text-right py-2 tabular-nums text-stone-600">{p.confirmed}</td>
                    <td className="py-2 text-[11px] text-stone-500">{p.bestTreatment || "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={Target} text="Ingen hypotesedata ennå" subtext="Hypoteser genereres automatisk ved dropout-analyse" />
        )}
      </div>

      {matrix && matrix.categories?.length > 0 && (
        <div className="border border-stone-200 rounded-lg p-4 bg-white">
          <h3 className="text-sm font-semibold text-stone-900 mb-3">Kryssmatrise: Kluster × Mangel-kategori</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead>
                <tr className="border-b border-stone-200">
                  <th className="text-left py-2 text-stone-500 font-semibold uppercase">Kluster</th>
                  {matrix.categories.map((cat: string) => (
                    <th key={cat} className="text-center py-2 text-stone-500 font-semibold uppercase px-2">
                      {hypothesisCategoryLabels[cat] || cat}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrix.clusters?.map((cluster: any) => (
                  <tr key={cluster.id} className="border-b border-stone-100">
                    <td className="py-2 text-stone-700 font-medium">{cluster.name}</td>
                    {matrix.categories.map((cat: string) => {
                      const cell = matrix.cells?.[`${cluster.id}_${cat}`];
                      return (
                        <td key={cat} className="text-center py-2 px-2">
                          {cell ? (
                            <div className="flex flex-col items-center">
                              <ConversionBadge rate={cell.conversionRate} />
                              <span className="text-[10px] text-stone-400 mt-0.5">
                                {cell.converted}/{cell.treated}
                              </span>
                            </div>
                          ) : (
                            <span className="text-stone-300">–</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {timeline && timeline.length > 0 && (
        <div className="border border-stone-200 rounded-lg p-4 bg-white">
          <h3 className="text-sm font-semibold text-stone-900 mb-3">Trend siste 30 dager</h3>
          <div className="overflow-x-auto max-h-64">
            <table className="w-full text-[11px]">
              <thead className="sticky top-0 bg-white">
                <tr className="border-b border-stone-200">
                  <th className="text-left py-2 text-stone-500 font-semibold">Dato</th>
                  <th className="text-left py-2 text-stone-500 font-semibold">Kategori</th>
                  <th className="text-right py-2 text-stone-500 font-semibold">Totalt</th>
                  <th className="text-right py-2 text-stone-500 font-semibold">Behandlet</th>
                  <th className="text-right py-2 text-stone-500 font-semibold">Konvertert</th>
                  <th className="text-right py-2 text-stone-500 font-semibold">Conv.rate</th>
                </tr>
              </thead>
              <tbody>
                {timeline.slice(0, 50).map((t: any, i: number) => (
                  <tr key={i} className="border-b border-stone-100">
                    <td className="py-1.5 text-stone-600">{t.day ? new Date(t.day).toLocaleDateString("nb-NO") : "–"}</td>
                    <td className="py-1.5 text-stone-600">{hypothesisCategoryLabels[t.hypothesisCategory] || t.hypothesisCategory}</td>
                    <td className="text-right py-1.5 tabular-nums text-stone-600">{t.total}</td>
                    <td className="text-right py-1.5 tabular-nums text-stone-600">{t.treated}</td>
                    <td className="text-right py-1.5 tabular-nums text-emerald-600">{t.converted}</td>
                    <td className="text-right py-1.5">
                      <ConversionBadge rate={t.conversionRate} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function TriggerSection({ triggers }: { triggers: any[] | undefined }) {
  const [filter, setFilter] = useState<{ device: string; category: string }>({ device: "all", category: "all" });

  const filtered = triggers?.filter(t => {
    if (filter.device !== "all" && t.deviceType !== filter.device) return false;
    if (filter.category !== "all" && t.hypothesisCategory !== filter.category) return false;
    return true;
  }) || [];

  const devices = Array.from(new Set(triggers?.map(t => t.deviceType).filter(Boolean) || []));
  const categories = Array.from(new Set(triggers?.map(t => t.hypothesisCategory).filter(Boolean) || []));

  return (
    <div className="space-y-4" data-testid="section-triggers">
      <div className="flex items-center gap-3">
        <Select value={filter.device} onValueChange={v => setFilter(f => ({ ...f, device: v }))}>
          <SelectTrigger className="h-8 text-xs w-36" data-testid="select-trigger-device">
            <SelectValue placeholder="Enhet" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Alle enheter</SelectItem>
            {devices.map(d => <SelectItem key={d} value={d}>{d}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filter.category} onValueChange={v => setFilter(f => ({ ...f, category: v }))}>
          <SelectTrigger className="h-8 text-xs w-40" data-testid="select-trigger-category">
            <SelectValue placeholder="Kategori" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Alle kategorier</SelectItem>
            {categories.map(c => <SelectItem key={c} value={c}>{hypothesisCategoryLabels[c] || c}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {filtered.length > 0 ? (
        <div className="border border-stone-200 rounded-lg bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50">
                  <th className="text-left py-2 px-3 text-[11px] font-semibold text-stone-500 uppercase">Kategori</th>
                  <th className="text-left py-2 px-3 text-[11px] font-semibold text-stone-500 uppercase">Funnel-steg</th>
                  <th className="text-left py-2 px-3 text-[11px] font-semibold text-stone-500 uppercase">Enhet</th>
                  <th className="text-left py-2 px-3 text-[11px] font-semibold text-stone-500 uppercase">Exit-side</th>
                  <th className="text-right py-2 px-3 text-[11px] font-semibold text-stone-500 uppercase">Totalt</th>
                  <th className="text-right py-2 px-3 text-[11px] font-semibold text-stone-500 uppercase">Behandlet</th>
                  <th className="text-right py-2 px-3 text-[11px] font-semibold text-stone-500 uppercase">Konvertert</th>
                  <th className="text-right py-2 px-3 text-[11px] font-semibold text-stone-500 uppercase">Conv.rate</th>
                  <th className="text-right py-2 px-3 text-[11px] font-semibold text-stone-500 uppercase">Gj.snitt scroll</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((t: any, i: number) => (
                  <tr key={i} className="border-b border-stone-100 hover:bg-stone-50/50" data-testid={`row-trigger-${i}`}>
                    <td className="py-2 px-3 text-stone-700">
                      {hypothesisCategoryLabels[t.hypothesisCategory] || t.hypothesisCategory}
                    </td>
                    <td className="py-2 px-3 text-stone-600 text-[12px]">{t.funnelStage || "–"}</td>
                    <td className="py-2 px-3 text-stone-600 text-[12px]">{t.deviceType || "–"}</td>
                    <td className="py-2 px-3 text-stone-500 text-[11px] max-w-[120px] truncate">{t.exitPage || "–"}</td>
                    <td className="text-right py-2 px-3 tabular-nums text-stone-600">{t.total}</td>
                    <td className="text-right py-2 px-3 tabular-nums text-stone-600">{t.treated}</td>
                    <td className="text-right py-2 px-3 tabular-nums text-emerald-600 font-semibold">{t.converted}</td>
                    <td className="text-right py-2 px-3">
                      <ConversionBadge rate={t.conversionRate} />
                    </td>
                    <td className="text-right py-2 px-3 tabular-nums text-stone-500">{t.avgScroll}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <EmptyState icon={Zap} text="Ingen trigger-data" subtext="Triggere analyseres automatisk fra dropout-profiler" />
      )}
    </div>
  );
}

function AudienceSegmentsSection({
  segments, isLoading, segmentsError, syncRuns, syncRunsError,
  setCreateOpen, setPreviewSegmentId, setSyncSegmentId, setDeleteConfirmId,
  toggleMutation, seedMutation, segmentFilter, setSegmentFilter,
}: any) {
  const filterButtons: { key: string; label: string }[] = [
    { key: "all", label: "Alle" },
    { key: "direct", label: "Direkte" },
    { key: "lookalike", label: "Lookalike" },
    { key: "smart", label: "Smart" },
  ];

  const filteredSegments = segments?.filter((seg: Segment) => {
    if (segmentFilter === "all") return true;
    if (segmentFilter === "direct") return seg.segmentType === "custom_audience" || !seg.segmentType;
    if (segmentFilter === "lookalike") return seg.segmentType === "lookalike_seed";
    if (segmentFilter === "smart") return seg.includeCustomerValue;
    return true;
  });

  return (
    <div className="space-y-4" data-testid="section-audiences">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-stone-900">Audience-segmenter</h3>
          <p className="text-[11px] text-stone-500">Predefinerte + egendefinerte segmenter med abonnement, atferd og lookalike</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            className="text-xs h-7"
            onClick={() => seedMutation.mutate()}
            disabled={seedMutation.isPending}
            data-testid="button-seed-segments"
          >
            {seedMutation.isPending ? <RefreshCw size={12} className="animate-spin mr-1" /> : <Sparkles size={12} className="mr-1" />}
            Opprett standard
          </Button>
          <Button size="sm" className="text-xs h-7" onClick={() => setCreateOpen(true)} data-testid="button-create-segment">
            <Plus size={12} className="mr-1" />
            Nytt segment
          </Button>
        </div>
      </div>

      <div className="flex items-center gap-1.5" data-testid="segment-filter-bar">
        {filterButtons.map(fb => (
          <button
            key={fb.key}
            onClick={() => setSegmentFilter(fb.key)}
            className={`px-3 py-1 text-[11px] rounded-md transition-colors ${
              segmentFilter === fb.key
                ? "bg-stone-900 text-white"
                : "bg-stone-50 text-stone-600 hover:bg-stone-100 border border-stone-200"
            }`}
            data-testid={`button-filter-${fb.key}`}
          >
            {fb.label}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map(i => <div key={i} className="h-20 bg-stone-50 animate-pulse rounded-lg border border-stone-200" />)}
        </div>
      ) : segmentsError ? (
        <div className="text-center py-12 bg-stone-50 border border-stone-200 rounded-lg">
          <XCircle size={32} className="mx-auto text-red-300 mb-3" />
          <p className="text-sm text-red-500">Kunne ikke laste segmenter. Prøv igjen senere.</p>
        </div>
      ) : filteredSegments?.length === 0 ? (
        <EmptyState icon={UsersRound} text="Ingen segmenter opprettet ennå" subtext="Opprett et segment eller bruk standard-segmentene" />
      ) : (
        <div className="space-y-3">
          {filteredSegments?.map((seg: Segment) => (
            <motion.div
              key={seg.id}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="border border-stone-200 rounded-lg p-4 bg-white hover:bg-stone-50/50 transition-colors"
              data-testid={`card-segment-${seg.id}`}
            >
              <div className="flex items-start justify-between">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-stone-900 truncate">{seg.name}</h3>
                    <span className={`inline-flex items-center px-1.5 py-0.5 text-[10px] rounded ${seg.isActive ? "bg-emerald-50 text-emerald-700" : "bg-stone-100 text-stone-500"}`}>
                      {seg.isActive ? "Aktiv" : "Inaktiv"}
                    </span>
                    <span className={`inline-flex items-center px-1.5 py-0.5 text-[10px] rounded font-medium ${
                      seg.segmentType === "lookalike_seed"
                        ? "bg-amber-50 text-amber-700 border border-amber-200"
                        : "bg-stone-100 text-stone-600 border border-stone-200"
                    }`} data-testid={`badge-type-${seg.id}`}>
                      {seg.segmentType === "lookalike_seed" ? `Lookalike ${seg.lookalikePercentage || 1}%` : "Direkte"}
                    </span>
                    {seg.includeCustomerValue && (
                      <span className="inline-flex items-center px-1.5 py-0.5 text-[10px] rounded font-medium bg-blue-50 text-blue-700 border border-blue-200" data-testid={`badge-clv-${seg.id}`}>
                        LTV
                      </span>
                    )}
                  </div>
                  {seg.description && <p className="text-[11px] text-stone-500 mt-0.5">{seg.description}</p>}
                  <div className="flex items-center gap-4 mt-2 text-[11px] text-stone-500">
                    <span>~{seg.estimatedSize} kunder</span>
                    <span>{seg.platforms?.join(", ") || "Ingen plattform"}</span>
                    <span>Frekvens: {seg.syncFrequency}</span>
                    {seg.lastSyncAt && (
                      <span title={new Date(seg.lastSyncAt).toLocaleString("nb-NO")} data-testid={`text-last-sync-${seg.id}`}>
                        Siste sync: {new Date(seg.lastSyncAt).toLocaleDateString("nb-NO")}
                      </span>
                    )}
                    {(() => {
                      const latestRun = (syncRuns ?? []).filter((r: SyncRun) => r.segmentId === seg.id)
                        .sort((a: SyncRun, b: SyncRun) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())[0] as SyncRun | undefined;
                      if (!latestRun) return null;
                      const isOk = latestRun.status === "completed" || latestRun.status === "success";
                      const isFailed = latestRun.status === "failed";
                      const isPartial = latestRun.status === "partial";
                      const isRunning = latestRun.status === "running";
                      const statusColor = isOk ? "text-emerald-600" : isFailed ? "text-red-500" : isPartial ? "text-amber-500" : "text-stone-400";
                      return (
                        <span className={`flex items-center gap-1 ${statusColor}`} data-testid={`text-sync-status-${seg.id}`} title={latestRun.errorMessage || undefined}>
                          {isOk ? <CheckCircle size={10} /> : isFailed ? <XCircle size={10} /> : isRunning ? <RefreshCw size={10} className="animate-spin" /> : <Clock size={10} />}
                          {latestRun.exportedUsers != null
                            ? `${latestRun.exportedUsers} eksportert${isPartial ? " (delvis)" : isFailed ? " (feilet)" : ""}`
                            : latestRun.status}
                          {isFailed && latestRun.errorMessage && (
                            <span className="text-red-400 text-[9px] max-w-[120px] truncate" title={latestRun.errorMessage}> – {latestRun.errorMessage.slice(0, 40)}</span>
                          )}
                        </span>
                      );
                    })()}
                  </div>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {(seg.rules as SegmentRules)?.conditions?.map((c: Rule, i: number) => (
                      <span key={i} className="inline-flex items-center px-2 py-0.5 bg-stone-100 text-stone-600 text-[10px] rounded">
                        {allFieldOptions.find(f => f.value === c.field)?.label || c.field} {operatorOptions.find(o => o.value === c.operator)?.label || c.operator} {c.value || "—"}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 ml-3 flex-shrink-0">
                  <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => setPreviewSegmentId(seg.id)} data-testid={`button-preview-${seg.id}`}>
                    <Eye size={13} className="text-stone-500" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 w-7 p-0"
                    title="Last ned CSV (SHA-256-hashet)"
                    onClick={() => {
                      const link = document.createElement("a");
                      link.href = `/api/admin/segments/${seg.id}/export-csv`;
                      link.download = "";
                      document.body.appendChild(link);
                      link.click();
                      document.body.removeChild(link);
                    }}
                    data-testid={`button-download-csv-${seg.id}`}
                  >
                    <Download size={13} className="text-stone-500" />
                  </Button>
                  <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => setSyncSegmentId(seg.id)} data-testid={`button-sync-${seg.id}`}>
                    <Play size={13} className="text-stone-500" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 w-7 p-0"
                    onClick={() => toggleMutation.mutate({ id: seg.id, isActive: !seg.isActive })}
                    data-testid={`button-toggle-${seg.id}`}
                  >
                    <Settings2 size={13} className={seg.isActive ? "text-emerald-500" : "text-stone-500"} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 w-7 p-0 text-stone-500 hover:text-red-500"
                    onClick={() => setDeleteConfirmId(seg.id)}
                    data-testid={`button-delete-${seg.id}`}
                  >
                    <Trash2 size={13} />
                  </Button>
                </div>
              </div>
            </motion.div>
          ))}
        </div>
      )}

      {syncRunsError ? (
        <div className="border border-red-200 rounded-lg p-4 bg-red-50">
          <p className="text-sm text-red-500">Kunne ikke laste synkroniseringslogg.</p>
        </div>
      ) : null}

      {syncRuns && syncRuns.length > 0 && (
        <div className="border border-stone-200 rounded-lg p-4 bg-white">
          <h3 className="text-sm font-semibold text-stone-900 mb-3">Synkroniseringslogg</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-stone-200">
                  <th className="text-left py-2 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">Plattform</th>
                  <th className="text-left py-2 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">Navn</th>
                  <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">Matchet</th>
                  <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">Eksportert</th>
                  <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">Status</th>
                  <th className="text-right py-2 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">Dato</th>
                </tr>
              </thead>
              <tbody>
                {syncRuns.slice(0, 15).map((run: SyncRun) => (
                  <tr key={run.id} className="border-b border-stone-100">
                    <td className="py-2 text-stone-700 capitalize">{run.platform}</td>
                    <td className="py-2 text-stone-600 text-[13px]">{run.audienceName || "–"}</td>
                    <td className="text-right py-2 tabular-nums text-stone-600">{run.matchedUsers}</td>
                    <td className="text-right py-2 tabular-nums text-stone-600">{run.exportedUsers}</td>
                    <td className="text-right py-2">
                      <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] rounded ${
                        run.status === "completed" ? "bg-emerald-50 text-emerald-700" :
                        run.status === "failed" ? "bg-red-50 text-red-700" :
                        "bg-amber-50 text-amber-700"
                      }`}>
                        {run.status === "completed" ? <CheckCircle size={10} /> : run.status === "failed" ? <XCircle size={10} /> : <Clock size={10} />}
                        {run.status}
                      </span>
                    </td>
                    <td className="text-right py-2 text-[11px] text-stone-500">{new Date(run.startedAt).toLocaleDateString("nb-NO")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function ExitChatSection({ stats }: { stats: any }) {
  const total = parseInt(stats?.total_chats || 0);
  const converted = parseInt(stats?.converted_chats || 0);
  const checkout = parseInt(stats?.checkout_chats || 0);
  const continued = parseInt(stats?.continued_chats || 0);
  const closed = parseInt(stats?.closed_chats || 0);
  const avgMessages = parseFloat(stats?.avg_messages || 0);
  const engaged = parseInt(stats?.engaged_chats || 0);

  const landingVariants = [
    { key: "sosial_bevis", label: "Sosial bevis" },
    { key: "pris_usikkerhet", label: "Pris-usikkerhet" },
    { key: "troverdighet", label: "Troverdighet" },
    { key: "resultat_tvil", label: "Resultat-tvil" },
    { key: "praktisk_info", label: "Praktisk info" },
    { key: "generell", label: "Generell" },
  ];

  return (
    <div className="space-y-4" data-testid="section-exitchat">
      <div className="border border-stone-200 rounded-lg p-4 bg-white">
        <h3 className="text-sm font-semibold text-stone-900 mb-3">Exit-intent chat-resultater</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <StatCard label="Totalt chatter" value={total.toString()} icon={MessageSquare} testId="stat-chat-total" />
          <StatCard label="Konvertert" value={converted.toString()} icon={CheckCircle} testId="stat-chat-converted" />
          <StatCard label="Til kasse" value={checkout.toString()} icon={TrendingUp} testId="stat-chat-checkout" />
          <StatCard label="Engasjerte (>2 msg)" value={engaged.toString()} icon={Activity} testId="stat-chat-engaged" />
        </div>
        <div className="grid grid-cols-3 gap-3 mt-3">
          <div className="bg-stone-50 border border-stone-200 rounded-lg p-3 text-center">
            <p className="text-[11px] text-stone-500">Fortsatt surfing</p>
            <p className="text-lg font-bold text-stone-900 tabular-nums" data-testid="stat-chat-continued">{continued}</p>
          </div>
          <div className="bg-stone-50 border border-stone-200 rounded-lg p-3 text-center">
            <p className="text-[11px] text-stone-500">Lukket</p>
            <p className="text-lg font-bold text-stone-900 tabular-nums" data-testid="stat-chat-closed">{closed}</p>
          </div>
          <div className="bg-stone-50 border border-stone-200 rounded-lg p-3 text-center">
            <p className="text-[11px] text-stone-500">Gj.snitt meldinger</p>
            <p className="text-lg font-bold text-stone-900 tabular-nums" data-testid="stat-chat-avg-messages">{avgMessages.toFixed(1)}</p>
          </div>
        </div>
        {total > 0 && (
          <div className="mt-4 pt-3 border-t border-stone-200">
            <h4 className="text-[11px] font-semibold text-stone-600 mb-2 uppercase">Konverteringsrate</h4>
            <div className="flex items-center gap-3">
              <div className="flex-1 h-6 bg-stone-100 rounded overflow-hidden flex">
                {converted > 0 && (
                  <div
                    className="h-full bg-emerald-500 flex items-center justify-center text-[10px] text-white font-semibold"
                    style={{ width: `${(converted / total) * 100}%` }}
                  >
                    {((converted / total) * 100).toFixed(1)}%
                  </div>
                )}
                {checkout > 0 && (
                  <div
                    className="h-full bg-amber-400 flex items-center justify-center text-[10px] text-white font-semibold"
                    style={{ width: `${(checkout / total) * 100}%` }}
                  >
                    {((checkout / total) * 100).toFixed(1)}%
                  </div>
                )}
              </div>
              <div className="flex items-center gap-3 text-[10px] text-stone-500 shrink-0">
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded bg-emerald-500" /> Konvertert</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded bg-amber-400" /> Til kasse</span>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="border border-stone-200 rounded-lg p-4 bg-white">
        <h3 className="text-sm font-semibold text-stone-900 mb-3">Landingssider per mangel-variant</h3>
        <p className="text-[11px] text-stone-500 mb-3">6 retargeting-landingssider med variant-spesifikk konverteringssporing</p>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {landingVariants.map(v => (
            <div
              key={v.key}
              className="border border-stone-200 rounded-lg p-3 bg-stone-50 hover:bg-stone-100/50 transition-colors"
              data-testid={`card-landing-${v.key}`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-semibold text-stone-800">{v.label}</span>
                <span className="text-[10px] text-stone-400 bg-stone-200 rounded px-1.5 py-0.5">/retarget?variant={v.key}</span>
              </div>
              <p className="text-[11px] text-stone-500">
                Sporing via <code className="text-[10px] bg-stone-200 px-1 rounded">dropout_profiles</code>
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function StatCard({ label, value, icon: Icon, testId }: { label: string; value: string; icon: any; testId: string }) {
  return (
    <div className="bg-stone-50 border border-stone-200 rounded-lg p-3" data-testid={testId}>
      <div className="flex items-center gap-2 mb-1">
        <Icon size={13} className="text-stone-400" />
        <span className="text-[11px] text-stone-500">{label}</span>
      </div>
      <p className="text-lg font-bold text-stone-900 tabular-nums">{value}</p>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="text-[10px] text-stone-400 block">{label}</span>
      <span className="text-[12px] font-semibold text-stone-700">{value}</span>
    </div>
  );
}

function ConversionBadge({ rate }: { rate: number }) {
  if (!rate && rate !== 0) return <span className="text-stone-300">–</span>;
  const pct = (rate * 100).toFixed(1);
  const color = rate >= 0.3 ? "bg-emerald-50 text-emerald-700" : rate >= 0.1 ? "bg-amber-50 text-amber-700" : "bg-stone-100 text-stone-500";
  return (
    <span className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold rounded tabular-nums ${color}`}>
      {pct}%
    </span>
  );
}

function EmptyState({ icon: Icon, text, subtext }: { icon: any; text: string; subtext?: string }) {
  return (
    <div className="text-center py-12 bg-stone-50 border border-stone-200 rounded-lg">
      <Icon size={32} className="mx-auto text-stone-400 mb-3" />
      <p className="text-sm text-stone-500">{text}</p>
      {subtext && <p className="text-[11px] text-stone-400 mt-1">{subtext}</p>}
    </div>
  );
}
