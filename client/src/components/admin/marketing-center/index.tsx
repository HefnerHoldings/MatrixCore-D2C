import { useState } from "react";
import { motion } from "framer-motion";
import {
  BarChart3,
  Globe,
  FlaskConical,
  Target,
  FileText,
  DollarSign,
  Brain,
  BookOpen,
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { OverviewSection } from "./OverviewSection";
import { LandingPagesSection } from "./LandingPagesSection";
import { ExperimentsSection } from "./ExperimentsSection";
import { AdTestSection } from "./AdTestSection";
import { ArticlesSection } from "./ArticlesSection";
import { BudgetSection } from "./BudgetSection";
import { AIStrategistSection } from "./AIStrategistSection";
import { KnowledgeBaseSection } from "./KnowledgeBaseSection";
import { FullScreenHeader } from "@/components/admin/shared/FullScreenHeader";

type SubSection = "oversikt" | "landingssider" | "eksperimenter" | "annonsetest" | "artikler" | "budsjett" | "ai-strateg" | "kunnskapsbase";

const subNavItems: { id: SubSection; label: string; icon: any }[] = [
  { id: "oversikt", label: "Oversikt", icon: BarChart3 },
  { id: "landingssider", label: "Landingssider", icon: Globe },
  { id: "eksperimenter", label: "Eksperimenter", icon: FlaskConical },
  { id: "annonsetest", label: "Annonsetest", icon: Target },
  { id: "artikler", label: "Artikler", icon: FileText },
  { id: "budsjett", label: "Budsjett & Skalering", icon: DollarSign },
  { id: "ai-strateg", label: "AI-strateg", icon: Brain },
  { id: "kunnskapsbase", label: "Kunnskapsbase", icon: BookOpen },
];

interface MarketingCenterTabProps {
  onBack?: () => void;
}

export function MarketingCenterTab({ onBack }: MarketingCenterTabProps = {}) {
  const [activeSection, setActiveSection] = useState<SubSection>("oversikt");
  const [days, setDays] = useState("30");
  const daysNum = parseInt(days);

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-0" data-testid="marketing-center-tab">
      {onBack && (
        <FullScreenHeader
          title="MarkedsføringsSenter"
          icon={<Brain size={16} />}
          onBack={onBack}
        />
      )}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4">
        <div>
          <h2 className="text-xl font-bold text-stone-900 tracking-tight" data-testid="text-mc-title">MarkedsføringsSenter</h2>
          <p className="text-xs text-stone-500 mt-0.5">Helhetlig oversikt over markedsføring, eksperimenter og AI-strategi</p>
        </div>
        <Select value={days} onValueChange={setDays}>
          <SelectTrigger className="w-36 h-9 text-xs border-stone-300 bg-stone-50 text-stone-700" data-testid="select-mc-days">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="7">Siste 7 dager</SelectItem>
            <SelectItem value="14">Siste 14 dager</SelectItem>
            <SelectItem value="30">Siste 30 dager</SelectItem>
            <SelectItem value="90">Siste 90 dager</SelectItem>
            <SelectItem value="180">Siste 180 dager</SelectItem>
            <SelectItem value="365">Siste 365 dager</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="flex items-center gap-0 border-b border-stone-200 overflow-x-auto" data-testid="nav-mc-sections">
        {subNavItems.map((item) => (
          <button
            key={item.id}
            onClick={() => setActiveSection(item.id)}
            className={`flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium whitespace-nowrap border-b-2 transition-all ${
              activeSection === item.id
                ? "border-[#D4AF37] text-[#D4AF37]"
                : "border-transparent text-stone-500 hover:text-stone-700 hover:border-stone-300"
            }`}
            data-testid={`button-mc-section-${item.id}`}
          >
            <item.icon size={13} />
            {item.label}
          </button>
        ))}
      </div>

      <div className="pt-6">
        {activeSection === "oversikt" && <OverviewSection days={daysNum} />}
        {activeSection === "landingssider" && <LandingPagesSection days={daysNum} />}
        {activeSection === "eksperimenter" && <ExperimentsSection />}
        {activeSection === "annonsetest" && <AdTestSection days={daysNum} />}
        {activeSection === "artikler" && <ArticlesSection days={daysNum} />}
        {activeSection === "budsjett" && <BudgetSection days={daysNum} />}
        {activeSection === "ai-strateg" && <AIStrategistSection />}
        {activeSection === "kunnskapsbase" && <KnowledgeBaseSection />}
      </div>
    </motion.div>
  );
}
