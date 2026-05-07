import { useState, useEffect, lazy, Suspense } from "react";
import { DriftTab } from "@/components/admin/DriftTab";
import { InnstillingerTab } from "@/components/admin/InnstillingerTab";
import { PortalUsersTab } from "@/components/admin/PortalUsersTab";
import { BegreperTab } from "@/components/admin/BegreperTab";
import { AdminUrlBuilder } from "@/components/admin/AdminUrlBuilder";

import { useTranslation } from "react-i18next";
const KommunikasjonsloggTab = lazy(() => import("@/components/admin/KommunikasjonsloggTab").then(m => ({ default: m.KommunikasjonsloggTab })));
const EpostMalerTab = lazy(() => import("@/components/admin/EpostMalerTab").then(m => ({ default: m.EpostMalerTab })));

type SystemSection = "drift" | "innstillinger" | "portal" | "kommunikasjonslogg" | "epostmaler" | "begreper" | "url-builder";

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
  portal: "portal",
  portalbrukere: "portal",
  kommunikasjonslogg: "kommunikasjonslogg",
  epostmaler: "epostmaler",
  "email-templates": "epostmaler",
  begreper: "begreper",
  glossary: "begreper",
  ordliste: "begreper",
  "url-builder": "url-builder",
};

interface SystemSeksjonProps {
  initialSection?: string;
  initialSearch?: string;
  isSuperAdmin?: boolean;
  onNavigate?: (tab: string, filter?: any) => void;
}

export function SystemSeksjon({ initialSection, initialSearch, isSuperAdmin, onNavigate }: SystemSeksjonProps) {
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
        <DriftTab onNavigate={onNavigate} initialSection={driftInitialSection} initialSearch={initialSearch} />
      )}

      {activeSection === "innstillinger" && (
        <InnstillingerTab isSuperAdmin={isSuperAdmin} />
      )}

      {activeSection === "portal" && (
        <PortalUsersTab />
      )}

      {activeSection === "kommunikasjonslogg" && (
        <Suspense fallback={<div className="p-8 text-stone-400">Laster kommunikasjonslogg...</div>}>
          <KommunikasjonsloggTab />
        </Suspense>
      )}

      {activeSection === "epostmaler" && (
        <Suspense fallback={<div className="p-8 text-stone-400">Laster e-postmaler...</div>}>
          <EpostMalerTab />
        </Suspense>
      )}

      {activeSection === "begreper" && (
        <BegreperTab />
      )}

      {activeSection === "url-builder" && (
        <AdminUrlBuilder />
      )}
    </div>
  );
}
