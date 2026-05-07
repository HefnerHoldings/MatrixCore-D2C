import {
  Eye, EyeOff, Star, Play, PauseCircle, Plus,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { VariantData } from "./AdCreativeStudioTab-types";
import { VGNativePreview, AddVariantInline } from "./AdCreativeStudioTab-helpers";

interface CampaignExpandedContentProps {
  campaignId: string;
  variants: VariantData[];
  updatingVariant: string | null;
  previewVariantId: string | null;
  setPreviewVariantId: (id: string | null) => void;
  updateVariantStatus: (id: string, status: string) => void;
  isAddingVariant: boolean;
  setAddingVariantCampaignId: (id: string | null) => void;
}

export function CampaignExpandedContent({
  campaignId, variants, updatingVariant, previewVariantId,
  setPreviewVariantId, updateVariantStatus, isAddingVariant, setAddingVariantCampaignId,
}: CampaignExpandedContentProps) {
  const { t } = useTranslation();
  return (
    <>
      {variants.length > 0 && (
        <div className="border-t border-stone-100">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-stone-50 border-b border-stone-100">
                  <th className="text-left text-[9px] font-medium text-stone-500 px-4 py-2 w-16">Bilde</th>
                  <th className="text-left text-[9px] font-medium text-stone-500 py-2">Variant</th>
                  <th className="text-left text-[9px] font-medium text-stone-500 py-2">utm_id</th>
                  <th className="text-right text-[9px] font-medium text-stone-500 py-2 pr-3">Imp.</th>
                  <th className="text-right text-[9px] font-medium text-stone-500 py-2 pr-3">Klikk</th>
                  <th className="text-right text-[9px] font-medium text-stone-500 py-2 pr-3">CTR</th>
                  <th className="text-right text-[9px] font-medium text-stone-500 py-2 pr-3">Konv.</th>
                  <th className="text-right text-[9px] font-medium text-stone-500 py-2 pr-3">Omsetn.</th>
                  <th className="text-right text-[9px] font-medium text-stone-500 py-2 pr-3">Status</th>
                  <th className="py-2 pr-4" />
                </tr>
              </thead>
              <tbody>
                {[...variants].sort((a, b) => (b.conversions || 0) - (a.conversions || 0)).flatMap((v, vi) => {
                  const vCtr = v.impressions > 0 ? ((v.clicks / v.impressions) * 100).toFixed(1) : "0";
                  const isWinner = vi === 0 && v.conversions > 0;
                  const isLoading = updatingVariant === v.id;
                  const isPreviewing = previewVariantId === v.id;
                  const rows = [
                    <tr key={v.id} className={`border-b border-stone-50 ${isWinner ? "bg-[#D4AF37]/5" : ""}`}>
                      <td className="px-4 py-1.5 w-16">
                        {v.imageUrl
                          ? <img src={v.imageUrl} className="h-10 w-16 object-cover border border-stone-200" alt="" />
                          : <div className="h-10 w-16 bg-stone-100 border border-stone-200 flex items-center justify-center"><span className="text-[8px] text-stone-300">–</span></div>
                        }
                      </td>
                      <td className="py-2 pr-3">
                        <div className="flex items-center gap-1">
                          <span className="font-semibold text-stone-700">Var. {v.variantLabel}</span>
                          {isWinner && <Star size={9} fill="#D4AF37" className="text-[#D4AF37]" />}
                        </div>
                        {v.headline && <p className="text-[9px] text-stone-400 truncate max-w-[130px]">{v.headline}</p>}
                      </td>
                      <td className="py-2 pr-3">
                        <span className="font-mono text-[9px] text-stone-500">{v.utmId || "–"}</span>
                      </td>
                      <td className="text-right py-2 pr-3 text-stone-600">{v.impressions > 0 ? v.impressions.toLocaleString("nb-NO") : "–"}</td>
                      <td className="text-right py-2 pr-3 text-stone-600">{v.clicks > 0 ? v.clicks.toLocaleString("nb-NO") : "–"}</td>
                      <td className="text-right py-2 pr-3 text-stone-500">{vCtr}%</td>
                      <td className="text-right py-2 pr-3 text-stone-600">{v.conversions || "–"}</td>
                      <td className="text-right py-2 pr-3 text-stone-600">{v.revenue > 0 ? `${v.revenue.toLocaleString("nb-NO")} kr` : "–"}</td>
                      <td className="text-right py-2 pr-3">
                        <span className={`text-[9px] px-1.5 py-0.5 ${v.status === "active" ? "bg-stone-50 text-stone-700" : v.status === "paused" ? "bg-stone-100 text-stone-500" : v.status === "scaling" ? "bg-[#D4AF37]/10 text-[#C4A030]" : "bg-stone-50 text-stone-400"}`}>
                          {v.status === "active" ? "Aktiv" : v.status === "paused" ? "Pauset" : v.status === "scaling" ? "↑ Eskaler" : v.status}
                        </span>
                      </td>
                      <td className="py-2 pr-4">
                        <div className="flex items-center gap-1 justify-end">
                          <button
                            onClick={() => setPreviewVariantId(isPreviewing ? null : v.id)}
                            className={`text-[9px] px-1.5 py-0.5 border transition-colors ${isPreviewing ? "border-stone-400 bg-stone-100 text-stone-700" : "border-stone-200 text-stone-400 hover:border-stone-400 hover:text-stone-600"}`}
                            title={t("adCreativeStudioTabCards:visVgNativeForhaandsvisning")}
                            data-testid={`button-preview-${v.id}`}
                          >
                            {isPreviewing ? <EyeOff size={8} className="inline" /> : <Eye size={8} className="inline" />}
                          </button>
                          {v.status === "paused" ? (
                            <button onClick={() => updateVariantStatus(v.id, "active")} disabled={isLoading} className="text-[9px] px-1.5 py-0.5 bg-stone-800 text-white disabled:opacity-40">
                              {isLoading ? "…" : <Play size={8} className="inline" />}
                            </button>
                          ) : (
                            <button onClick={() => updateVariantStatus(v.id, "paused")} disabled={isLoading} className="text-[9px] px-1.5 py-0.5 border border-stone-200 text-stone-500 hover:border-stone-200 hover:text-stone-500 disabled:opacity-40">
                              {isLoading ? "…" : <PauseCircle size={8} className="inline" />}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ];
                  if (isPreviewing) {
                    rows.push(
                      <tr key={`${v.id}-preview`}>
                        <td colSpan={10} className="px-4 py-4 bg-stone-50 border-b border-stone-100">
                          <div className="flex items-start gap-6">
                            <VGNativePreview imageUrl={v.imageUrl} headline={v.headline} />
                            <div className="flex-1 min-w-0 pt-1">
                              <p className="text-[10px] font-semibold text-stone-600 uppercase tracking-wide mb-2">{t("adCreativeStudioTabCards:vGNativeForhaandsvisning")}</p>
                              <p className="text-[10px] text-stone-400 mb-3">Slik vil annonsen se ut i Schibsted sitt native-nettverk.</p>
                              {!v.imageUrl && (
                                <p className="text-[10px] text-stone-500 bg-stone-50 px-2 py-1.5 border border-stone-200">
                                  Ingen bilde tilknyttet — legg til bilde via «Legg til variant»-skjemaet.
                                </p>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    );
                  }
                  return rows;
                })}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-2 border-t border-stone-50">
            {isAddingVariant ? (
              <AddVariantInline
                campaignId={campaignId}
                existingCount={variants.length}
                onDone={() => setAddingVariantCampaignId(null)}
              />
            ) : (
              <button
                onClick={() => setAddingVariantCampaignId(campaignId)}
                className="flex items-center gap-1 text-[10px] text-stone-500 hover:text-stone-800 transition-colors py-1"
                data-testid={`button-add-variant-${campaignId}`}
              >
                <Plus size={11} /> Legg til variant
              </button>
            )}
          </div>
        </div>
      )}
      {variants.length === 0 && (
        <div className="border-t border-stone-100">
          {isAddingVariant ? (
            <AddVariantInline
              campaignId={campaignId}
              existingCount={0}
              onDone={() => setAddingVariantCampaignId(null)}
            />
          ) : (
            <div className="px-4 py-3 flex items-center justify-between">
              <p className="text-[10px] text-stone-400">{t("adCreative.cards.noVariants", t("adCreativeStudioTabCards:ingenVarianterEnnaa"))}</p>
              <button
                onClick={() => setAddingVariantCampaignId(campaignId)}
                className="flex items-center gap-1 text-[10px] text-[#D4AF37] hover:text-[#C4A030] transition-colors"
                data-testid={`button-add-variant-empty-${campaignId}`}
              >
                <Plus size={11} /> Legg til variant
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
}
