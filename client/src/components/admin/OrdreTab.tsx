import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ShoppingCart, Users, Repeat, TrendingDown, CalendarDays, DollarSign } from "lucide-react";
import { SubNav } from "@/components/admin/shared/SubNav";
import { OrdersTab as EnhancedOrdersTab } from "@/components/admin/OrdersTab";
import { CustomersTab } from "@/components/admin/CustomersTab";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import { apiRequest, formatCurrency } from "@/lib/admin-utils";

type Section = "ordre" | "kunder";

const SUB_NAV_ITEMS = [
  { key: "ordre", label: "Ordre", icon: <ShoppingCart size={14} /> },
  { key: "kunder", label: "Kunder", icon: <Users size={14} /> },
];

interface SubscriptionStats {
  active: number;
  cancelled: number;
  onHold: number;
  avgDurationDays: number;
  churnRate30d: number;
  avgClv: number;
}

interface OrdreTabProps {
  initialSearch?: string;
  initialSection?: Section;
  onNavigate?: (tab: string, filter?: any) => void;
}

export function OrdreTab({ initialSearch, initialSection, onNavigate }: OrdreTabProps) {
  const [activeSection, setActiveSection] = useState<Section>(initialSection || "ordre");

  const { data: subStats } = useQuery<SubscriptionStats>({
    queryKey: ["subscription-stats"],
    queryFn: () => apiRequest<SubscriptionStats>("/api/admin/subscriptions/stats"),
    retry: 1,
  });

  return (
    <div data-testid="panel-ordre-tab">
      {subStats && (subStats.active > 0 || subStats.cancelled > 0) && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-0 border border-stone-200 divide-x divide-stone-200 bg-white mb-6" data-testid="subscription-kpis">
          <div className="px-4 py-3">
            <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
              <Repeat size={10} /> Aktive abonnenter
              <InfoTooltip text="Antall kunder med aktive abonnementer." size={10} />
            </div>
            <p className="text-xl font-bold text-green-600 mt-0.5">{subStats.active}</p>
          </div>
          <div className="px-4 py-3">
            <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
              <TrendingDown size={10} /> Churn-rate (30d)
              <InfoTooltip text="Andel kansellerte abonnementer siste 30 dager i forhold til aktive." size={10} />
            </div>
            <p className={`text-xl font-bold mt-0.5 ${subStats.churnRate30d > 10 ? "text-red-600" : subStats.churnRate30d > 5 ? "text-amber-600" : "text-green-600"}`}>
              {subStats.churnRate30d.toFixed(1)}%
            </p>
          </div>
          <div className="px-4 py-3">
            <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
              <CalendarDays size={10} /> Gj.snitt varighet
              <InfoTooltip text="Gjennomsnittlig antall dager et abonnement har vart." size={10} />
            </div>
            <p className="text-xl font-bold text-stone-900 mt-0.5">{Math.round(subStats.avgDurationDays)}d</p>
          </div>
          <div className="px-4 py-3">
            <div className="text-[10px] font-semibold text-stone-500 uppercase tracking-wider flex items-center gap-1">
              <DollarSign size={10} /> Gj.snitt LTV
              <InfoTooltip text="Gjennomsnittlig kundelivstidsverdi for abonnenter." size={10} />
            </div>
            <p className="text-xl font-bold text-stone-900 mt-0.5">{formatCurrency(subStats.avgClv)}</p>
          </div>
        </div>
      )}

      <div className="mb-6">
        <SubNav
          items={SUB_NAV_ITEMS}
          activeKey={activeSection}
          onSelect={(key) => setActiveSection(key as Section)}
        />
      </div>
      {activeSection === "ordre" && <EnhancedOrdersTab initialSearch={initialSearch} />}
      {activeSection === "kunder" && <CustomersTab initialSearch={initialSearch} onNavigate={onNavigate} />}
    </div>
  );
}
