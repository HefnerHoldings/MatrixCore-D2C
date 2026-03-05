import { useState } from "react";
import { ShoppingCart, Users } from "lucide-react";
import { SubNav } from "@/components/admin/shared/SubNav";
import { OrdersTab as EnhancedOrdersTab } from "@/components/admin/OrdersTab";
import { CustomersTab } from "@/components/admin/CustomersTab";

type Section = "ordre" | "kunder";

const SUB_NAV_ITEMS = [
  { key: "ordre", label: "Ordre", icon: <ShoppingCart size={14} /> },
  { key: "kunder", label: "Kunder", icon: <Users size={14} /> },
];

interface OrdreTabProps {
  initialSearch?: string;
  initialSection?: Section;
}

export function OrdreTab({ initialSearch, initialSection }: OrdreTabProps) {
  const [activeSection, setActiveSection] = useState<Section>(initialSection || "ordre");

  return (
    <div data-testid="panel-ordre-tab">
      <div className="mb-6">
        <SubNav
          items={SUB_NAV_ITEMS}
          activeKey={activeSection}
          onSelect={(key) => setActiveSection(key as Section)}
        />
      </div>
      {activeSection === "ordre" && <EnhancedOrdersTab initialSearch={initialSearch} />}
      {activeSection === "kunder" && <CustomersTab initialSearch={initialSearch} />}
    </div>
  );
}
