import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import { motion, AnimatePresence } from "framer-motion";
import {
  UsersRound,
  Plus,
  Trash2,
  Play,
  Eye,
  RefreshCw,
  ChevronDown,
  CheckCircle,
  XCircle,
  Clock,
  Settings2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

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

const fieldOptions = [
  { value: "city", label: "By" },
  { value: "country", label: "Land" },
  { value: "utm_source", label: "UTM-kilde" },
  { value: "utm_medium", label: "UTM-medium" },
  { value: "utm_campaign", label: "UTM-kampanje" },
  { value: "subscription_type", label: "Abonnementstype" },
  { value: "order_value", label: "Ordreverdi (øre)" },
  { value: "created_at", label: "Bestillingsdato" },
  { value: "fraud_score", label: "Svindelscore" },
  { value: "status", label: "Ordrestatus" },
  { value: "email", label: "E-post" },
  { value: "phone", label: "Telefon" },
];

const operatorOptions = [
  { value: "equals", label: "er lik" },
  { value: "not_equals", label: "er ikke lik" },
  { value: "contains", label: "inneholder" },
  { value: "greater_than", label: "større enn" },
  { value: "less_than", label: "mindre enn" },
  { value: "in_last_days", label: "siste X dager" },
  { value: "is_not_null", label: "har verdi" },
];

const platformOptions = [
  { value: "meta", label: "Meta (Facebook/Instagram)" },
  { value: "google", label: "Google Ads" },
  { value: "tiktok", label: "TikTok" },
  { value: "snapchat", label: "Snapchat" },
];

export function AudiencesTab() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [createOpen, setCreateOpen] = useState(false);
  const [previewSegmentId, setPreviewSegmentId] = useState<string | null>(null);
  const [syncSegmentId, setSyncSegmentId] = useState<string | null>(null);
  const [syncPlatform, setSyncPlatform] = useState("meta");
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newMatch, setNewMatch] = useState<"all" | "any">("all");
  const [newConditions, setNewConditions] = useState<Rule[]>([
    { field: "city", operator: "equals", value: "" },
  ]);
  const [newPlatforms, setNewPlatforms] = useState<string[]>(["meta"]);
  const [newFrequency, setNewFrequency] = useState("daily");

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

  const resetForm = () => {
    setNewName("");
    setNewDescription("");
    setNewMatch("all");
    setNewConditions([{ field: "city", operator: "equals", value: "" }]);
    setNewPlatforms(["meta"]);
    setNewFrequency("daily");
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
    });
  };

  return (
    <div className="space-y-6" data-testid="audiences-tab">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-stone-900">Målgrupper og segmenter</h2>
          <p className="text-sm text-stone-500">Bygg segmenter og eksporter til annonseplattformer</p>
        </div>
        <Button size="sm" onClick={() => setCreateOpen(true)} data-testid="button-create-segment">
          <Plus size={14} className="mr-1.5" />
          Nytt segment
        </Button>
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
      ) : segments?.length === 0 ? (
        <div className="text-center py-12 bg-stone-50 border border-stone-200 rounded-lg">
          <UsersRound size={32} className="mx-auto text-stone-300 mb-3" />
          <p className="text-sm text-stone-500">Ingen segmenter opprettet ennå</p>
          <p className="text-[11px] text-stone-400 mt-1">Opprett et segment for å starte retargeting</p>
        </div>
      ) : (
        <div className="space-y-3">
          {segments?.map(seg => (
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
                  </div>
                  {seg.description && <p className="text-[11px] text-stone-500 mt-0.5">{seg.description}</p>}
                  <div className="flex items-center gap-4 mt-2 text-[11px] text-stone-400">
                    <span>~{seg.estimatedSize} kunder</span>
                    <span>{seg.platforms?.join(", ") || "Ingen plattform"}</span>
                    <span>Frekvens: {seg.syncFrequency}</span>
                    {seg.lastSyncAt && <span>Siste sync: {new Date(seg.lastSyncAt).toLocaleDateString("nb-NO")}</span>}
                  </div>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {(seg.rules as SegmentRules)?.conditions?.map((c, i) => (
                      <span key={i} className="inline-flex items-center px-2 py-0.5 bg-stone-100 text-stone-600 text-[10px] rounded">
                        {fieldOptions.find(f => f.value === c.field)?.label || c.field} {operatorOptions.find(o => o.value === c.operator)?.label || c.operator} {c.value || "—"}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 ml-3 flex-shrink-0">
                  <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => setPreviewSegmentId(seg.id)} data-testid={`button-preview-${seg.id}`}>
                    <Eye size={13} className="text-stone-400" />
                  </Button>
                  <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => setSyncSegmentId(seg.id)} data-testid={`button-sync-${seg.id}`}>
                    <Play size={13} className="text-stone-400" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 w-7 p-0"
                    onClick={() => toggleMutation.mutate({ id: seg.id, isActive: !seg.isActive })}
                    data-testid={`button-toggle-${seg.id}`}
                  >
                    <Settings2 size={13} className={seg.isActive ? "text-emerald-500" : "text-stone-300"} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 w-7 p-0 text-stone-400 hover:text-red-500"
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
                {syncRuns.slice(0, 15).map(run => (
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
                    <td className="text-right py-2 text-[11px] text-stone-400">{new Date(run.startedAt).toLocaleDateString("nb-NO")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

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
                      <SelectTrigger className="h-8 text-xs w-32" data-testid={`select-field-${idx}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {fieldOptions.map(f => <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>)}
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
                        placeholder="Verdi"
                        className="h-8 text-xs flex-1"
                        data-testid={`input-value-${idx}`}
                      />
                    )}
                    {newConditions.length > 1 && (
                      <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => removeCondition(idx)} data-testid={`button-remove-rule-${idx}`}>
                        <Trash2 size={12} className="text-stone-400" />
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
                          <td className="py-1.5 text-stone-400 font-mono">{p.phoneHash?.slice(0, 10) || "–"}…</td>
                          <td className="text-right py-1.5 tabular-nums text-stone-600">{p.orders}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-stone-400 text-center py-4">Ingen data</p>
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
