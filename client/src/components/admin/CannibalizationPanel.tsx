import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import { AlertTriangle, Loader2, RefreshCw, X, TrendingDown } from "lucide-react";

interface CannibalizationSummary {
  totalKeywords: number;
  cannibalized: number;
  totalPotentialSavings: number;
  reports: Array<{
    id: string;
    keyword: string;
    organicPosition: number | null;
    paidSpend: number;
    potentialSavings: number;
    recommendation: string;
    status: string;
    createdAt: string;
  }>;
}

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("nb-NO", { style: "decimal" }).format(amount) + " kr";
}

export function CannibalizationPanel() {
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery<CannibalizationSummary>({
    queryKey: ["cannibalization"],
    queryFn: () => apiRequest("/api/admin/cannibalization"),
  });

  const runMutation = useMutation({
    mutationFn: () => apiRequest("/api/admin/cannibalization/run", { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["cannibalization"] }),
  });

  const dismissMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/admin/cannibalization/${id}/dismiss`, { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["cannibalization"] }),
  });

  const openReports = data?.reports.filter(r => r.status === "open") || [];
  const hasData = data && data.totalKeywords > 0;

  return (
    <div className="bg-white border border-stone-200 overflow-hidden" data-testid="panel-cannibalization">
      <div className="py-5 px-6">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <TrendingDown size={16} className="text-stone-700" />
            <div>
              <p className="text-sm font-semibold text-[#1C1C1C]">Kannibaliseringsrapport</p>
              <p className="text-xs text-stone-500 mt-0.5">Søkeord der organisk allerede dominerer og betalte annonser kan kuttes</p>
            </div>
          </div>
          <button
            onClick={() => runMutation.mutate()}
            disabled={runMutation.isPending}
            className="border border-stone-200 text-stone-700 hover:bg-stone-50 px-3 py-1.5 text-xs font-medium inline-flex items-center disabled:opacity-50"
            data-testid="button-run-cannibalization"
          >
            {runMutation.isPending ? (
              <><Loader2 size={12} className="animate-spin mr-1" />Analyserer...</>
            ) : (
              <><RefreshCw size={12} className="mr-1" />Kjør analyse</>
            )}
          </button>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 size={16} className="animate-spin text-stone-400" />
          </div>
        ) : hasData ? (
          <>
            <div className="grid grid-cols-2 gap-3 mb-4">
              <div className="border border-stone-100 p-3">
                <p className="text-xs text-stone-500">Kannibaliserte søkeord</p>
                <p className="text-lg font-semibold text-[#1C1C1C]" data-testid="text-cannibalized-count">
                  {data.cannibalized}
                </p>
              </div>
              <div className="border border-stone-100 p-3">
                <p className="text-xs text-stone-500">Potensiell besparelse</p>
                <p className="text-lg font-semibold text-amber-600" data-testid="text-potential-savings">
                  {formatCurrency(data.totalPotentialSavings)}
                </p>
                <p className="text-[10px] text-stone-400">per måned</p>
              </div>
            </div>

            {openReports.length > 0 && (
              <div>
                <p className="text-xs font-medium text-stone-600 mb-2">Åpne funn:</p>
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {openReports.map((report) => (
                    <div key={report.id} className="border border-stone-100 p-3" data-testid={`card-cannibalization-${report.id}`}>
                      <div className="flex items-start justify-between mb-1">
                        <span className="text-xs font-medium text-[#1C1C1C]">{report.keyword}</span>
                        <button
                          onClick={() => dismissMutation.mutate(report.id)}
                          className="text-stone-400 hover:text-stone-600 ml-2"
                          data-testid={`button-dismiss-${report.id}`}
                        >
                          <X size={12} />
                        </button>
                      </div>
                      <div className="flex items-center gap-3 text-[10px] text-stone-500 mb-1.5">
                        <span>Organisk pos: {report.organicPosition || "—"}</span>
                        <span>Betalt: {formatCurrency(report.paidSpend)}</span>
                        <span className="text-amber-600 font-medium">Spar: {formatCurrency(report.potentialSavings)}</span>
                      </div>
                      <p className="text-[10px] text-stone-500">{report.recommendation}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="text-center py-6">
            <TrendingDown size={24} className="mx-auto text-stone-300 mb-2" />
            <p className="text-xs text-stone-500">Ingen kannibaliseringsdata</p>
            <p className="text-[10px] text-stone-400 mt-1">Kjør en analyse for å finne overlapp mellom organisk og betalt trafikk</p>
          </div>
        )}
      </div>
    </div>
  );
}
