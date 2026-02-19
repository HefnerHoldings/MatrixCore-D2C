import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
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
} from "lucide-react";
import { apiRequest, formatDateTime } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";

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
  scheduleId: string;
  status: string;
  articleId: string | null;
  keyword: string | null;
  categoryId: string | null;
  imageGenerated: boolean | null;
  errorMessage: string | null;
  startedAt: string;
}

interface Category {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  content: string | null;
  parentId: string | null;
  sortOrder: number | null;
  showInNav: boolean | null;
  metaTitle: string | null;
  metaDescription: string | null;
  ogImage: string | null;
  template: string | null;
}

export function SchedulesTab() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<ContentSchedule | null>(null);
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
    queryFn: () => apiRequest<ScheduleRun[]>("/api/schedule-runs?limit=20"),
  });

  const { data: categories = [] } = useQuery<Category[]>({
    queryKey: ["categories"],
    queryFn: () => apiRequest<Category[]>("/api/categories"),
  });

  const createMutation = useMutation({
    mutationFn: (data: Partial<ContentSchedule>) =>
      apiRequest("/api/content-schedules", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["content-schedules"] });
      resetForm();
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<ContentSchedule> }) =>
      apiRequest(`/api/content-schedules/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["content-schedules"] });
      setEditingSchedule(null);
      resetForm();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/content-schedules/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["content-schedules"] });
    },
  });

  const runNowMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ success: boolean; message: string }>(`/api/content-schedules/${id}/run`, { method: "POST" }),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["content-schedules"] });
      queryClient.invalidateQueries({ queryKey: ["schedule-runs"] });
      queryClient.invalidateQueries({ queryKey: ["articles"] });
      if (data.success) {
        toast({ title: data.message });
      } else {
        toast({ title: "Feil: " + data.message, variant: "destructive" });
      }
    },
  });

  const resetForm = () => {
    setName("");
    setFrequency("daily");
    setKeywords("");
    setTargetAudience("");
    setTone("");
    setArticleLength("medium");
    setPublishImmediately(false);
    setMaxArticlesPerRun(1);
    setIsActive(true);
    setShowCreateForm(false);
  };

  const handleSubmit = () => {
    const nextRunAt = new Date();
    nextRunAt.setHours(nextRunAt.getHours() + 1);

    const data = {
      name,
      frequency,
      keywords: keywords || null,
      categoryIds: null,
      targetAudience: targetAudience || null,
      tone: tone || null,
      articleLength,
      publishImmediately,
      maxArticlesPerRun,
      isActive,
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
    setName(schedule.name);
    setFrequency(schedule.frequency);
    setKeywords(schedule.keywords || "");
    setTargetAudience(schedule.targetAudience || "");
    setTone(schedule.tone || "");
    setArticleLength(schedule.articleLength || "medium");
    setPublishImmediately(schedule.publishImmediately);
    setMaxArticlesPerRun(schedule.maxArticlesPerRun || 1);
    setIsActive(schedule.isActive);
    setShowCreateForm(true);
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <div className="flex items-center justify-between mb-8">
        <h2 className="text-2xl font-serif text-[#1C1C1C]">Planlagt innholdsproduksjon</h2>
        <Button
          onClick={() => {
            resetForm();
            setShowCreateForm(true);
          }}
          className="bg-[#D4AF37] hover:bg-[#C4A030] text-black"
          data-testid="button-new-schedule"
        >
          <Plus size={16} className="mr-2" />
          Ny plan
        </Button>
      </div>

      {(showCreateForm || editingSchedule) && (
        <div className="bg-white rounded-xl p-6 shadow-sm mb-8">
          <h3 className="font-medium text-[#1C1C1C] mb-4">
            {editingSchedule ? "Rediger plan" : "Opprett ny plan"}
          </h3>
          
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-2">Navn</label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="f.eks. Daglig artikkel om hudpleie"
                data-testid="input-schedule-name"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-stone-700 mb-2">Frekvens</label>
              <Select value={frequency} onValueChange={setFrequency}>
                <SelectTrigger data-testid="select-schedule-frequency">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="daily">Daglig</SelectItem>
                  <SelectItem value="weekly">Ukentlig</SelectItem>
                  <SelectItem value="monthly">Månedlig</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-stone-700 mb-2">
                Søkeord (kommaseparert)
              </label>
              <Textarea
                value={keywords}
                onChange={(e) => setKeywords(e.target.value)}
                placeholder="betakaroten fordeler, hudpleie sol, naturlig brunfarge"
                rows={2}
                data-testid="input-schedule-keywords"
              />
              <p className="text-xs text-stone-400 mt-1">
                Systemet velger tilfeldig fra disse søkeordene for hver artikkel
              </p>
            </div>

            <div>
              <label className="block text-sm font-medium text-stone-700 mb-2">Målgruppe</label>
              <Input
                value={targetAudience}
                onChange={(e) => setTargetAudience(e.target.value)}
                placeholder="f.eks. kvinner 25-45 år"
                data-testid="input-schedule-audience"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-stone-700 mb-2">Tone</label>
              <Input
                value={tone}
                onChange={(e) => setTone(e.target.value)}
                placeholder="f.eks. profesjonell, vennlig"
                data-testid="input-schedule-tone"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-stone-700 mb-2">Artikkellengde</label>
              <Select value={articleLength} onValueChange={setArticleLength}>
                <SelectTrigger data-testid="select-schedule-length">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="short">Kort (300-500 ord)</SelectItem>
                  <SelectItem value="medium">Medium (500-800 ord)</SelectItem>
                  <SelectItem value="long">Lang (800-1200 ord)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <label className="block text-sm font-medium text-stone-700 mb-2">
                Maks artikler per kjøring
              </label>
              <Input
                type="number"
                value={maxArticlesPerRun}
                onChange={(e) => setMaxArticlesPerRun(parseInt(e.target.value) || 1)}
                min={1}
                max={5}
                data-testid="input-schedule-max-articles"
              />
            </div>

            <div className="flex items-center gap-4">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={publishImmediately}
                  onChange={(e) => setPublishImmediately(e.target.checked)}
                  className="rounded border-stone-300"
                  data-testid="checkbox-publish-immediately"
                />
                <span className="text-sm text-stone-700">Publiser umiddelbart</span>
              </label>

              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="rounded border-stone-300"
                  data-testid="checkbox-schedule-active"
                />
                <span className="text-sm text-stone-700">Aktiv</span>
              </label>
            </div>
          </div>

          <div className="flex gap-3 mt-6">
            <Button
              onClick={handleSubmit}
              disabled={!name.trim()}
              className="bg-[#D4AF37] hover:bg-[#C4A030] text-black"
              data-testid="button-save-schedule"
            >
              {editingSchedule ? "Lagre endringer" : "Opprett plan"}
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                resetForm();
                setEditingSchedule(null);
              }}
              data-testid="button-cancel-schedule"
            >
              Avbryt
            </Button>
          </div>
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-8">
        <div className="bg-white rounded-xl p-6 shadow-sm">
          <h3 className="font-medium text-[#1C1C1C] mb-4 flex items-center gap-2">
            <Calendar size={18} className="text-[#D4AF37]" />
            Aktive planer
          </h3>

          {isLoading ? (
            <div className="animate-pulse space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-16 bg-stone-100 rounded-lg" />
              ))}
            </div>
          ) : schedules.length === 0 ? (
            <p className="text-stone-400 text-sm italic">Ingen planer opprettet ennå</p>
          ) : (
            <div className="space-y-3">
              {schedules.map((schedule) => (
                <div
                  key={schedule.id}
                  className="border border-stone-200 rounded-lg p-4"
                  data-testid={`schedule-item-${schedule.id}`}
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="font-medium text-[#1C1C1C]">{schedule.name}</h4>
                        {schedule.isActive ? (
                          <span className="px-2 py-0.5 bg-green-100 text-green-700 rounded text-xs">
                            Aktiv
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 bg-stone-100 text-stone-500 rounded text-xs">
                            Inaktiv
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-stone-500 mt-1">
                        {schedule.frequency === "daily" && "Daglig"}
                        {schedule.frequency === "weekly" && "Ukentlig"}
                        {schedule.frequency === "monthly" && "Månedlig"}
                        {" • "}
                        {schedule.articleLength === "short" && "Kort"}
                        {schedule.articleLength === "medium" && "Medium"}
                        {schedule.articleLength === "long" && "Lang"} artikkel
                      </p>
                      {schedule.keywords && (
                        <p className="text-xs text-stone-400 mt-1 truncate max-w-xs">
                          Søkeord: {schedule.keywords}
                        </p>
                      )}
                      <p className="text-xs text-stone-400 mt-1">
                        Neste kjøring: {formatDateTime(schedule.nextRunAt)}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => runNowMutation.mutate(schedule.id)}
                        disabled={runNowMutation.isPending}
                        title="Kjør nå"
                        data-testid={`button-run-${schedule.id}`}
                      >
                        <Zap size={16} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => startEditing(schedule)}
                        data-testid={`button-edit-${schedule.id}`}
                      >
                        <Edit size={16} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          if (confirm("Slette denne planen?")) {
                            deleteMutation.mutate(schedule.id);
                          }
                        }}
                        className="text-red-500 hover:text-red-600"
                        data-testid={`button-delete-${schedule.id}`}
                      >
                        <Trash2 size={16} />
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl p-6 shadow-sm">
          <h3 className="font-medium text-[#1C1C1C] mb-4 flex items-center gap-2">
            <Clock size={18} className="text-[#D4AF37]" />
            Siste kjøringer
          </h3>

          {runs.length === 0 ? (
            <p className="text-stone-400 text-sm italic">Ingen kjøringer ennå</p>
          ) : (
            <div className="space-y-2">
              {runs.map((run) => (
                <div
                  key={run.id}
                  className="flex items-center justify-between py-2 border-b border-stone-100 last:border-0"
                >
                  <div>
                    <p className="text-sm font-medium text-stone-700">
                      {run.keyword || "Ukjent søkeord"}
                    </p>
                    <p className="text-xs text-stone-400">{formatDateTime(run.startedAt)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {run.status === "completed" && (
                      <span className="px-2 py-0.5 bg-green-100 text-green-700 rounded text-xs flex items-center gap-1">
                        <CheckCircle size={12} /> Fullført
                      </span>
                    )}
                    {run.status === "failed" && (
                      <span className="px-2 py-0.5 bg-red-100 text-red-700 rounded text-xs flex items-center gap-1">
                        <AlertTriangle size={12} /> Feilet
                      </span>
                    )}
                    {run.status === "running" && (
                      <span className="px-2 py-0.5 bg-blue-100 text-blue-700 rounded text-xs flex items-center gap-1">
                        <RefreshCw size={12} className="animate-spin" /> Kjører
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}
