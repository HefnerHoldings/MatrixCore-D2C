// Task #1019 — utskilte typer og felles helpers fra Integrasjoner.tsx.
// Speiler backend-typene fra `server/services/connectors/`.

export type ConnectorKind =
  | "accounting" | "payment" | "email" | "sms" | "crm"
  | "shipping" | "email_marketing" | "notification" | "data" | "esign" | "storage";

export interface ConnectorField {
  key: string;
  label: string;
  type: "text" | "password" | "secret" | "select" | "boolean" | "number" | "json";
  required: boolean;
  helpText?: string;
  placeholder?: string;
  options?: Array<{ value: string; label: string }>;
  isSecret?: boolean;
}

export interface AvailableConnector {
  kind: ConnectorKind;
  provider: string;
  displayName: string;
  description: string;
  category?: string;
  supportsWebhooks: boolean;
  supportsTest: boolean;
  requiredConfigFields: ConnectorField[];
}

export interface InstalledConnector {
  id: string;
  frontId: string | null;
  kind: ConnectorKind;
  provider: string;
  displayName: string | null;
  status: "inactive" | "active" | "error" | "pending_test";
  config: Record<string, unknown>;
  lastTestAt: string | null;
  lastTestOk: boolean | null;
  lastTestMessage: string | null;
  vault?: {
    allInVault: boolean;
    requiredKeys: string[];
    vaultedKeys: string[];
    missingKeys: string[];
  };
}

export interface MigrationFieldResult {
  table: string;
  rowId: string;
  provider: string;
  storeKey: string;
  status: "migrated" | "already" | "empty" | "failed";
  errorMessage?: string;
}
export interface MigrationReport {
  scannedRows: number;
  migratedFields: number;
  alreadyMigratedFields: number;
  emptyFields: number;
  failedFields: number;
  details: MigrationFieldResult[];
}

export interface SecretSummary { key: string; lastRotatedAt: string; preview: string; }

export interface AuditLogEntry {
  id: string;
  connectorId: string | null;
  action: string;
  actorUserId: string | null;
  // Task #961 — beriket på serveren via JOIN mot users-tabellen.
  // null = enten system-event (actorUserId == null) eller slettet bruker.
  actorEmail: string | null;
  actorName: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}
export interface AuditLogPage {
  items: AuditLogEntry[];
  page: number;
  pageSize: number;
  hasMore: boolean;
  total: number;
}

export const AUDIT_ACTION_LABEL: Record<string, string> = {
  installed: "Installert",
  updated: "Oppdatert",
  uninstalled: "Avinstallert",
  tested: "Test-tilkobling",
  secret_set: "Hemmelighet satt",
  secret_rotated: "Hemmelighet rotert",
  secret_deleted: "Hemmelighet slettet",
  mapping_created: "Mapping opprettet",
  mapping_updated: "Mapping oppdatert",
  mapping_deleted: "Mapping slettet",
  webhook_received: "Webhook mottatt",
  webhook_replayed: "Webhook spilt om",
  webhook_dead_lettered: "Webhook dead-lettered",
  secrets_migrated: "Hemmeligheter migrert",
};

export interface WebhookMapping {
  id: string;
  connectorId: string;
  sourceEventType: string;
  sourcePath: string;
  targetEvent: string;
  transform: string;
  isActive: boolean;
}

export interface MappingHealthRow {
  mappingId: string;
  evaluated: number;
  hits: number;
  hitRate: number | null;
  failureExample: {
    inboxId: string;
    eventType: string | null;
    createdAt: string;
    reason: "undefined" | "error";
    errorMessage?: string;
    payloadPreview: string;
  } | null;
}

export interface ConnectorHealthAlert {
  alertId: string;
  mappingId: string;
  sourceEventType: string | null;
  sourcePath: string | null;
  targetEvent: string | null;
  transform: string | null;
  isActive: boolean | null;
  hitRate: number;
  threshold: number;
  evaluated: number;
  hits: number;
  triggeredAt: string;
  ackedAt: string | null;
  ackedBy: string | null;
  // Task #1000 — visningsnavn for `ackedBy` slått opp mot users-tabellen
  // i backend (displayName → username → email). null hvis vi ikke fant
  // brukeren; UI faller da tilbake til UUID i `ackedBy`.
  ackedByName?: string | null;
  ackComment: string | null;
  snoozeUntil: string | null;
}
export interface ConnectorHealthSummary {
  connectorId: string;
  alertCount: number;
  alerts: ConnectorHealthAlert[];
}

export interface InboxItem {
  id: string;
  connectorId: string;
  kind: ConnectorKind;
  provider: string;
  status: string;
  retries: number;
  eventType: string | null;
  externalEventId: string | null;
  lastError: string | null;
  rawHeaders?: Record<string, unknown>;
  rawPayload?: unknown;
  createdAt: string;
}

export type InboxStatusFilter = "all" | "pending" | "processing" | "processed" | "failed" | "dead";
export interface InboxPage {
  inbox: InboxItem[];
  nextCursor: string | null;
}
export type IntegrasjonerTab = "connectors" | "inbox" | "alerts";

export interface MonitorConfig {
  threshold: number;
  recoveryBuffer: number;
  minEvaluated: number;
}
export interface RawHealthAlert {
  id: string;
  mappingId: string;
  connectorId: string;
  hitRate: number;
  threshold: number;
  evaluated: number;
  hits: number;
  triggeredAt: string;
}
export interface MonitorRunSummary {
  scannedConnectors: number;
  scannedMappings: number;
  newAlerts: number;
  recoveries: number;
  stillAlerting: number;
  config: MonitorConfig;
}

export interface RecurringAlertItem {
  mappingId: string;
  connectorId: string;
  sourceEventType: string | null;
  sourcePath: string | null;
  targetEvent: string | null;
  isActive: boolean | null;
  alertCount: number;
  resolvedCount: number;
  ackedCount: number;
  avgDurationMs: number;
  lastResolvedAt: string | null;
  ackedAt: string | null;
  lastEventAt: string;
  status: "friskmeldt" | "kvittert";
}

export interface ResolvedAlertHistoryItem {
  id: string;
  mappingId: string;
  connectorId: string;
  sourceEventType: string | null;
  sourcePath: string | null;
  targetEvent: string | null;
  transform: string | null;
  isActive: boolean | null;
  threshold: number;
  hitRateAtTrigger: number;
  hitRateAtRecovery: number;
  evaluatedAtTrigger: number;
  hitsAtTrigger: number;
  evaluatedAtRecovery: number;
  hitsAtRecovery: number;
  triggeredAt: string;
  resolvedAt: string;
  durationMs: number;
}

export const KIND_LABEL: Record<ConnectorKind, string> = {
  accounting: "Regnskap",
  payment: "Betaling",
  email: "E-post (transaksjon)",
  sms: "SMS",
  crm: "CRM",
  shipping: "Frakt",
  email_marketing: "E-post-marketing",
  notification: "Varsler",
  data: "Data / analyse",
  esign: "E-signering",
  storage: "Lagring",
};

export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: "include", ...init });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<T>;
}
