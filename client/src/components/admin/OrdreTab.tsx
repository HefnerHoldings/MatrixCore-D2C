import { useState } from "react";
import { ShoppingCart, Users, BarChart3, ShieldAlert } from "lucide-react";
import { SubNav } from "@/components/admin/shared/SubNav";
import { PeriodSelector, type PeriodSelection } from "@/components/admin/shared/PeriodSelector";
import { SalesKPISection, DailySalesTrend, UserPatternsSection, OrdersTab as OrdersListTab } from "@/components/admin/OrdersTab";
import { CustomersTab } from "@/components/admin/CustomersTab";
import { FraudTab } from "@/components/admin/FraudTab";

type Section = "salg" | "ordre" | "svindel" | "kunder";

const SUB_NAV_ITEMS = [
  { key: "salg", label: "Salg", icon: <BarChart3 size={14} /> },
  { key: "ordre", label: "Ordre", icon: <ShoppingCart size={14} /> },
  { key: "svindel", label: "Svindel", icon: <ShieldAlert size={14} /> },
  { key: "kunder", label: "Kunder", icon: <Users size={14} /> },
];

interface OrdreTabProps {
  initialSearch?: string;
  initialSection?: string;
  onNavigate?: (tab: string, filter?: any) => void;
}

export function OrdreTab({ initialSearch, initialSection, onNavigate }: OrdreTabProps) {
  const resolveSection = (s?: string): Section => {
    if (s === "kunder" || s === "svindel" || s === "ordre" || s === "salg") return s;
    return "salg";
  };
  const [activeSection, setActiveSection] = useState<Section>(resolveSection(initialSection));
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

      {activeSection === "salg" && (
        <div className="space-y-8">
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div>
              <h2 className="text-2xl font-serif text-[#1C1C1C]" data-testid="heading-sales">Salg</h2>
              <p className="text-sm text-stone-500 mt-1">Salgsresultater, kanalkvalitet og brukermønstre</p>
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
            </>
          )}
        </div>
      )}

      {activeSection === "ordre" && (
        <div className="space-y-6">
          <div>
            <h2 className="text-2xl font-serif text-[#1C1C1C]" data-testid="heading-orders">Ordreoversikt</h2>
            <p className="text-sm text-stone-500 mt-1">Alle ordrer med søk, filtrering og detaljer</p>
          </div>

          <PeriodSelector
            onChange={setPeriod}
            defaultPeriod="last_30"
          />

          {period && (
            <OrdersListTab initialSearch={initialSearch} period={period} />
          )}
        </div>
      )}

      {activeSection === "svindel" && (
        <FraudTab
          onBack={() => setActiveSection("salg")}
          onNavigate={(tab, filter) => {
            if (tab === "orders") {
              setActiveSection("ordre");
            } else if (tab === "customers") {
              setActiveSection("kunder");
            } else if (onNavigate) {
              onNavigate(tab === "visitors" ? "analyse" : tab, filter);
            }
          }}
        />
      )}

      {activeSection === "kunder" && <CustomersTab initialSearch={initialSearch} onNavigate={onNavigate} />}
    </div>
  );
}
