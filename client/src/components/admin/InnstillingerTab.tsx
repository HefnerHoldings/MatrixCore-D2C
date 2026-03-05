import { useState } from "react";
import { Image, ExternalLink, Key, Users } from "lucide-react";
import { SubNav } from "@/components/admin/shared/SubNav";
import MediaLibrary from "@/components/MediaLibrary";
import { RedirectsTab } from "@/components/admin/RedirectsTab";
import { IntegrationsTab } from "@/components/IntegrationsTab";
import { UsersTab } from "@/components/admin/UsersTab";

type Section = "media" | "redirects" | "integrasjoner" | "brukere";

const SUB_NAV_ITEMS_BASE = [
  { key: "media", label: "Media", icon: <Image size={14} /> },
  { key: "redirects", label: "Redirects", icon: <ExternalLink size={14} /> },
  { key: "integrasjoner", label: "Integrasjoner", icon: <Key size={14} /> },
];

interface InnstillingerTabProps {
  isSuperAdmin?: boolean;
}

export function InnstillingerTab({ isSuperAdmin }: InnstillingerTabProps) {
  const [activeSection, setActiveSection] = useState<Section>("media");

  const items = [
    ...SUB_NAV_ITEMS_BASE,
    ...(isSuperAdmin ? [{ key: "brukere", label: "Brukere", icon: <Users size={14} /> }] : []),
  ];

  return (
    <div data-testid="panel-innstillinger-tab">
      <div className="mb-6">
        <SubNav
          items={items}
          activeKey={activeSection}
          onSelect={(key) => setActiveSection(key as Section)}
        />
      </div>
      {activeSection === "media" && <MediaLibrary />}
      {activeSection === "redirects" && <RedirectsTab />}
      {activeSection === "integrasjoner" && <IntegrationsTab />}
      {activeSection === "brukere" && isSuperAdmin && <UsersTab />}
    </div>
  );
}
