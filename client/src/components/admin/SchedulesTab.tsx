import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Plus,
  Edit,
  Trash2,
  Zap,
  Clock,
  Calendar,
  CheckCircle,
  AlertTriangle,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  BarChart3,
  XCircle,
  Play,
  Pause,
  FileText,
} from "lucide-react";
import { apiRequest, formatDateTime } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";

import { useTranslation } from "react-i18next";
interface ContentSchedule {
  id: string;
  name: string;
  frequency: string;
  keywords: string | null;
  categoryIds: string | null;
  targetAudience: string | null;
  tone: string | null;
  articleLength: string | null;
  publishImmediately: boolean;
  maxArticlesPerRun: number | null;
  isActive: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  createdAt: string;
}

interface ScheduleRun {
  id: string;
  scheduleId: string | null;
  status: string;
  articleId: string | null;
  keyword: string | null;
  categoryId: string | null;
  imageGenerated: boolean | null;
  errorMessage: string | null;
  startedAt: string;
  completedAt?: string | null;
  mode?: string | null;
  costEstimatedNok?: number | null;
  costActualNok?: number | null;
  qualityAvg?: number | null;
  imageQualityAvg?: number | null;
  manualEditsCount?: number | null;
  suggestionsGenerated?: Array<unknown> | null;
  suggestionsAccepted?: Array<unknown> | null;
}

const modeLabels: Record<string, string> = {
  scheduled: "Planlagt",
  manual: t("schedulesTab:kjoerNaa"),
  single: "Enkel",
  weekly: "Uke",
};

interface Category {
  id: string;
  name: string;
  slug: string;
}

const freqLabels: Record<string, string> = { daily: "Daglig", weekly: "Ukentlig", monthly: t("schedulesTab:maanedlig") };
const lengthLabels: Record<string, string> = { short: "Kort", medium: "Medium", long: "Lang" };

export function SchedulesTab() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<ContentSchedule | null>(null);
  const [expandedRunSchedule, setExpandedRunSchedule] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [frequency, setFrequency] = useState("daily");
  const [keywords, setKeywords] = useState("");
  const [targetAudience, setTargetAudience] = useState("");
  const [tone, setTone] = useState("");
  const [articleLength, setArticleLength] = useState("medium");
  const [publishImmediately, setPublishImmediately] = useState(false);
  const [maxArticlesPerRun, setMaxArticlesPerRun] = useState(1);
  const [isActive, setIsActive] = useState(true);

  const { data: schedules = [], isLoading } = useQuery<ContentSchedule[]>({
    queryKey: ["content-schedules"],
    queryFn: () => apiRequest<ContentSchedule[]>("/api/content-schedules"),
  });

  const { data: runs = [] } = useQuery<ScheduleRun[]>({
    queryKey: ["schedule-runs"],
    queryFn: () => apiRequest<ScheduleRun[]>("/api/schedule-runs?limit=50"),
  });

  const { data: categories = [] } = useQuery<Category[]>({
    queryKey: ["categories"],
    queryFn: () => apiRequest<Category[]>("/api/categories"),
  });

  const createMutation = useMutation({
    mutationFn: (data: Partial<ContentSchedule>) =>
      apiRequest("/api/content-schedules", { method: "POST", body: JSON.stringify(data) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["content-schedules"] });
      resetForm();
      toast({ title: "Plan opprettet" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<ContentSchedule> }) =>
      apiRequest(`/api/content-schedules/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["content-schedules"] });
      setEditingSchedule(null);
      resetForm();
      toast({ title: "Plan oppdatert" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/content-schedules/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["content-schedules"] });
      toast({ title: "Plan slettet" });
    },
  });

  const runNowMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ success: boolean; message: string }>(`/api/content-schedules/${id}/run`, { method: "POST" }),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["content-schedules"] });
      queryClient.invalidateQueries({ queryKey: ["schedule-runs"] });
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      toast({
        title: data.success ? data.message : "Feil: " + data.message,
        variant: data.success ? "default" : "destructive",
      });
    },
  });

  const resetForm = () => {
    setName(""); setFrequency("daily"); setKeywords(""); setTargetAudience("");
    setTone(""); setArticleLength("medium"); setPublishImmediately(false);
    setMaxArticlesPerRun(1); setIsActive(true); setShowCreateForm(false);
  };

  const handleSubmit = () => {
    const nextRunAt = new Date();
    nextRunAt.setHours(nextRunAt.getHours() + 1);
    const data = {
      name, frequency, keywords: keywords || null, categoryIds: null,
      targetAudience: targetAudience || null, tone: tone || null,
      articleLength, publishImmediately, maxArticlesPerRun, isActive,
      nextRunAt: nextRunAt.toISOString(),
    };
    if (editingSchedule) {
      updateMutation.mutate({ id: editingSchedule.id, data });
    } else {
      createMutation.mutate(data);
    }
  };

  const startEditing = (schedule: ContentSchedule) => {
    setEditingSchedule(schedule);
    setName(schedule.name); setFrequency(schedule.frequency);
    setKeywords(schedule.keywords || ""); setTargetAudience(schedule.targetAudience || "");
    setTone(schedule.tone || ""); setArticleLength(schedule.articleLength || "medium");
    setPublishImmediately(schedule.publishImmediately);
    setMaxArticlesPerRun(schedule.maxArticlesPerRun || 1);
    setIsActive(schedule.isActive); setShowCreateForm(true);
  };

  const runStats = useMemo(() => {
    const total = runs.length;
    const completed = runs.filter(r => r.status === "completed").length;
    const failed = runs.filter(r => r.status === "failed").length;
    const running = runs.filter(r => r.status === "running").length;
    const successRate = total > 0 ? Math.round((completed / total) * 100) : 0;
    return { total, completed, failed, running, successRate };
  }, [runs]);

  const getRunsForSchedule = (scheduleId: string) =>
    runs.filter(r => r.scheduleId === scheduleId);

  return (
    <div data-testid="panel-schedules-tab">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-bold text-stone-900">Planlagt innholdsproduksjon</h2>
          <p className="text-stone-500 text-sm mt-1">{t("schedulesTab:automatiskAiGenereringAvArtikler")}</p>
        </div>
        <Button
          onClick={() => { resetForm(); setShowCreateForm(true); }}
          className="bg-stone-900 hover:bg-stone-800 text-white rounded-none"
          data-testid="button-new-schedule"
        >
          <Plus size={16} className="mr-2" />
          Ny plan
        </Button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-0 border border-stone-200 divide-x divide-stone-200 bg-white mb-6" data-testid="schedule-run-stats">
        <div className="px-4 py-3">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
            <BarChart3 size={10} /> {t("schedulesTab:totaltKjoert")}
          </div>
          <p className="text-xl font-bold text-stone-900 mt-0.5">{runStats.total}</p>
        </div>
        <div className="px-4 py-3">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
            <CheckCircle size={10} /> Suksessrate
          </div>
          <p className={`text-xl font-bold mt-0.5 ${runStats.successRate >= 80 ? "text-[#D4AF37]" : runStats.successRate >= 50 ? "text-stone-500" : "text-stone-500"}`}>
            {runStats.successRate}%
          </p>
        </div>
        <div className="px-4 py-3">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
            <XCircle size={10} /> Feilede
          </div>
          <p className={`text-xl font-bold mt-0.5 ${runStats.failed > 0 ? "text-stone-500" : "text-stone-900"}`}>{runStats.failed}</p>
        </div>
        <div className="px-4 py-3">
          <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
            <RefreshCw size={10} /> {t("schedulesTab:aktiveNaa")}
          </div>
          <p className="text-xl font-bold text-stone-900 mt-0.5">{runStats.running}</p>
        </div>
      </div>

      {(showCreateForm || editingSchedule) && (
        <div className="border border-stone-200 bg-white p-6 mb-6">
          <h3 className="font-medium text-stone-900 mb-4">
            {editingSchedule ? t("schedulesTab:redigerPlan") : "Opprett ny plan"}
          </h3>
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-stone-600 mb-1.5">Navn</label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="f.eks. Daglig artikkel om hudpleie" className="rounded-none border-stone-200" data-testid="input-schedule-name" />
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-600 mb-1.5">Frekvens</label>
              <Select value={frequency} onValueChange={setFrequency}>
                <SelectTrigger className="rounded-none border-stone-200" data-testid="select-schedule-frequency"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="daily">Daglig</SelectItem>
                  <SelectItem value="weekly">Ukentlig</SelectItem>
                  <SelectItem value="monthly">{t("schedulesTab:maanedlig")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-stone-600 mb-1.5">{t("schedulesTab:soekeordKommaseparert")}</label>
              <Textarea value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="betakaroten fordeler, hudpleie sol, naturlig brunfarge" rows={2} className="rounded-none border-stone-200" data-testid="input-schedule-keywords" />
              <p className="text-[11px] text-stone-500 mt-1">{t("schedulesTab:systemetVelgerTilfeldigFraDisse")}</p>
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-600 mb-1.5">{t("schedulesTab:maalgruppe")}</label>
              <Input value={targetAudience} onChange={(e) => setTargetAudience(e.target.value)} placeholder={t("schedulesTab:fEksKvinner2545")} className="rounded-none border-stone-200" data-testid="input-schedule-audience" />
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-600 mb-1.5">Tone</label>
              <Input value={tone} onChange={(e) => setTone(e.target.value)} placeholder="f.eks. profesjonell, vennlig" className="rounded-none border-stone-200" data-testid="input-schedule-tone" />
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-600 mb-1.5">Artikkellengde</label>
              <Select value={articleLength} onValueChange={setArticleLength}>
                <SelectTrigger className="rounded-none border-stone-200" data-testid="select-schedule-length"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="short">Kort (800–1 200 ord)</SelectItem>
                  <SelectItem value="medium">Medium (1 500–2 000 ord)</SelectItem>
                  <SelectItem value="long">Lang (2 500–3 500 ord)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-600 mb-1.5">{t("schedulesTab:maksArtiklerPerKjoering")}</label>
              <Input type="number" value={maxArticlesPerRun} onChange={(e) => setMaxArticlesPerRun(parseInt(e.target.value) || 1)} min={1} max={5} className="rounded-none border-stone-200" data-testid="input-schedule-max-articles" />
            </div>
            <div className="flex items-center gap-6">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={publishImmediately} onChange={(e) => setPublishImmediately(e.target.checked)} className="rounded border-stone-300" data-testid="checkbox-publish-immediately" />
                <span className="text-sm text-stone-700">Publiser umiddelbart</span>
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="rounded border-stone-300" data-testid="checkbox-schedule-active" />
                <span className="text-sm text-stone-700">Aktiv</span>
              </label>
            </div>
          </div>
          <div className="flex gap-3 mt-6">
            <Button onClick={handleSubmit} disabled={!name.trim()} className="bg-stone-900 hover:bg-stone-800 text-white rounded-none" data-testid="button-save-schedule">
              {editingSchedule ? t("schedulesTab:lagreEndringer") : "Opprett plan"}
            </Button>
            <Button variant="outline" className="rounded-none border-stone-200" onClick={() => { resetForm(); setEditingSchedule(null); }} data-testid="button-cancel-schedule">
              {t("schedulesTab:avbryt")}
            </Button>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="text-center py-16 text-stone-500">Laster planer...</div>
      ) : schedules.length === 0 ? (
        <div className="text-center py-16 border border-stone-200 bg-white">
          <Calendar size={40} className="mx-auto text-stone-500 mb-3" />
          <h3 className="font-medium text-stone-700 mb-1">Ingen planer opprettet</h3>
          <p className="text-sm text-stone-500">{t("schedulesTab:opprettEnPlanForAa")}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {schedules.map((schedule) => {
            const scheduleRuns = getRunsForSchedule(schedule.id);
            const lastRun = scheduleRuns[0];
            const failedRuns = scheduleRuns.filter(r => r.status === "failed");
            const completedRuns = scheduleRuns.filter(r => r.status === "completed");
            const isExpanded = expandedRunSchedule === schedule.id;

            return (
              <div key={schedule.id} className="border border-stone-200 bg-white" data-testid={`schedule-item-${schedule.id}`}>
                <div className="p-4 flex items-start justify-between">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <h4 className="font-medium text-stone-900">{schedule.name}</h4>
                      {schedule.isActive ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-stone-50 text-stone-700 text-[10px] font-semibold">
                          <Play size={9} /> Aktiv
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-stone-100 text-stone-500 text-[10px] font-semibold">
                          <Pause size={9} /> Inaktiv
                        </span>
                      )}
                      {failedRuns.length > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-stone-50 text-stone-500 text-[10px] font-semibold">
                          <AlertTriangle size={9} /> {failedRuns.length} feil
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-4 text-sm text-stone-500">
                      <span>{freqLabels[schedule.frequency] || schedule.frequency}</span>
                      <span className="text-stone-500">•</span>
                      <span>{lengthLabels[schedule.articleLength || "medium"]} artikkel</span>
                      <span className="text-stone-500">•</span>
                      <span>{completedRuns.length} generert</span>
                    </div>
                    {schedule.keywords && (
                      <div className="flex flex-wrap gap-1 mt-2">
                        {schedule.keywords.split(",").slice(0, 5).map((kw, i) => (
                          <span key={i} className="text-[10px] bg-stone-100 text-stone-600 px-1.5 py-0.5">{kw.trim()}</span>
                        ))}
                        {schedule.keywords.split(",").length > 5 && (
                          <span className="text-[10px] text-stone-500">+{schedule.keywords.split(",").length - 5} til</span>
                        )}
                      </div>
                    )}
                    <div className="flex items-center gap-4 mt-2 text-xs text-stone-500">
                      <span className="flex items-center gap-1">
                        <Clock size={10} />
                        Neste: {schedule.nextRunAt ? formatDateTime(schedule.nextRunAt) : "—"}
                      </span>
                      {schedule.lastRunAt && (
                        <span className="flex items-center gap-1">
                          Siste: {formatDateTime(schedule.lastRunAt)}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      size="sm" variant="outline"
                      className="rounded-none h-8 px-2 border-stone-200"
                      onClick={() => runNowMutation.mutate(schedule.id)}
                      disabled={runNowMutation.isPending}
                      title={t("schedulesTab:kjoerNaa")}
                      data-testid={`button-run-${schedule.id}`}
                    >
                      {runNowMutation.isPending ? <RefreshCw size={14} className="animate-spin" /> : <Zap size={14} />}
                    </Button>
                    <Button size="sm" variant="ghost" className="rounded-none h-8 px-2" onClick={() => startEditing(schedule)} data-testid={`button-edit-${schedule.id}`}>
                      <Edit size={14} />
                    </Button>
                    <Button
                      size="sm" variant="ghost"
                      className="rounded-none h-8 px-2 text-stone-500 hover:text-stone-500"
                      onClick={() => { if (confirm("Slette denne planen?")) deleteMutation.mutate(schedule.id); }}
                      data-testid={`button-delete-${schedule.id}`}
                    >
                      <Trash2 size={14} />
                    </Button>
                    <Button
                      size="sm" variant="ghost"
                      className="rounded-none h-8 px-2"
                      onClick={() => setExpandedRunSchedule(isExpanded ? null : schedule.id)}
                    >
                      {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </Button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-stone-200 px-4 pb-4">
                    <div className="py-3">
                      <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider mb-3">{t("schedulesTab:kjoerehistorikk")}</p>
                      {scheduleRuns.length === 0 ? (
                        <p className="text-sm text-stone-500 italic">{t("schedulesTab:ingenKjoeringerEnnaa")}</p>
                      ) : (
                        <div className="space-y-1.5">
                          {scheduleRuns.slice(0, 15).map(run => (
                            <RunItem key={run.id} run={run} />
                          ))}
                          {scheduleRuns.length > 15 && (
                            <p className="text-xs text-stone-500 pt-1">+ {scheduleRuns.length - 15} {t("schedulesTab:eldreKjoeringer")}</p>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {runs.length > 0 && (
        <div className="mt-8 border border-stone-200 bg-white p-5">
          <h3 className="text-sm font-medium text-stone-700 mb-4 flex items-center gap-2">
            <Clock size={15} className="text-stone-500" />
            {t("schedulesTab:sisteKjoeringerAllePlaner")}
          </h3>
          <div className="space-y-1.5">
            {runs.slice(0, 20).map(run => {
              const schedule = schedules.find(s => s.id === run.scheduleId);
              return (
                <RunItem key={run.id} run={run} scheduleName={schedule?.name} />
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function RunItem({ run, scheduleName }: { run: ScheduleRun; scheduleName?: string }) {
  const [showError, setShowError] = useState(false);

  const cost = run.costActualNok ?? run.costEstimatedNok ?? null;
  const costLabel = cost != null ? `${cost} kr${run.costActualNok == null && run.costEstimatedNok != null ? " (est.)" : ""}` : null;
  const editsCount = run.manualEditsCount ?? 0;
  const suggGen = run.suggestionsGenerated?.length ?? 0;
  const suggAcc = run.suggestionsAccepted?.length ?? 0;

  return (
    <div className={`flex items-start gap-3 p-2.5 border transition-colors ${
      run.status === "failed" ? "border-stone-100 bg-stone-50/30" :
      run.status === "running" ? "border-stone-100 bg-stone-50/30" :
      "border-stone-100 bg-stone-50/30"
    }`} data-testid={`run-item-${run.id}`}>
      <div className="mt-0.5 shrink-0">
        {run.status === "completed" && <CheckCircle size={14} className="text-[#D4AF37]" />}
        {run.status === "failed" && <XCircle size={14} className="text-stone-500" />}
        {run.status === "running" && <RefreshCw size={14} className="text-stone-400 animate-spin" />}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-medium text-stone-800">{run.keyword || t("schedulesTab:ukjentSoekeord")}</span>
          {run.mode && (
            <span className="text-[10px] text-stone-600 bg-stone-100 px-1.5 py-0.5" data-testid={`badge-mode-${run.id}`}>
              {modeLabels[run.mode] ?? run.mode}
            </span>
          )}
          {scheduleName && <span className="text-[10px] text-stone-500 bg-stone-100 px-1.5 py-0.5">{scheduleName}</span>}
          {run.status === "completed" && run.articleId && (
            <span className="text-[10px] text-[#D4AF37] bg-stone-50 px-1.5 py-0.5 flex items-center gap-0.5">
              <FileText size={9} /> Artikkel opprettet
            </span>
          )}
          {run.status === "failed" && (
            <button
              onClick={() => setShowError(!showError)}
              className="text-[10px] text-stone-500 bg-stone-50 px-1.5 py-0.5 hover:bg-stone-100 transition-colors flex items-center gap-0.5"
              data-testid={`button-show-error-${run.id}`}
            >
              <AlertTriangle size={9} /> {showError ? "Skjul feil" : "Vis feil"}
            </button>
          )}
        </div>
        <p className="text-[11px] text-stone-500 mt-0.5">{formatDateTime(run.startedAt)}</p>
        {(run.qualityAvg != null || run.imageQualityAvg != null || costLabel || editsCount > 0 || suggGen > 0) && (
          <div className="flex items-center gap-3 flex-wrap mt-1.5 text-[11px] text-stone-600">
            {run.qualityAvg != null && (
              <span data-testid={`run-quality-${run.id}`}>
                Kvalitet <strong className="text-stone-800">{run.qualityAvg}</strong>
              </span>
            )}
            {run.imageQualityAvg != null && (
              <span data-testid={`run-image-quality-${run.id}`}>
                Bilde <strong className="text-stone-800">{run.imageQualityAvg}</strong>
              </span>
            )}
            {costLabel && (
              <span data-testid={`run-cost-${run.id}`}>
                Kost <strong className="text-stone-800">{costLabel}</strong>
              </span>
            )}
            {editsCount > 0 && (
              <span data-testid={`run-edits-${run.id}`}>
                Redigeringer <strong className="text-stone-800">{editsCount}</strong>
              </span>
            )}
            {suggGen > 0 && (
              <span data-testid={`run-suggestions-${run.id}`}>
                Forslag <strong className="text-stone-800">{suggAcc}/{suggGen}</strong>
              </span>
            )}
          </div>
        )}
        {showError && run.errorMessage && (
          <div className="mt-2 p-2.5 bg-stone-50 border border-stone-200 text-xs text-stone-600 font-mono whitespace-pre-wrap break-all" data-testid={`error-detail-${run.id}`}>
            {run.errorMessage}
          </div>
        )}
      </div>
    </div>
  );
}
