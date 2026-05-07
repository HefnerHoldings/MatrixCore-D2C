import { useState, useEffect, useMemo } from "react";
import { useParams, useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import {
  ArrowLeft, Sparkles, Image as ImageIcon, Link2, Check, X, RefreshCw,
  Plus, Trash2, Lightbulb, Target, Layers, BookOpen, Zap, Save,
  History, Copy, ExternalLink, ListTree, ArrowUp, ArrowDown,
} from "lucide-react";

type Funnel = "TOFU" | "MOFU" | "BOFU";
type Intent = "informational" | "commercial" | "transactional" | "navigational";
type ClusterRole = "pillar" | "spoke" | "standalone";

interface AngleAlt { title: string; hook: string; rationale: string; }
interface ExternalSource { name: string; url: string; authority: number; approved: boolean; reason?: string; }
interface InternalLink { slug: string; title: string; relevanceScore: number; reason: string; suggestedAnchor: string; approved: boolean; }
interface ImageConcept { motif: string; composition: string; lighting: string; colorTone: string; description: string; }
interface OutlineSection { heading: string; level: "H2" | "H3"; }

interface AggregateResp {
  planItem: {
    id: string;
    searchPhrase: string;
    categoryId: string | null;
    articleId: string | null;
    status: string;
    publishDate: string;
    articleTemplate: string | null;
    contentBrief: string | null;
    notes: string | null;
    variantsCount: number;
    pillarArticleId: string | null;
    clusterRole: string | null;
    toneOverride: string | null;
    articleLengthOverride: string | null;
    targetAudienceOverride: string | null;
  };
  suggestions: {
    angles: AngleAlt[];
    audienceSegment: string;
    funnelStage: Funnel;
    intentType: Intent;
    widgets: string[];
    externalSources: ExternalSource[];
    internalLinks: InternalLink[];
    imageConcepts: ImageConcept[];
    clusters: Array<{ id: string; name: string; primaryKeyword: string }>;
    estimatedCostNok: number;
    estimatedTimeMinutes: number;
  };
}

interface BlueprintHistoryEntry {
  id: string;
  contentPlanItemId: string;
  articleId: string | null;
  parentBlueprintId: string | null;
  variantLabel: string | null;
  angleTitle: string | null;
  angleHook: string | null;
  status: string;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  approvedAt: string | null;
  usedAt: string | null;
  articleTitle: string | null;
  articleSlug: string | null;
  articleStatus: string | null;
}

interface Blueprint {
  id: string;
  contentPlanItemId: string;
  articleId: string | null;
  parentBlueprintId: string | null;
  variantLabel: string | null;
  topic: string;
  primaryKeyword: string;
  angleTitle: string | null;
  angleHook: string | null;
  angleAlternatives: AngleAlt[] | null;
  audienceSegment: string | null;
  funnelStage: Funnel | null;
  intentType: Intent | null;
  topicClusterId: string | null;
  clusterRole: ClusterRole | null;
  toneOverride: string | null;
  articleLengthOverride: string | null;
  suggestedWidgets: string[] | null;
  externalSources: ExternalSource[] | null;
  internalLinks: InternalLink[] | null;
  imageConcept: ImageConcept | null;
  imageConceptAlternatives: ImageConcept[] | null;
  outline: OutlineSection[] | null;
  estimatedCostNok: number | null;
  estimatedTimeMinutes: number | null;
  variantsCount: number | null;
  variantInstructions: string[] | null;
  notes: string | null;
  status: string;
}

const ALL_WIDGETS = ["FAQ", "ProsCons", "Stats", "Checklist", "CTA", "Comparison", "Definitions", "TableOfContents"];
const TONE_OPTIONS = ["fakta-tung", "fortelende", "myndig", "varm-coachende", "lekent", "minimalistisk-luksus"];
const LENGTH_OPTIONS = [
  { value: "short", label: "Kort (~600 ord)" },
  { value: "medium", label: "Medium (~1200 ord)" },
  { value: "long", label: "Lang (~2000 ord)" },
];

export default function BlueprintEditor() {
  const params = useParams<{ planItemId: string }>();
  const planItemId = params.planItemId;
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const { t } = useTranslation();
  const qc = useQueryClient();

  const [bp, setBp] = useState<Partial<Blueprint> | null>(null);
  const [variantInstructions, setVariantInstructions] = useState<string[]>([]);

  // Wizard deeplink: detect ?from=wizard&runDraftId=...
  const wizardCtx = useMemo(() => {
    if (typeof window === "undefined") return { fromWizard: false, runDraftId: null as string | null };
    const sp = new URLSearchParams(window.location.search);
    return {
      fromWizard: sp.get("from") === "wizard",
      runDraftId: sp.get("runDraftId"),
    };
  }, []);

  const returnToWizard = () => {
    if (!wizardCtx.runDraftId) return;
    // Persist current blueprint snapshot for wizard to pick up
    try {
      sessionStorage.setItem(
        `wizardRunDraft:${wizardCtx.runDraftId}:blueprint`,
        JSON.stringify({ planItemId, blueprintId: bp?.id || null, savedAt: new Date().toISOString() })
      );
    } catch {
      // ignore
    }
    navigate(`/admin/autopilot?wizard=open&runDraftId=${wizardCtx.runDraftId}&step=4&mode=single`);
  };

  const aggregateQuery = useQuery<AggregateResp>({
    queryKey: ["blueprint-aggregate", planItemId],
    queryFn: () => apiRequest<AggregateResp>(`/api/admin/blueprints/aggregate/${planItemId}`),
    enabled: !!planItemId,
  });

  const existingQuery = useQuery<Blueprint | null>({
    queryKey: ["blueprint-by-plan-item", planItemId],
    queryFn: async () => {
      try {
        return await apiRequest<Blueprint>(`/api/admin/blueprints/by-plan-item/${planItemId}`);
      } catch {
        return null;
      }
    },
    enabled: !!planItemId,
  });

  const historyQuery = useQuery<BlueprintHistoryEntry[]>({
    queryKey: ["blueprint-history", planItemId],
    queryFn: () => apiRequest<BlueprintHistoryEntry[]>(`/api/admin/blueprints/history/${planItemId}`),
    enabled: !!planItemId,
  });

  function duplicateFromHistory(entry: BlueprintHistoryEntry) {
    if (!entry.id) return;
    apiRequest<Blueprint>(`/api/admin/blueprints/${entry.id}`)
      .then((full) => {
        const next: Partial<Blueprint> = {
          ...full,
          id: undefined,
          articleId: null,
          parentBlueprintId: null,
          variantLabel: null,
          status: "draft",
          notes: full.notes
            ? `${full.notes}\n\n[Duplisert fra blueprint ${new Date(entry.createdAt).toLocaleDateString("nb-NO")}]`
            : `[Duplisert fra blueprint ${new Date(entry.createdAt).toLocaleDateString("nb-NO")}]`,
        };
        setBp(next);
        setVariantInstructions(full.variantInstructions || []);
        toast({
          title: t("blueprintEditor.toast.duplicated", "Blueprint duplisert"),
          description: t("blueprintEditor.toast.duplicatedDesc", t("blueprintEditor:lagreUtkastetForAaBeholde")),
        });
        window.scrollTo({ top: 0, behavior: "smooth" });
      })
      .catch((e: Error) =>
        toast({ title: t("blueprintEditor.toast.duplicateError", "Kunne ikke duplisere"), description: e.message, variant: "destructive" }),
      );
  }

  // Hydrate state from existing blueprint or aggregate suggestions
  useEffect(() => {
    if (bp) return;
    if (existingQuery.data) {
      setBp(existingQuery.data);
      setVariantInstructions(existingQuery.data.variantInstructions || []);
      return;
    }
    if (aggregateQuery.data && existingQuery.isFetched) {
      const a = aggregateQuery.data;
      const firstAngle = a.suggestions.angles[0];
      const firstImage = a.suggestions.imageConcepts[0];
      setBp({
        contentPlanItemId: a.planItem.id,
        topic: a.planItem.searchPhrase,
        primaryKeyword: a.planItem.searchPhrase,
        angleTitle: firstAngle?.title || null,
        angleHook: firstAngle?.hook || null,
        angleAlternatives: a.suggestions.angles,
        audienceSegment: a.planItem.targetAudienceOverride || a.suggestions.audienceSegment,
        funnelStage: a.suggestions.funnelStage,
        intentType: a.suggestions.intentType,
        topicClusterId: null,
        clusterRole: (a.planItem.clusterRole as ClusterRole) || "standalone",
        toneOverride: a.planItem.toneOverride,
        articleLengthOverride: a.planItem.articleLengthOverride,
        suggestedWidgets: a.suggestions.widgets,
        externalSources: a.suggestions.externalSources,
        internalLinks: a.suggestions.internalLinks,
        imageConcept: firstImage || null,
        imageConceptAlternatives: a.suggestions.imageConcepts,
        outline: null,
        estimatedCostNok: a.suggestions.estimatedCostNok,
        estimatedTimeMinutes: a.suggestions.estimatedTimeMinutes,
        variantsCount: a.planItem.variantsCount || 1,
        variantInstructions: [],
        notes: null,
        status: "draft",
      });
    }
  }, [aggregateQuery.data, existingQuery.data, existingQuery.isFetched, bp]);

  const saveMutation = useMutation({
    mutationFn: async (payload: Partial<Blueprint>) => {
      if (bp?.id) {
        return apiRequest<Blueprint>(`/api/admin/blueprints/${bp.id}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
      }
      return apiRequest<Blueprint>(`/api/admin/blueprints`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },
    onSuccess: (data) => {
      setBp(data);
      qc.invalidateQueries({ queryKey: ["blueprint-by-plan-item", planItemId] });
      qc.invalidateQueries({ queryKey: ["blueprint-history", planItemId] });
      toast({ title: t("blueprintEditor.toast.saved", "Blueprint lagret") });
    },
    onError: (e: Error) => toast({ title: t("blueprintEditor.toast.saveError", "Kunne ikke lagre"), description: e.message, variant: "destructive" }),
  });

  const generateMutation = useMutation({
    mutationFn: async () => {
      // Save first, then generate
      const saved = bp?.id
        ? await apiRequest<Blueprint>(`/api/admin/blueprints/${bp.id}`, {
            method: "PATCH",
            body: JSON.stringify({ ...buildPayload(), variantInstructions }),
          })
        : await apiRequest<Blueprint>(`/api/admin/blueprints`, {
            method: "POST",
            body: JSON.stringify({ ...buildPayload(), variantInstructions }),
          });
      return apiRequest<{ success: boolean; message: string }>(`/api/admin/blueprints/${saved.id}/generate`, {
        method: "POST",
      });
    },
    onSuccess: (data) => {
      toast({ title: t("blueprintEditor.toast.generationStarted", "Generering startet"), description: data.message });
      navigate("/admin/innholdsplan");
    },
    onError: (e: Error) => toast({ title: t("blueprintEditor.toast.generationError", "Kunne ikke starte generering"), description: e.message, variant: "destructive" }),
  });

  const outlineMutation = useMutation({
    mutationFn: async () => {
      if (!bp) throw new Error(t("blueprintEditor.toast.noBlueprint", t("blueprintEditor:ingenBlueprintAaBruke")));
      return apiRequest<{ outline: OutlineSection[] }>(`/api/admin/blueprints/outline-preview`, {
        method: "POST",
        body: JSON.stringify({
          keyword: bp.primaryKeyword || bp.topic || "",
          angleTitle: bp.angleTitle,
          angleHook: bp.angleHook,
          audience: bp.audienceSegment,
          funnelStage: bp.funnelStage,
          intentType: bp.intentType,
          clusterRole: bp.clusterRole,
          topicClusterId: bp.topicClusterId,
        }),
      });
    },
    onSuccess: (data) => {
      setBp(prev => prev ? { ...prev, outline: data.outline } : prev);
      toast({ title: t("blueprintEditor.toast.outlineSuggested", t("blueprintEditor:disposisjonForeslaatt")), description: t("blueprintEditor.toast.outlineSections", "{{count}} seksjoner generert", { count: data.outline.length }) });
    },
    onError: (e: Error) => toast({ title: t("blueprintEditor.toast.outlineError", "Kunne ikke hente disposisjon"), description: e.message, variant: "destructive" }),
  });

  function buildPayload(): Partial<Blueprint> {
    if (!bp) return {};
    return {
      contentPlanItemId: bp.contentPlanItemId!,
      parentBlueprintId: bp.parentBlueprintId,
      variantLabel: bp.variantLabel,
      topic: bp.topic!,
      primaryKeyword: bp.primaryKeyword!,
      angleTitle: bp.angleTitle,
      angleHook: bp.angleHook,
      angleAlternatives: bp.angleAlternatives,
      audienceSegment: bp.audienceSegment,
      funnelStage: bp.funnelStage,
      intentType: bp.intentType,
      topicClusterId: bp.topicClusterId,
      clusterRole: bp.clusterRole,
      toneOverride: bp.toneOverride,
      articleLengthOverride: bp.articleLengthOverride,
      suggestedWidgets: bp.suggestedWidgets,
      externalSources: bp.externalSources,
      internalLinks: bp.internalLinks,
      imageConcept: bp.imageConcept,
      imageConceptAlternatives: bp.imageConceptAlternatives,
      outline: bp.outline,
      estimatedCostNok: bp.estimatedCostNok,
      estimatedTimeMinutes: bp.estimatedTimeMinutes,
      variantsCount: bp.variantsCount,
      notes: bp.notes,
    };
  }

  const totalCost = useMemo(() => {
    if (!bp) return 0;
    const base = bp.estimatedCostNok || 12;
    const variants = Math.max(1, bp.variantsCount || 1);
    return Math.round((base / Math.max(1, bp.variantsCount || 1)) * variants);
  }, [bp]);

  if (!planItemId) {
    return <div className="p-8 text-stone-600">{t("blueprintEditor.invalidId", "Ugyldig blueprint-ID")}</div>;
  }

  if (aggregateQuery.isLoading || (existingQuery.isLoading && !existingQuery.isFetched) || !bp) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center">
        <div className="flex items-center gap-3 text-stone-600">
          <RefreshCw size={18} className="animate-spin" />
          <span>{t("blueprintEditor.loading", "Bygger blueprint-forslag fra AI...")}</span>
        </div>
      </div>
    );
  }

  if (aggregateQuery.error) {
    return (
      <div className="min-h-screen bg-stone-50 flex flex-col items-center justify-center gap-4">
        <div className="text-red-600">{t("blueprintEditor.errorLoad", "Kunne ikke hente blueprint-data")}</div>
        <button onClick={() => navigate("/admin/innholdsplan")} className="px-3 py-1.5 bg-stone-700 text-white text-sm">
          {t("blueprintEditor.backToPlan", "Tilbake til innholdsplan")}
        </button>
      </div>
    );
  }

  const aggData = aggregateQuery.data!;
  const sources = bp.externalSources || [];
  const links = bp.internalLinks || [];
  const widgets = bp.suggestedWidgets || [];
  const imageConcepts = bp.imageConceptAlternatives || aggData.suggestions.imageConcepts;
  const angles = bp.angleAlternatives || aggData.suggestions.angles;

  return (
    <div className="min-h-screen bg-stone-50" data-testid="blueprint-editor">
      {/* Header */}
      <div className="border-b border-stone-200 bg-white sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate("/admin/innholdsplan")}
              className="p-1.5 text-stone-600 hover:bg-stone-100"
              data-testid="button-back"
            >
              <ArrowLeft size={18} />
            </button>
            <div>
              <div className="text-[11px] uppercase tracking-wide text-stone-500">{t("blueprintEditor.header.label", "Blueprint")}</div>
              <div className="text-base font-medium text-stone-900" data-testid="text-blueprint-keyword">
                {bp.primaryKeyword}
              </div>
            </div>
            {bp.id && (
              <span className={`text-[10px] uppercase px-2 py-0.5 ${
                bp.status === "approved" ? "bg-green-100 text-green-700" :
                bp.status === "used" ? "bg-stone-200 text-stone-700" :
                "bg-amber-100 text-amber-700"
              }`} data-testid="status-blueprint">
                {bp.status}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <div className="text-right text-[11px] text-stone-600 mr-3">
              <div>{t("blueprintEditor.header.estCost", "Estimert kostnad:")} <span className="font-medium text-stone-900" data-testid="text-cost">{t("blueprintEditor.header.costApprox", "~{{cost}} kr", { cost: totalCost })}</span></div>
              <div>{t("blueprintEditor.header.time", "Tid: ~{{minutes}} min", { minutes: (bp.estimatedTimeMinutes || 5) * Math.max(1, bp.variantsCount || 1) })}</div>
            </div>
            {wizardCtx.fromWizard && wizardCtx.runDraftId && (
              <button
                onClick={returnToWizard}
                className="flex items-center gap-1.5 px-3 py-1.5 text-[12px] text-white bg-stone-700 hover:bg-stone-800"
                data-testid="button-return-to-wizard"
              >
                <ArrowLeft size={13} />
                {t("blueprintEditor.header.backToWizard", "Tilbake til wizard")}
              </button>
            )}
            <button
              onClick={() => {
                saveMutation.mutate({ ...buildPayload(), variantInstructions } as Partial<Blueprint>, {
                  onSuccess: (data) => {
                    if (wizardCtx.fromWizard && wizardCtx.runDraftId) {
                      try {
                        sessionStorage.setItem(
                          `wizardRunDraft:${wizardCtx.runDraftId}:blueprint`,
                          JSON.stringify({ planItemId, blueprintId: data.id, savedAt: new Date().toISOString() })
                        );
                      } catch {
                        // ignore
                      }
                    }
                  },
                });
              }}
              disabled={saveMutation.isPending}
              className="flex items-center gap-1.5 px-3 py-1.5 text-[12px] text-stone-700 border border-stone-300 hover:bg-stone-50 disabled:opacity-50"
              data-testid="button-save-draft"
            >
              <Save size={13} />
              {saveMutation.isPending ? t("blueprintEditor.header.saving", "Lagrer...") : t("blueprintEditor.header.saveDraft", "Lagre utkast")}
            </button>
            <button
              onClick={() => generateMutation.mutate()}
              disabled={generateMutation.isPending || !bp.angleTitle}
              className="flex items-center gap-1.5 px-3 py-1.5 text-[12px] text-white bg-[#D4AF37] hover:bg-[#C4A030] disabled:opacity-50"
              data-testid="button-approve-generate"
            >
              <Zap size={13} />
              {generateMutation.isPending ? t("blueprintEditor.header.starting", "Starter...") : (bp.variantsCount && bp.variantsCount > 1 ? t("blueprintEditor.header.generateVariants", "Generer {{count}} varianter", { count: bp.variantsCount }) : t("blueprintEditor.header.approveAndGenerate", "Godkjenn og generer"))}
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-6 py-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* LEFT: Main content */}
        <div className="lg:col-span-2 space-y-6">
          {/* Tema og søkeord */}
          <Section title={t("blueprintEditor.topic.title", t("blueprintEditor:temaOgPrimaertSoekeord"))} icon={<Target size={14} />}>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-stone-600 mb-1">{t("blueprintEditor.topic.topic", "Tema")}</label>
                <input
                  type="text"
                  value={bp.topic || ""}
                  onChange={(e) => setBp({ ...bp, topic: e.target.value })}
                  className="w-full px-2 py-1.5 text-sm border border-stone-300"
                  data-testid="input-topic"
                />
              </div>
              <div>
                <label className="block text-[11px] text-stone-600 mb-1">{t("blueprintEditor.topic.primaryKeyword", t("blueprintEditor:primaertSoekeord"))}</label>
                <input
                  type="text"
                  value={bp.primaryKeyword || ""}
                  onChange={(e) => setBp({ ...bp, primaryKeyword: e.target.value })}
                  className="w-full px-2 py-1.5 text-sm border border-stone-300"
                  data-testid="input-primary-keyword"
                />
              </div>
            </div>
          </Section>

          {/* Vinkling */}
          <Section title={t("blueprintEditor.angle.title", "Vinkling")} icon={<Sparkles size={14} />} subtitle={t("blueprintEditor.angle.subtitle", "Velg én av de AI-genererte vinklingene eller skriv egen")}>
            <div className="space-y-2">
              {angles.map((angle, i) => {
                const isSelected = bp.angleTitle === angle.title;
                return (
                  <button
                    key={i}
                    onClick={() => setBp({ ...bp, angleTitle: angle.title, angleHook: angle.hook })}
                    className={`w-full text-left p-3 border transition-colors ${
                      isSelected ? "border-[#D4AF37] bg-amber-50" : "border-stone-200 hover:bg-stone-50"
                    }`}
                    data-testid={`card-angle-${i}`}
                  >
                    <div className="flex items-start gap-2">
                      {isSelected && <Check size={14} className="text-[#D4AF37] mt-0.5 flex-shrink-0" />}
                      <div className="flex-1">
                        <div className="text-sm font-medium text-stone-900">{angle.title}</div>
                        <div className="text-xs text-stone-600 mt-1">{angle.hook}</div>
                        {angle.rationale && (
                          <div className="text-[11px] text-stone-500 mt-1 italic">{angle.rationale}</div>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
              <div className="pt-2 border-t border-stone-200">
                <label className="block text-[11px] text-stone-600 mb-1">{t("blueprintEditor.angle.ownLabel", "Egen vinkling (valgfritt)")}</label>
                <input
                  type="text"
                  value={bp.angleTitle || ""}
                  onChange={(e) => setBp({ ...bp, angleTitle: e.target.value })}
                  placeholder={t("blueprintEditor.angle.titlePlaceholder", "Tittel")}
                  className="w-full px-2 py-1.5 text-sm border border-stone-300 mb-2"
                  data-testid="input-angle-title"
                />
                <textarea
                  value={bp.angleHook || ""}
                  onChange={(e) => setBp({ ...bp, angleHook: e.target.value })}
                  placeholder={t("blueprintEditor.angle.hookPlaceholder", t("blueprintEditor:aapningskrokHook"))}
                  rows={2}
                  className="w-full px-2 py-1.5 text-sm border border-stone-300"
                  data-testid="input-angle-hook"
                />
              </div>
            </div>
          </Section>

          {/* Målgruppe og funnel */}
          <Section title={t("blueprintEditor.audience.title", t("blueprintEditor:maalgruppeOgSoekeintensjon"))} icon={<Layers size={14} />}>
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] text-stone-600 mb-1">{t("blueprintEditor.audience.segment", t("blueprintEditor:maalgruppeSegment"))}</label>
                <input
                  type="text"
                  value={bp.audienceSegment || ""}
                  onChange={(e) => setBp({ ...bp, audienceSegment: e.target.value })}
                  className="w-full px-2 py-1.5 text-sm border border-stone-300"
                  data-testid="input-audience"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-stone-600 mb-1">{t("blueprintEditor.audience.funnelStage", "Funnel-stadie")}</label>
                  <div className="flex gap-1">
                    {(["TOFU", "MOFU", "BOFU"] as Funnel[]).map(f => (
                      <button
                        key={f}
                        onClick={() => setBp({ ...bp, funnelStage: f })}
                        className={`flex-1 px-2 py-1.5 text-[11px] border ${
                          bp.funnelStage === f ? "bg-stone-700 text-white border-stone-700" : "border-stone-300 hover:bg-stone-50"
                        }`}
                        data-testid={`button-funnel-${f}`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] text-stone-600 mb-1">{t("blueprintEditor.audience.intentType", "Intent-type")}</label>
                  <select
                    value={bp.intentType || "informational"}
                    onChange={(e) => setBp({ ...bp, intentType: e.target.value as Intent })}
                    className="w-full px-2 py-1.5 text-sm border border-stone-300"
                    data-testid="select-intent"
                  >
                    <option value="informational">{t("blueprintEditor.audience.intent.informational", "Informational")}</option>
                    <option value="commercial">{t("blueprintEditor.audience.intent.commercial", "Commercial")}</option>
                    <option value="transactional">{t("blueprintEditor.audience.intent.transactional", "Transactional")}</option>
                    <option value="navigational">{t("blueprintEditor.audience.intent.navigational", "Navigational")}</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-stone-600 mb-1">{t("blueprintEditor.audience.tone", "Tone")}</label>
                  <select
                    value={bp.toneOverride || ""}
                    onChange={(e) => setBp({ ...bp, toneOverride: e.target.value || null })}
                    className="w-full px-2 py-1.5 text-sm border border-stone-300"
                    data-testid="select-tone"
                  >
                    <option value="">{t("blueprintEditor.audience.pipelineDefault", "(pipeline-default)")}</option>
                    {TONE_OPTIONS.map(to => <option key={to} value={to}>{to}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-stone-600 mb-1">{t("blueprintEditor.audience.length", "Lengde")}</label>
                  <select
                    value={bp.articleLengthOverride || ""}
                    onChange={(e) => setBp({ ...bp, articleLengthOverride: e.target.value || null })}
                    className="w-full px-2 py-1.5 text-sm border border-stone-300"
                    data-testid="select-length"
                  >
                    <option value="">{t("blueprintEditor.audience.pipelineDefault", "(pipeline-default)")}</option>
                    {LENGTH_OPTIONS.map(l => <option key={l.value} value={l.value}>{t(`blueprintEditor.length.${l.value}`, l.label)}</option>)}
                  </select>
                </div>
              </div>
            </div>
          </Section>

          {/* Topic-cluster */}
          <Section title={t("blueprintEditor.cluster.title", "Topic-cluster")} icon={<Layers size={14} />}>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-stone-600 mb-1">{t("blueprintEditor.cluster.cluster", "Cluster")}</label>
                <select
                  value={bp.topicClusterId || ""}
                  onChange={(e) => setBp({ ...bp, topicClusterId: e.target.value || null })}
                  className="w-full px-2 py-1.5 text-sm border border-stone-300"
                  data-testid="select-cluster"
                >
                  <option value="">{t("blueprintEditor.cluster.noneOption", "— Ingen / standalone —")}</option>
                  {aggData.suggestions.clusters.map(c => (
                    <option key={c.id} value={c.id}>{c.name} ({c.primaryKeyword})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-stone-600 mb-1">{t("blueprintEditor.cluster.role", "Rolle")}</label>
                <div className="flex gap-1">
                  {(["pillar", "spoke", "standalone"] as ClusterRole[]).map(r => (
                    <button
                      key={r}
                      onClick={() => setBp({ ...bp, clusterRole: r })}
                      className={`flex-1 px-2 py-1.5 text-[11px] capitalize border ${
                        bp.clusterRole === r ? "bg-stone-700 text-white border-stone-700" : "border-stone-300 hover:bg-stone-50"
                      }`}
                      data-testid={`button-cluster-role-${r}`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </Section>

          {/* Widgets */}
          <Section title="Widgets" icon={<BookOpen size={14} />} subtitle={t("blueprintEditor:klikkForAaLeggeTil")}>
            <div className="flex flex-wrap gap-1.5">
              {ALL_WIDGETS.map(w => {
                const isOn = widgets.includes(w);
                return (
                  <button
                    key={w}
                    onClick={() => {
                      const next = isOn ? widgets.filter(x => x !== w) : [...widgets, w];
                      setBp({ ...bp, suggestedWidgets: next });
                    }}
                    className={`px-2.5 py-1 text-[11px] border ${
                      isOn ? "bg-stone-700 text-white border-stone-700" : "border-stone-300 hover:bg-stone-50"
                    }`}
                    data-testid={`button-widget-${w}`}
                  >
                    {w}
                  </button>
                );
              })}
            </div>
          </Section>

          {/* Eksterne kilder */}
          <Section title={t("blueprintEditor:foreslaatteEksterneKilder")} icon={<Link2 size={14} />} subtitle={t("blueprintEditor:velgHvilkeSomSkalBrukes")}>
            <div className="space-y-1.5">
              {sources.map((s, i) => (
                <div key={i} className={`flex items-center gap-2 p-2 border ${s.approved ? "border-green-200 bg-green-50" : "border-stone-200 bg-white"}`} data-testid={`row-source-${i}`}>
                  <button
                    onClick={() => {
                      const next = [...sources];
                      next[i] = { ...s, approved: !s.approved };
                      setBp({ ...bp, externalSources: next });
                    }}
                    className={`p-1 ${s.approved ? "text-green-700" : "text-stone-400"}`}
                    data-testid={`button-source-toggle-${i}`}
                  >
                    {s.approved ? <Check size={14} /> : <X size={14} />}
                  </button>
                  <div className="flex-1 min-w-0">
                    <div className="text-[12px] font-medium text-stone-900">{s.name}</div>
                    <div className="text-[10px] text-stone-500 truncate">{s.url}</div>
                  </div>
                  <span className="text-[10px] text-stone-600 bg-stone-100 px-1.5 py-0.5">aut. {s.authority}</span>
                </div>
              ))}
            </div>
          </Section>

          {/* Interne lenker */}
          <Section title={t("blueprintEditor:foreslaatteInterneLenker")} icon={<Link2 size={14} />} subtitle={t("blueprintEditor:avLenkerValgt", { approved: links.filter(l => l.approved).length, total: links.length })}>
            <div className="space-y-1.5">
              {links.length === 0 && <div className="text-xs text-stone-500 italic">{t("blueprintEditor:ingenRelevanteInterneLenkerFunnet")}</div>}
              {links.map((l, i) => (
                <div key={i} className={`flex items-center gap-2 p-2 border ${l.approved ? "border-green-200 bg-green-50" : "border-stone-200 bg-white"}`} data-testid={`row-link-${i}`}>
                  <button
                    onClick={() => {
                      const next = [...links];
                      next[i] = { ...l, approved: !l.approved };
                      setBp({ ...bp, internalLinks: next });
                    }}
                    className={`p-1 ${l.approved ? "text-green-700" : "text-stone-400"}`}
                    data-testid={`button-link-toggle-${i}`}
                  >
                    {l.approved ? <Check size={14} /> : <X size={14} />}
                  </button>
                  <div className="flex-1 min-w-0">
                    <div className="text-[12px] font-medium text-stone-900 truncate">{l.title}</div>
                    <div className="text-[10px] text-stone-500 truncate">/{l.slug} · {l.reason}</div>
                  </div>
                  <span className="text-[10px] text-stone-600 bg-stone-100 px-1.5 py-0.5">rel. {l.relevanceScore}</span>
                </div>
              ))}
            </div>
          </Section>

          {/* Foreslått disposisjon */}
          <Section
            title={t("blueprintEditor:foreslaattDisposisjon")}
            icon={<ListTree size={14} />}
            subtitle={t("blueprintEditor:h2H3SkjelettBasertPaa")}
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="text-[11px] text-stone-600">
                  {(bp.outline && bp.outline.length > 0)
                    ? `${bp.outline.length} seksjon${bp.outline.length === 1 ? "" : "er"} (${bp.outline.filter(s => s.level === "H2").length} H2 / ${bp.outline.filter(s => s.level === "H3").length} H3)`
                    : "Ingen disposisjon enda — generer et utkast"}
                </div>
                <button
                  onClick={() => outlineMutation.mutate()}
                  disabled={outlineMutation.isPending || !(bp.primaryKeyword || bp.topic)}
                  className="flex items-center gap-1 px-2 py-1 text-[11px] text-stone-700 border border-stone-300 hover:bg-stone-50 disabled:opacity-50"
                  data-testid="button-generate-outline"
                >
                  {outlineMutation.isPending ? <RefreshCw size={11} className="animate-spin" /> : <Sparkles size={11} />}
                  {bp.outline && bp.outline.length > 0 ? t("blueprintEditor:genererPaaNytt") : t("blueprintEditor:foreslaaDisposisjon")}
                </button>
              </div>

              {bp.outline && bp.outline.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  {bp.outline.map((section, i) => {
                    const isH3 = section.level === "H3";
                    return (
                      <div
                        key={i}
                        className={`flex items-center gap-1.5 p-2 border border-stone-200 bg-white ${isH3 ? "ml-6" : ""}`}
                        data-testid={`row-outline-${i}`}
                      >
                        <select
                          value={section.level}
                          onChange={(e) => {
                            const next = [...(bp.outline || [])];
                            next[i] = { ...section, level: e.target.value as "H2" | "H3" };
                            setBp({ ...bp, outline: next });
                          }}
                          className="px-1.5 py-1 text-[10px] border border-stone-300 bg-white"
                          data-testid={`select-outline-level-${i}`}
                        >
                          <option value="H2">H2</option>
                          <option value="H3">H3</option>
                        </select>
                        <input
                          type="text"
                          value={section.heading}
                          onChange={(e) => {
                            const next = [...(bp.outline || [])];
                            next[i] = { ...section, heading: e.target.value };
                            setBp({ ...bp, outline: next });
                          }}
                          className="flex-1 px-2 py-1 text-[12px] border border-stone-300"
                          data-testid={`input-outline-heading-${i}`}
                        />
                        <button
                          onClick={() => {
                            if (i === 0) return;
                            const next = [...(bp.outline || [])];
                            [next[i - 1], next[i]] = [next[i], next[i - 1]];
                            setBp({ ...bp, outline: next });
                          }}
                          disabled={i === 0}
                          className="p-1 text-stone-500 hover:text-stone-800 disabled:opacity-30"
                          data-testid={`button-outline-up-${i}`}
                          title="Flytt opp"
                        >
                          <ArrowUp size={12} />
                        </button>
                        <button
                          onClick={() => {
                            const list = bp.outline || [];
                            if (i >= list.length - 1) return;
                            const next = [...list];
                            [next[i + 1], next[i]] = [next[i], next[i + 1]];
                            setBp({ ...bp, outline: next });
                          }}
                          disabled={i >= (bp.outline || []).length - 1}
                          className="p-1 text-stone-500 hover:text-stone-800 disabled:opacity-30"
                          data-testid={`button-outline-down-${i}`}
                          title="Flytt ned"
                        >
                          <ArrowDown size={12} />
                        </button>
                        <button
                          onClick={() => {
                            const next = (bp.outline || []).filter((_, idx) => idx !== i);
                            setBp({ ...bp, outline: next });
                          }}
                          className="p-1 text-stone-500 hover:text-red-600"
                          data-testid={`button-outline-remove-${i}`}
                          title="Fjern"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    );
                  })}
                  <button
                    onClick={() => {
                      const next: OutlineSection[] = [...(bp.outline || []), { heading: "Ny seksjon", level: "H2" }];
                      setBp({ ...bp, outline: next });
                    }}
                    className="flex items-center gap-1 px-2 py-1 text-[11px] text-stone-700 border border-dashed border-stone-300 hover:bg-stone-50 w-full justify-center"
                    data-testid="button-outline-add"
                  >
                    <Plus size={11} /> Legg til seksjon
                  </button>
                </div>
              )}
            </div>
          </Section>

          {/* Bilde-konsept */}
          <Section title="Bilde-konsept" icon={<ImageIcon size={14} />} subtitle={t("blueprintEditor:velgEttKonseptForForsidebildet")}>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              {imageConcepts.map((c, i) => {
                const isSelected =
                  bp.imageConcept?.motif === c.motif &&
                  bp.imageConcept?.composition === c.composition &&
                  bp.imageConcept?.lighting === c.lighting;
                return (
                  <button
                    key={i}
                    onClick={() => setBp({ ...bp, imageConcept: c })}
                    className={`text-left p-2.5 border transition-colors ${
                      isSelected ? "border-[#D4AF37] bg-amber-50" : "border-stone-200 hover:bg-stone-50"
                    }`}
                    data-testid={`card-image-concept-${i}`}
                  >
                    <div className="aspect-video bg-stone-100 mb-2 flex items-center justify-center">
                      <ImageIcon size={20} className="text-stone-400" />
                    </div>
                    <div className="text-[11px] font-medium text-stone-900 mb-1">{c.motif.replace(/_/g, " ")}</div>
                    <div className="text-[10px] text-stone-600 line-clamp-2">{c.description}</div>
                    <div className="text-[10px] text-stone-500 mt-1">
                      {c.composition} · {c.lighting}
                    </div>
                  </button>
                );
              })}
            </div>
          </Section>
        </div>

        {/* RIGHT: Variants and notes */}
        <div className="space-y-6">
          <Section title="Variant-modus" icon={<Sparkles size={14} />} subtitle="Generer flere versjoner med samme blueprint">
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] text-stone-600 mb-1">Antall varianter</label>
                <div className="flex gap-1">
                  {[1, 2, 3].map(n => (
                    <button
                      key={n}
                      onClick={() => {
                        setBp({ ...bp, variantsCount: n });
                        if (n > variantInstructions.length) {
                          setVariantInstructions([...variantInstructions, ...Array(n - variantInstructions.length).fill("")]);
                        }
                      }}
                      className={`flex-1 px-2 py-1.5 text-[11px] border ${
                        (bp.variantsCount || 1) === n ? "bg-stone-700 text-white border-stone-700" : "border-stone-300 hover:bg-stone-50"
                      }`}
                      data-testid={`button-variants-${n}`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
              {(bp.variantsCount || 1) > 1 && (
                <div className="space-y-2">
                  <div className="text-[11px] text-stone-600">Variant-instruksjoner (valgfritt — beskriv forskjellen mellom variantene)</div>
                  {Array.from({ length: bp.variantsCount || 1 }).map((_, i) => (
                    <div key={i}>
                      <label className="block text-[10px] text-stone-500 mb-0.5">Variant {i + 1}</label>
                      <input
                        type="text"
                        value={variantInstructions[i] || ""}
                        onChange={(e) => {
                          const next = [...variantInstructions];
                          next[i] = e.target.value;
                          setVariantInstructions(next);
                        }}
                        placeholder={i === 0 ? "(hovedvariant — bruker valgte angle)" : "f.eks. mer faktatung tone"}
                        className="w-full px-2 py-1 text-xs border border-stone-300"
                        data-testid={`input-variant-instruction-${i}`}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Section>

          <Section title="Notater" icon={<Lightbulb size={14} />}>
            <textarea
              value={bp.notes || ""}
              onChange={(e) => setBp({ ...bp, notes: e.target.value })}
              rows={5}
              placeholder="Egne notater til AI eller redaksjonen"
              className="w-full px-2 py-1.5 text-sm border border-stone-300"
              data-testid="textarea-notes"
            />
          </Section>

          <Section
            title="Historikk"
            icon={<History size={14} />}
            subtitle={
              historyQuery.data && historyQuery.data.length > 0
                ? `${historyQuery.data.length} blueprint${historyQuery.data.length === 1 ? "" : "s"} for dette planpunktet`
                : "Tidligere blueprints for samme planpunkt"
            }
          >
            {historyQuery.isLoading ? (
              <div className="flex items-center gap-2 text-xs text-stone-500" data-testid="status-history-loading">
                <RefreshCw size={12} className="animate-spin" />
                Henter historikk...
              </div>
            ) : !historyQuery.data || historyQuery.data.length === 0 ? (
              <div className="text-xs text-stone-500 italic" data-testid="text-history-empty">
                Ingen tidligere blueprints registrert.
              </div>
            ) : (
              <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1" data-testid="list-blueprint-history">
                {historyQuery.data.map((h) => {
                  const isCurrent = bp?.id === h.id;
                  const dateLabel = h.usedAt
                    ? `Brukt ${new Date(h.usedAt).toLocaleDateString("nb-NO")}`
                    : h.approvedAt
                    ? `Godkjent ${new Date(h.approvedAt).toLocaleDateString("nb-NO")}`
                    : `Opprettet ${new Date(h.createdAt).toLocaleDateString("nb-NO")}`;
                  return (
                    <div
                      key={h.id}
                      className={`p-2.5 border ${
                        isCurrent ? "border-[#D4AF37] bg-amber-50" : "border-stone-200 bg-white"
                      }`}
                      data-testid={`row-history-${h.id}`}
                    >
                      <div className="flex items-start justify-between gap-2 mb-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`text-[9px] uppercase px-1.5 py-0.5 ${
                              h.status === "approved"
                                ? "bg-green-100 text-green-700"
                                : h.status === "used"
                                ? "bg-stone-200 text-stone-700"
                                : h.status === "archived"
                                ? "bg-stone-100 text-stone-500"
                                : "bg-amber-100 text-amber-700"
                            }`}
                            data-testid={`status-history-${h.id}`}
                          >
                            {h.status}
                          </span>
                          {h.variantLabel && (
                            <span className="text-[9px] uppercase px-1.5 py-0.5 bg-stone-100 text-stone-600">
                              {h.variantLabel}
                            </span>
                          )}
                          {isCurrent && (
                            <span className="text-[9px] uppercase px-1.5 py-0.5 bg-[#D4AF37] text-white">
                              {t("blueprintEditor.history.active", "aktiv")}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="text-[12px] font-medium text-stone-900 line-clamp-2" data-testid={`text-history-angle-${h.id}`}>
                        {h.angleTitle || <span className="italic text-stone-500">{t("blueprintEditor.history.noAngle", "(uten vinkling)")}</span>}
                      </div>
                      {h.angleHook && (
                        <div className="text-[10px] text-stone-500 line-clamp-2 mt-0.5">{h.angleHook}</div>
                      )}
                      <div className="text-[10px] text-stone-500 mt-1">{dateLabel}</div>
                      <div className="flex items-center gap-2 mt-2">
                        {h.articleId && h.articleSlug && (
                          <a
                            href={`/admin/artikkel/${h.articleId}`}
                            className="flex items-center gap-1 text-[10px] text-stone-700 hover:text-stone-900 underline"
                            data-testid={`link-history-article-${h.id}`}
                          >
                            <ExternalLink size={10} />
                            {h.articleTitle || h.articleSlug}
                          </a>
                        )}
                        {!isCurrent && (
                          <button
                            onClick={() => duplicateFromHistory(h)}
                            className="ml-auto flex items-center gap-1 text-[10px] text-stone-600 hover:text-stone-900 border border-stone-300 px-1.5 py-0.5 hover:bg-stone-50"
                            data-testid={`button-history-duplicate-${h.id}`}
                          >
                            <Copy size={10} />
                            {t("blueprintEditor.history.useAsDraft", "Bruk som utkast")}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Section>

          <div className="p-4 bg-white border border-stone-200">
            <div className="text-[11px] uppercase text-stone-500 mb-2">{t("blueprintEditor.estimate.title", "Estimat")}</div>
            <div className="space-y-1 text-xs text-stone-700">
              <div className="flex justify-between">
                <span>{t("blueprintEditor.estimate.perArticle", "Kostnad per artikkel:")}</span>
                <span className="font-medium">~{bp.estimatedCostNok || 12} kr</span>
              </div>
              <div className="flex justify-between">
                <span>{t("blueprintEditor.estimate.timePerArticle", "Tid per artikkel:")}</span>
                <span className="font-medium">~{bp.estimatedTimeMinutes || 5} min</span>
              </div>
              <div className="flex justify-between border-t border-stone-200 pt-1 mt-1">
                <span>{t("blueprintEditor.estimate.totalLabel", { count: bp.variantsCount || 1 })}</span>
                <span className="font-medium text-stone-900">~{totalCost} kr</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Section({ title, icon, subtitle, children }: { title: string; icon: React.ReactNode; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="bg-white border border-stone-200 p-4">
      <div className="flex items-center gap-2 mb-3">
        <div className="text-stone-600">{icon}</div>
        <div>
          <div className="text-sm font-medium text-stone-900">{title}</div>
          {subtitle && <div className="text-[11px] text-stone-500">{subtitle}</div>}
        </div>
      </div>
      {children}
    </div>
  );
}
