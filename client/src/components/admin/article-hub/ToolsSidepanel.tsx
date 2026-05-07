import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/admin-utils";
import { Settings2, Save, Loader2, Layers, RefreshCw, Sparkles, ExternalLink } from "lucide-react";
import { QualityReport, type CriticResult } from "./QualityReport";
import { NoveltyPanel } from "./NoveltyPanel";

export interface HubOverrides {
  toneOverride: string | null;
  targetAudienceOverride: string | null;
  articleLengthOverride: string | null;
  imageCountOverride: number | null;
  internalLinkCountOverride: number | null;
  widgetSetOverride: string | null;
  externalSourcesOverride: string | null;
  variantsCount: number;
}

interface ToolsSidepanelProps {
  articleId: string;
  hasPlanItem: boolean;
  defaults: { tone: string | null; targetAudience: string | null; articleLength: string };
  effective: {
    tone: string | null;
    targetAudience: string | null;
    articleLength: string;
    imageCount: number | null;
    internalLinkCount: number | null;
    widgetSet: string | null;
    externalSources: string | null;
    variantsCount: number;
  };
  initialOverrides: HubOverrides;
  onGenerateVariants: () => void;
  isGeneratingVariants: boolean;
  onRegenerate: () => void;
  isRegenerating: boolean;
  criticResult: CriticResult | null;
  isCriticRunning: boolean;
  onRunCritic: () => void;
  onAfterFix: () => void;
}

const WIDGETS = ["faq", "key-takeaway", "callout", "table", "definition-list", "how-to-steps"];

export function ToolsSidepanel({
  articleId,
  hasPlanItem,
  defaults,
  effective,
  initialOverrides,
  onGenerateVariants,
  isGeneratingVariants,
  onRegenerate,
  isRegenerating,
  criticResult,
  isCriticRunning,
  onRunCritic,
  onAfterFix,
}: ToolsSidepanelProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [overrides, setOverrides] = useState<HubOverrides>(initialOverrides);

  useEffect(() => {
    setOverrides(initialOverrides);
  }, [initialOverrides]);

  const widgetsList = (() => {
    try {
      const parsed = overrides.widgetSetOverride ? JSON.parse(overrides.widgetSetOverride) : [];
      return Array.isArray(parsed) ? (parsed as string[]) : [];
    } catch {
      return [];
    }
  })();

  const saveMutation = useMutation({
    mutationFn: async () => {
      return apiRequest(`/api/admin/article-hub/${articleId}/overrides`, {
        method: "PATCH",
        body: JSON.stringify(overrides),
        headers: { "Content-Type": "application/json" },
      });
    },
    onSuccess: () => {
      toast({ title: t("articleHub.tools.savedToast", "Overrides lagret"), description: t("articleHub.tools.savedDescription", "Endringer bruker for fremtidig generering") });
      queryClient.invalidateQueries({ queryKey: ["article-hub", articleId] });
    },
    onError: (err) => {
      toast({ title: t("articleHub.tools.saveFailed", "Kunne ikke lagre"), description: String(err), variant: "destructive" });
    },
  });

  const toggleWidget = (w: string) => {
    const current = new Set(widgetsList);
    if (current.has(w)) current.delete(w);
    else current.add(w);
    const arr = Array.from(current);
    setOverrides(prev => ({ ...prev, widgetSetOverride: arr.length > 0 ? JSON.stringify(arr) : null }));
  };

  return (
    <aside
      className="w-80 shrink-0 border-l border-stone-200 bg-stone-50 h-[calc(100vh-65px)] sticky top-[65px] overflow-y-auto"
      data-testid="tools-sidepanel"
    >
      <div className="p-4 space-y-4">
        <QualityReport
          articleId={articleId}
          result={criticResult}
          isRunning={isCriticRunning}
          onRun={onRunCritic}
          onFixed={onAfterFix}
        />

        <NoveltyPanel articleId={articleId} />

        <div className="border border-stone-200 bg-white" data-testid="overrides-panel">
          <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Settings2 size={14} className="text-stone-700" />
              <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">{t("articleHub.tools.overridesHeading", "Overrides")}</span>
            </div>
            {!hasPlanItem && (
              <span className="text-[9px] uppercase tracking-wider text-stone-400">{t("articleHub.tools.noPlanLink", "Ingen plan-kobling")}</span>
            )}
          </div>

          {hasPlanItem ? (
            <div className="p-3 space-y-3">
              <div>
                <label className="text-[10px] uppercase tracking-wider text-stone-500 block mb-1">{t("articleHub.tools.tone", "Tone")}</label>
                <input
                  type="text"
                  value={overrides.toneOverride || ""}
                  onChange={e => setOverrides(prev => ({ ...prev, toneOverride: e.target.value || null }))}
                  placeholder={defaults.tone || t("articleHub.tools.tonePlaceholder", "informativ")}
                  className="w-full text-xs border border-stone-200 px-2 py-1.5 focus:outline-none focus:border-stone-400"
                  data-testid="input-override-tone"
                />
              </div>

              <div>
                <label className="text-[10px] uppercase tracking-wider text-stone-500 block mb-1">{t("articleHub.tools.length", "Lengde")}</label>
                <select
                  value={overrides.articleLengthOverride || ""}
                  onChange={e => setOverrides(prev => ({ ...prev, articleLengthOverride: e.target.value || null }))}
                  className="w-full text-xs border border-stone-200 px-2 py-1.5 focus:outline-none focus:border-stone-400 bg-white"
                  data-testid="select-override-length"
                >
                  <option value="">{t("articleHub.tools.lengthDefault", "Standard ({{value}})", { value: defaults.articleLength })}</option>
                  <option value="short">{t("articleHub.tools.lengthShort", "Kort")}</option>
                  <option value="medium">{t("articleHub.tools.lengthMedium", "Medium")}</option>
                  <option value="long">{t("articleHub.tools.lengthLong", "Lang")}</option>
                </select>
              </div>

              <div>
                <label className="text-[10px] uppercase tracking-wider text-stone-500 block mb-1">{t("articleHub.tools.audience", t("toolsSidepanel:maalgruppe"))}</label>
                <textarea
                  value={overrides.targetAudienceOverride || ""}
                  onChange={e => setOverrides(prev => ({ ...prev, targetAudienceOverride: e.target.value || null }))}
                  placeholder={defaults.targetAudience || t("articleHub.tools.audiencePlaceholder", t("toolsSidepanel:standardMaalgruppe"))}
                  rows={2}
                  className="w-full text-xs border border-stone-200 px-2 py-1.5 focus:outline-none focus:border-stone-400 resize-none"
                  data-testid="input-override-audience"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] uppercase tracking-wider text-stone-500 block mb-1">{t("articleHub.tools.images", "Bilder")}</label>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={overrides.imageCountOverride ?? ""}
                    onChange={e => setOverrides(prev => ({ ...prev, imageCountOverride: e.target.value ? parseInt(e.target.value, 10) : null }))}
                    placeholder={t("articleHub.tools.auto", "auto")}
                    className="w-full text-xs border border-stone-200 px-2 py-1.5 focus:outline-none focus:border-stone-400"
                    data-testid="input-override-image-count"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase tracking-wider text-stone-500 block mb-1">{t("articleHub.tools.internalLinks", "Interne lenker")}</label>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={overrides.internalLinkCountOverride ?? ""}
                    onChange={e => setOverrides(prev => ({ ...prev, internalLinkCountOverride: e.target.value ? parseInt(e.target.value, 10) : null }))}
                    placeholder={t("articleHub.tools.auto", "auto")}
                    className="w-full text-xs border border-stone-200 px-2 py-1.5 focus:outline-none focus:border-stone-400"
                    data-testid="input-override-link-count"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] uppercase tracking-wider text-stone-500 block mb-1.5">{t("articleHub.tools.widgetSet", "Widget-sett")}</label>
                <div className="flex flex-wrap gap-1.5">
                  {WIDGETS.map(w => (
                    <button
                      key={w}
                      onClick={() => toggleWidget(w)}
                      className={`text-[10px] px-2 py-1 border transition-colors ${widgetsList.includes(w)
                          ? "bg-[#D4AF37] border-[#D4AF37] text-stone-900"
                          : "bg-white border-stone-200 text-stone-600 hover:border-stone-400"
                        }`}
                      data-testid={`toggle-widget-${w}`}
                    >
                      {w}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-[10px] uppercase tracking-wider text-stone-500 block mb-1">{t("articleHub.tools.externalSources", "Eksterne kilder (én per linje)")}</label>
                <textarea
                  value={overrides.externalSourcesOverride || ""}
                  onChange={e => setOverrides(prev => ({ ...prev, externalSourcesOverride: e.target.value || null }))}
                  placeholder="https://www.fhi.no/..."
                  rows={3}
                  className="w-full text-[11px] border border-stone-200 px-2 py-1.5 focus:outline-none focus:border-stone-400 font-mono resize-none"
                  data-testid="input-override-sources"
                />
              </div>

              <div>
                <label className="text-[10px] uppercase tracking-wider text-stone-500 block mb-1">{t("articleHub.tools.variantsCount", "Antall varianter")}</label>
                <select
                  value={overrides.variantsCount}
                  onChange={e => setOverrides(prev => ({ ...prev, variantsCount: parseInt(e.target.value, 10) }))}
                  className="w-full text-xs border border-stone-200 px-2 py-1.5 focus:outline-none focus:border-stone-400 bg-white"
                  data-testid="select-variants-count"
                >
                  <option value={1}>{t("articleHub.tools.variantsDefault", "1 (standard)")}</option>
                  <option value={2}>{t("articleHub.tools.variantsTwo", "2 varianter")}</option>
                  <option value={3}>{t("articleHub.tools.variantsThree", "3 varianter")}</option>
                </select>
              </div>

              <button
                onClick={() => saveMutation.mutate()}
                disabled={saveMutation.isPending}
                className="w-full inline-flex items-center justify-center gap-1.5 text-xs px-3 py-2 bg-stone-900 text-white hover:bg-stone-700 disabled:opacity-50 transition-colors"
                data-testid="button-save-overrides"
              >
                {saveMutation.isPending ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                {t("articleHub.tools.saveOverrides", "Lagre overrides")}
              </button>
            </div>
          ) : (
            <div className="p-4 text-[11px] text-stone-500 leading-snug">
              {t("articleHub.tools.noPlanInfo", "Denne artikkelen er ikke koblet til en innholdsplan. Overrides er tilgjengelig for AI-genererte artikler fra planen.")}
            </div>
          )}
        </div>

        <div className="border border-stone-200 bg-white" data-testid="actions-panel">
          <div className="px-4 py-3 border-b border-stone-200 flex items-center gap-2">
            <Sparkles size={14} className="text-stone-700" />
            <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">{t("articleHub.tools.aiActions", "AI-handlinger")}</span>
          </div>
          <div className="p-3 space-y-2">
            <button
              onClick={onGenerateVariants}
              disabled={isGeneratingVariants}
              className="w-full inline-flex items-center justify-between gap-2 text-xs px-3 py-2 border border-stone-200 hover:border-stone-400 disabled:opacity-50 transition-colors bg-white"
              data-testid="button-generate-variants"
            >
              <span className="flex items-center gap-2">
                <Layers size={12} />
                {t("articleHub.tools.generateVariants", "Generer {{count}} varianter", { count: effective.variantsCount > 1 ? effective.variantsCount : 2 })}
              </span>
              {isGeneratingVariants && <Loader2 size={12} className="animate-spin" />}
            </button>
            <button
              onClick={onRegenerate}
              disabled={isRegenerating}
              className="w-full inline-flex items-center justify-between gap-2 text-xs px-3 py-2 border border-stone-200 hover:border-stone-400 disabled:opacity-50 transition-colors bg-white"
              data-testid="button-regenerate-article"
            >
              <span className="flex items-center gap-2">
                <RefreshCw size={12} />
                {t("articleHub.tools.regenerateBasedOnWeaknesses", t("toolsSidepanel:fornyArtikkelBasertPaaSvakheter"))}
              </span>
              {isRegenerating && <Loader2 size={12} className="animate-spin" />}
            </button>
            <a
              href={`/artikkel/${articleId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full inline-flex items-center justify-between gap-2 text-xs px-3 py-2 border border-stone-200 hover:border-stone-400 transition-colors bg-white"
              data-testid="button-open-public"
            >
              <span className="flex items-center gap-2">
                <ExternalLink size={12} />
                {t("articleHub.tools.openPublic", t("toolsSidepanel:aapneOffentligForhaandsvisning"))}
              </span>
            </a>
          </div>
        </div>

        <div className="border border-stone-200 bg-white" data-testid="effective-panel">
          <div className="px-4 py-2 border-b border-stone-200">
            <span className="text-[10px] uppercase tracking-wider text-stone-500">{t("articleHub.tools.effectiveSettings", "Effektive innstillinger")}</span>
          </div>
          <dl className="px-4 py-2 space-y-1 text-[11px]">
            <div className="flex justify-between">
              <dt className="text-stone-400">{t("articleHub.tools.tone", "Tone")}</dt>
              <dd className="text-stone-700 truncate max-w-[160px]" title={effective.tone || ""}>{effective.tone || "—"}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-stone-400">{t("articleHub.tools.length", "Lengde")}</dt>
              <dd className="text-stone-700">{effective.articleLength}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-stone-400">{t("articleHub.tools.images", "Bilder")}</dt>
              <dd className="text-stone-700">{effective.imageCount ?? t("articleHub.tools.auto", "auto")}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-stone-400">{t("articleHub.tools.internalLinks", "Interne lenker")}</dt>
              <dd className="text-stone-700">{effective.internalLinkCount ?? t("articleHub.tools.auto", "auto")}</dd>
            </div>
          </dl>
        </div>
      </div>
    </aside>
  );
}
