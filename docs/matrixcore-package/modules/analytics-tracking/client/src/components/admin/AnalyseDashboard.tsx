import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import { DashboardSection } from "@/components/admin/shared/DashboardSection";
import { MiniKPIStripe } from "@/components/admin/shared/MiniKPIStripe";
import { fmtCompact, fmtPercent, fmtTime } from "@/components/admin/shared/formatters";
import {
  Users,
  Eye,
  TrendingUp,
  Clock,
  BarChart3,
  Fingerprint,
  Activity,
} from "lucide-react";

type ExpandedView = "avansert" | "besokere" | "sporing" | null;

interface AnalyseDashboardProps {
  onExpand: (view: ExpandedView) => void;
}

export function AnalyseDashboard({ onExpand }: AnalyseDashboardProps) {
  const { data: overview } = useQuery({
    queryKey: ["analytics-overview-dashboard"],
    queryFn: () => apiRequest<any>("/api/analytics/overview?days=30"),
    retry: 1,
  });

  const { data: orderStats } = useQuery({
    queryKey: ["order-stats-dashboard"],
    queryFn: () => apiRequest<any>("/api/orders/stats"),
    retry: 1,
  });

  const { data: visitorStats } = useQuery({
    queryKey: ["admin-visitor-profiles-count"],
    queryFn: () => apiRequest<{ visitors: any[]; total: number }>("/api/admin/visitor-profiles?limit=1&offset=0"),
    retry: 1,
  });

  const { data: emqStats } = useQuery({
    queryKey: ["admin-fb-emq-dashboard"],
    queryFn: () => apiRequest<any[]>("/api/admin/fb/emq?days=7"),
    retry: 1,
  });

  const totalVisitors = overview?.uniqueVisitors ?? visitorStats?.total ?? 0;
  const pageViews = overview?.totalPageViews ?? 0;
  const convRate = overview?.conversionRate ?? 0;
  const avgTimeToConvert = overview?.avgTimeToConvert ?? 0;

  const totalTracked = emqStats?.reduce((s: number, e: any) => s + e.count, 0) ?? 0;
  const avgSuccessRate = emqStats && emqStats.length > 0
    ? emqStats.reduce((s: number, e: any) => s + e.successRate * e.count, 0) / (totalTracked || 1)
    : 0;

  return (
    <div data-testid="panel-analyse-dashboard">
      <div className="mb-5">
        <div className="flex items-center gap-2.5 mb-1">
          <TrendingUp size={20} className="text-[#D4AF37]" />
          <h2 className="text-xl font-bold text-stone-900 tracking-tight">Analyse</h2>
        </div>
        <p className="text-xs text-stone-500 mb-4">Trafikk, besøkere, konverteringer og sporingsdata — alt i sanntid.</p>
        <div className="flex items-center gap-1 flex-wrap">
          {[
            { label: "Avansert analyse", icon: <BarChart3 size={12} />, view: "avansert" as ExpandedView },
            { label: "Besøkerprofiler", icon: <Fingerprint size={12} />, view: "besokere" as ExpandedView },
            { label: "Facebook-sporing", icon: <Activity size={12} />, view: "sporing" as ExpandedView },
          ].map(link => (
            <button
              key={link.view}
              onClick={() => onExpand(link.view)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium text-stone-500 hover:text-[#D4AF37] border border-stone-200 hover:border-[#D4AF37]/40 bg-white transition-colors"
              data-testid={`quicklink-${link.view}`}
            >
              {link.icon}
              {link.label}
            </button>
          ))}
        </div>
      </div>

      <MiniKPIStripe
        items={[
          { label: "Besøkende", value: fmtCompact(totalVisitors), icon: <Users size={12} /> },
          { label: "Sidevisninger", value: fmtCompact(pageViews), icon: <Eye size={12} /> },
          { label: "Konv.rate", value: fmtPercent(convRate), icon: <TrendingUp size={12} /> },
          { label: "Tid til kjøp", value: avgTimeToConvert > 0 ? fmtTime(avgTimeToConvert) : "—", icon: <Clock size={12} /> },
        ]}
      />

      <DashboardSection
        title="Avansert analyse"
        description="Kohorter, geografi, attribusjon og retensjon"
        icon={<BarChart3 size={16} />}
        onExpand={() => onExpand("avansert")}
        delay={0.1}
        testId="section-avansert-analyse"
      >
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <SummaryCard label="Kohorter" value="Vis data" sub="Ukentlig kilde-analyse" />
          <SummaryCard label="Geografi" value="Vis kart" sub="Regioner & byer" />
          <SummaryCard label="Attribusjon" value="Multi-touch" sub="Første/siste berøring" />
          <SummaryCard label="Retensjon" value="Gjenkjøp" sub="Kundelojalitet" />
        </div>
      </DashboardSection>

      <DashboardSection
        title="Besøkere"
        description="Detaljerte besøkerprofiler med 38+ datapunkter"
        icon={<Fingerprint size={16} />}
        onExpand={() => onExpand("besokere")}
        badge={visitorStats?.total}
        delay={0.2}
        testId="section-besokere"
      >
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <SummaryCard label="Totalt profiler" value={fmtCompact(visitorStats?.total ?? 0)} sub="38+ datapunkter" />
          <SummaryCard label="Fingeravtrykk" value="Aktiv" sub="Enhets- & nettleserdata" />
          <SummaryCard label="Privatliv" value="VPN & AdBlock" sub="Deteksjon aktiv" />
        </div>
      </DashboardSection>

      <DashboardSection
        title="Sporing"
        description="Facebook CAPI-hendelser, suksessrate og datakvalitet"
        icon={<Activity size={16} />}
        onExpand={() => onExpand("sporing")}
        delay={0.3}
        testId="section-sporing"
      >
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <SummaryCard label="Hendelser sendt" value={fmtCompact(totalTracked)} sub="Siste 7 dager" />
          <SummaryCard label="Suksessrate" value={fmtPercent(avgSuccessRate)} sub="Facebook CAPI" />
          <SummaryCard label="EMQ Score" value={emqStats && emqStats.length > 0 ? (Math.min((emqStats.reduce((s: number, e: any) => s + e.avgParams * e.count, 0) / (totalTracked || 1) / 13) * 10, 10)).toFixed(1) : "—"} sub="Datakvalitet" />
          <SummaryCard label="Hendelsestyper" value={emqStats?.length ?? 0} sub="Unike hendelser" />
        </div>
      </DashboardSection>
    </div>
  );
}

function SummaryCard({ label, value, sub }: { label: string; value: string | number; sub: string }) {
  return (
    <div className="bg-stone-50 border border-stone-100 px-3 py-2.5">
      <p className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider">{label}</p>
      <p className="text-sm font-bold text-stone-900 mt-0.5 tabular-nums">{value}</p>
      <p className="text-[10px] text-stone-400 mt-0.5">{sub}</p>
    </div>
  );
}
