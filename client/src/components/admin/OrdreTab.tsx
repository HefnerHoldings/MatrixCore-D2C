import { useState } from "react";
import { ShoppingCart, Users } from "lucide-react";
import { SubNav } from "@/components/admin/shared/SubNav";
import { PeriodSelector, type PeriodSelection } from "@/components/admin/shared/PeriodSelector";
import { SalesKPISection, DailySalesTrend, UserPatternsSection, OrdersTab as OrdersListTab } from "@/components/admin/OrdersTab";
import { CustomersTab } from "@/components/admin/CustomersTab";

type Section = "ordre" | "kunder";

const SUB_NAV_ITEMS = [
  { key: "ordre", label: "Salg & Ordre", icon: <ShoppingCart size={14} /> },
  { key: "kunder", label: "Kunder", icon: <Users size={14} /> },
];

interface OrdreTabProps {
  initialSearch?: string;
  initialSection?: Section;
  onNavigate?: (tab: string, filter?: any) => void;
}

export function OrdreTab({ initialSearch, initialSection, onNavigate }: OrdreTabProps) {
  const [activeSection, setActiveSection] = useState<Section>(initialSection || "ordre");
  const [period, setPeriod] = useState<PeriodSelection | null>(null);

  return (
    <div data-testid="panel-ordre-tab">
      <div className="mb-6">
        <SubNav
          items={SUB_NAV_ITEMS}
          activeKey={activeSection}
          onSelect={(key) => setActiveSection(key as Section)}
        />
      </div>

      {activeSection === "ordre" && (
        <div className="space-y-8">
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div>
              <h2 className="text-2xl font-serif text-[#1C1C1C]" data-testid="heading-sales">Salg</h2>
              <p className="text-sm text-stone-500 mt-1">Salgsresultater, kanalkvalitet og brukermønstre</p>
            </div>
            <div className="flex items-center gap-3">
              <button
                onClick={() => setActiveSection("kunder")}
                className="text-[11px] font-medium px-3 py-1.5 border border-stone-200 text-stone-600 hover:bg-stone-50 transition-colors"
                data-testid="link-to-customers"
              >
                <Users size={12} className="inline mr-1" />
                Kunder
              </button>
            </div>
          </div>

          <PeriodSelector
            onChange={setPeriod}
            defaultPeriod="last_30"
          />

          {period && (
            <>
              <SalesKPISection period={period} />
              <DailySalesTrend period={period} />
              <UserPatternsSection period={period} />
              <OrdersListTab initialSearch={initialSearch} period={period} />
            </>
          )}
        </div>
      )}

      {activeSection === "kunder" && <CustomersTab initialSearch={initialSearch} onNavigate={onNavigate} />}
    </div>
  );
}
