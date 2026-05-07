// Task #624 — "Genererte annonser med dette DNA-et"-panel for Annonse-DNA-flata.
//
// Henter DNA-oppføringer joinet med tilhørende ad-creative-varianter fra
// `/api/creative-intelligence/creative-dna-with-variants` og viser konkret
// hvilke annonser som ble produsert med hvert mønster. Klikk på en rad
// åpner ad creative-studio med varianten preselektert via `?variant=…`.
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Loader2, Sparkles, ExternalLink, Image as ImageIcon, AlertTriangle } from "lucide-react";
import { apiRequest } from "@/lib/admin-utils";

import { useTranslation } from "react-i18next";
interface UncoveredVariantsResponse {
  count: number;
  linkTarget: string;
  variantIds: string[];
  sample: Array<{
    id: string;
    headline: string | null;
    status: string | null;
    campaignName: string | null;
  }>;
}

interface DnaVariant {
  id: string;
  label: string | null;
  headline: string | null;
  primaryText: string | null;
  status: string | null;
  imageUrl: string | null;
  impressions: number;
  clicks: number;
  roas: string | null;
  creativeId: string | null;
  creativeName: string | null;
  campaignId: string | null;
  campaignName: string | null;
}

interface DnaWithVariant {
  dnaId: string;
  hook: string | null;
  trigger: string | null;
  tone: string | null;
  formatPattern: string | null;
  ctaType: string | null;
  funnelStage: string | null;
  platform: string | null;
  createdAt: string;
  variant: DnaVariant | null;
}

export function GenererteAnnonserPanel() {
  const { data, isLoading, error } = useQuery<DnaWithVariant[]>({
    queryKey: ["/api/creative-intelligence/creative-dna-with-variants"],
    queryFn: () =>
      apiRequest<DnaWithVariant[]>(
        "/api/creative-intelligence/creative-dna-with-variants?limit=50",
      ),
  });

  const uncovered = useQuery<UncoveredVariantsResponse>({
    queryKey: ["/api/creative-intelligence/uncovered-variants"],
    queryFn: () =>
      apiRequest<UncoveredVariantsResponse>(
        "/api/creative-intelligence/uncovered-variants?limit=20",
      ),
  });

  const withVariant = (data ?? []).filter((d) => d.variant);
  const withoutVariant = (data ?? []).filter((d) => !d.variant);

  return (
    <div
      className="bg-white border border-stone-200 p-5 mt-6"
      data-testid="panel-genererte-annonser"
    >
      <div className="flex items-center gap-2 mb-1">
        <Sparkles size={16} className="text-[#D4AF37]" />
        <h2 className="text-sm font-semibold text-stone-800 uppercase tracking-wide">
          Genererte annonser med dette DNA-et
        </h2>
      </div>
      <p className="text-xs text-stone-500 mb-3 max-w-2xl">
        {t("_GenererteAnnonserPanel:hverDnaOppfoeringLagresNaar")}
        {t("_GenererteAnnonserPanel:klikkEnRadForAa")}
      </p>

      {uncovered.data && uncovered.data.count > 0 && (
        <Link
          href={uncovered.data.linkTarget}
          className="inline-flex items-center gap-2 mb-4 px-2.5 py-1.5 border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs"
          data-testid="link-uncovered-variants"
        >
          <AlertTriangle size={12} />
          <span>
            <span className="font-semibold" data-testid="text-uncovered-count">
              {uncovered.data.count}
            </span>{" "}
            varianter mangler DNA-kobling
          </span>
          <ExternalLink size={11} />
        </Link>
      )}
      {uncovered.data && uncovered.data.count === 0 && !uncovered.isLoading && (
        <div
          className="inline-flex items-center gap-2 mb-4 px-2.5 py-1.5 border border-emerald-200 bg-emerald-50 text-emerald-700 text-xs"
          data-testid="text-uncovered-zero"
        >
          ✓ Alle varianter har DNA-kobling
        </div>
      )}

      {isLoading ? (
        <div className="flex items-center justify-center py-10" data-testid="loading-genererte-annonser">
          <Loader2 size={18} className="animate-spin text-stone-400" />
        </div>
      ) : error ? (
        <div className="text-xs text-red-600" data-testid="error-genererte-annonser">
          Kunne ikke hente koblinger: {(error as Error).message}
        </div>
      ) : (data ?? []).length === 0 ? (
        <div className="text-xs text-stone-500 py-8 text-center border border-dashed border-stone-200">
          {t("_GenererteAnnonserPanel:ingenDnaOppfoeringerEnnaaDe")}
          genereres via pipeline-en.
        </div>
      ) : (
        <>
          {withVariant.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs" data-testid="table-genererte-annonser">
                <thead>
                  <tr className="border-b border-stone-200 text-left text-stone-500">
                    <th className="py-2 pr-3 font-medium">Annonse</th>
                    <th className="py-2 pr-3 font-medium">{t("_GenererteAnnonserPanel:kampanje")}</th>
                    <th className="py-2 pr-3 font-medium">Hook / Tone</th>
                    <th className="py-2 pr-3 font-medium">Plattform</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 pr-3 font-medium text-right">ROAS</th>
                    <th className="py-2 pr-3 font-medium" />
                  </tr>
                </thead>
                <tbody>
                  {withVariant.map((row) => {
                    const v = row.variant!;
                    const href = `/admin/marked/studio?variant=${encodeURIComponent(v.id)}`;
                    return (
                      <tr
                        key={row.dnaId}
                        className="border-b border-stone-100 hover:bg-stone-50"
                        data-testid={`row-generert-annonse-${row.dnaId}`}
                      >
                        <td className="py-2 pr-3">
                          <div className="flex items-center gap-2">
                            <div className="w-8 h-8 bg-stone-100 border border-stone-200 flex items-center justify-center flex-shrink-0 overflow-hidden">
                              {v.imageUrl ? (
                                <img
                                  src={v.imageUrl}
                                  alt=""
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <ImageIcon size={14} className="text-stone-400" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="text-stone-800 font-medium truncate max-w-[220px]">
                                {v.headline || v.creativeName || `Variant ${v.label ?? ""}`}
                              </div>
                              {v.primaryText && (
                                <div className="text-[10px] text-stone-500 truncate max-w-[220px]">
                                  {v.primaryText}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-2 pr-3 text-stone-600">
                          {v.campaignName || "—"}
                        </td>
                        <td className="py-2 pr-3 text-stone-600">
                          <div>{row.hook || "—"}</div>
                          <div className="text-[10px] text-stone-400">
                            {row.tone || ""}
                          </div>
                        </td>
                        <td className="py-2 pr-3 text-stone-600">
                          {row.platform || "—"}
                        </td>
                        <td className="py-2 pr-3">
                          <span
                            className={`px-1.5 py-0.5 text-[10px] font-medium ${
                              v.status === "active"
                                ? "bg-emerald-100 text-emerald-700"
                                : v.status === "paused"
                                ? "bg-stone-200 text-stone-700"
                                : "bg-stone-100 text-stone-600"
                            }`}
                          >
                            {v.status ?? "—"}
                          </span>
                        </td>
                        <td className="py-2 pr-3 text-stone-600 text-right font-mono">
                          {v.roas && Number(v.roas) > 0 ? Number(v.roas).toFixed(2) : "—"}
                        </td>
                        <td className="py-2 pr-3">
                          <Link
                            href={href}
                            className="inline-flex items-center gap-1 text-[#D4AF37] hover:underline"
                            data-testid={`link-open-variant-${v.id}`}
                          >
                            {t("_genererteAnnonserPanel:aapne")} <ExternalLink size={11} />
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="text-xs text-stone-500 py-6 text-center border border-dashed border-stone-200">
              {t("_GenererteAnnonserPanel:dNAOppfoeringerFinnesMenIngen")}
              {t("_GenererteAnnonserPanel:annonseVariantNaarPipelineEn")}
              vil de dukke opp her.
            </div>
          )}

          {withoutVariant.length > 0 && (
            <details className="mt-4 text-xs text-stone-500" data-testid="details-dna-uten-variant">
              <summary className="cursor-pointer select-none">
                + {withoutVariant.length} {t("_genererteAnnonserPanel:dnaOppfoeringerUtenVariant")}
              </summary>
              <ul className="mt-2 space-y-1 pl-4 list-disc">
                {withoutVariant.slice(0, 10).map((d) => (
                  <li key={d.dnaId}>
                    <span className="text-stone-700">{d.hook || "—"}</span>
                    {d.tone && <span className="text-stone-400"> · {d.tone}</span>}
                    {d.platform && <span className="text-stone-400"> · {d.platform}</span>}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </div>
  );
}
