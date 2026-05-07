import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest, formatKr } from "@/lib/admin-utils";
import {
  Globe,
  ChevronDown,
  ChevronRight,
  Loader2,
} from "lucide-react";
import type { LandingPagesResponse } from "./types";
import { fmt, crColor } from "./utils";

import { useTranslation } from "react-i18next";
export function LandingPagesSection({ days, includeAdmin = false }: { days: number; includeAdmin?: boolean }) {
  const [expandedPage, setExpandedPage] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery<LandingPagesResponse>({
    queryKey: ["mc-landing-pages", days, includeAdmin],
    queryFn: () => apiRequest<LandingPagesResponse>(`/api/admin/marketing-center/landing-pages?days=${days}&includeAdmin=${includeAdmin}`),
    refetchInterval: 60000,
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="w-6 h-6 animate-spin text-stone-400" />
      </div>
    );
  }

  if (error || !data) {
    return <p className="text-sm text-stone-500 text-center py-8">Kunne ikke laste landingssidedata</p>;
  }

  if (data.landingPages.length === 0) {
    return (
      <div className="text-center py-12" data-testid="empty-landing-pages">
        <Globe size={24} className="text-stone-400 mx-auto mb-3" />
        <p className="text-sm text-stone-600 font-medium">{t("landingPagesSection:ingenLandingssideDataEnnaa")}</p>
        <p className="text-xs text-stone-500 mt-1">{t("landingPagesSection:konverteringsdataVilVisesHerNaar")}</p>
      </div>
    );
  }

  return (
    <div data-testid="mc-landing-pages">
      <div className="overflow-x-auto">
        <table className="w-full text-[12px]" data-testid="table-landing-pages">
          <thead>
            <tr className="border-b border-stone-200 text-stone-500">
              <th className="text-left py-3 px-3 font-medium"></th>
              <th className="text-left py-3 px-3 font-medium">Landingsside</th>
              <th className="text-right py-3 px-3 font-medium">{t("landingPagesSection:besoek")}</th>
              <th className="text-right py-3 px-3 font-medium">Konv.</th>
              <th className="text-right py-3 px-3 font-medium">CR</th>
              <th className="text-right py-3 px-3 font-medium">Omsetning</th>
              {data.landingPages[0]?.spend !== undefined && (
                <>
                  <th className="text-right py-3 px-3 font-medium">Kostnad</th>
                  <th className="text-right py-3 px-3 font-medium">CPA</th>
                  <th className="text-right py-3 px-3 font-medium">ROAS</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {data.landingPages.map((lp, idx) => {
              const isExpanded = expandedPage === lp.page;
              const hasAdTypes = lp.byAdType && lp.byAdType.length > 0;

              return (
                <React.Fragment key={lp.page}>
                  <tr
                    className={`border-b border-stone-100 hover:bg-stone-50 transition-colors ${hasAdTypes ? "cursor-pointer" : ""}`}
                    onClick={() => hasAdTypes && setExpandedPage(isExpanded ? null : lp.page)}
                    data-testid={`row-lp-${idx}`}
                  >
                    <td className="py-3 px-3 w-8">
                      {hasAdTypes && (
                        isExpanded
                          ? <ChevronDown size={12} className="text-stone-400" />
                          : <ChevronRight size={12} className="text-stone-400" />
                      )}
                    </td>
                    <td className="py-3 px-3 text-stone-800 font-medium max-w-[250px] truncate" data-testid={`text-lp-page-${idx}`}>
                      {lp.page}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-stone-600">{fmt(lp.visits)}</td>
                    <td className="py-3 px-3 text-right tabular-nums text-stone-700 font-medium">{fmt(lp.conversions)}</td>
                    <td className="py-3 px-3 text-right">
                      <span className={`inline-block px-1.5 py-0.5 rounded text-[11px] font-semibold tabular-nums ${crColor(lp.conversionRate)}`} data-testid={`badge-cr-${idx}`}>
                        {lp.conversionRate}%
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-stone-700 font-medium">{formatKr(lp.revenue)}</td>
                    {lp.spend !== undefined && (
                      <>
                        <td className="py-3 px-3 text-right tabular-nums text-stone-600">{formatKr(lp.spend || 0)}</td>
                        <td className="py-3 px-3 text-right tabular-nums text-stone-600">{formatKr(lp.cpa || 0)}</td>
                        <td className="py-3 px-3 text-right tabular-nums text-stone-700 font-medium">{lp.roas || 0}x</td>
                      </>
                    )}
                  </tr>
                  {isExpanded && hasAdTypes && (
                    lp.byAdType!.map((at, ati) => (
                      <tr
                        key={`${lp.page}-${at.adType}`}
                        className="bg-stone-50/50 border-b border-stone-100/50"
                        data-testid={`row-lp-adtype-${idx}-${ati}`}
                      >
                        <td className="py-2 px-3"></td>
                        <td className="py-2 px-3 pl-8 text-stone-500 text-[11px]">
                          <span className="inline-flex items-center gap-1">
                            <span className="w-1.5 h-1.5 bg-[#D4AF37] rounded" />
                            {at.adType}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-right tabular-nums text-stone-500 text-[11px]">{fmt(at.visits)}</td>
                        <td className="py-2 px-3 text-right tabular-nums text-stone-600 text-[11px]">{fmt(at.conversions)}</td>
                        <td className="py-2 px-3 text-right">
                          <span className={`inline-block px-1 py-0.5 rounded text-[10px] font-semibold tabular-nums ${crColor(at.conversionRate)}`}>
                            {at.conversionRate}%
                          </span>
                        </td>
                        <td className="py-2 px-3 text-right tabular-nums text-stone-600 text-[11px]">{formatKr(at.revenue)}</td>
                        {at.spend !== undefined && (
                          <>
                            <td className="py-2 px-3 text-right tabular-nums text-stone-500 text-[11px]">{formatKr(at.spend)}</td>
                            <td className="py-2 px-3 text-right tabular-nums text-stone-500 text-[11px]"></td>
                            <td className="py-2 px-3 text-right tabular-nums text-stone-500 text-[11px]"></td>
                          </>
                        )}
                      </tr>
                    ))
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
