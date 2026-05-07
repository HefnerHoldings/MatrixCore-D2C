import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest, formatDateShort } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import { motion } from "framer-motion";
import {
  Brain,
  Plus,
  Pencil,
  Trash2,
  Power,
  MessageSquare,
  XCircle,
  FileEdit,
  TrendingUp,
  BookOpen,
  HelpCircle,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Slider } from "@/components/ui/slider";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { useTranslation } from "react-i18next";
interface AiFeedbackRule {
  id: string;
  rule: string;
  sourceType: string | null;
  sourceId: string | null;
  category: string | null;
  weight: number;
  isActive: boolean;
  createdAt: string;
}

const categoryColors: Record<string, string> = {
  tone: "bg-stone-100 text-stone-700",
  structure: "bg-stone-100 text-stone-700",
  content: "bg-stone-100 text-stone-700",
  images: "bg-stone-100 text-stone-600",
  seo: "bg-stone-100 text-stone-600",
};

const categoryLabels: Record<string, string> = {
  tone: "Tone",
  structure: "Struktur",
  content: "Innhold",
  images: "Bilder",
  seo: "SEO",
};

const sourceLabels: Record<string, string> = {
  manual: "Manuell",
  review_comment: "Vurdering",
  rejection: "Avvisning",
  edit: "Redigering",
  performance: "Ytelse",
  run_suggestion: "Kjøring",
};

function SourceIcon({ type }: { type: string | null }) {
  switch (type) {
    case "review_comment":
      return <MessageSquare size={13} className="text-stone-500" />;
    case "rejection":
      return <XCircle size={13} className="text-stone-500" />;
    case "edit":
      return <FileEdit size={13} className="text-stone-500" />;
    case "performance":
      return <TrendingUp size={13} className="text-[#D4AF37]" />;
    case "run_suggestion":
      return <Zap size={13} className="text-[#D4AF37]" />;
    default:
      return <BookOpen size={13} className="text-stone-500" />;
  }
}

function shortRunId(id: string): string {
  if (!id) return "";
  return id.length > 6 ? id.slice(0, 6) : id;
}

export function AiMemoryTab() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<AiFeedbackRule | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);

  const [formRule, setFormRule] = useState("");
  const [formCategory, setFormCategory] = useState("tone");
  const [formWeight, setFormWeight] = useState(5);
  const [formSourceType, setFormSourceType] = useState("manual");

  const [inlineEditId, setInlineEditId] = useState<string | null>(null);
  const [inlineEditRule, setInlineEditRule] = useState("");
  const [inlineEditWeight, setInlineEditWeight] = useState(5);

  const { data: rules, isLoading } = useQuery<AiFeedbackRule[]>({
    queryKey: ["ai-memory-rules"],
    queryFn: () => apiRequest<AiFeedbackRule[]>("/api/admin/ai-memory/rules"),
    retry: 1,
  });

  const addMutation = useMutation({
    mutationFn: (data: { rule: string; category: string; weight: number; sourceType: string }) =>
      apiRequest("/api/admin/ai-memory/rules", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ai-memory-rules"] });
      closeDialog();
      toast({ title: "Regel lagt til" });
    },
    onError: () => {
      toast({ title: "Kunne ikke legge til regel", variant: "destructive" });
    },
  });

  const editMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<AiFeedbackRule> }) =>
      apiRequest(`/api/admin/ai-memory/rules/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ai-memory-rules"] });
      closeDialog();
      setInlineEditId(null);
      toast({ title: "Regel oppdatert" });
    },
    onError: () => {
      toast({ title: "Kunne ikke oppdatere regel", variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/admin/ai-memory/rules/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ai-memory-rules"] });
      setDeleteConfirmId(null);
      toast({ title: "Regel slettet" });
    },
    onError: () => {
      toast({ title: "Kunne ikke slette regel", variant: "destructive" });
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiRequest(`/api/admin/ai-memory/rules/${id}`, {
        method: "PUT",
        body: JSON.stringify({ isActive }),
      }),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ["ai-memory-rules"] });
      toast({ title: vars.isActive ? "Regel aktivert" : "Regel deaktivert" });
    },
    onError: () => {
      toast({ title: "Kunne ikke oppdatere status", variant: "destructive" });
    },
  });

  const closeDialog = () => {
    setDialogOpen(false);
    setEditingRule(null);
    setFormRule("");
    setFormCategory("tone");
    setFormWeight(5);
    setFormSourceType("manual");
  };

  const openAddDialog = () => {
    setEditingRule(null);
    setFormRule("");
    setFormCategory("tone");
    setFormWeight(5);
    setFormSourceType("manual");
    setDialogOpen(true);
  };

  const openEditDialog = (rule: AiFeedbackRule) => {
    setEditingRule(rule);
    setFormRule(rule.rule);
    setFormCategory(rule.category || "tone");
    setFormWeight(rule.weight);
    setFormSourceType(rule.sourceType || "manual");
    setDialogOpen(true);
  };

  const handleSave = () => {
    const data = {
      rule: formRule,
      category: formCategory,
      weight: formWeight,
      sourceType: formSourceType,
    };
    if (editingRule) {
      editMutation.mutate({ id: editingRule.id, data });
    } else {
      addMutation.mutate(data);
    }
  };

  const startInlineEdit = (rule: AiFeedbackRule) => {
    setInlineEditId(rule.id);
    setInlineEditRule(rule.rule);
    setInlineEditWeight(rule.weight);
  };

  const saveInlineEdit = () => {
    if (!inlineEditId) return;
    editMutation.mutate({
      id: inlineEditId,
      data: { rule: inlineEditRule, weight: inlineEditWeight },
    });
  };

  const activeRules = rules?.filter((r) => r.isActive) || [];
  const uniqueCategories = new Set(rules?.map((r) => r.category).filter(Boolean));

  return (
    <div className="space-y-6" data-testid="ai-memory-tab">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-serif text-[#1C1C1C]" data-testid="text-ai-memory-title">
            AI-minne
          </h2>
          <p className="text-sm text-stone-500 mt-1">
            Komprimerte regler fra tilbakemeldinger som forbedrer artikkelkvaliteten over tid
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0"
            onClick={() => setShowHelp(!showHelp)}
            data-testid="button-help"
          >
            <HelpCircle size={16} className="text-stone-500" />
          </Button>
          <Button
            onClick={openAddDialog}
            className="flex items-center gap-2 bg-[#D4AF37] hover:bg-[#C4A030] text-black font-medium px-4 py-2"
            data-testid="button-add-rule"
          >
            <Plus size={18} />
            Legg til regel
          </Button>
        </div>
      </div>

      {showHelp && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-stone-50 border border-stone-200 p-5"
          data-testid="help-text"
        >
          <h3 className="text-sm font-semibold text-stone-800 mb-2 flex items-center gap-2">
            <Brain size={16} />
            Tre lag med AI-hukommelse
          </h3>
          <div className="space-y-2 text-sm text-stone-700">
            <p>
              <strong>1. Permanent stilguide</strong> — Grunnleggende regler for tone, merkevarestemme og skrivestil som aldri endres.
            </p>
            <p>
              <strong>2. Episodiske tilbakemeldingsregler (denne fanen)</strong> — Komprimerte regler utledet fra redaksjonelle tilbakemeldinger, avvisninger og redigeringer. Disse forbedrer AI-en over tid.
            </p>
            <p>
              <strong>{"3. Ytelsesbasert læring"}</strong> — {"Automatiske justeringer basert på hvilke artikler som presterer best (visninger, engasjement, konvertering)."}
            </p>
          </div>
        </motion.div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-px bg-stone-200 border border-stone-200">
        <div className="bg-white p-5" data-testid="stat-total-rules">
          <p className="text-xs font-medium text-stone-500 uppercase tracking-wider">Total regler</p>
          <p className="text-2xl font-serif text-[#1C1C1C] mt-1">{rules?.length ?? 0}</p>
        </div>
        <div className="bg-white p-5" data-testid="stat-active-rules">
          <p className="text-xs font-medium text-stone-500 uppercase tracking-wider">Aktive regler</p>
          <p className="text-2xl font-serif text-[#1C1C1C] mt-1">{activeRules.length}</p>
        </div>
        <div className="bg-white p-5" data-testid="stat-categories">
          <p className="text-xs font-medium text-stone-500 uppercase tracking-wider">Kategorier</p>
          <p className="text-2xl font-serif text-[#1C1C1C] mt-1">{uniqueCategories.size}</p>
        </div>
      </div>

      <div className="bg-white border border-stone-200 overflow-hidden">
        {isLoading ? (
          <div className="space-y-3 p-6">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-14 bg-stone-50 animate-pulse" />
            ))}
          </div>
        ) : !rules || rules.length === 0 ? (
          <div className="text-center py-16" data-testid="empty-state">
            <Brain size={36} className="mx-auto text-stone-500 mb-3" />
            <p className="text-sm text-stone-500">{"Ingen regler opprettet ennå"}</p>
            <p className="text-[11px] text-stone-500 mt-1">
              {"Legg til regler manuelt eller la systemet lære fra tilbakemeldinger"}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full" data-testid="rules-table">
              <thead className="bg-stone-50 border-b border-stone-200">
                <tr>
                  <th className="text-left px-4 py-3 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">
                    Regel
                  </th>
                  <th className="text-left px-4 py-3 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">
                    Kategori
                  </th>
                  <th className="text-left px-4 py-3 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">
                    Kilde
                  </th>
                  <th className="text-left px-4 py-3 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">
                    Vekt
                  </th>
                  <th className="text-left px-4 py-3 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">
                    Status
                  </th>
                  <th className="text-left px-4 py-3 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">
                    Opprettet
                  </th>
                  <th className="text-right px-4 py-3 text-[11px] font-semibold text-stone-500 uppercase tracking-wider">
                    Handlinger
                  </th>
                </tr>
              </thead>
              <tbody>
                {rules.map((rule) => (
                  <tr
                    key={rule.id}
                    className="border-b border-stone-100 last:border-0 hover:bg-stone-50/50 transition-colors"
                    data-testid={`row-rule-${rule.id}`}
                  >
                    <td className="px-4 py-3 max-w-xs">
                      {inlineEditId === rule.id ? (
                        <div className="space-y-2">
                          <Textarea
                            value={inlineEditRule}
                            onChange={(e) => setInlineEditRule(e.target.value)}
                            className="text-sm min-h-[60px]"
                            data-testid={`input-inline-rule-${rule.id}`}
                          />
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] text-stone-500">Vekt:</span>
                            <Input
                              type="number"
                              min={1}
                              max={10}
                              value={inlineEditWeight}
                              onChange={(e) => setInlineEditWeight(Number(e.target.value))}
                              className="w-16 h-6 text-xs"
                              data-testid={`input-inline-weight-${rule.id}`}
                            />
                            <Button
                              size="sm"
                              className="h-6 text-[10px] bg-[#D4AF37] hover:bg-[#C4A030] text-black"
                              onClick={saveInlineEdit}
                              disabled={editMutation.isPending}
                              data-testid={`button-inline-save-${rule.id}`}
                            >
                              {"Lagre"}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-6 text-[10px]"
                              onClick={() => setInlineEditId(null)}
                              data-testid={`button-inline-cancel-${rule.id}`}
                            >
                              {"Avbryt"}
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <p
                          className="text-sm text-stone-800 line-clamp-2 cursor-pointer hover:text-[#D4AF37] transition-colors"
                          onClick={() => startInlineEdit(rule)}
                          data-testid={`text-rule-${rule.id}`}
                        >
                          {rule.rule}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {rule.category && (
                        <span
                          className={`inline-flex items-center px-2 py-0.5 text-[10px] font-medium rounded ${
                            categoryColors[rule.category] || "bg-stone-100 text-stone-600"
                          }`}
                          data-testid={`badge-category-${rule.id}`}
                        >
                          {categoryLabels[rule.category] || rule.category}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col gap-1">
                        <span className="inline-flex items-center gap-1 text-xs text-stone-600" data-testid={`text-source-${rule.id}`}>
                          <SourceIcon type={rule.sourceType} />
                          {sourceLabels[rule.sourceType || ""] || rule.sourceType || "Ukjent"}
                        </span>
                        {rule.sourceType === "run_suggestion" && rule.sourceId && (
                          <a
                            href="/admin?seksjon=automatisering&autopilot=oversikt#siste-kjoring"
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 transition-colors w-fit"
                            data-testid={`badge-run-source-${rule.id}`}
                            title={t("aiMemoryTab:fraKjoering", { rulesourceId: rule.sourceId })}
                          >
                            <Zap size={9} />
                            {t("aiMemoryTab:fraKjoeringNr", { id: shortRunId(rule.sourceId) })}
                          </a>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2" data-testid={`text-weight-${rule.id}`}>
                        <div className="w-16 h-1.5 bg-stone-200 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#D4AF37] rounded-full"
                            style={{ width: `${(rule.weight / 10) * 100}%` }}
                          />
                        </div>
                        <span className="text-xs text-stone-600 tabular-nums">{rule.weight}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 text-[10px] rounded font-medium ${
                          rule.isActive
                            ? "bg-stone-50 text-stone-700"
                            : "bg-stone-100 text-stone-500"
                        }`}
                        data-testid={`badge-status-${rule.id}`}
                      >
                        {rule.isActive ? "Aktiv" : "Inaktiv"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-stone-500" data-testid={`text-date-${rule.id}`}>
                      {formatDateShort(rule.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 w-7 p-0"
                          onClick={() => openEditDialog(rule)}
                          data-testid={`button-edit-${rule.id}`}
                        >
                          <Pencil size={13} className="text-stone-500" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 w-7 p-0"
                          onClick={() =>
                            toggleMutation.mutate({
                              id: rule.id,
                              isActive: !rule.isActive,
                            })
                          }
                          data-testid={`button-toggle-${rule.id}`}
                        >
                          <Power
                            size={13}
                            className={
                              rule.isActive ? "text-[#D4AF37]" : "text-stone-500"
                            }
                          />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 w-7 p-0 text-stone-500 hover:text-stone-500"
                          onClick={() => setDeleteConfirmId(rule.id)}
                          data-testid={`button-delete-${rule.id}`}
                        >
                          <Trash2 size={13} />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Dialog open={dialogOpen} onOpenChange={(open) => !open && closeDialog()}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold font-serif">
              {editingRule ? "Rediger regel" : "Legg til ny regel"}
            </DialogTitle>
            <DialogDescription className="text-[11px] text-stone-500">
              {editingRule
                ? "Oppdater regeltekst, kategori og vekt"
                : "Opprett en ny tilbakemeldingsregel for AI-systemet"}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-3">
            <div>
              <label className="text-[11px] font-medium text-stone-600 block mb-1">
                Regeltekst
              </label>
              <Textarea
                value={formRule}
                onChange={(e) => setFormRule(e.target.value)}
                placeholder="F.eks. Bruk kortere avsnitt med maks 3 setninger for bedre lesbarhet"
                className="text-sm min-h-[80px]"
                data-testid="input-rule-text"
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-stone-600 block mb-1">
                Kategori
              </label>
              <Select value={formCategory} onValueChange={setFormCategory}>
                <SelectTrigger className="h-8 text-xs" data-testid="select-category">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="tone">Tone</SelectItem>
                  <SelectItem value="structure">Struktur</SelectItem>
                  <SelectItem value="content">Innhold</SelectItem>
                  <SelectItem value="images">Bilder</SelectItem>
                  <SelectItem value="seo">SEO</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-[11px] font-medium text-stone-600 block mb-1">
                Vekt ({formWeight} av 10)
              </label>
              <Slider
                value={[formWeight]}
                onValueChange={(v) => setFormWeight(v[0])}
                min={1}
                max={10}
                step={1}
                className="mt-2"
                data-testid="slider-weight"
              />
              <div className="flex justify-between text-[10px] text-stone-500 mt-1">
                <span>1 (lav)</span>
                <span>{"10 (høy)"}</span>
              </div>
            </div>
            <div>
              <label className="text-[11px] font-medium text-stone-600 block mb-1">
                Kildetype
              </label>
              <Select value={formSourceType} onValueChange={setFormSourceType}>
                <SelectTrigger className="h-8 text-xs" data-testid="select-source-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="manual">Manuell</SelectItem>
                  <SelectItem value="review_comment">Vurderingskommentar</SelectItem>
                  <SelectItem value="rejection">Avvisning</SelectItem>
                  <SelectItem value="edit">Redigering</SelectItem>
                  <SelectItem value="performance">Ytelse</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={closeDialog}>
              {"Avbryt"}
            </Button>
            <Button
              size="sm"
              className="bg-[#D4AF37] hover:bg-[#C4A030] text-black"
              disabled={
                !formRule.trim() ||
                addMutation.isPending ||
                editMutation.isPending
              }
              onClick={handleSave}
              data-testid="button-save-rule"
            >
              {editingRule ? "Oppdater" : "Legg til"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!deleteConfirmId}
        onOpenChange={() => setDeleteConfirmId(null)}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">{"Slett regel"}</DialogTitle>
            <DialogDescription className="text-[11px] text-stone-500">
              {"Er du sikker på at du vil slette denne regelen? Handlingen kan ikke"}
              angres.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDeleteConfirmId(null)}
            >
              {"Avbryt"}
            </Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => deleteConfirmId && deleteMutation.mutate(deleteConfirmId)}
              data-testid="button-confirm-delete"
            >
              {"Slett"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
