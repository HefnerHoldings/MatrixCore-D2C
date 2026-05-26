// Task #3090 — Dedikert side under admin → MatrixCore → Drift-innboks
// for å slå av/på e-post, push og inbox pr. (kategori × kanal) uten å
// åpne databasen. Lagrer i user_notification_preferences som dispatch()
// allerede leser.
// Task #3094 — Lagt til seksjon for tenant-standard-preferanser (kun admin/superadmin).
import { Link } from "wouter";
import { NotificationPreferencesPanel } from "./NotificationPreferencesPanel";
import { TenantNotifDefaultsPanel } from "./TenantNotifDefaultsPanel";
import { useAdminMe } from "@/hooks/useAdminMe";

export default function VarselPreferanser() {
  const { user } = useAdminMe();
  const isAdminOrSuperadmin = user?.role === "admin" || user?.role === "superadmin";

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

      <NotificationPreferencesPanel />

      {isAdminOrSuperadmin && <TenantNotifDefaultsPanel />}

      <p className="text-xs text-slate-500 max-w-2xl">
        Preferansene gjelder din bruker for nåværende tenant og lagres i tabellen
        <code className="mx-1 px-1 bg-slate-100 rounded">user_notification_preferences</code>
        som leveranse-motoren leser når den avgjør hvem som skal varsles.
      </p>
    </div>
  );
}
