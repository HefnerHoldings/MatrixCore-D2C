import { useQuery } from "@tanstack/react-query";
import { Zap, CheckCircle2, Clock, Target, BarChart3, Image, FileText, Video, Globe } from "lucide-react";
import { portalFetch } from "../lib/queryClient";

interface AutopilotPartnerData {
  lastRunDate: string | null;
  totalAssetsGenerated: number;
  approvedAssets: number;
  pendingAssets: number;
  topRecommendations: Array<{
    assetType: string;
    title: string;
    targetSegment: string;
    expectedRoas: number;
    qualityScore: number;
  }>;
  weeklyStats: {
    textsGenerated: number;
    imagesGenerated: number;
    videosGenerated: number;
    landingPagesGenerated: number;
    qualityGatePassRate: number | null;
  } | null;
}

const ASSET_ICONS: Record<string, typeof FileText> = {
  text: FileText,
  image: Image,
  video: Video,
  landing_page: Globe,
};

const ASSET_LABELS: Record<string, string> = {
  text: "Tekst",
  image: "Bilde",
  video: "Video",
  landing_page: "Landingsside",
};

export function AutopilotReport() {
  const { data, isLoading } = useQuery<AutopilotPartnerData>({
    queryKey: ["partner-autopilot"],
    queryFn: async () => {
      const res = await portalFetch("/api/partner/autopilot");
      if (!res.ok) throw new Error("Kunne ikke hente autopilot-data");
      return res.json();
    },
  });

  if (isLoading) {
    return (
      <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-5 animate-pulse" data-testid="loading-autopilot-report">
        <div className="h-5 bg-stone-700 rounded w-1/3 mb-4" />
        <div className="h-20 bg-stone-700/50 rounded" />
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="space-y-4" data-testid="panel-partner-autopilot">
      <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-5">
        <h3 className="text-sm font-bold text-[var(--portal-text)] mb-4 flex items-center gap-2">
          <Zap size={16} className="text-[var(--portal-accent)]" />
          Ukentlig Autopilot
        </h3>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
          <div className="bg-[var(--portal-card-deep)] rounded-lg p-3 text-center">
            <div className="text-2xl font-bold text-[var(--portal-text)]">{data.totalAssetsGenerated}</div>
            <div className="text-[10px] text-[var(--portal-text-muted)] mt-0.5">Generert totalt</div>
          </div>
          <div className="bg-[var(--portal-card-deep)] rounded-lg p-3 text-center">
            <div className="text-2xl font-bold text-green-400">{data.approvedAssets}</div>
            <div className="text-[10px] text-[var(--portal-text-muted)] mt-0.5">Godkjent</div>
          </div>
          <div className="bg-[var(--portal-card-deep)] rounded-lg p-3 text-center">
            <div className="text-2xl font-bold text-amber-400">{data.pendingAssets}</div>
            <div className="text-[10px] text-[var(--portal-text-muted)] mt-0.5">Venter</div>
          </div>
          <div className="bg-[var(--portal-card-deep)] rounded-lg p-3 text-center">
            <div className="text-2xl font-bold text-[var(--portal-accent)]">
              {data.weeklyStats?.qualityGatePassRate != null ? `${data.weeklyStats.qualityGatePassRate}%` : "—"}
            </div>
            <div className="text-[10px] text-[var(--portal-text-muted)] mt-0.5">Quality Gate</div>
          </div>
        </div>

        {data.weeklyStats && (
          <div className="grid grid-cols-4 gap-2 mb-4">
            {[
              { label: "Tekster", value: data.weeklyStats.textsGenerated, icon: FileText },
              { label: "Bilder", value: data.weeklyStats.imagesGenerated, icon: Image },
              { label: "Videoer", value: data.weeklyStats.videosGenerated, icon: Video },
              { label: "Sider", value: data.weeklyStats.landingPagesGenerated, icon: Globe },
            ].map((stat) => (
              <div key={stat.label} className="flex items-center gap-2 bg-stone-800/50 rounded-lg px-3 py-2">
                <stat.icon size={14} className="text-[var(--portal-text-muted)]" />
                <div>
                  <div className="text-sm font-bold text-[var(--portal-text)]">{stat.value}</div>
                  <div className="text-[9px] text-[var(--portal-text-muted)]">{stat.label}</div>
                </div>
              </div>
            ))}
          </div>
        )}

        {data.lastRunDate && (
          <div className="text-[10px] text-[var(--portal-text-muted)] flex items-center gap-1">
            <Clock size={10} />
            Siste kjøring: {new Date(data.lastRunDate).toLocaleDateString("nb-NO", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}
          </div>
        )}
      </div>

      {data.topRecommendations.length > 0 && (
        <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-5">
          <h3 className="text-sm font-bold text-[var(--portal-text)] mb-3 flex items-center gap-2">
            <Target size={16} className="text-[var(--portal-accent)]" />
            Targeting-anbefalinger
          </h3>
          <div className="space-y-2">
            {data.topRecommendations.map((rec, i) => {
              const Icon = ASSET_ICONS[rec.assetType] || FileText;
              return (
                <div key={i} className="flex items-center gap-3 bg-[var(--portal-card-deep)] rounded-lg p-3" data-testid={`card-recommendation-${i}`}>
                  <div className="w-8 h-8 bg-stone-800 rounded-lg flex items-center justify-center flex-shrink-0">
                    <Icon size={14} className="text-[var(--portal-text-muted)]" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-medium text-[var(--portal-text)] truncate">{rec.title}</div>
                    <div className="text-[10px] text-[var(--portal-text-muted)]">{rec.targetSegment}</div>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <div className={`text-xs font-bold ${rec.qualityScore >= 70 ? "text-green-400" : rec.qualityScore >= 50 ? "text-amber-400" : "text-red-400"}`}>
                      {rec.qualityScore}
                    </div>
                    <div className="text-[9px] text-[var(--portal-text-muted)]">ROAS {rec.expectedRoas}x</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
