import { useState } from "react";
import { Link } from "wouter";
import { Image, ExternalLink, Key, Users, ClipboardList, Globe, ArrowRight } from "lucide-react";
import { SubNav } from "@/components/admin/shared/SubNav";
import MediaLibrary from "@/components/MediaLibrary";
import { RedirectsTab } from "@/components/admin/RedirectsTab";
import { UsersTab } from "@/components/admin/UsersTab";
import { AuditLogTab } from "@/components/admin/AuditLogTab";
import { SiteSettingsTab } from "@/components/admin/SiteSettingsTab";

import { useTranslation } from "react-i18next";
type Section = "nettsted" | "media" | "redirects" | "integrasjoner" | "brukere" | "aktivitetslogg";

const SUB_NAV_ITEMS_BASE = [
  { key: "nettsted", label: "Nettsted", icon: <Globe size={14} /> },
  { key: "media", label: "Media", icon: <Image size={14} /> },
  { key: "redirects", label: "Redirects", icon: <ExternalLink size={14} /> },
  { key: "integrasjoner", label: "Integrasjoner", icon: <Key size={14} /> },
  { key: "aktivitetslogg", label: "Aktivitetslogg", icon: <ClipboardList size={14} /> },
];

interface InnstillingerTabProps {
  isSuperAdmin?: boolean;
}

// Integrasjoner-fanen ble tidligere håndtert av en stor inline-komponent
// (IntegrationsTab) som duplikerte funksjonaliteten i koblings-huben. Den
// kanoniske visningen ligger nå på `/admin/koblinger/tjenester`. Denne
// fanen viser kun en lenke dit slik at brukeren ikke møter to ulike sider
// for samme oppgave.
function IntegrasjonerRedirectPanel() {
  return (
    <div
      className="border border-slate-200 rounded-lg p-6 bg-white"
      data-testid="panel-integrasjoner-redirect"
    >
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-md bg-slate-100 grid place-items-center text-slate-600">
          <Key size={16} />
        </div>
        <div className="flex-1">
          <div className="text-sm font-semibold text-slate-900">
            Integrasjoner har flyttet
          </div>
          <p className="text-[13px] text-slate-600 mt-1">
            {t("innstillingerTab:tjenesterApiNoeklerOgWebhooks")}
            {t("innstillingerTab:koblingerTjenesterDetGirN")}
            innhold og marked.
          </p>
          <Link
            href="/admin/koblinger/tjenester"
            className="inline-flex items-center gap-1.5 mt-3 text-[13px] font-medium text-slate-900 hover:underline"
            data-testid="link-aapne-tjenester"
          >
            {t("innstillingerTab:aapneTjenesterOversikten")}
            <ArrowRight size={14} />
          </Link>
        </div>
      </div>
    </div>
  );
}

export function InnstillingerTab({ isSuperAdmin }: InnstillingerTabProps) {
  const [activeSection, setActiveSection] = useState<Section>("nettsted");

  const items = [
    ...SUB_NAV_ITEMS_BASE,
    ...(isSuperAdmin ? [{ key: "brukere", label: t("innstillingerTab:brukere"), icon: <Users size={14} /> }] : []),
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
      {activeSection === "nettsted" && <SiteSettingsTab />}
      {activeSection === "media" && <MediaLibrary />}
      {activeSection === "redirects" && <RedirectsTab />}
      {activeSection === "integrasjoner" && <IntegrasjonerRedirectPanel />}
      {activeSection === "brukere" && isSuperAdmin && <UsersTab />}
      {activeSection === "aktivitetslogg" && <AuditLogTab />}
    </div>
  );
}
