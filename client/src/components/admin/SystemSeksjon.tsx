import { useState, useEffect } from "react";
import { DriftTab } from "@/components/admin/DriftTab";
import { InnstillingerTab } from "@/components/admin/InnstillingerTab";

type SystemSection = "drift" | "innstillinger";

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
      {activeSection === "drift" && (
        <DriftTab onNavigate={onNavigate} initialSection={driftInitialSection} />
      )}

      {activeSection === "innstillinger" && (
        <InnstillingerTab isSuperAdmin={isSuperAdmin} />
      )}
    </div>
  );
}
