import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import { TrendingUp, Loader2, BarChart3 } from "lucide-react";

interface CategoryRoi {
  categoryId: string;
  categoryName: string;
  articles: number;
  totalCost: number;
  totalRevenue: number;
  totalConversions: number;
  uniqueCustomers: number;
  ltv: number;
  cac: number;
  ltvCacRatio: number;
  roi: number;
}

interface ArticleRevenue {
  id: string;
  title: string;
  slug: string;
  views: number;
  conversions: number;
  revenue: number;
}

interface ExtendedRoiData {
  categoryRoi: CategoryRoi[];
  topArticlesByRevenue: ArticleRevenue[];
  summary: {
    totalArticles: number;
    totalRevenue: number;
    totalCost: number;
    overallRoi: number;
  };
}

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("nb-NO", { style: "decimal" }).format(amount) + " kr";
}

function getLtvCacColor(ratio: number): string {
  if (ratio >= 3) return "text-emerald-600";
  if (ratio >= 1.5) return "text-amber-600";
  return "text-red-600";
}

export function ExtendedRoiPanel() {
  const { data, isLoading } = useQuery<ExtendedRoiData>({
    queryKey: ["content-roi-extended"],
    queryFn: () => apiRequest("/api/admin/content-roi-extended"),
  });

  const hasData = data && data.categoryRoi.length > 0;

  return (
    <div className="bg-white border border-stone-200 overflow-hidden" data-testid="panel-extended-roi">
      <div className="py-5 px-6">
        <div className="flex items-center gap-2 mb-4">
          <BarChart3 size={16} className="text-stone-700" />
          <div>
            <p className="text-sm font-semibold text-[#1C1C1C]">LTV:CAC per innholdskategori</p>
            <p className="text-xs text-stone-500 mt-0.5">Livstidsverdi vs. anskaffelseskostnad per kategori</p>
          </div>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 size={16} className="animate-spin text-stone-400" />
          </div>
        ) : hasData ? (
          <>
            <div className="grid grid-cols-3 gap-3 mb-4">
              <div className="border border-stone-100 p-3">
                <p className="text-xs text-stone-500">Total inntekt</p>
                <p className="text-lg font-semibold text-[#1C1C1C]" data-testid="text-total-revenue">
                  {formatCurrency(data.summary.totalRevenue)}
                </p>
              </div>
              <div className="border border-stone-100 p-3">
                <p className="text-xs text-stone-500">Total kostnad</p>
                <p className="text-lg font-semibold text-[#1C1C1C]" data-testid="text-total-cost">
                  {formatCurrency(data.summary.totalCost)}
                </p>
              </div>
              <div className="border border-stone-100 p-3">
                <p className="text-xs text-stone-500">Total ROI</p>
                <p className="text-lg font-semibold text-[#1C1C1C]" data-testid="text-overall-roi">
                  {data.summary.overallRoi}%
                </p>
              </div>
            </div>

            <div className="mb-4">
              <p className="text-xs font-medium text-stone-600 mb-2">LTV:CAC per kategori:</p>
              <div className="space-y-2">
                {data.categoryRoi.map((cat) => (
                  <div key={cat.categoryId} className="border border-stone-100 p-3" data-testid={`card-category-roi-${cat.categoryId}`}>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-medium text-[#1C1C1C]">{cat.categoryName}</span>
                      <span className={`text-sm font-semibold ${getLtvCacColor(cat.ltvCacRatio)}`}>
                        {cat.ltvCacRatio}x
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-[10px] text-stone-500">
                      <span>{cat.articles} artikler</span>
                      <span>LTV: {formatCurrency(cat.ltv)}</span>
                      <span>CAC: {formatCurrency(cat.cac)}</span>
                      <span>Konv: {cat.totalConversions}</span>
                    </div>
                    <div className="mt-1.5 h-1 bg-stone-100 overflow-hidden">
                      <div
                        className={`h-full ${cat.ltvCacRatio >= 3 ? 'bg-emerald-500' : cat.ltvCacRatio >= 1.5 ? 'bg-amber-500' : 'bg-red-400'}`}
                        style={{ width: `${Math.min(cat.ltvCacRatio * 20, 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {data.topArticlesByRevenue.length > 0 && (
              <div>
                <p className="text-xs font-medium text-stone-600 mb-2">Pipeline-bidrag (topp artikler):</p>
                <div className="space-y-1 max-h-48 overflow-y-auto">
                  {data.topArticlesByRevenue.map((art) => (
                    <div key={art.id} className="flex items-center justify-between text-xs py-1 border-b border-stone-50 last:border-0">
                      <span className="text-stone-600 truncate mr-2 max-w-[50%]">{art.title}</span>
                      <div className="flex items-center gap-3 text-[10px] text-stone-500 shrink-0">
                        <span>{art.conversions} konv</span>
                        <span className="font-medium text-emerald-600">{formatCurrency(art.revenue)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="text-center py-6">
            <BarChart3 size={24} className="mx-auto text-stone-300 mb-2" />
            <p className="text-xs text-stone-500">Ingen ROI-data ennå</p>
            <p className="text-[10px] text-stone-400 mt-1">Publiser artikler og vent på konverteringer for å se LTV:CAC</p>
          </div>
        )}
      </div>
    </div>
  );
}
