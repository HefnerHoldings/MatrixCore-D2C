import { useQuery } from "@tanstack/react-query";
import {
  DollarSign,
  ShoppingCart,
  TrendingUp,
  Target,
  Megaphone,
  UsersRound,
  FlaskConical,
  Brain,
  Wand2,
  BarChart3,
} from "lucide-react";
import { DashboardSection } from "@/components/admin/shared/DashboardSection";
import { MiniKPIStripe } from "@/components/admin/shared/MiniKPIStripe";
import { fmtCurrency, fmtCompact } from "@/components/admin/shared/formatters";
import { apiRequest } from "@/lib/admin-utils";

type ExpandedView = "kampanjebygger" | "malgrupper" | "ab-testing" | "senter" | "annonsestudio" | "kampanjeanalyse" | null;

interface KampanjerDashboardProps {
  onExpand: (view: ExpandedView) => void;
}

interface Campaign {
  id: string;
  name: string;
  objective: string;
  status: string;
  totalSpend: number;
  totalConversions: number;
  totalRevenue: number;
}

interface AbTest {
  id: string;
  name: string;
  page: string;
  element: string;
  status: string;
}

interface Segment {
  id: string;
  name: string;
  estimatedSize: number;
  isActive: boolean;
  segmentType: string;
}

const STATUS_LABELS: Record<string, string> = {
  draft: "Utkast",
  active: "Aktiv",
  paused: "Pauset",
  completed: "Fullført",
  running: "Aktiv",
};

const STATUS_COLORS: Record<string, string> = {
  draft: "bg-stone-100 text-stone-600",
  active: "bg-emerald-50 text-emerald-700",
  paused: "bg-amber-50 text-amber-700",
  completed: "bg-stone-100 text-stone-700",
  running: "bg-emerald-50 text-emerald-700",
};

export function KampanjerDashboard({ onExpand }: KampanjerDashboardProps) {
  const { data: campaigns = [] } = useQuery<Campaign[]>({
    queryKey: ["/api/admin/ads/campaigns"],
  });

  const { data: tests = [] } = useQuery<AbTest[]>({
    queryKey: ["/api/admin/ab-tests"],
  });

  const { data: segments = [] } = useQuery<Segment[]>({
    queryKey: ["segments"],
    queryFn: () => apiRequest<Segment[]>("/api/admin/segments"),
    retry: 1,
  });

  const totalSpend = campaigns.reduce((s, c) => s + (c.totalSpend || 0), 0);
  const totalConv = campaigns.reduce((s, c) => s + (c.totalConversions || 0), 0);
  const totalRev = campaigns.reduce((s, c) => s + (c.totalRevenue || 0), 0);
  const avgCpa = totalConv > 0 ? Math.round(totalSpend / totalConv) : 0;
  const roas = totalSpend > 0 ? (totalRev / totalSpend).toFixed(1) : "0.0";

  const activeCampaigns = campaigns.filter(c => c.status === "active" || c.status === "running");
  const runningTests = tests.filter(t => t.status === "running");
  const activeSegments = segments.filter(s => s.isActive);

  return (
    <div data-testid="panel-kampanjer-dashboard">
      <div className="mb-5">
        <div className="flex items-center gap-2.5 mb-1">
          <Megaphone size={20} className="text-[#D4AF37]" />
          <h2 className="text-xl font-bold text-stone-900 tracking-tight">Kampanjer</h2>
        </div>
        <p className="text-xs text-stone-500 mb-4">Annonsekampanjer, målgrupper, A/B-tester og markedsinnsikt samlet i ett dashboard.</p>
        <div className="flex items-center gap-1 flex-wrap">
          {[
            { label: "Annonsestudio", icon: <Wand2 size={12} />, view: "annonsestudio" as ExpandedView },
            { label: "Kampanjebygger", icon: <Megaphone size={12} />, view: "kampanjebygger" as ExpandedView },
            { label: "Kampanjeanalyse", icon: <BarChart3 size={12} />, view: "kampanjeanalyse" as ExpandedView },
            { label: "Målgrupper", icon: <UsersRound size={12} />, view: "malgrupper" as ExpandedView },
            { label: "A/B-testing", icon: <FlaskConical size={12} />, view: "ab-testing" as ExpandedView },
            { label: "MarkedsføringsSenter", icon: <Brain size={12} />, view: "senter" as ExpandedView },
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
          { label: "Forbruk", value: fmtCurrency(totalSpend), icon: <DollarSign size={12} /> },
          { label: "Konverteringer", value: fmtCompact(totalConv), icon: <ShoppingCart size={12} /> },
          { label: "ROAS", value: `${roas}x`, icon: <TrendingUp size={12} /> },
          { label: "Snitt CPA", value: avgCpa > 0 ? `${fmtCurrency(avgCpa)}` : "–", icon: <Target size={12} /> },
        ]}
      />

      <DashboardSection
        title="Aktive kampanjer"
        description="Annonsekampanjer med forbruk, konverteringer og ROAS"
        icon={<Megaphone size={16} />}
        onExpand={() => onExpand("kampanjebygger")}
        badge={activeCampaigns.length}
        delay={0.05}
        testId="section-active-campaigns"
      >
        {campaigns.length === 0 ? (
          <p className="text-xs text-stone-400" data-testid="text-no-campaigns">Ingen kampanjer opprettet ennå</p>
        ) : (
          <div className="space-y-2">
            {campaigns.slice(0, 5).map(c => {
              const cpa = c.totalConversions > 0 ? Math.round(c.totalSpend / c.totalConversions) : 0;
              const cRoas = c.totalSpend > 0 ? (c.totalRevenue / c.totalSpend).toFixed(1) : "0";
              return (
                <div key={c.id} className="flex items-center justify-between py-1.5 border-b border-stone-50 last:border-0" data-testid={`row-campaign-${c.id}`}>
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`text-[10px] font-medium px-1.5 py-0.5 ${STATUS_COLORS[c.status] || "bg-stone-100 text-stone-600"}`}>
                      {STATUS_LABELS[c.status] || c.status}
                    </span>
                    <span className="text-xs font-medium text-stone-800 truncate">{c.name}</span>
                  </div>
                  <div className="flex items-center gap-4 text-[11px] text-stone-500 shrink-0">
                    <span>{fmtCurrency(c.totalSpend || 0)}</span>
                    <span>{c.totalConversions || 0} konv.</span>
                    <span>{cRoas}x</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </DashboardSection>

      <DashboardSection
        title="Målgrupper"
        description="Segmenter for retargeting og lookalike-audiences"
        icon={<UsersRound size={16} />}
        onExpand={() => onExpand("malgrupper")}
        badge={activeSegments.length}
        delay={0.1}
        testId="section-audiences"
      >
        {segments.length === 0 ? (
          <p className="text-xs text-stone-400" data-testid="text-no-segments">Ingen segmenter opprettet ennå</p>
        ) : (
          <div className="space-y-2">
            {segments.slice(0, 5).map(seg => (
              <div key={seg.id} className="flex items-center justify-between py-1.5 border-b border-stone-50 last:border-0" data-testid={`row-segment-${seg.id}`}>
                <div className="flex items-center gap-2">
                  <span className={`w-1.5 h-1.5 rounded-full ${seg.isActive ? "bg-emerald-500" : "bg-stone-300"}`} />
                  <span className="text-xs font-medium text-stone-800">{seg.name}</span>
                  <span className="text-[10px] text-stone-400">{seg.segmentType === "lookalike_seed" ? "Lookalike" : "Custom"}</span>
                </div>
                <span className="text-[11px] text-stone-500">{fmtCompact(seg.estimatedSize)} brukere</span>
              </div>
            ))}
          </div>
        )}
      </DashboardSection>

      <DashboardSection
        title="A/B-tester"
        description="Pågående og fullførte eksperimenter"
        icon={<FlaskConical size={16} />}
        onExpand={() => onExpand("ab-testing")}
        badge={runningTests.length}
        delay={0.15}
        testId="section-ab-tests"
      >
        {tests.length === 0 ? (
          <p className="text-xs text-stone-400" data-testid="text-no-tests">Ingen A/B-tester opprettet ennå</p>
        ) : (
          <div className="space-y-2">
            {tests.slice(0, 5).map(t => (
              <div key={t.id} className="flex items-center justify-between py-1.5 border-b border-stone-50 last:border-0" data-testid={`row-test-${t.id}`}>
                <div className="flex items-center gap-2">
                  <span className={`text-[10px] font-medium px-1.5 py-0.5 ${STATUS_COLORS[t.status] || "bg-stone-100 text-stone-600"}`}>
                    {STATUS_LABELS[t.status] || t.status}
                  </span>
                  <span className="text-xs font-medium text-stone-800">{t.name}</span>
                </div>
                <span className="text-[11px] text-stone-400">{t.page} · {t.element}</span>
              </div>
            ))}
          </div>
        )}
      </DashboardSection>

      <DashboardSection
        title="Markedsinnsikt"
        description="AI-strategireviews, landingssider og kunnskapsbase"
        icon={<Brain size={16} />}
        onExpand={() => onExpand("senter")}
        delay={0.2}
        testId="section-market-insight"
        compact
      >
        <p className="text-xs text-stone-500">
          Strategireviews, landingssider, eksperimenter og kunnskapsbase samlet i MarkedsføringsSenter.
        </p>
      </DashboardSection>
    </div>
  );
}
