import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { ContentPipeline } from "@/components/ContentPipeline";
import { ContentPlanTab } from "@/components/admin/ContentPlanTab";
import { ContentSettingsTab } from "@/components/admin/ContentSettingsTab";
import { AiMemoryTab } from "@/components/admin/AiMemoryTab";
import {
  Zap,
  ListChecks,
  Search,
  Settings,
  Brain,
  CheckCircle2,
  Clock,
  Loader2,
  AlertTriangle,
  FileText,
  ArrowRight,
} from "lucide-react";
import { SubNav } from "@/components/admin/shared/SubNav";
import { apiRequest } from "@/lib/admin-utils";

type AutopilotSection = "oversikt" | "ko" | "sokeord" | "innstillinger" | "ai-minne";

const sectionMap: Record<string, AutopilotSection> = {
  oversikt: "oversikt",
  pipeline: "oversikt",
  ko: "ko",
  queue: "ko",
  sokeord: "sokeord",
  plans: "sokeord",
  planer: "sokeord",
  innstillinger: "innstillinger",
  strategy: "innstillinger",
  "ai-minne": "ai-minne",
  "ai-memory": "ai-minne",
};

const SUB_NAV_ITEMS = [
  { key: "oversikt", label: "Pipeline", icon: <Zap size={14} /> },
  { key: "ko", label: "Kø & Status", icon: <ListChecks size={14} /> },
  { key: "sokeord", label: "Søkeord & Planer", icon: <Search size={14} /> },
  { key: "innstillinger", label: "Innstillinger", icon: <Settings size={14} /> },
  { key: "ai-minne", label: "AI-minne", icon: <Brain size={14} /> },
];

interface AutopilotSeksjonProps {
  initialSection?: string;
  onEditArticle?: (article: any) => void;
  onNewArticle?: () => void;
  onReviewArticle?: (articleId: string) => void;
}

interface PipelineStats {
  planned: number;
  approved: number;
  generating: number;
  generated: number;
  published: number;
  failed: number;
  total: number;
}

function PipelineOverviewHeader({ stats }: { stats: PipelineStats }) {
  const steps = [
    { label: "Planlagt", count: stats.planned, icon: Clock, color: "text-stone-500", bg: "bg-stone-100", border: "border-stone-200" },
    { label: "Godkjent", count: stats.approved, icon: CheckCircle2, color: "text-stone-500", bg: "bg-stone-50", border: "border-stone-200" },
    { label: "Genereres", count: stats.generating, icon: Loader2, color: "text-stone-600", bg: "bg-stone-50", border: "border-stone-200" },
    { label: "Generert", count: stats.generated, icon: FileText, color: "text-[#D4AF37]", bg: "bg-stone-50", border: "border-stone-200" },
    { label: "Publisert", count: stats.published, icon: CheckCircle2, color: "text-stone-700", bg: "bg-stone-50", border: "border-stone-200" },
  ];

  return (
    <div className="mb-6" data-testid="pipeline-overview-header">
      <div className="flex items-center gap-3 mb-4">
        <h2 className="text-lg font-semibold text-stone-900">Autopilot Pipeline</h2>
        {stats.failed > 0 && (
          <span className="flex items-center gap-1 text-xs text-stone-500 bg-stone-50 border border-stone-200 px-2 py-0.5">
            <AlertTriangle size={12} /> {stats.failed} feilet
          </span>
        )}
      </div>
      <div className="flex items-center gap-1" data-testid="pipeline-steps">
        {steps.map((step, i) => (
          <div key={step.label} className="flex items-center">
            <div className={`flex items-center gap-2 px-3 py-2 ${step.bg} border ${step.border} ${step.count > 0 ? 'opacity-100' : 'opacity-50'}`}>
              <step.icon size={14} className={`${step.color} ${step.label === 'Genereres' && step.count > 0 ? 'animate-spin' : ''}`} />
              <div>
                <div className={`text-xs font-medium ${step.color}`}>{step.label}</div>
                <div className="text-sm font-bold text-stone-900">{step.count}</div>
              </div>
            </div>
            {i < steps.length - 1 && (
              <ArrowRight size={14} className="text-stone-300 mx-0.5 flex-shrink-0" />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export function AutopilotSeksjon({
  initialSection,
  onEditArticle,
  onNewArticle,
  onReviewArticle,
}: AutopilotSeksjonProps) {
  const resolveSection = (s?: string): AutopilotSection => {
    if (!s) return "oversikt";
    return sectionMap[s] ?? "oversikt";
  };

  const [activeSection, setActiveSection] = useState<AutopilotSection>(resolveSection(initialSection));

  useEffect(() => {
    setActiveSection(resolveSection(initialSection));
  }, [initialSection]);

  const { data: statsData } = useQuery<PipelineStats>({
    queryKey: ["autopilot-stats"],
    queryFn: async () => {
      const items = await apiRequest<any[]>("/api/admin/content-plan-items");
      const stats: PipelineStats = { planned: 0, approved: 0, generating: 0, generated: 0, published: 0, failed: 0, total: 0 };
      for (const item of items) {
        const s = item.status as keyof PipelineStats;
        if (s in stats) stats[s]++;
        stats.total++;
      }
      return stats;
    },
    refetchInterval: 30000,
  });

  const stats = statsData ?? { planned: 0, approved: 0, generating: 0, generated: 0, published: 0, failed: 0, total: 0 };

  return (
    <div data-testid="panel-autopilot-seksjon">
      <SubNav
        items={SUB_NAV_ITEMS}
        activeKey={activeSection}
        onSelect={(key) => setActiveSection(key as AutopilotSection)}
      />

      <PipelineOverviewHeader stats={stats} />

      {activeSection === "oversikt" && (
        <ContentPipeline />
      )}

      {activeSection === "ko" && (
        <ContentPipeline queueMode />
      )}

      {activeSection === "sokeord" && (
        <ContentPlanTab />
      )}

      {activeSection === "innstillinger" && (
        <ContentSettingsTab />
      )}

      {activeSection === "ai-minne" && (
        <AiMemoryTab />
      )}
    </div>
  );
}
