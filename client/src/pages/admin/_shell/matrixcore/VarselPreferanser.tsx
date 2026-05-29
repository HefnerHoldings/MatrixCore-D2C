// Task #3090 — Dedikert side under admin → MatrixCore → Drift-innboks
// for å slå av/på e-post, push og inbox pr. (kategori × kanal) uten å
// åpne databasen. Lagrer i user_notification_preferences som dispatch()
// allerede leser.
// Task #3094 — Lagt til seksjon for tenant-standard-preferanser (kun admin/superadmin).
// Task #3093 — Team-oversikt: superadmin/teamleder kan se hvilke kolleger
// som har slått av kritiske e-postvarsler.
import { useState } from "react";
import { Link } from "wouter";
import { NotificationPreferencesPanel } from "./NotificationPreferencesPanel";
import { TeamVarselOversikt } from "./TeamVarselOversikt";
import { TenantNotifDefaultsPanel } from "./TenantNotifDefaultsPanel";
import { useAdminMe } from "@/hooks/useAdminMe";

type Tab = "mine" | "team" | "tenant-standard";

export default function VarselPreferanser() {
  const [activeTab, setActiveTab] = useState<Tab>("mine");
  const { user } = useAdminMe();
  const isAdminOrSuperadmin = user?.role === "admin" || user?.role === "superadmin";
  const isSuperadmin = user?.role === "superadmin";

  return (
    <div className="p-6 space-y-6">
      <header className="space-y-2">
        <div className="text-xs text-slate-500">
          <Link href="/admin/matrixcore/drift-innboks" className="hover:underline" data-testid="link-back-drift-innboks">
            ← Drift-innboks
          </Link>
        </div>
        <h1 className="text-xl font-semibold text-slate-900" data-testid="text-page-title">
          Varsel-preferanser
        </h1>
        <p className="text-sm text-slate-500 max-w-2xl">
          Velg hvilke drift-, sikkerhets-, betalings- og kundeservice-varsler du vil få
          via in-app-innboks, e-post eller push. E-post er som standard av for
          ikke-kritiske varsler. Du kan også sette stille tid for push og bestemme om
          kritiske varsler skal kunne overstyre stille tid.
        </p>
      </header>

      <div className="flex gap-1 border-b border-slate-200" role="tablist" data-testid="region-tabs">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "mine"}
          onClick={() => setActiveTab("mine")}
          className={`px-4 py-2 text-sm font-medium rounded-t-md border-b-2 transition-colors ${
            activeTab === "mine"
              ? "border-slate-900 text-slate-900"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
          data-testid="tab-mine"
        >
          Mine preferanser
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "team"}
          onClick={() => setActiveTab("team")}
          className={`px-4 py-2 text-sm font-medium rounded-t-md border-b-2 transition-colors ${
            activeTab === "team"
              ? "border-slate-900 text-slate-900"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
          data-testid="tab-team"
        >
          Team-oversikt
        </button>
        {isAdminOrSuperadmin && (
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "tenant-standard"}
            onClick={() => setActiveTab("tenant-standard")}
            className={`px-4 py-2 text-sm font-medium rounded-t-md border-b-2 transition-colors ${
              activeTab === "tenant-standard"
                ? "border-slate-900 text-slate-900"
                : "border-transparent text-slate-500 hover:text-slate-700"
            }`}
            data-testid="tab-tenant-standard"
          >
            Tenant-standard
          </button>
        )}
      </div>

      {activeTab === "mine" && (
        <>
          <NotificationPreferencesPanel />
          <p className="text-xs text-slate-500 max-w-2xl">
            Preferansene gjelder din bruker for nåværende tenant og lagres i tabellen
            <code className="mx-1 px-1 bg-slate-100 rounded">user_notification_preferences</code>
            som leveranse-motoren leser når den avgjør hvem som skal varsles.
          </p>
        </>
      )}

      {activeTab === "team" && (
        <TeamVarselOversikt />
      )}

      {activeTab === "tenant-standard" && isAdminOrSuperadmin && (
        <TenantNotifDefaultsPanel />
      )}
    </div>
  );
}
