import { useState, useEffect } from "react";
import { Webhook, Settings } from "lucide-react";
import { SubNav } from "@/components/admin/shared/SubNav";
import { DriftTab } from "@/components/admin/DriftTab";
import { InnstillingerTab } from "@/components/admin/InnstillingerTab";

type SystemSection = "drift" | "innstillinger";

const SUB_NAV_ITEMS = [
  { key: "drift", label: "Drift", icon: <Webhook size={14} /> },
  { key: "innstillinger", label: "Innstillinger", icon: <Settings size={14} /> },
];

const sectionMap: Record<string, SystemSection> = {
  drift: "drift",
  woocommerce: "drift",
  innstillinger: "innstillinger",
  settings: "innstillinger",
  media: "innstillinger",
  redirects: "innstillinger",
  integrations: "innstillinger",
  users: "innstillinger",
  brukere: "innstillinger",
  aktivitetslogg: "innstillinger",
};

interface SystemSeksjonProps {
  initialSection?: string;
  isSuperAdmin?: boolean;
  onNavigate?: (tab: string, filter?: any) => void;
}

export function SystemSeksjon({ initialSection, isSuperAdmin, onNavigate }: SystemSeksjonProps) {
  const resolveSection = (s?: string): SystemSection => {
    if (!s) return "drift";
    return sectionMap[s] ?? "drift";
  };

  const [activeSection, setActiveSection] = useState<SystemSection>(resolveSection(initialSection));

  useEffect(() => {
    const resolved = resolveSection(initialSection);
    setActiveSection(resolved);
  }, [initialSection]);

  const driftInitialSection =
    initialSection === "woocommerce" ? "woocommerce" : undefined;

  return (
    <div data-testid="panel-system-seksjon">
      <div className="mb-6">
        <SubNav
          items={SUB_NAV_ITEMS}
          activeKey={activeSection}
          onSelect={(key) => setActiveSection(key as SystemSection)}
        />
      </div>

      {activeSection === "drift" && (
        <DriftTab onNavigate={onNavigate} initialSection={driftInitialSection} />
      )}

      {activeSection === "innstillinger" && (
        <InnstillingerTab isSuperAdmin={isSuperAdmin} />
      )}
    </div>
  );
}
