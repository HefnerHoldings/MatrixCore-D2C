// Task #819 — Katalog over hjem-skjerm-widgets.
//
// Hver widget har en stabil `key` (lagres i `admin_home_layouts.widgets`),
// et synlig navn på norsk, kort beskrivelse, og hvilke roller som har
// tilgang. `defaultLayouts` definerer hvilke widgets som vises pr. rolle
// før admin har lagret en egen layout.

import type { UserRole } from "../permissions";

export type AdminRole = UserRole;

export type AdminHomeWidgetKey =
  | "kpi-omsetning"
  | "kpi-ordre"
  | "kpi-konvertering"
  | "kpi-aktive-abonnement"
  | "smart-inbox"
  | "issues-inbox"
  | "ai-insights"
  | "aktivitet"
  | "lager-varsler"
  | "innholds-status"
  | "marketing-puls"
  | "kanalsplit"
  | "integrations-helse"
  | "hub-snarveier"
  | "favoritter"
  | "nylig-besokt"
  // Task #846 — Tilfredshet (NPS-snitt + ventende godkjenninger + sentiment-trend).
  | "tilfredshet";

export interface AdminHomeWidgetMeta {
  key: AdminHomeWidgetKey;
  label: string;
  description: string;
  category: "KPI" | "Inboks" | "Innsikt" | "Drift" | "Snarvei";
  size: "sm" | "md" | "lg";
  roles: ReadonlyArray<AdminRole>;
}

export const ADMIN_HOME_WIDGETS: ReadonlyArray<AdminHomeWidgetMeta> = [
  { key: "kpi-omsetning", label: "Omsetning i dag", description: "Siste 24t omsetning + 7d-trend.", category: "KPI", size: "sm", roles: ["superadmin", "admin", "marketer", "viewer"] },
  { key: "kpi-ordre", label: "Ordre i dag", description: "Antall nye ordre i dag.", category: "KPI", size: "sm", roles: ["superadmin", "admin", "marketer", "viewer"] },
  { key: "kpi-konvertering", label: "Konvertering 7d", description: "Konverteringsrate siste 7 dager.", category: "KPI", size: "sm", roles: ["superadmin", "admin", "marketer", "viewer"] },
  { key: "kpi-aktive-abonnement", label: "Aktive abonnement", description: "Antall aktive abonnement.", category: "KPI", size: "sm", roles: ["superadmin", "admin", "viewer"] },
  { key: "smart-inbox", label: "Smart innboks", description: "AI-prioriterte signaler som krever handling.", category: "Inboks", size: "lg", roles: ["superadmin", "admin", "marketer"] },
  { key: "issues-inbox", label: "Dagens gjøremål", description: "Lager, refusjoner, kundeservice som venter.", category: "Inboks", size: "md", roles: ["superadmin", "admin"] },
  { key: "ai-insights", label: "AI-innsikt", description: "Topp tre AI-anbefalinger for i dag.", category: "Innsikt", size: "md", roles: ["superadmin", "admin", "marketer", "editor"] },
  { key: "aktivitet", label: "Aktivitetsstrøm", description: "Siste handlinger på tvers av admin.", category: "Drift", size: "md", roles: ["superadmin", "admin", "marketer", "editor", "viewer"] },
  { key: "lager-varsler", label: "Lager-varsler", description: "Lave/utgåtte SKU-er.", category: "Drift", size: "md", roles: ["superadmin", "admin"] },
  { key: "innholds-status", label: "Innholds-status", description: "Artikler i kø, publisert, optimaliseringer.", category: "Innsikt", size: "md", roles: ["superadmin", "admin", "editor"] },
  { key: "marketing-puls", label: "Marketing-puls", description: "Aktive kampanjer + utgifter.", category: "Innsikt", size: "md", roles: ["superadmin", "admin", "marketer"] },
  { key: "kanalsplit", label: "Kanalsplit 7d", description: "Trafikk per kanal siste 7 dager.", category: "Innsikt", size: "md", roles: ["superadmin", "admin", "marketer"] },
  { key: "integrations-helse", label: "Integrasjons-helse", description: "Status på koblinger (live/down).", category: "Drift", size: "sm", roles: ["superadmin", "admin"] },
  { key: "hub-snarveier", label: "Hub-snarveier", description: "Direkte-lenker til Nettbutikk / Innhold / Marked / Koblinger.", category: "Snarvei", size: "md", roles: ["superadmin", "admin", "marketer", "editor", "viewer"] },
  { key: "favoritter", label: "Favoritter", description: "Sider du har stjernemerket.", category: "Snarvei", size: "sm", roles: ["superadmin", "admin", "marketer", "editor", "viewer"] },
  { key: "nylig-besokt", label: "Nylig besøkt", description: "Sider du har vært på sist.", category: "Snarvei", size: "sm", roles: ["superadmin", "admin", "marketer", "editor", "viewer"] },
  { key: "tilfredshet", label: "Tilfredshet", description: "Snitt-sentiment siste 30d, dagens svar og ventende godkjenninger.", category: "Innsikt", size: "md", roles: ["superadmin", "admin", "marketer"] },
];

export const DEFAULT_HOME_LAYOUTS: Record<AdminRole, ReadonlyArray<AdminHomeWidgetKey>> = {
  superadmin: [
    "kpi-omsetning", "kpi-ordre", "kpi-konvertering", "kpi-aktive-abonnement",
    "smart-inbox", "issues-inbox",
    "ai-insights", "marketing-puls", "tilfredshet",
    "integrations-helse", "lager-varsler",
    "hub-snarveier", "aktivitet",
    "favoritter", "nylig-besokt",
  ],
  admin: [
    "kpi-omsetning", "kpi-ordre", "kpi-konvertering", "kpi-aktive-abonnement",
    "smart-inbox", "issues-inbox",
    "ai-insights", "tilfredshet", "lager-varsler",
    "hub-snarveier", "aktivitet",
    "favoritter", "nylig-besokt",
  ],
  marketer: [
    "kpi-omsetning", "kpi-konvertering",
    "marketing-puls", "kanalsplit", "tilfredshet",
    "ai-insights", "smart-inbox",
    "hub-snarveier", "favoritter", "nylig-besokt",
  ],
  editor: [
    "innholds-status", "ai-insights",
    "aktivitet",
    "hub-snarveier", "favoritter", "nylig-besokt",
  ],
  viewer: [
    "kpi-omsetning", "kpi-ordre", "kpi-konvertering",
    "aktivitet",
    "hub-snarveier", "favoritter", "nylig-besokt",
  ],
};

export function widgetsForRole(role: AdminRole): ReadonlyArray<AdminHomeWidgetMeta> {
  return ADMIN_HOME_WIDGETS.filter((w) => w.roles.includes(role));
}

export function defaultLayoutForRole(role: AdminRole): ReadonlyArray<AdminHomeWidgetKey> {
  const allowed = new Set(widgetsForRole(role).map((w) => w.key));
  return DEFAULT_HOME_LAYOUTS[role].filter((k) => allowed.has(k));
}
