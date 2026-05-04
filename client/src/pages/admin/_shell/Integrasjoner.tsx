// Task #481 — Integrasjoner. Universell admin-flate for connector-fundamentet.
// Lister alle registrerte connectors fra base-registry-en, viser installerte
// instanser, lar admin lagre konfig + secrets (kryptert via SecretStore),
// kjøre "Test tilkobling" og redigere webhook-mappinger (JSONPath → intern
// event-type/feltsti).

import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, Card, NerveShell, StatusPill, koblingerNav } from "./_shell";
import { ErrorBanner, LoadingPanel } from "./_states";

const accent = ACCENTS.cyan;

// ---------- Backend-typer (speil av server/services/connectors/) ----------
type ConnectorKind =
  | "accounting" | "payment" | "email" | "sms" | "crm"
  | "shipping" | "email_marketing" | "notification" | "data" | "esign" | "storage";

interface ConnectorField {
  key: string;
  label: string;
  type: "text" | "password" | "secret" | "select" | "boolean" | "number" | "json";
  required: boolean;
  helpText?: string;
  placeholder?: string;
  options?: Array<{ value: string; label: string }>;
  isSecret?: boolean;
}

interface AvailableConnector {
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
  // Task #506: serveren sender med status for kryptert hvelv per rad.
  vault?: {
    allInVault: boolean;
    requiredKeys: string[];
    vaultedKeys: string[];
    missingKeys: string[];
  };
}

// Task #506. Resultat-typer for `migrateExistingSecrets`-rapporten som
// vises i toast-feedback under raden etter at admin har klikket
// "Migrer nå".
interface MigrationFieldResult {
  table: string;
  rowId: string;
  provider: string;
  storeKey: string;
  status: "migrated" | "already" | "empty" | "failed";
  errorMessage?: string;
}
interface MigrationReport {
  scannedRows: number;
  migratedFields: number;
  alreadyMigratedFields: number;
  emptyFields: number;
  failedFields: number;
  details: MigrationFieldResult[];
}

interface SecretSummary { key: string; lastRotatedAt: string; preview: string; }

// Task #521 — paginert audit-tidslinje pr. connector. Brukes av
// "Historikk"-drawer på Integrasjoner-listen.
interface AuditLogEntry {
  id: string;
  connectorId: string | null;
  action: string;
  actorUserId: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}
interface AuditLogPage {
  items: AuditLogEntry[];
  page: number;
  pageSize: number;
  hasMore: boolean;
  total: number;
}

const AUDIT_ACTION_LABEL: Record<string, string> = {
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

interface WebhookMapping {
  id: string;
  connectorId: string;
  sourceEventType: string;
  sourcePath: string;
  targetEvent: string;
  transform: string;
  isActive: boolean;
}

// Task #495 — produksjons-helse for én mapping mot siste 100 webhooks.
interface MappingHealthRow {
  mappingId: string;
  evaluated: number;          // antall innbokser hvor regelens event-type matchet
  hits: number;               // antall som ga en non-null/undefined verdi
  hitRate: number | null;     // hits/evaluated, eller null når evaluated=0
  failureExample: {
    inboxId: string;
    eventType: string | null;
    createdAt: string;
    reason: "undefined" | "error";
    errorMessage?: string;
    payloadPreview: string;
  } | null;
}

// Task #532 — oppsummert helse pr. connector (hvilke mappinger som
// for øyeblikket har en aktiv alarm-rad i `connector_mapping_alerts`).
// Task #988 — utvidet med ack-felter (alertId + ackedAt/ackedBy/ackComment/
// snoozeUntil) slik at UI kan vise hvem som har kvittert ut og evt. til
// hvilket tidspunkt alarmen er skjult.
interface ConnectorHealthAlert {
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
  ackComment: string | null;
  snoozeUntil: string | null;
}
interface ConnectorHealthSummary {
  connectorId: string;
  alertCount: number;
  alerts: ConnectorHealthAlert[];
}

interface InboxItem {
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

type InboxStatusFilter = "all" | "pending" | "processing" | "processed" | "failed" | "dead";
type IntegrasjonerTab = "connectors" | "inbox" | "alerts";

// Task #531 — global mapping-helse-oversikt for drift. Speiler responsen fra
// `GET /api/admin/connectors/mappings/health-alerts` (rå alarm-rader + den
// gjeldende monitor-konfigen) og `POST .../run` (oppsummering av siste
// kjøring). Vi viser dette i en egen "Mapping-helse"-fane så drift slipper
// å grave i admin_notifications-feeden.
interface MonitorConfig {
  threshold: number;
  recoveryBuffer: number;
  minEvaluated: number;
}
interface RawHealthAlert {
  id: string;
  mappingId: string;
  connectorId: string;
  hitRate: number;        // float, 0..1 (server konverterer fra basispunkter)
  threshold: number;      // float, 0..1
  evaluated: number;
  hits: number;
  triggeredAt: string;
}
interface MonitorRunSummary {
  scannedConnectors: number;
  scannedMappings: number;
  newAlerts: number;
  recoveries: number;
  stillAlerting: number;
  config: MonitorConfig;
}

// Task #1002 — én rad i topp-gjentakende-mappinger-aggregatet. Server
// grupperer historikken pr. (connectorId, mappingId) over et glidende
// vindu (default 7 dager) og returnerer telling, snitt-varighet og
// siste friskmeldingstidspunkt. Mapping-info hentes fra
// `webhook_mappings` og er null for orphan-rader.
//
// Task #1013 — når includeAcked er PÅ slår serveren også inn aktive
// ack'ede alarmer fra `connector_mapping_alerts`. `status` forteller om
// raden bygger på en aktiv ack'et alarm ("kvittert") eller utelukkende
// på friskmeldt historikk ("friskmeldt"). `lastResolvedAt` er null når
// raden kun har en aktiv ack-alarm (mappingen er aldri friskmeldt i
// vinduet), og `lastEventAt` brukes som visningssikker fallback.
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

// Task #989 — én rad i historikken over friskmeldte mapping-alarmer.
// Server slår opp mapping-info fra `webhook_mappings` og setter feltene
// til null hvis regelen i mellomtiden er slettet (orphan).
interface ResolvedAlertHistoryItem {
  id: string;
  mappingId: string;
  connectorId: string;
  sourceEventType: string | null;
  sourcePath: string | null;
  targetEvent: string | null;
  transform: string | null;
  isActive: boolean | null;
  threshold: number;          // 0..1
  hitRateAtTrigger: number;   // 0..1
  hitRateAtRecovery: number;  // 0..1
  evaluatedAtTrigger: number;
  hitsAtTrigger: number;
  evaluatedAtRecovery: number;
  hitsAtRecovery: number;
  triggeredAt: string;
  resolvedAt: string;
  durationMs: number;
}

const KIND_LABEL: Record<ConnectorKind, string> = {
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

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: "include", ...init });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

export function Integrasjoner() {
  const qc = useQueryClient();
  const [selectedConnectorId, setSelectedConnectorId] = useState<string | null>(null);
  const [tab, setTab] = useState<IntegrasjonerTab>("connectors");

  const availableQ = useQuery<{ connectors: AvailableConnector[] }>({
    queryKey: ["/api/admin/connectors/available"],
    queryFn: () => api("/api/admin/connectors/available"),
  });
  const installedQ = useQuery<{ installed: InstalledConnector[] }>({
    queryKey: ["/api/admin/connectors/installed"],
    queryFn: () => api("/api/admin/connectors/installed"),
  });

  // Task #532 — helse-oppsummering pr. connector. Ikonet ved hver rad
  // baserer seg på antall aktive alarmer her. Refresh hvert 30s slik at
  // ikonet automatisk slår om til grønt når alarmer ryddes uten at admin
  // må laste siden på nytt.
  const healthSummaryQ = useQuery<{ summaries: ConnectorHealthSummary[] }>({
    queryKey: ["/api/admin/connectors/mappings/health-summary"],
    queryFn: () => api("/api/admin/connectors/mappings/health-summary"),
    refetchInterval: 30_000,
  });
  const healthByConnector = useMemo(() => {
    const m = new Map<string, ConnectorHealthSummary>();
    for (const s of healthSummaryQ.data?.summaries ?? []) m.set(s.connectorId, s);
    return m;
  }, [healthSummaryQ.data]);

  const installM = useMutation({
    mutationFn: (body: { kind: string; provider: string; displayName: string }) =>
      api("/api/admin/connectors/install", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/connectors/installed"] }),
  });

  // Task #531 — Naviger fra alarm-listen til den aktuelle webhook-mappingen.
  // Vi setter den aktive connectoren, bytter til "Connectors"-fanen og
  // scroller til mapping-raden i editoren etter at React har malt detalj-
  // panelet. ConnectorDetail rendrer `row-mapping-{id}` som vi puller mot.
  function openMappingForEdit(connectorId: string, mappingId: string) {
    setSelectedConnectorId(connectorId);
    setTab("connectors");
    // Vent til ConnectorDetail er montert. Vi prøver flere ganger fordi
    // mappings-Q kan ha en kort fetch før raden eksisterer i DOM.
    let attempts = 0;
    const tryScroll = () => {
      attempts++;
      const el = document.querySelector(`[data-testid="row-mapping-${mappingId}"]`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        (el as HTMLElement).style.transition = "background 1.5s";
        const original = (el as HTMLElement).style.background;
        (el as HTMLElement).style.background = "#3a2e14";
        window.setTimeout(() => { (el as HTMLElement).style.background = original; }, 1500);
        return;
      }
      if (attempts < 20) window.setTimeout(tryScroll, 150);
    };
    window.setTimeout(tryScroll, 100);
  }

  const grouped = useMemo(() => {
    const out = new Map<string, AvailableConnector[]>();
    for (const c of availableQ.data?.connectors ?? []) {
      const key = c.category ?? KIND_LABEL[c.kind];
      const arr = out.get(key) ?? [];
      arr.push(c);
      out.set(key, arr);
    }
    return Array.from(out.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [availableQ.data]);

  const selectedRow = installedQ.data?.installed.find((i) => i.id === selectedConnectorId) ?? null;
  const selectedAvailable = selectedRow
    ? availableQ.data?.connectors.find((c) => c.kind === selectedRow.kind && c.provider === selectedRow.provider) ?? null
    : null;

  const installedById = useMemo(() => {
    const m = new Map<string, InstalledConnector>();
    for (const r of installedQ.data?.installed ?? []) m.set(r.id, r);
    return m;
  }, [installedQ.data]);

  return (
    <NerveShell
      activeHub="koblinger"
      brand="MatrixCore"
      productName="MATRIXCORE"
      pageCrumbs={["Koblinger", "Integrasjoner"]}
      pageTitle="Integrasjoner"
      pageSubtitle="Connectors, secrets, webhook-mappinger og innboks"
      nav={koblingerNav("integrasjoner")}
      accent={accent}
    >
      <div style={{ display: "grid", gap: 16 }} data-testid="page-integrasjoner">
        {/* ---------- Tab-meny ---------- */}
        <div style={{ display: "flex", gap: 0, borderBottom: "1px solid #1f2d3d" }}>
          <TabButton active={tab === "connectors"} onClick={() => setTab("connectors")} testId="tab-connectors">
            Connectors
          </TabButton>
          <TabButton active={tab === "inbox"} onClick={() => setTab("inbox")} testId="tab-webhook-inbox">
            Webhook-innboks
          </TabButton>
          <TabButton active={tab === "alerts"} onClick={() => setTab("alerts")} testId="tab-mapping-helse">
            Mapping-helse
            {(() => {
              const total = (healthSummaryQ.data?.summaries ?? []).reduce((s, x) => s + x.alertCount, 0);
              if (total <= 0) return null;
              return (
                <span
                  data-testid="badge-mapping-helse-count"
                  style={{
                    marginLeft: 6, fontSize: 10, padding: "1px 6px", borderRadius: 10,
                    background: "#5e2d2d", color: "#eecdcd",
                  }}
                >{total}</span>
              );
            })()}
          </TabButton>
        </div>

        {tab === "inbox" ? (
          <WebhookInboxPanel installed={installedQ.data?.installed ?? []} installedById={installedById} />
        ) : tab === "alerts" ? (
          <MappingHealthAlertsPanel
            installedById={installedById}
            healthSummaryQ={healthSummaryQ}
            onOpenMapping={openMappingForEdit}
          />
        ) : (
          <ConnectorsTab
            grouped={grouped}
            installedQ={installedQ}
            availableQ={availableQ}
            selectedConnectorId={selectedConnectorId}
            setSelectedConnectorId={setSelectedConnectorId}
            installM={installM}
            selectedRow={selectedRow}
            selectedAvailable={selectedAvailable}
            healthByConnector={healthByConnector}
            healthError={healthSummaryQ.isError}
          />
        )}
      </div>
    </NerveShell>
  );
}

function TabButton({ active, onClick, testId, children }: {
  active: boolean; onClick: () => void; testId: string; children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      data-testid={testId}
      style={{
        padding: "8px 16px",
        background: "transparent",
        border: "none",
        borderBottom: active ? "2px solid #4aa3c7" : "2px solid transparent",
        color: active ? "#cde3ee" : "#8aa3b3",
        cursor: "pointer",
        fontWeight: active ? 600 : 400,
      }}
    >
      {children}
    </button>
  );
}

type ConnectorsTabProps = {
  grouped: Array<[string, AvailableConnector[]]>;
  installedQ: ReturnType<typeof useQuery<{ installed: InstalledConnector[] }>>;
  availableQ: ReturnType<typeof useQuery<{ connectors: AvailableConnector[] }>>;
  selectedConnectorId: string | null;
  setSelectedConnectorId: (id: string | null) => void;
  installM: ReturnType<typeof useMutation<unknown, Error, { kind: string; provider: string; displayName: string }>>;
  selectedRow: InstalledConnector | null;
  selectedAvailable: AvailableConnector | null;
  healthByConnector: Map<string, ConnectorHealthSummary>;
  healthError: boolean;
};

function ConnectorsTab({
  grouped, installedQ, availableQ, selectedConnectorId, setSelectedConnectorId,
  installM, selectedRow, selectedAvailable, healthByConnector, healthError,
}: ConnectorsTabProps) {
  return (
    <>
      {availableQ.isError ? <ErrorBanner detail="Kunne ikke laste connector-katalog." /> : null}
      {availableQ.isLoading ? <LoadingPanel label="Laster connectors…" /> : null}

      {/* ---------- Installerte ---------- */}
        <Card title="Installerte">
          <div style={{ display: "grid", gap: 8 }}>
            {(installedQ.data?.installed ?? []).map((row) => (
              <InstalledRow
                key={row.id}
                row={row}
                isSelected={row.id === selectedConnectorId}
                onSelect={() => setSelectedConnectorId(row.id)}
                health={healthByConnector.get(row.id) ?? null}
                healthError={healthError}
              />
            ))}
            {(installedQ.data?.installed ?? []).length === 0 ? (
              <span style={{ opacity: 0.6 }}>Ingen connectors installert ennå.</span>
            ) : null}
          </div>
        </Card>

        {/* ---------- Detalj-panel ---------- */}
        {selectedRow && selectedAvailable ? (
          <ConnectorDetail key={selectedRow.id} connector={selectedRow} schema={selectedAvailable} />
        ) : null}

        {/* ---------- Katalog ---------- */}
        {grouped.map(([category, items]) => (
          <Card key={category} title={category}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 12 }}>
              {items.map((c) => (
                <div
                  key={`${c.kind}:${c.provider}`}
                  data-testid={`card-available-${c.kind}-${c.provider}`}
                  style={{ padding: 12, background: "#0e1620", border: "1px solid #1f2d3d", borderRadius: 6 }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <strong>{c.displayName}</strong>
                    {c.supportsWebhooks ? <StatusPill tone="ok">webhooks</StatusPill> : null}
                  </div>
                  <p style={{ margin: "8px 0 12px", opacity: 0.75, fontSize: 13 }}>{c.description}</p>
                  <button
                    data-testid={`button-install-${c.kind}-${c.provider}`}
                    onClick={() => installM.mutate({ kind: c.kind, provider: c.provider, displayName: c.displayName })}
                    disabled={installM.isPending}
                    style={{ padding: "6px 12px", borderRadius: 4, border: "1px solid #2d4a5e", background: "#143047", color: "#cde3ee", cursor: "pointer" }}
                  >Installer</button>
                </div>
              ))}
            </div>
          </Card>
        ))}
    </>
  );
}

// ------------------------------------------------------------------
// InstalledRow — én rad i listen over installerte connectors. Viser
// status-pill, "Hvelv"-merke når alle påkrevde hemmeligheter ligger i
// `connector_secrets`, eller "Migrer nå"-knapp som trigger
// `migrateExistingSecrets` for radens id (Task #506). Audit-loggen på
// serveren registrerer hvem som klikket knappen.
// ------------------------------------------------------------------
function InstalledRow({ row, isSelected, onSelect, health, healthError }: {
  row: InstalledConnector;
  isSelected: boolean;
  onSelect: () => void;
  health: ConnectorHealthSummary | null;
  healthError: boolean;
}) {
  const qc = useQueryClient();
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [healthOpen, setHealthOpen] = useState(false);
  // Task #521 — åpner audit-tidslinjen for denne connectoren.
  const [auditOpen, setAuditOpen] = useState(false);

  const migrateM = useMutation({
    mutationFn: () => api<{ ok: boolean; report?: MigrationReport; error?: string }>(
      `/api/admin/connectors/${row.id}/migrate-secrets`,
      { method: "POST" },
    ),
    onSuccess: (r) => {
      if (r.ok && r.report) {
        const m = r.report.migratedFields;
        const a = r.report.alreadyMigratedFields;
        const f = r.report.failedFields;
        const scanned = r.report.scannedRows;
        if (scanned === 0) {
          setFeedback({ ok: true, text: "Ingen legacy-rader funnet for denne integrasjonen — den er allerede ren." });
        } else if (f > 0) {
          setFeedback({ ok: false, text: `${m} migrert, ${a} allerede i hvelv, ${f} feilet.` });
        } else {
          setFeedback({ ok: true, text: `${m} migrert, ${a} allerede i hvelv.` });
        }
      } else {
        setFeedback({ ok: false, text: r.error ?? "Ukjent feil" });
      }
      qc.invalidateQueries({ queryKey: ["/api/admin/connectors/installed"] });
      qc.invalidateQueries({ queryKey: [`/api/admin/connectors/${row.id}/secrets`] });
      qc.invalidateQueries({ queryKey: [`/api/admin/connectors/${row.id}/audit`] });
    },
    onError: (err) => setFeedback({ ok: false, text: String((err as Error)?.message ?? err) }),
  });

  const vault = row.vault;
  const showVaultBadge = vault?.allInVault === true && (vault?.requiredKeys.length ?? 0) > 0;
  const showVaultEmpty = vault?.allInVault === true && (vault?.requiredKeys.length ?? 0) === 0;
  const showMigrateButton = vault && !vault.allInVault;
  const missingSummary = vault && vault.missingKeys.length > 0
    ? `Mangler i hvelv: ${vault.missingKeys.join(", ")}`
    : undefined;

  return (
    <div
      data-testid={`row-installed-${row.id}`}
      style={{
        display: "grid", gap: 4,
        background: isSelected ? "#1a2a35" : "#0e1620",
        border: "1px solid #1f2d3d", borderRadius: 6,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px" }}>
        <button
          onClick={onSelect}
          data-testid={`button-select-installed-${row.id}`}
          style={{
            flex: 1, textAlign: "left", background: "transparent",
            border: "none", color: "#cde3ee", cursor: "pointer", padding: 0, font: "inherit",
          }}
        >
          <strong>{row.displayName ?? row.provider}</strong>
          <span style={{ marginLeft: 8, opacity: 0.7 }}>{KIND_LABEL[row.kind]} · {row.provider}</span>
        </button>

        {showVaultBadge ? (
          <span
            data-testid={`badge-vault-${row.id}`}
            title={`Alle påkrevde hemmeligheter (${vault!.vaultedKeys.join(", ")}) ligger i den krypterte hvelven.`}
            style={{
              fontSize: 11, padding: "2px 8px", borderRadius: 10,
              border: "1px solid #2d5e4a", background: "#143a2e", color: "#a3e0c7",
              display: "inline-flex", alignItems: "center", gap: 4,
            }}
          >🔒 Hvelv</span>
        ) : null}

        {showVaultEmpty ? (
          <span
            data-testid={`badge-vault-empty-${row.id}`}
            title="Ingen påkrevde hemmeligheter for denne connectoren."
            style={{
              fontSize: 11, padding: "2px 8px", borderRadius: 10,
              border: "1px solid #2d4a5e", background: "#0a1218", color: "#8aa3b3",
            }}
          >Ingen secrets</span>
        ) : null}

        {showMigrateButton ? (
          <>
            <span
              data-testid={`badge-vault-missing-${row.id}`}
              title={missingSummary}
              style={{
                fontSize: 11, padding: "2px 8px", borderRadius: 10,
                border: "1px solid #5e4a2d", background: "#3a2e14", color: "#e0c7a3",
              }}
            >Legacy</span>
            <button
              data-testid={`button-migrate-secrets-${row.id}`}
              onClick={(e) => { e.stopPropagation(); migrateM.mutate(); }}
              disabled={migrateM.isPending}
              title="Flytt legacy-hemmeligheter inn i den krypterte hvelven"
              style={{
                padding: "4px 10px", borderRadius: 4, fontSize: 12,
                border: "1px solid #2d4a5e", background: "#143047", color: "#cde3ee",
                cursor: migrateM.isPending ? "wait" : "pointer",
              }}
            >{migrateM.isPending ? "Migrerer…" : "Migrer nå"}</button>
          </>
        ) : null}

        <ConnectorHealthIcon
          connectorId={row.id}
          health={health}
          open={healthOpen}
          onToggle={() => setHealthOpen((v) => !v)}
          error={healthError}
        />

        {/* Task #521 — åpner historikk-drawer som viser alle audit-rader
            (installert/oppdatert/secrets_migrated/…) for denne connectoren.
            Lar admin se hvem som migrerte hemmeligheter og når. */}
        <button
          type="button"
          data-testid={`button-audit-log-${row.id}`}
          onClick={(e) => { e.stopPropagation(); setAuditOpen(true); }}
          title="Vis audit-tidslinje (hvem gjorde hva og når)"
          style={{
            padding: "4px 10px", borderRadius: 4, fontSize: 12,
            border: "1px solid #2d4a5e", background: "#0a1218", color: "#cde3ee",
            cursor: "pointer",
          }}
        >Historikk</button>

        <StatusPill tone={row.status === "active" ? "ok" : row.status === "error" ? "crit" : "warn"}>
          {row.status}
        </StatusPill>
      </div>

      {healthOpen && health && health.alertCount > 0 ? (
        <ConnectorHealthDetails connectorId={row.id} health={health} />
      ) : null}

      {feedback ? (
        <div
          data-testid={`text-migrate-result-${row.id}`}
          style={{
            padding: "0 12px 8px", fontSize: 11,
            color: feedback.ok ? "#7be07b" : "#ef9c9c",
          }}
        >{feedback.ok ? "✓" : "✗"} {feedback.text}</div>
      ) : null}

      {auditOpen ? (
        <AuditLogDrawer
          connectorId={row.id}
          connectorLabel={row.displayName ?? row.provider}
          onClose={() => setAuditOpen(false)}
        />
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------------
// Task #521 — AuditLogDrawer: viser audit-tidslinjen for én connector i
// en modal-overlay. Henter fra GET /api/admin/connectors/:id/audit-log
// (50 rader pr. side) og lar admin bla mellom sider. Brukes f.eks. for
// å se hvem som migrerte hemmeligheter og når, men viser alle livssyklus-
// hendelser (installert, oppdatert, secret rotert, mapping endret, …).
// ------------------------------------------------------------------
function AuditLogDrawer({ connectorId, connectorLabel, onClose }: {
  connectorId: string;
  connectorLabel: string;
  onClose: () => void;
}) {
  const [page, setPage] = useState(1);
  const auditQ = useQuery<AuditLogPage>({
    queryKey: [`/api/admin/connectors/${connectorId}/audit-log`, page],
    queryFn: () => api(`/api/admin/connectors/${connectorId}/audit-log?page=${page}`),
  });

  const items = auditQ.data?.items ?? [];
  const total = auditQ.data?.total ?? 0;
  const pageSize = auditQ.data?.pageSize ?? 50;
  const hasMore = auditQ.data?.hasMore ?? false;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const showFrom = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const showTo = total === 0 ? 0 : Math.min(page * pageSize, (page - 1) * pageSize + items.length);

  return (
    <div
      data-testid={`drawer-audit-log-${connectorId}`}
      onClick={onClose}
      style={{
        position: "fixed", inset: 0, background: "rgba(0,0,0,0.65)",
        display: "flex", alignItems: "stretch", justifyContent: "flex-end",
        zIndex: 1000,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "#0e1620", borderLeft: "1px solid #2d4a5e",
          width: "min(640px, 100%)", height: "100%", display: "flex",
          flexDirection: "column", color: "#cde3ee",
        }}
      >
        {/* Header */}
        <div style={{
          display: "flex", justifyContent: "space-between", alignItems: "flex-start",
          padding: "14px 18px", borderBottom: "1px solid #1f2d3d",
        }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 14 }}>Historikk</h3>
            <div style={{ fontSize: 12, opacity: 0.75, marginTop: 2 }}>
              {connectorLabel}
            </div>
            <div data-testid={`text-audit-summary-${connectorId}`} style={{ fontSize: 11, opacity: 0.6, marginTop: 4 }}>
              {total === 0
                ? "Ingen audit-hendelser ennå"
                : `Viser ${showFrom}–${showTo} av ${total}`}
            </div>
          </div>
          <button
            type="button"
            data-testid={`button-close-audit-log-${connectorId}`}
            onClick={onClose}
            style={{
              padding: "4px 10px", border: "1px solid #2d4a5e", background: "#0a1218",
              color: "#cde3ee", borderRadius: 3, fontSize: 12, cursor: "pointer",
            }}
          >Lukk</button>
        </div>

        {/* Body */}
        <div style={{ flex: 1, overflow: "auto", padding: "12px 18px" }}>
          {auditQ.isLoading ? <LoadingPanel label="Laster historikk…" /> : null}
          {auditQ.isError ? <ErrorBanner detail="Kunne ikke laste audit-loggen." /> : null}

          {!auditQ.isLoading && items.length === 0 ? (
            <div data-testid={`text-audit-empty-${connectorId}`} style={{ opacity: 0.6, padding: 12, textAlign: "center" }}>
              Ingen hendelser registrert for denne connectoren.
            </div>
          ) : null}

          <div style={{ display: "grid", gap: 10 }}>
            {items.map((entry) => (
              <AuditLogRow key={entry.id} entry={entry} />
            ))}
          </div>
        </div>

        {/* Footer / paginering */}
        {total > pageSize ? (
          <div style={{
            display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8,
            padding: "10px 18px", borderTop: "1px solid #1f2d3d",
          }}>
            <button
              type="button"
              data-testid={`button-audit-prev-${connectorId}`}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1 || auditQ.isLoading}
              style={{
                padding: "6px 12px", border: "1px solid #2d4a5e",
                background: page <= 1 ? "#0a1218" : "#143047", color: "#cde3ee",
                borderRadius: 4, fontSize: 12,
                cursor: page <= 1 ? "not-allowed" : "pointer",
                opacity: page <= 1 ? 0.5 : 1,
              }}
            >← Forrige</button>
            <span data-testid={`text-audit-page-${connectorId}`} style={{ fontSize: 12, opacity: 0.75 }}>
              Side {page} av {totalPages}
            </span>
            <button
              type="button"
              data-testid={`button-audit-next-${connectorId}`}
              onClick={() => setPage((p) => p + 1)}
              disabled={!hasMore || auditQ.isLoading}
              style={{
                padding: "6px 12px", border: "1px solid #2d4a5e",
                background: !hasMore ? "#0a1218" : "#143047", color: "#cde3ee",
                borderRadius: 4, fontSize: 12,
                cursor: !hasMore ? "not-allowed" : "pointer",
                opacity: !hasMore ? 0.5 : 1,
              }}
            >Neste →</button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

// Én rad i audit-tidslinjen. Viser hva som skjedde, hvem som gjorde det,
// når — og en utvidbar JSON-blokk med (sanitisert) details fra serveren.
function AuditLogRow({ entry }: { entry: AuditLogEntry }) {
  const [expanded, setExpanded] = useState(false);
  const label = AUDIT_ACTION_LABEL[entry.action] ?? entry.action;
  const hasDetails = entry.details && Object.keys(entry.details).length > 0;
  const when = new Date(entry.createdAt);
  const whenText = isNaN(when.getTime())
    ? entry.createdAt
    : when.toLocaleString("nb-NO");
  return (
    <div
      data-testid={`row-audit-${entry.id}`}
      style={{
        background: "#0a1218", border: "1px solid #1f2d3d", borderRadius: 4,
        padding: "10px 12px", display: "grid", gap: 6,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
        <div>
          <strong data-testid={`text-audit-action-${entry.id}`} style={{ fontSize: 13 }}>{label}</strong>
          <span style={{ marginLeft: 8, fontSize: 11, opacity: 0.55 }}>
            <code>{entry.action}</code>
          </span>
        </div>
        <span data-testid={`text-audit-when-${entry.id}`} style={{ fontSize: 11, opacity: 0.7, whiteSpace: "nowrap" }}>
          {whenText}
        </span>
      </div>
      <div style={{ fontSize: 12, opacity: 0.85 }}>
        Av:{" "}
        <code data-testid={`text-audit-actor-${entry.id}`}>
          {entry.actorUserId ?? "system"}
        </code>
      </div>
      {hasDetails ? (
        <>
          <button
            type="button"
            data-testid={`button-audit-toggle-${entry.id}`}
            onClick={() => setExpanded((v) => !v)}
            style={{
              alignSelf: "flex-start", padding: "2px 8px", fontSize: 11,
              border: "1px solid #2d4a5e", background: "#0e1620", color: "#cde3ee",
              borderRadius: 3, cursor: "pointer",
            }}
          >{expanded ? "Skjul detaljer" : "Vis detaljer"}</button>
          {expanded ? (
            <pre
              data-testid={`pre-audit-details-${entry.id}`}
              style={{
                margin: 0, padding: 8, background: "#0a1218",
                border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 3,
                fontSize: 11, whiteSpace: "pre-wrap", maxHeight: 240,
                overflow: "auto", fontFamily: "monospace",
              }}
            >{formatJson(entry.details)}</pre>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------------
// Task #532 — Helse-ikon (grønn/gul/rød) for én connector basert på antall
// aktive alarm-rader fra `connector_mapping_alerts`. Hover gir kort-tekst,
// klikk åpner detaljblokken under raden med listen over mappinger som er
// ute av synk.
// ------------------------------------------------------------------
function healthTone(alertCount: number): "ok" | "warn" | "crit" {
  if (alertCount <= 0) return "ok";
  if (alertCount === 1) return "warn";
  return "crit";
}

const HEALTH_TONE_STYLE: Record<"ok" | "warn" | "crit" | "unknown", { bg: string; border: string; fg: string; emoji: string; label: string }> = {
  ok:      { bg: "#143a2e", border: "#2d5e4a", fg: "#a3e0c7", emoji: "●", label: "Frisk" },
  warn:    { bg: "#3a2e14", border: "#5e4a2d", fg: "#e0c7a3", emoji: "●", label: "Advarsel" },
  crit:    { bg: "#3a1414", border: "#5e2d2d", fg: "#e0a3a3", emoji: "●", label: "Kritisk" },
  unknown: { bg: "#1a1a1a", border: "#3d3d3d", fg: "#a8a8a8", emoji: "?", label: "Ukjent" },
};

function ConnectorHealthIcon({ connectorId, health, open, onToggle, error }: {
  connectorId: string;
  health: ConnectorHealthSummary | null;
  open: boolean;
  onToggle: () => void;
  error: boolean;
}) {
  if (error) {
    const style = HEALTH_TONE_STYLE.unknown;
    return (
      <span
        data-testid={`badge-mapping-health-${connectorId}`}
        data-health-tone="unknown"
        title="Klarte ikke å hente helse-status. Prøver igjen automatisk."
        style={{
          fontSize: 11, padding: "2px 8px", borderRadius: 10,
          border: `1px solid ${style.border}`, background: style.bg, color: style.fg,
          display: "inline-flex", alignItems: "center", gap: 4,
        }}
      >{style.emoji} Helse ukjent</span>
    );
  }
  const alertCount = health?.alertCount ?? 0;
  const tone = healthTone(alertCount);
  const style = HEALTH_TONE_STYLE[tone];

  const summaryText = alertCount === 0
    ? "Alle mappinger treffer over terskel."
    : alertCount === 1
      ? "1 mapping er ute av synk. Klikk for detaljer."
      : `${alertCount} mappinger er ute av synk. Klikk for detaljer.`;

  // Når det ikke er alarmer trenger vi ingen klikkbar popover — vis bare
  // det grønne ikonet med tooltip slik at det ikke skjuler andre kontroller.
  if (alertCount === 0) {
    return (
      <span
        data-testid={`badge-mapping-health-${connectorId}`}
        data-health-tone={tone}
        title={summaryText}
        style={{
          fontSize: 11, padding: "2px 8px", borderRadius: 10,
          border: `1px solid ${style.border}`, background: style.bg, color: style.fg,
          display: "inline-flex", alignItems: "center", gap: 4,
        }}
      >{style.emoji} Helse OK</span>
    );
  }

  return (
    <button
      data-testid={`button-mapping-health-${connectorId}`}
      data-health-tone={tone}
      aria-expanded={open}
      onClick={(e) => { e.stopPropagation(); onToggle(); }}
      title={summaryText}
      style={{
        fontSize: 11, padding: "2px 8px", borderRadius: 10,
        border: `1px solid ${style.border}`, background: style.bg, color: style.fg,
        display: "inline-flex", alignItems: "center", gap: 4, cursor: "pointer",
      }}
    >{style.emoji} {alertCount} ute av synk{open ? " ▾" : " ▸"}</button>
  );
}

function ConnectorHealthDetails({ connectorId, health }: {
  connectorId: string;
  health: ConnectorHealthSummary;
}) {
  return (
    <div
      data-testid={`details-mapping-health-${connectorId}`}
      style={{
        padding: "0 12px 10px",
        display: "grid", gap: 6,
      }}
    >
      <div style={{ fontSize: 11, opacity: 0.75 }}>
        Disse mapping-reglene treffer under terskelen og må sees over:
      </div>
      {health.alerts.map((a) => {
        const sourceLabel = a.sourcePath ?? "(slettet regel)";
        const targetLabel = a.targetEvent ?? "(ukjent target)";
        const eventLabel = a.sourceEventType && a.sourceEventType !== "*"
          ? a.sourceEventType
          : "alle events";
        const triggeredLabel = formatTriggeredAt(a.triggeredAt);
        return (
          <div
            key={a.mappingId}
            data-testid={`alert-mapping-${a.mappingId}`}
            style={{
              padding: "8px 10px", borderRadius: 4,
              border: "1px solid #5e2d2d", background: "#1a0e0e",
              display: "grid", gap: 2, fontSize: 12,
            }}
          >
            <div style={{ color: "#e0a3a3" }}>
              <strong>{sourceLabel}</strong> → <strong>{targetLabel}</strong>
            </div>
            <div style={{ opacity: 0.8 }}>
              Treffrate {(a.hitRate * 100).toFixed(0)}% av {a.evaluated} webhooks
              {" "}(terskel {(a.threshold * 100).toFixed(0)}%) · event-type: {eventLabel}
            </div>
            <div style={{ opacity: 0.6, fontSize: 11 }}>
              Utløst {triggeredLabel}
              {a.isActive === false ? " · regel deaktivert" : ""}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function formatTriggeredAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return d.toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" });
  } catch {
    return d.toISOString();
  }
}

// ------------------------------------------------------------------
// Task #531 — Global mapping-helse-fane.
//
// Viser alle aktive alarm-rader fra `connector_mapping_alerts` på tvers
// av connectors slik at drift kan se én samlet status uten å åpne
// admin_notifications-feeden eller hver enkelt connector. Vi henter
// `/api/admin/connectors/mappings/health-alerts` for konfig (terskel,
// recovery-buffer, minEvaluated) og bruker `health-summary` fra parent
// (allerede pollet hvert 30s) for å få mapping-detaljer som
// sourcePath/targetEvent — den endepunkten gjør joinet server-side.
//
// "Kjør helse-sjekk nå" trigger `POST .../run` og rendrer oppsummeringen
// (newAlerts / recoveries / stillAlerting / scanned*).
//
// Klikk på en alarm-rad åpner connectoren i Connectors-fanen og scroller
// til mapping-raden i editoren via parent-callback `onOpenMapping`.
// ------------------------------------------------------------------
function MappingHealthAlertsPanel({
  installedById,
  healthSummaryQ,
  onOpenMapping,
}: {
  installedById: Map<string, InstalledConnector>;
  healthSummaryQ: ReturnType<typeof useQuery<{ summaries: ConnectorHealthSummary[] }>>;
  onOpenMapping: (connectorId: string, mappingId: string) => void;
}) {
  const qc = useQueryClient();
  const [lastRun, setLastRun] = useState<{ ok: boolean; summary?: MonitorRunSummary; error?: string; at: string } | null>(null);

  // Task #988 — toggle for å vise alarmer drift har kvittert ut. Når
  // toggle er PÅ ber vi både `health-alerts` og `health-summary` om alle
  // rader (inkl. ack'ede), ellers bruker vi default som ekskluderer dem.
  const [showAcked, setShowAcked] = useState(false);
  const [ackDialog, setAckDialog] = useState<{
    alertId: string;
    connectorLabel: string;
    sourcePath: string;
    targetEvent: string;
  } | null>(null);

  // Konfig + rå alarm-rader fra health-alerts-endepunktet. Brukes
  // primært for terskel/minEvaluated i hovedet, og for å hente
  // enriched-listen som inkluderer ack-felter.
  const alertsQ = useQuery<{ config: MonitorConfig; alerts: RawHealthAlert[] }>({
    queryKey: ["/api/admin/connectors/mappings/health-alerts", { showAcked }],
    queryFn: () => api(
      showAcked
        ? "/api/admin/connectors/mappings/health-alerts?includeAcked=true"
        : "/api/admin/connectors/mappings/health-alerts",
    ),
    refetchInterval: 30_000,
  });

  // Task #988 — egen "showAcked"-versjon av health-summary brukes inni
  // panelet slik at alarm-listen viser kvitterte rader når toggle er PÅ.
  // Default-spørringen (uten ack) deles fortsatt med admin-listen for
  // helse-badgen pr. connector.
  const summaryWithAckedQ = useQuery<{ summaries: ConnectorHealthSummary[] }>({
    queryKey: ["/api/admin/connectors/mappings/health-summary", { includeAcked: true }],
    queryFn: () => api("/api/admin/connectors/mappings/health-summary?includeAcked=true"),
    refetchInterval: 30_000,
    enabled: showAcked,
  });
  const activeSummaryQ = showAcked ? summaryWithAckedQ : healthSummaryQ;

  // Task #989 — historikk over friskmeldte alarmer. Filterstaten + spørringen
  // bor nå inni `ResolvedAlertsHistorySection` (Task #1001), men cache-en
  // invalideres fortsatt fra denne komponenten via prefix på queryKey.

  // Task #1002 / #1010 / #1013 — topp gjentakende mappinger siste N dager
  // flyttet til `RecurringAlertsSection` selv (eier vindu, connector-filter
  // og `includeAcked`-toggle). Cache-en deler queryKey-prefix slik at
  // invalidering fra parent (etter manuell helse-sjekk) fortsatt treffer
  // alle filter-varianter.

  const runM = useMutation({
    mutationFn: () => api<{ ok: boolean; summary?: MonitorRunSummary; error?: string }>(
      "/api/admin/connectors/mappings/health-alerts/run",
      { method: "POST" },
    ),
    onSuccess: (r) => {
      setLastRun({
        ok: r.ok,
        summary: r.summary,
        error: r.error,
        at: new Date().toISOString(),
      });
      // Etter en kjøring kan både alarm-listen, summary-en og historikken
      // ha endret seg — invalidér alle tre så UI er konsistent uten å vente
      // på neste poll.
      qc.invalidateQueries({ queryKey: ["/api/admin/connectors/mappings/health-alerts"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/connectors/mappings/health-summary"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/connectors/mappings/health-alerts/history"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/connectors/mappings/health-alerts/recurring"] });
    },
    onError: (err) => {
      setLastRun({
        ok: false,
        error: String((err as Error)?.message ?? err),
        at: new Date().toISOString(),
      });
    },
  });

  // Task #988 — kvitter ut / fjern kvittering. Mutasjonene invaliderer
  // både alarm-lista og helse-summary-en så badgen pr. connector
  // oppdateres umiddelbart.
  const ackM = useMutation({
    mutationFn: (vars: { alertId: string; comment: string; snoozeHours: number | null }) =>
      api(`/api/admin/connectors/mappings/health-alerts/${vars.alertId}/ack`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ comment: vars.comment || undefined, snoozeHours: vars.snoozeHours }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/connectors/mappings/health-alerts"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/connectors/mappings/health-summary"] });
      setAckDialog(null);
    },
  });
  const unackM = useMutation({
    mutationFn: (alertId: string) =>
      api(`/api/admin/connectors/mappings/health-alerts/${alertId}/ack`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/connectors/mappings/health-alerts"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/connectors/mappings/health-summary"] });
    },
  });

  // Flat liste av alarmer på tvers av connectors. Sortert nyeste først
  // ved å re-bruke triggeredAt fra summary-radene.
  const flatAlerts = useMemo(() => {
    const rows: Array<{
      connectorId: string;
      connectorLabel: string;
      alert: ConnectorHealthAlert;
    }> = [];
    for (const s of activeSummaryQ.data?.summaries ?? []) {
      const inst = installedById.get(s.connectorId);
      const label = inst?.displayName?.trim()
        ? inst.displayName
        : inst
          ? `${KIND_LABEL[inst.kind]} · ${inst.provider}`
          : `Slettet connector (${s.connectorId.slice(0, 8)}…)`;
      for (const a of s.alerts) {
        rows.push({ connectorId: s.connectorId, connectorLabel: label, alert: a });
      }
    }
    rows.sort((a, b) => b.alert.triggeredAt.localeCompare(a.alert.triggeredAt));
    return rows;
  }, [activeSummaryQ.data, installedById]);

  const ackedCount = useMemo(
    () => flatAlerts.filter((r) => r.alert.ackedAt).length,
    [flatAlerts],
  );
  const totalAlerts = flatAlerts.length;
  const config = alertsQ.data?.config;
  // "Ingen alarmer" må kun vises når begge spørringene faktisk har
  // svart OK — ellers risikerer vi å fortelle drift at alt er friskt
  // mens vi i virkeligheten ikke vet (én query feilet).
  const anyError = alertsQ.isError || activeSummaryQ.isError;
  const stillLoading = alertsQ.isLoading || activeSummaryQ.isLoading;
  const hasAuthoritativeEmpty = totalAlerts === 0 && !anyError && !stillLoading;

  return (
    <div style={{ display: "grid", gap: 12 }} data-testid="panel-mapping-helse">
      {/* ---------- Hode med konfig + run-knapp ---------- */}
      <Card title="Mapping-helse (drift)">
        <div style={{ display: "grid", gap: 10 }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
            <div style={{ flex: 1, fontSize: 12, opacity: 0.85 }}>
              {totalAlerts > 0 ? (
                <span data-testid="text-mapping-helse-count">
                  <strong style={{ color: "#e0a3a3" }}>{totalAlerts}</strong> aktiv{totalAlerts === 1 ? "" : "e"} alarm{totalAlerts === 1 ? "" : "er"}
                  {" "}— mapping-regler hvor treffraten har falt under terskel.
                </span>
              ) : hasAuthoritativeEmpty ? (
                <span data-testid="text-mapping-helse-empty">
                  Ingen aktive alarmer. Alle aktive mapping-regler treffer over terskel.
                </span>
              ) : (
                <span data-testid="text-mapping-helse-loading" style={{ opacity: 0.6 }}>
                  Henter alarmstatus…
                </span>
              )}
            </div>
            <button
              data-testid="button-run-health-check"
              onClick={() => runM.mutate()}
              disabled={runM.isPending}
              style={{
                padding: "6px 14px", borderRadius: 4, fontSize: 12,
                border: "1px solid #2d4a5e", background: "#143047", color: "#cde3ee",
                cursor: runM.isPending ? "wait" : "pointer",
              }}
            >{runM.isPending ? "Kjører helse-sjekk…" : "Kjør helse-sjekk nå"}</button>
          </div>

          {config ? (
            <div data-testid="text-monitor-config" style={{ fontSize: 11, opacity: 0.7 }}>
              Terskel: {(config.threshold * 100).toFixed(0)}% · friskmeldes ved ≥{" "}
              {((config.threshold + config.recoveryBuffer) * 100).toFixed(0)}% · krever minst{" "}
              {config.minEvaluated} evaluerte webhooks før alarm vurderes.
            </div>
          ) : null}

          {lastRun ? (
            <div
              data-testid="text-last-run-summary"
              style={{
                padding: "8px 10px", borderRadius: 4, fontSize: 12,
                border: lastRun.ok ? "1px solid #2d5e4a" : "1px solid #5e2d2d",
                background: lastRun.ok ? "#0e2a1e" : "#1a0e0e",
                color: lastRun.ok ? "#a3e0c7" : "#e0a3a3",
              }}
            >
              {lastRun.ok && lastRun.summary ? (
                <>
                  ✓ Helse-sjekk fullført {formatTriggeredAt(lastRun.at)}: skannet{" "}
                  <strong>{lastRun.summary.scannedConnectors}</strong> connectors og{" "}
                  <strong>{lastRun.summary.scannedMappings}</strong> mappinger.{" "}
                  <strong>{lastRun.summary.newAlerts}</strong> ny{lastRun.summary.newAlerts === 1 ? "" : "e"} alarm{lastRun.summary.newAlerts === 1 ? "" : "er"},{" "}
                  <strong>{lastRun.summary.recoveries}</strong> friskmelding{lastRun.summary.recoveries === 1 ? "" : "er"},{" "}
                  <strong>{lastRun.summary.stillAlerting}</strong> fortsatt under terskel.
                </>
              ) : (
                <>✗ Helse-sjekk feilet: {lastRun.error ?? "ukjent feil"}</>
              )}
            </div>
          ) : null}
        </div>
      </Card>

      {/* ---------- Liste av alarmer ---------- */}
      <Card title={`${showAcked ? "Alle alarmer" : "Aktive alarmer"} (${totalAlerts})`}>
        {/* Task #988 — toggle "Vis kvitterte" */}
        <div style={{ display: "flex", justifyContent: "flex-end", padding: "0 0 8px" }}>
          <label
            style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, opacity: 0.85, cursor: "pointer" }}
          >
            <input
              type="checkbox"
              data-testid="toggle-show-acked"
              checked={showAcked}
              onChange={(e) => setShowAcked(e.target.checked)}
            />
            Vis kvitterte
            {ackedCount > 0 ? (
              <span
                data-testid="badge-acked-count"
                style={{
                  fontSize: 10, padding: "1px 6px", borderRadius: 10,
                  background: "#2d4a5e", color: "#cde3ee",
                }}
              >{ackedCount}</span>
            ) : null}
          </label>
        </div>
        {anyError ? (
          <div data-testid="text-mapping-helse-error" style={{ padding: 8, color: "#e0a3a3", fontSize: 12 }}>
            Klarte ikke å hente alarmer. Prøver automatisk på nytt.
          </div>
        ) : null}
        {hasAuthoritativeEmpty ? (
          <div
            data-testid="text-no-alerts"
            style={{ padding: 12, fontSize: 12, opacity: 0.7, textAlign: "center" }}
          >
            {showAcked
              ? "Ingen alarmer å vise — verken aktive eller kvitterte."
              : "Ingenting å rapportere — alle mappinger er friske."}
          </div>
        ) : null}
        <div style={{ display: "grid", gap: 6 }}>
          {flatAlerts.map((row) => {
            const a = row.alert;
            const sourceLabel = a.sourcePath ?? "(slettet regel)";
            const targetLabel = a.targetEvent ?? "(ukjent target)";
            const eventLabel = a.sourceEventType && a.sourceEventType !== "*"
              ? a.sourceEventType
              : "alle events";
            const isAcked = !!a.ackedAt;
            const snoozeActive = a.snoozeUntil && new Date(a.snoozeUntil).getTime() > Date.now();
            return (
              <div
                key={`${row.connectorId}:${a.alertId}`}
                data-testid={`row-helse-alert-${a.mappingId}`}
                style={{
                  textAlign: "left", color: "#cde3ee",
                  padding: "10px 12px", borderRadius: 4,
                  border: isAcked ? "1px solid #2d4a5e" : "1px solid #5e2d2d",
                  background: isAcked ? "#0e1a24" : "#1a0e0e",
                  display: "grid", gap: 4,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                  <span data-testid={`text-helse-alert-connector-${a.mappingId}`} style={{ fontWeight: 600, color: isAcked ? "#a3c7e0" : "#e0a3a3" }}>
                    {row.connectorLabel}
                    {isAcked ? (
                      <span
                        data-testid={`badge-acked-${a.mappingId}`}
                        style={{
                          marginLeft: 8, fontSize: 10, padding: "1px 6px", borderRadius: 10,
                          background: "#2d4a5e", color: "#cde3ee", fontWeight: 400,
                        }}
                      >Kvittert</span>
                    ) : null}
                  </span>
                  <span style={{ fontSize: 11, opacity: 0.7 }}>
                    Utløst {formatTriggeredAt(a.triggeredAt)}
                  </span>
                </div>
                <div style={{ fontSize: 12, fontFamily: "monospace" }}>
                  <code>{sourceLabel}</code>
                  <span style={{ opacity: 0.6 }}> → </span>
                  <code>{targetLabel}</code>
                </div>
                <div style={{ fontSize: 11, opacity: 0.85 }}>
                  Treffrate{" "}
                  <strong data-testid={`text-helse-alert-hitrate-${a.mappingId}`} style={{ color: isAcked ? "#a3c7e0" : "#e0a3a3" }}>
                    {(a.hitRate * 100).toFixed(0)}%
                  </strong>
                  {" "}({a.hits}/{a.evaluated} webhooks) · terskel {(a.threshold * 100).toFixed(0)}% · event-type: {eventLabel}
                  {a.isActive === false ? " · regel deaktivert" : ""}
                </div>
                {isAcked ? (
                  <div
                    data-testid={`text-ack-info-${a.mappingId}`}
                    style={{
                      marginTop: 4, padding: "6px 8px", borderRadius: 3,
                      background: "#0a1218", border: "1px solid #1f2d3d",
                      fontSize: 11, color: "#cde3ee", display: "grid", gap: 2,
                    }}
                  >
                    <div>
                      Kvittert ut av <code>{a.ackedBy ?? "ukjent"}</code> {formatTriggeredAt(a.ackedAt!)}
                      {snoozeActive ? <> · skjult til {formatTriggeredAt(a.snoozeUntil!)}</> : null}
                      {a.ackedAt && !snoozeActive && a.snoozeUntil ? <> · snooze utløpt</> : null}
                    </div>
                    {a.ackComment ? (
                      <div data-testid={`text-ack-comment-${a.mappingId}`} style={{ opacity: 0.85, fontStyle: "italic" }}>
                        “{a.ackComment}”
                      </div>
                    ) : null}
                  </div>
                ) : null}
                <div style={{ display: "flex", gap: 8, marginTop: 4, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    data-testid={`button-open-mapping-${a.mappingId}`}
                    onClick={() => onOpenMapping(row.connectorId, a.mappingId)}
                    style={{
                      padding: "4px 10px", fontSize: 11, borderRadius: 3,
                      border: "1px solid #2d4a5e", background: "#0e1620", color: "#cde3ee",
                      cursor: "pointer",
                    }}
                  >Åpne mapping-editor →</button>
                  {isAcked ? (
                    <button
                      type="button"
                      data-testid={`button-unack-${a.mappingId}`}
                      onClick={() => unackM.mutate(a.alertId)}
                      disabled={unackM.isPending}
                      style={{
                        padding: "4px 10px", fontSize: 11, borderRadius: 3,
                        border: "1px solid #5e4a2d", background: "#3a2e14", color: "#e0c7a3",
                        cursor: unackM.isPending ? "wait" : "pointer",
                      }}
                    >Fjern kvittering</button>
                  ) : (
                    <button
                      type="button"
                      data-testid={`button-ack-${a.mappingId}`}
                      onClick={() => setAckDialog({
                        alertId: a.alertId,
                        connectorLabel: row.connectorLabel,
                        sourcePath: sourceLabel,
                        targetEvent: targetLabel,
                      })}
                      style={{
                        padding: "4px 10px", fontSize: 11, borderRadius: 3,
                        border: "1px solid #2d5e4a", background: "#143a2e", color: "#a3e0c7",
                        cursor: "pointer",
                      }}
                    >Kvitter ut</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Task #988 — Ack-dialog. Holdes i panel-state slik at vi kan
          åpne den fra hvilken som helst alarm-rad uten å mounte én pr.
          rad. Skjules ved suksess via mutasjonens onSuccess. */}
      {ackDialog ? (
        <AckDialog
          dialog={ackDialog}
          onClose={() => setAckDialog(null)}
          onSubmit={(comment, snoozeHours) =>
            ackM.mutate({ alertId: ackDialog.alertId, comment, snoozeHours })
          }
          isPending={ackM.isPending}
          error={ackM.error ? String((ackM.error as Error).message ?? ackM.error) : null}
        />
      ) : null}

      {/* ---------- Task #1002 / #1010 / #1013: Topp gjentakende mappinger siste N dager ---------- */}
      <RecurringAlertsSection
        installedById={installedById}
        onOpenMapping={onOpenMapping}
      />

      {/* ---------- Task #989: Historikk over friskmeldte alarmer ---------- */}
      <ResolvedAlertsHistorySection
        installedById={installedById}
        onOpenMapping={onOpenMapping}
      />
    </div>
  );
}

// Task #988 — Liten modal-dialog for å kvittere ut en mapping-alarm.
// Standard-snooze-valg er 4t, 24t, 7d eller "ingen tidsfrist" (alarmen
// blir liggende i kvittert-listen til en operatør fjerner kvitteringen
// eller monitor-tjenesten friskmelder den).
const SNOOZE_PRESETS: Array<{ label: string; hours: number | null }> = [
  { label: "4 timer", hours: 4 },
  { label: "24 timer", hours: 24 },
  { label: "7 dager", hours: 24 * 7 },
  { label: "Ingen tidsfrist", hours: null },
];
function AckDialog({
  dialog,
  onClose,
  onSubmit,
  isPending,
  error,
}: {
  dialog: { alertId: string; connectorLabel: string; sourcePath: string; targetEvent: string };
  onClose: () => void;
  onSubmit: (comment: string, snoozeHours: number | null) => void;
  isPending: boolean;
  error: string | null;
}) {
  const [comment, setComment] = useState("");
  const [snoozeHours, setSnoozeHours] = useState<number | null>(24);
  return (
    <div
      data-testid="dialog-ack-alert"
      style={{
        position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)",
        display: "flex", alignItems: "center", justifyContent: "center",
        zIndex: 1000, padding: 16,
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "#0e1620", border: "1px solid #2d4a5e", borderRadius: 6,
          padding: 18, maxWidth: 440, width: "100%", color: "#cde3ee",
          display: "grid", gap: 12,
        }}
      >
        <div style={{ fontSize: 14, fontWeight: 600 }}>Kvitter ut alarm</div>
        <div style={{ fontSize: 12, opacity: 0.85 }}>
          <div><strong>{dialog.connectorLabel}</strong></div>
          <div style={{ fontFamily: "monospace", marginTop: 2, fontSize: 11 }}>
            <code>{dialog.sourcePath}</code> → <code>{dialog.targetEvent}</code>
          </div>
        </div>
        <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
          Kommentar (valgfri)
          <textarea
            data-testid="input-ack-comment"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            rows={3}
            placeholder="F.eks. Varslet leverandør, venter på svar"
            style={{
              padding: 8, borderRadius: 3, background: "#0a1218",
              color: "#cde3ee", border: "1px solid #1f2d3d", fontSize: 12,
              fontFamily: "inherit", resize: "vertical",
            }}
          />
        </label>
        <div style={{ display: "grid", gap: 4, fontSize: 12 }}>
          <span>Skjul fra default-listen i</span>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {SNOOZE_PRESETS.map((p) => {
              const active = snoozeHours === p.hours;
              return (
                <button
                  key={String(p.hours)}
                  type="button"
                  data-testid={`button-snooze-${p.hours ?? "none"}`}
                  onClick={() => setSnoozeHours(p.hours)}
                  style={{
                    padding: "4px 10px", fontSize: 11, borderRadius: 3, cursor: "pointer",
                    border: active ? "1px solid #4aa3c7" : "1px solid #2d4a5e",
                    background: active ? "#143047" : "#0a1218",
                    color: active ? "#cde3ee" : "#8aa3b3",
                  }}
                >{p.label}</button>
              );
            })}
          </div>
        </div>
        {error ? (
          <div data-testid="text-ack-error" style={{ fontSize: 11, color: "#e0a3a3" }}>
            Klarte ikke å lagre: {error}
          </div>
        ) : null}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button
            type="button"
            data-testid="button-ack-cancel"
            onClick={onClose}
            disabled={isPending}
            style={{
              padding: "6px 12px", fontSize: 12, borderRadius: 3,
              border: "1px solid #2d4a5e", background: "transparent", color: "#cde3ee",
              cursor: isPending ? "wait" : "pointer",
            }}
          >Avbryt</button>
          <button
            type="button"
            data-testid="button-ack-submit"
            onClick={() => onSubmit(comment.trim(), snoozeHours)}
            disabled={isPending}
            style={{
              padding: "6px 12px", fontSize: 12, borderRadius: 3,
              border: "1px solid #2d5e4a", background: "#143a2e", color: "#a3e0c7",
              cursor: isPending ? "wait" : "pointer",
            }}
          >{isPending ? "Lagrer…" : "Kvitter ut"}</button>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------
// Task #1002 — Topp gjentakende mappinger siste N dager.
//
// Den kronologiske historikk-listen viser én rad pr. friskmelding, men
// drift vil ofte se "topp-syndere" — mappinger som alarmerer gjentatte
// ganger. Denne seksjonen viser de mappingene som har flest historikk-
// rader i et glidende vindu (default 7 dager), med antall alarmer,
// gjennomsnittlig varighet og siste friskmelding. Klikk åpner samme
// mapping-editor som de øvrige listene.
// ------------------------------------------------------------------
const RECURRING_DAY_PRESETS: Array<{ label: string; days: number }> = [
  { label: "24t", days: 1 },
  { label: "7 dager", days: 7 },
  { label: "30 dager", days: 30 },
  { label: "90 dager", days: 90 },
];

// Task #1011 — CSV-eksport for ukerapport. Drift sender ukentlige
// oppsummeringer til leverandører om de mest problematiske mapping-
// reglene, og ønsker å klippe topp-listen rett inn i Excel uten å
// kopiere fra DOM. Vi bygger CSV-en client-side fra dataene som
// allerede er hentet av `recurringQ` slik at eksporten alltid speiler
// det brukeren ser i panelet (samme vindu, samme rangering, samme
// rad-grense). Norsk locale: BOM så Excel skjønner UTF-8, semikolon
// som separator og komma som desimal-skille.
function csvEscapeNb(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? "" : String(value);
  // Sitér når feltet inneholder separator, sitat, linjeskift eller
  // ledende/etterstilte mellomrom (Excel trimmer ellers).
  if (/[;"\r\n]/.test(s) || s !== s.trim()) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}
function formatSecondsNb(ms: number): string {
  // Snittvarighet rapporteres i sekunder med én desimal og komma som
  // desimal-skille — gjør CSV-en sorterbar i Excel uten å miste
  // presisjon for korte hendelser.
  const sec = Math.max(0, ms) / 1000;
  return sec.toFixed(1).replace(".", ",");
}
function formatTimestampNb(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return d.toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" });
  } catch {
    return d.toISOString();
  }
}
export function buildRecurringCsv(
  items: RecurringAlertItem[],
  installedById: Map<string, InstalledConnector>,
  options: { includeAcked: boolean } = { includeAcked: false },
): string {
  // Task #1013 — `status`-kolonnen merker hver rad som "friskmeldt"
  // eller "kvittert" når toggle er PÅ. Når toggle er AV inneholder
  // listen kun friskmeldte rader, og status-kolonnen utelates for å
  // beholde bakoverkompatibel CSV-form.
  const includeAcked = options.includeAcked;
  const headers = includeAcked
    ? [
        "connector",
        "source_path",
        "target_event",
        "status",
        "antall_alarmer",
        "antall_friskmeldte",
        "antall_kvitterte",
        "snittvarighet_sekunder",
        "sist_hendelse",
      ]
    : [
        "connector",
        "source_path",
        "target_event",
        "antall_alarmer",
        "snittvarighet_sekunder",
        "sist_friskmeldt",
      ];
  const rows = items.map((r) => {
    const inst = installedById.get(r.connectorId);
    const connectorLabel = inst?.displayName?.trim()
      ? inst.displayName
      : inst
        ? `${KIND_LABEL[inst.kind]} · ${inst.provider}`
        : `Slettet connector (${r.connectorId})`;
    if (includeAcked) {
      // Når toggle er PÅ: bruk lastEventAt (resolved eller acked-tid)
      // og inkluder status + delkolonner for friskmeldt/kvittert.
      return [
        connectorLabel,
        r.sourcePath ?? "(slettet regel)",
        r.targetEvent ?? "(ukjent target)",
        r.status,
        String(r.alertCount),
        String(r.resolvedCount),
        String(r.ackedCount),
        formatSecondsNb(r.avgDurationMs),
        formatTimestampNb(r.lastEventAt),
      ].map(csvEscapeNb).join(";");
    }
    // Default-modus: kun historikk, original kolonneform.
    return [
      connectorLabel,
      r.sourcePath ?? "(slettet regel)",
      r.targetEvent ?? "(ukjent target)",
      String(r.alertCount),
      formatSecondsNb(r.avgDurationMs),
      formatTimestampNb(r.lastResolvedAt ?? r.lastEventAt),
    ].map(csvEscapeNb).join(";");
  });
  // CRLF-linjeskift gir best Excel-kompatibilitet på tvers av OS.
  return [headers.join(";"), ...rows].join("\r\n") + "\r\n";
}
function downloadRecurringCsv(
  items: RecurringAlertItem[],
  installedById: Map<string, InstalledConnector>,
  days: number,
  includeAcked: boolean,
): void {
  const csv = buildRecurringCsv(items, installedById, { includeAcked });
  // BOM så Excel ikke tolker æøå som mojibake.
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const today = new Date().toISOString().slice(0, 10);
  // Markér filnavnet med "alle" når kvitterte er med, "friskmeldt" ellers,
  // slik at drift ser hvilken variant et vedlegg dekker.
  const variant = includeAcked ? "alle" : "friskmeldt";
  a.download = `mapping-toppliste-${variant}-${days}d-${today}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
export function RecurringAlertsSection({
  installedById,
  onOpenMapping,
}: {
  installedById: Map<string, InstalledConnector>;
  onOpenMapping: (connectorId: string, mappingId: string) => void;
}) {
  // Task #1002 — vinduet (`days`) styres lokalt i seksjonen.
  const [days, setDays] = useState<number>(7);
  // Task #1013 — toggle som lar drift inkludere aktive ack'ede alarmer
  // (status="kvittert") sammen med friskmeldt-historikken. Default er
  // AV slik at oppførselen er bakoverkompatibel.
  const [includeAcked, setIncludeAcked] = useState<boolean>(false);
  // Task #1010 — valgfritt connector-filter. Tom streng = "Alle". Når
  // drift har mange installerte connectors blir topp-listen ofte
  // dominert av én støyende — dette dropdown-et lar dem isolere én.
  const [connectorFilter, setConnectorFilter] = useState<string>("");

  const recurringQ = useQuery<{
    items: RecurringAlertItem[];
    days: number;
    limit: number;
    since: string;
    connectorId: string | null;
    includeAcked: boolean;
  }>({
    // Task #1013 — `includeAcked` må være med i både queryKey og URL-en.
    // Ellers gjør React Query ingen ny fetch når toggle skrus av/på, og
    // serveren får aldri vite at vi vil ha med ack'ede alarmer — så
    // status-badge "Kvittert" og endrede empty-tekster ville aldri
    // dukke opp.
    queryKey: [
      "/api/admin/connectors/mappings/health-alerts/recurring",
      { days, connectorId: connectorFilter, includeAcked },
    ],
    queryFn: () => {
      const params = new URLSearchParams();
      params.set("days", String(days));
      params.set("limit", "10");
      if (connectorFilter) params.set("connectorId", connectorFilter);
      if (includeAcked) params.set("includeAcked", "1");
      return api(`/api/admin/connectors/mappings/health-alerts/recurring?${params.toString()}`);
    },
    refetchInterval: 60_000,
  });
  const items = recurringQ.data?.items ?? [];
  const isLoading = recurringQ.isLoading;
  const isError = recurringQ.isError;

  // Liste av installerte connectors til dropdown-en, sortert alfabetisk
  // på label slik at lange installasjons-lister er lette å scanne. Samme
  // mønster som `ResolvedAlertsHistorySection`.
  const connectorOptions = useMemo(() => {
    const opts = Array.from(installedById.values()).map((inst) => ({
      id: inst.id,
      label: inst.displayName?.trim()
        ? inst.displayName
        : `${KIND_LABEL[inst.kind]} · ${inst.provider}`,
    }));
    opts.sort((a, b) => a.label.localeCompare(b.label));
    return opts;
  }, [installedById]);

  // Tittelen reflekterer både vindu og evt. valgt connector slik at
  // drift alltid ser hvilken aggregering som faktisk vises.
  const windowLabel = `siste ${days} ${days === 1 ? "dag" : "dager"}`;
  const selectedConnector = connectorFilter
    ? connectorOptions.find((c) => c.id === connectorFilter)?.label ?? "ukjent connector"
    : null;
  const cardTitle = selectedConnector
    ? `Topp gjentakende mappinger — ${selectedConnector} (${windowLabel})`
    : `Topp gjentakende mappinger ${windowLabel}`;

  return (
    <Card title={cardTitle}>
      <div style={{ display: "grid", gap: 8 }} data-testid="panel-mapping-helse-recurring">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <div style={{ fontSize: 11, opacity: 0.7 }}>
            {includeAcked ? (
              <>Mapping-regler rangert etter antall hendelser i perioden — inkluderer både
                friskmeldte alarmer og aktive ack&rsquo;ede alarmer som drift har kvittert ut.</>
            ) : (
              <>Mapping-regler rangert etter antall friskmeldte alarmer i perioden — bruk listen til å
                finne regler som alarmerer gjentatte ganger.</>
            )}
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 11 }}>
              <span style={{ opacity: 0.75 }}>Connector:</span>
              <select
                data-testid="select-recurring-connector-filter"
                value={connectorFilter}
                onChange={(e) => setConnectorFilter(e.target.value)}
                style={{ padding: 4, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 3, fontSize: 11 }}
              >
                <option value="">Alle</option>
                {connectorOptions.map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </select>
            </label>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {RECURRING_DAY_PRESETS.map((p) => {
                const active = days === p.days;
                return (
                  <button
                    key={p.days}
                    type="button"
                    data-testid={`button-recurring-window-${p.days}`}
                    onClick={() => setDays(p.days)}
                    style={{
                      padding: "3px 8px", fontSize: 11, borderRadius: 3, cursor: "pointer",
                      border: active ? "1px solid #4aa3c7" : "1px solid #2d4a5e",
                      background: active ? "#143047" : "#0a1218",
                      color: active ? "#cde3ee" : "#8aa3b3",
                    }}
                  >{p.label}</button>
                );
              })}
            </div>
            {/* Task #1013 — toggle for "inkluder kvitterte". Default er
                AV (kun friskmeldte = bakoverkompatibel oppførsel). Når
                slått PÅ tar serveren også med aktive ack'ede alarmer fra
                connector_mapping_alerts, slik at en mapping som drift
                har kvittert ut og venter på leverandør for ikke
                forsvinner fra topp-listen. */}
            <label
              style={{
                display: "inline-flex", alignItems: "center", gap: 6,
                fontSize: 11, color: "#cde3ee", cursor: "pointer",
                padding: "3px 8px", borderRadius: 3,
                border: includeAcked ? "1px solid #4aa3c7" : "1px solid #2d4a5e",
                background: includeAcked ? "#143047" : "#0a1218",
              }}
            >
              <input
                type="checkbox"
                data-testid="toggle-recurring-include-acked"
                checked={includeAcked}
                onChange={(e) => setIncludeAcked(e.target.checked)}
                style={{ margin: 0 }}
              />
              Inkluder kvitterte
            </label>
            {/* Task #1011 — CSV-eksport for ukerapport. Disabled når
                listen er tom (eller fortsatt laster) slik at drift ikke
                ender opp med tomme vedlegg. Bygger CSV-en av items som
                allerede er hentet av recurringQ, så eksporten respekterer
                valgt vindu uten å treffe serveren på nytt.
                Task #1013: CSV-en respekterer toggle-valget — header og
                kolonner endres så drift ser hvilken status hver rad har. */}
            <button
              type="button"
              data-testid="button-recurring-export-csv"
              disabled={items.length === 0 || isLoading}
              onClick={() => downloadRecurringCsv(items, installedById, days, includeAcked)}
              title={items.length === 0
                ? "Ingen rader å eksportere i valgt vindu"
                : `Last ned topp ${items.length} mapping${items.length === 1 ? "" : "er"} som CSV${includeAcked ? " (inkluderer kvitterte)" : ""}`}
              style={{
                padding: "3px 10px", fontSize: 11, borderRadius: 3,
                marginLeft: 6,
                border: "1px solid #2d4a5e",
                background: items.length === 0 || isLoading ? "#0a1218" : "#143047",
                color: items.length === 0 || isLoading ? "#5a6c7a" : "#cde3ee",
                cursor: items.length === 0 || isLoading ? "not-allowed" : "pointer",
              }}
            >Last ned CSV</button>
          </div>
        </div>

        {isError ? (
          <div data-testid="text-mapping-helse-recurring-error" style={{ padding: 8, color: "#e0a3a3", fontSize: 12 }}>
            Klarte ikke å hente topp-listen. Prøver automatisk på nytt.
          </div>
        ) : null}
        {isLoading && !recurringQ.data ? (
          <div
            data-testid="text-mapping-helse-recurring-loading"
            style={{ padding: 12, fontSize: 12, opacity: 0.6, textAlign: "center" }}
          >
            Henter topp-listen…
          </div>
        ) : null}
        {!isLoading && !isError && items.length === 0 ? (
          <div
            data-testid="text-mapping-helse-recurring-empty"
            style={{ padding: 12, fontSize: 12, opacity: 0.7, textAlign: "center" }}
          >
            {includeAcked
              ? "Ingen friskmeldte eller kvitterte alarmer registrert i perioden."
              : "Ingen friskmeldte alarmer registrert i perioden."}
          </div>
        ) : null}

        <div style={{ display: "grid", gap: 6 }}>
          {items.map((r, idx) => {
            const inst = installedById.get(r.connectorId);
            const connectorLabel = inst?.displayName?.trim()
              ? inst.displayName
              : inst
                ? `${KIND_LABEL[inst.kind]} · ${inst.provider}`
                : `Slettet connector (${r.connectorId.slice(0, 8)}…)`;
            const sourceLabel = r.sourcePath ?? "(slettet regel)";
            const targetLabel = r.targetEvent ?? "(ukjent target)";
            const eventLabel = r.sourceEventType && r.sourceEventType !== "*"
              ? r.sourceEventType
              : "alle events";
            // Task #1013 — rader uten friskmeldt historikk (kun acked)
            // har lastResolvedAt = null. Bruk lastEventAt som
            // visnings-fallback og endre etiketten så det ikke ser ut
            // som om vi viser feil data.
            const isAcked = r.status === "kvittert";
            const lastTimestamp = r.lastResolvedAt ?? r.lastEventAt;
            const lastLabel = r.lastResolvedAt ? "sist friskmeldt" : "sist kvittert";
            return (
              <button
                key={`${r.connectorId}:${r.mappingId}`}
                data-testid={`row-helse-recurring-${r.mappingId}`}
                onClick={() => onOpenMapping(r.connectorId, r.mappingId)}
                title="Klikk for å åpne mapping-regelen for redigering"
                style={{
                  textAlign: "left", cursor: "pointer", font: "inherit", color: "#cde3ee",
                  padding: "10px 12px", borderRadius: 4,
                  border: isAcked ? "1px solid #2d4a5e" : "1px solid #5e4a2d",
                  background: isAcked ? "#0e1a24" : "#1a160e",
                  display: "grid", gap: 4,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                  <span style={{ fontWeight: 600, color: isAcked ? "#a3c7e0" : "#e0c7a3" }}>
                    <span
                      data-testid={`text-helse-recurring-rank-${r.mappingId}`}
                      style={{ display: "inline-block", minWidth: 22, opacity: 0.7 }}
                    >#{idx + 1}</span>
                    <span data-testid={`text-helse-recurring-connector-${r.mappingId}`}>
                      {connectorLabel}
                    </span>
                    {/* Task #1013 — status-badge så drift umiddelbart ser
                        om en topp-rad er friskmeldt eller fortsatt acked. */}
                    <span
                      data-testid={`badge-helse-recurring-status-${r.mappingId}`}
                      style={{
                        marginLeft: 8, fontSize: 10, padding: "1px 6px", borderRadius: 10,
                        background: isAcked ? "#2d4a5e" : "#143a2e",
                        color: isAcked ? "#cde3ee" : "#a3e0c7",
                        fontWeight: 400,
                      }}
                    >{isAcked ? "Kvittert" : "Friskmeldt"}</span>
                  </span>
                  <span
                    data-testid={`text-helse-recurring-count-${r.mappingId}`}
                    style={{
                      fontSize: 11, padding: "2px 8px", borderRadius: 10,
                      background: isAcked ? "#143047" : "#3a2e14",
                      color: isAcked ? "#cde3ee" : "#e0c7a3",
                      fontWeight: 600,
                    }}
                  >
                    {r.alertCount} alarm{r.alertCount === 1 ? "" : "er"}
                  </span>
                </div>
                <div style={{ fontSize: 12, fontFamily: "monospace" }}>
                  <code>{sourceLabel}</code>
                  <span style={{ opacity: 0.6 }}> → </span>
                  <code>{targetLabel}</code>
                </div>
                <div style={{ fontSize: 11, opacity: 0.85 }}>
                  Snittvarighet{" "}
                  <strong data-testid={`text-helse-recurring-avg-${r.mappingId}`}>
                    {formatDuration(r.avgDurationMs)}
                  </strong>
                  {" "}· {lastLabel}{" "}
                  <strong data-testid={`text-helse-recurring-last-${r.mappingId}`}>
                    {formatTriggeredAt(lastTimestamp)}
                  </strong>
                  {" "}· event-type: {eventLabel}
                  {r.isActive === false ? " · regel deaktivert" : ""}
                </div>
                <div style={{ fontSize: 10, opacity: 0.6 }}>
                  Klikk for å åpne i mapping-editoren →
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------
// Task #989 — Historikk-seksjon under den aktive alarm-listen.
//
// Drift trenger innsyn i hvilke mapping-regler som tidligere har vært
// i alarm-status og siden er friskmeldt, for å oppdage mønstre ("denne
// mappingen har alarmert tre ganger denne uken"). Hver rad viser hvor
// lenge alarmen var aktiv samt treffraten ved utløsning vs. friskmelding,
// og er klikkbar slik at admin åpner samme mapping-editor som for de
// aktive alarmene.
// ------------------------------------------------------------------
// Task #1001 — preset-valg for tidsrom-filter på historikken. "all" lar
// drift se hele backloggen (begrenset av endepunktets max-limit).
type HistorySinceOption = "24h" | "7d" | "30d" | "all";
const HISTORY_SINCE_PRESETS: Array<{ value: HistorySinceOption; label: string }> = [
  { value: "24h", label: "Siste 24t" },
  { value: "7d", label: "Siste 7d" },
  { value: "30d", label: "Siste 30d" },
  { value: "all", label: "Alt" },
];

function ResolvedAlertsHistorySection({
  installedById,
  onOpenMapping,
}: {
  installedById: Map<string, InstalledConnector>;
  onOpenMapping: (connectorId: string, mappingId: string) => void;
}) {
  // Task #1001 — lokal filterstate. Default = ingen connector-filter,
  // siste 7d, ingen søketerm. 7d valgt fordi det er det vanligste vinduet
  // drift bruker for å oppdage gjentakende alarmer.
  const [connectorFilter, setConnectorFilter] = useState<string>("");
  const [sinceFilter, setSinceFilter] = useState<HistorySinceOption>("7d");
  const [searchInput, setSearchInput] = useState<string>("");
  // Debounce søk så vi ikke fyrer en ny request på hvert tastetrykk.
  const [searchTerm, setSearchTerm] = useState<string>("");
  useEffect(() => {
    const t = window.setTimeout(() => setSearchTerm(searchInput.trim()), 250);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const historyQ = useQuery<{ items: ResolvedAlertHistoryItem[]; limit: number }>({
    // Beholder samme prefix på queryKey som før slik at
    // `qc.invalidateQueries` fra parent (etter manuell helse-sjekk) treffer
    // alle filter-varianter.
    queryKey: [
      "/api/admin/connectors/mappings/health-alerts/history",
      { connectorId: connectorFilter, since: sinceFilter, q: searchTerm },
    ],
    queryFn: () => {
      const params = new URLSearchParams();
      params.set("limit", "25");
      if (connectorFilter) params.set("connectorId", connectorFilter);
      if (sinceFilter && sinceFilter !== "all") params.set("since", sinceFilter);
      if (searchTerm) params.set("q", searchTerm);
      return api(`/api/admin/connectors/mappings/health-alerts/history?${params.toString()}`);
    },
    refetchInterval: 60_000,
  });

  const items = historyQ.data?.items ?? [];
  const isLoading = historyQ.isLoading;
  const isError = historyQ.isError;
  const hasActiveFilters = !!connectorFilter || sinceFilter !== "all" || !!searchTerm;

  // Liste av installerte connectors til dropdown-en, sortert alfabetisk
  // på label slik at lange installasjons-lister er lette å scanne.
  const connectorOptions = useMemo(() => {
    const opts = Array.from(installedById.values()).map((inst) => ({
      id: inst.id,
      label: inst.displayName?.trim()
        ? inst.displayName
        : `${KIND_LABEL[inst.kind]} · ${inst.provider}`,
    }));
    opts.sort((a, b) => a.label.localeCompare(b.label));
    return opts;
  }, [installedById]);

  return (
    <Card title={`Friskmeldte alarmer (${items.length}${hasActiveFilters ? " m/ filter" : ""})`}>
      {/* Task #1001 — filter-rad (connector / tidsrom / søk) */}
      <div
        data-testid="filters-mapping-helse-history"
        style={{
          display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap",
          padding: "0 0 10px",
        }}
      >
        <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
          <span style={{ opacity: 0.75 }}>Connector:</span>
          <select
            data-testid="select-history-connector-filter"
            value={connectorFilter}
            onChange={(e) => setConnectorFilter(e.target.value)}
            style={{ padding: 6, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4, fontSize: 12 }}
          >
            <option value="">Alle</option>
            {connectorOptions.map((c) => (
              <option key={c.id} value={c.id}>{c.label}</option>
            ))}
          </select>
        </label>
        <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
          {HISTORY_SINCE_PRESETS.map((p) => {
            const active = sinceFilter === p.value;
            return (
              <button
                key={p.value}
                type="button"
                data-testid={`button-history-since-${p.value}`}
                onClick={() => setSinceFilter(p.value)}
                style={{
                  padding: "4px 10px", fontSize: 11, borderRadius: 3, cursor: "pointer",
                  border: active ? "1px solid #4aa3c7" : "1px solid #2d4a5e",
                  background: active ? "#143047" : "#0a1218",
                  color: active ? "#cde3ee" : "#8aa3b3",
                }}
              >{p.label}</button>
            );
          })}
        </div>
        <input
          type="search"
          data-testid="input-history-search"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Søk i sourcePath / targetEvent…"
          style={{
            padding: 6, background: "#0a1218", border: "1px solid #1f2d3d",
            color: "#cde3ee", borderRadius: 4, fontSize: 12, minWidth: 220, flex: 1,
          }}
        />
        {hasActiveFilters ? (
          <button
            type="button"
            data-testid="button-history-clear-filters"
            onClick={() => {
              setConnectorFilter("");
              setSinceFilter("all");
              setSearchInput("");
            }}
            style={{
              padding: "4px 10px", fontSize: 11, borderRadius: 3, cursor: "pointer",
              border: "1px solid #2d4a5e", background: "transparent", color: "#8aa3b3",
            }}
          >Nullstill</button>
        ) : null}
      </div>

      {isError ? (
        <div data-testid="text-mapping-helse-history-error" style={{ padding: 8, color: "#e0a3a3", fontSize: 12 }}>
          Klarte ikke å hente historikk. Prøver automatisk på nytt.
        </div>
      ) : null}
      {isLoading && !historyQ.data ? (
        <div
          data-testid="text-mapping-helse-history-loading"
          style={{ padding: 12, fontSize: 12, opacity: 0.6, textAlign: "center" }}
        >
          Henter historikk…
        </div>
      ) : null}
      {!isLoading && !isError && items.length === 0 ? (
        <div
          data-testid="text-mapping-helse-history-empty"
          style={{ padding: 12, fontSize: 12, opacity: 0.7, textAlign: "center" }}
        >
          {hasActiveFilters
            ? "Ingen friskmeldte alarmer matcher filteret."
            : "Ingen friskmeldte alarmer registrert ennå."}
        </div>
      ) : null}
      <div style={{ display: "grid", gap: 6 }}>
        {items.map((h) => {
          const inst = installedById.get(h.connectorId);
          const connectorLabel = inst?.displayName?.trim()
            ? inst.displayName
            : inst
              ? `${KIND_LABEL[inst.kind]} · ${inst.provider}`
              : `Slettet connector (${h.connectorId.slice(0, 8)}…)`;
          const sourceLabel = h.sourcePath ?? "(slettet regel)";
          const targetLabel = h.targetEvent ?? "(ukjent target)";
          const eventLabel = h.sourceEventType && h.sourceEventType !== "*"
            ? h.sourceEventType
            : "alle events";
          return (
            <button
              key={h.id}
              data-testid={`row-helse-history-${h.id}`}
              onClick={() => onOpenMapping(h.connectorId, h.mappingId)}
              title="Klikk for å åpne mapping-regelen for redigering"
              style={{
                textAlign: "left", cursor: "pointer", font: "inherit", color: "#cde3ee",
                padding: "10px 12px", borderRadius: 4,
                border: "1px solid #2d5e4a", background: "#0e2a1e",
                display: "grid", gap: 4,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                <span data-testid={`text-helse-history-connector-${h.id}`} style={{ fontWeight: 600, color: "#a3e0c7" }}>
                  {connectorLabel}
                </span>
                <span style={{ fontSize: 11, opacity: 0.7 }}>
                  Friskmeldt {formatTriggeredAt(h.resolvedAt)}
                </span>
              </div>
              <div style={{ fontSize: 12, fontFamily: "monospace" }}>
                <code>{sourceLabel}</code>
                <span style={{ opacity: 0.6 }}> → </span>
                <code>{targetLabel}</code>
              </div>
              <div style={{ fontSize: 11, opacity: 0.85 }}>
                Aktiv i{" "}
                <strong data-testid={`text-helse-history-duration-${h.id}`}>{formatDuration(h.durationMs)}</strong>
                {" "}· treffrate{" "}
                <strong data-testid={`text-helse-history-trigger-${h.id}`} style={{ color: "#e0a3a3" }}>
                  {(h.hitRateAtTrigger * 100).toFixed(0)}%
                </strong>
                {" "}({h.hitsAtTrigger}/{h.evaluatedAtTrigger}) ved utløsning →{" "}
                <strong data-testid={`text-helse-history-recovery-${h.id}`} style={{ color: "#a3e0c7" }}>
                  {(h.hitRateAtRecovery * 100).toFixed(0)}%
                </strong>
                {" "}({h.hitsAtRecovery}/{h.evaluatedAtRecovery}) ved friskmelding · terskel {(h.threshold * 100).toFixed(0)}% · event-type: {eventLabel}
                {h.isActive === false ? " · regel deaktivert" : ""}
              </div>
              <div style={{ fontSize: 10, opacity: 0.6 }}>
                Utløst {formatTriggeredAt(h.triggeredAt)} · klikk for å åpne i mapping-editoren →
              </div>
            </button>
          );
        })}
      </div>
    </Card>
  );
}

// Task #989 — formatér en varighet i ms som "12s", "4m 30s", "2t 15m"
// eller "3d 4t" så drift raskt kan se hvor lenge en alarm var aktiv
// uten å regne fra triggeredAt/resolvedAt.
function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "–";
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) {
    const restSec = sec % 60;
    return restSec > 0 ? `${min}m ${restSec}s` : `${min}m`;
  }
  const hr = Math.floor(min / 60);
  if (hr < 24) {
    const restMin = min % 60;
    return restMin > 0 ? `${hr}t ${restMin}m` : `${hr}t`;
  }
  const day = Math.floor(hr / 24);
  const restHr = hr % 24;
  return restHr > 0 ? `${day}d ${restHr}t` : `${day}d`;
}

// ------------------------------------------------------------------
// ConnectorDetail — konfig-form (fra requiredConfigFields), secrets,
// test-knapp, og mapping-editor.
// ------------------------------------------------------------------
function ConnectorDetail({ connector, schema }: { connector: InstalledConnector; schema: AvailableConnector }) {
  const qc = useQueryClient();
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [configDraft, setConfigDraft] = useState<Record<string, unknown>>(connector.config);
  const [secretDrafts, setSecretDrafts] = useState<Record<string, string>>({});
  // Task #511 — utvidet inbox-rad viser rå JSON-payload + headers, og en
  // copy-knapp slik at admin kan diagnostisere webhook-feil uten å gå via
  // databasen.
  const [expandedInboxId, setExpandedInboxId] = useState<string | null>(null);
  const [inboxCopyState, setInboxCopyState] = useState<Record<string, "copied" | "error">>({});

  async function copyInboxPayload(item: InboxItem) {
    const text = formatJson(item.rawPayload);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      setInboxCopyState((s) => ({ ...s, [item.id]: "copied" }));
    } catch {
      setInboxCopyState((s) => ({ ...s, [item.id]: "error" }));
    }
    window.setTimeout(() => {
      setInboxCopyState((s) => {
        const next = { ...s };
        delete next[item.id];
        return next;
      });
    }, 1500);
  }

  const secretsQ = useQuery<{ secrets: SecretSummary[] }>({
    queryKey: [`/api/admin/connectors/${connector.id}/secrets`],
    queryFn: () => api(`/api/admin/connectors/${connector.id}/secrets`),
  });
  const mappingsQ = useQuery<{ mappings: WebhookMapping[] }>({
    queryKey: [`/api/admin/connectors/${connector.id}/mappings`],
    queryFn: () => api(`/api/admin/connectors/${connector.id}/mappings`),
  });
  const mappingHealthQ = useQuery<{ totalInbox: number; health: MappingHealthRow[] }>({
    queryKey: [`/api/admin/connectors/${connector.id}/mappings/health`],
    queryFn: () => api(`/api/admin/connectors/${connector.id}/mappings/health`),
    // Drift-tall — refresh hvert 30s slik at admin ser nye webhooks "live".
    refetchInterval: 30_000,
  });
  const inboxQ = useQuery<{ inbox: InboxItem[] }>({
    queryKey: [`/api/admin/connectors/${connector.id}/inbox`],
    queryFn: () => api(`/api/admin/connectors/${connector.id}/inbox`),
  });

  const saveConfigM = useMutation({
    mutationFn: () => api(`/api/admin/connectors/${connector.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ config: configDraft }),
    }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/connectors/installed"] }),
  });

  const saveSecretM = useMutation({
    mutationFn: ({ key, value }: { key: string; value: string }) =>
      api(`/api/admin/connectors/${connector.id}/secrets/${encodeURIComponent(key)}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ value }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [`/api/admin/connectors/${connector.id}/secrets`] }),
  });

  const testM = useMutation({
    mutationFn: () => api<{ ok: boolean; message: string }>(`/api/admin/connectors/${connector.id}/test`, { method: "POST" }),
    onSuccess: (r) => { setTestResult(r); qc.invalidateQueries({ queryKey: ["/api/admin/connectors/installed"] }); },
    onError: () => setTestResult({ ok: false, message: "Test feilet (uventet)" }),
  });

  const uninstallM = useMutation({
    mutationFn: () => api(`/api/admin/connectors/${connector.id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/connectors/installed"] }),
  });

  return (
    <Card title={`Detaljer · ${connector.displayName ?? connector.provider}`}>
      <div style={{ display: "grid", gap: 12 }} data-testid={`detail-connector-${connector.id}`}>
        {/* Konfig-form */}
        <div>
          <h4 style={{ margin: "0 0 8px" }}>Konfig</h4>
          {schema.requiredConfigFields.filter((f) => !f.isSecret).map((f) => (
            <ConfigFieldInput
              key={f.key}
              field={f}
              value={configDraft[f.key]}
              onChange={(v) => setConfigDraft((d) => ({ ...d, [f.key]: v }))}
            />
          ))}
          <button
            data-testid="button-save-config"
            onClick={() => saveConfigM.mutate()}
            disabled={saveConfigM.isPending}
            style={{ marginTop: 8, padding: "6px 12px", borderRadius: 4, border: "1px solid #2d4a5e", background: "#143047", color: "#cde3ee" }}
          >Lagre konfig</button>
        </div>

        {/* Secrets */}
        <div>
          <h4 style={{ margin: "0 0 8px" }}>Hemmeligheter (krypteres)</h4>
          {schema.requiredConfigFields.filter((f) => f.isSecret).map((f) => {
            const existing = secretsQ.data?.secrets.find((s) => s.key === f.key);
            return (
              <div key={f.key} style={{ display: "grid", gridTemplateColumns: "200px 1fr auto", gap: 8, alignItems: "center", marginBottom: 6 }}>
                <label>{f.label}</label>
                <input
                  type="password"
                  data-testid={`input-secret-${f.key}`}
                  placeholder={existing ? existing.preview : "skriv inn ny verdi"}
                  value={secretDrafts[f.key] ?? ""}
                  onChange={(e) => setSecretDrafts((d) => ({ ...d, [f.key]: e.target.value }))}
                  style={{ padding: 6, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4 }}
                />
                <button
                  data-testid={`button-save-secret-${f.key}`}
                  onClick={() => {
                    const v = secretDrafts[f.key];
                    if (v) saveSecretM.mutate({ key: f.key, value: v }, { onSuccess: () => setSecretDrafts((d) => ({ ...d, [f.key]: "" })) });
                  }}
                  style={{ padding: "6px 12px", borderRadius: 4, border: "1px solid #2d4a5e", background: "#143047", color: "#cde3ee" }}
                >Lagre</button>
              </div>
            );
          })}
        </div>

        {/* Test + uninstall */}
        <div style={{ display: "flex", gap: 8 }}>
          {schema.supportsTest ? (
            <button
              data-testid="button-test-connection"
              onClick={() => testM.mutate()}
              disabled={testM.isPending}
              style={{ padding: "6px 12px", borderRadius: 4, border: "1px solid #2d4a5e", background: "#143047", color: "#cde3ee" }}
            >Test tilkobling</button>
          ) : null}
          <button
            data-testid="button-uninstall"
            onClick={() => { if (confirm("Avinstaller denne connectoren?")) uninstallM.mutate(); }}
            style={{ padding: "6px 12px", borderRadius: 4, border: "1px solid #5e2d2d", background: "#3a1414", color: "#eecdcd" }}
          >Avinstaller</button>
          {testResult ? (
            <span data-testid="text-test-result" style={{ color: testResult.ok ? "#7be07b" : "#ef9c9c" }}>
              {testResult.ok ? "✓" : "✗"} {testResult.message}
            </span>
          ) : null}
        </div>

        {/* Mapping-editor (kun for connectors med webhooks) */}
        {schema.supportsWebhooks ? (
          <MappingEditor
            connectorId={connector.id}
            mappings={mappingsQ.data?.mappings ?? []}
            health={mappingHealthQ.data?.health ?? []}
            totalInbox={mappingHealthQ.data?.totalInbox ?? 0}
            inbox={inboxQ.data?.inbox ?? []}
          />
        ) : null}

        {/* Inbox */}
        {schema.supportsWebhooks ? (
          <div>
            <h4 style={{ margin: "0 0 8px" }}>Webhook-innboks (siste 100)</h4>
            <div style={{ display: "grid", gap: 4, fontSize: 12 }}>
              {(inboxQ.data?.inbox ?? []).map((it) => {
                const isExpanded = expandedInboxId === it.id;
                const copyState = inboxCopyState[it.id];
                const hasHeaders = it.rawHeaders && Object.keys(it.rawHeaders).length > 0;
                return (
                  <div key={it.id} data-testid={`row-inbox-${it.id}`} style={{ background: "#0e1620", borderRadius: 4 }}>
                    <div style={{ display: "flex", gap: 12, padding: 6, alignItems: "center" }}>
                      <button
                        type="button"
                        data-testid={`button-inbox-toggle-${it.id}`}
                        onClick={() => setExpandedInboxId(isExpanded ? null : it.id)}
                        title={isExpanded ? "Skjul detaljer" : "Vis detaljer"}
                        style={{
                          width: 22, height: 22, padding: 0,
                          border: "1px solid #2d4a5e", background: "#0a1218",
                          color: "#cde3ee", borderRadius: 3, cursor: "pointer",
                          fontSize: 11, lineHeight: "20px", textAlign: "center",
                        }}
                      >{isExpanded ? "▾" : "▸"}</button>
                      <span style={{ width: 90 }}>{it.status}</span>
                      <span style={{ width: 200, opacity: 0.8 }}>{it.eventType ?? "—"}</span>
                      <span style={{ flex: 1, opacity: 0.6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={it.lastError ?? undefined}>{it.lastError ?? ""}</span>
                      <span>retries: {it.retries}</span>
                    </div>
                    {isExpanded ? (
                      <div
                        data-testid={`detail-inbox-${it.id}`}
                        style={{ padding: "8px 8px 12px", display: "grid", gap: 8, borderTop: "1px solid #1f2d3d" }}
                      >
                        {it.lastError ? (
                          <div>
                            <div style={{ fontSize: 11, opacity: 0.6, marginBottom: 2 }}>Feilmelding</div>
                            <pre
                              data-testid={`pre-inbox-error-${it.id}`}
                              style={{
                                margin: 0, padding: 8, background: "#1a0e0e", border: "1px solid #3a1414",
                                color: "#eecdcd", borderRadius: 3, fontSize: 11, whiteSpace: "pre-wrap",
                                maxHeight: 160, overflow: "auto",
                              }}
                            >{it.lastError}</pre>
                          </div>
                        ) : null}
                        <div>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 2 }}>
                            <div style={{ fontSize: 11, opacity: 0.6 }}>
                              Rå payload {it.externalEventId ? `(external_event_id: ${it.externalEventId})` : ""}
                            </div>
                            <button
                              type="button"
                              data-testid={`button-copy-inbox-payload-${it.id}`}
                              onClick={() => copyInboxPayload(it)}
                              disabled={it.rawPayload === undefined || it.rawPayload === null}
                              style={{
                                padding: "3px 8px", border: "1px solid #2d4a5e",
                                background: copyState === "copied" ? "#143a14" : copyState === "error" ? "#3a1414" : "#143047",
                                color: "#cde3ee", borderRadius: 3, fontSize: 11, cursor: "pointer",
                              }}
                            >
                              {copyState === "copied" ? "Kopiert ✓" : copyState === "error" ? "Feil ✗" : "Kopier payload"}
                            </button>
                          </div>
                          <pre
                            data-testid={`pre-inbox-payload-${it.id}`}
                            style={{
                              margin: 0, padding: 8, background: "#0a1218", border: "1px solid #1f2d3d",
                              color: "#cde3ee", borderRadius: 3, fontSize: 11, whiteSpace: "pre-wrap",
                              maxHeight: 320, overflow: "auto", fontFamily: "monospace",
                            }}
                          >{formatJson(it.rawPayload)}</pre>
                        </div>
                        <div>
                          <div style={{ fontSize: 11, opacity: 0.6, marginBottom: 2 }}>Headers</div>
                          {hasHeaders ? (
                            <pre
                              data-testid={`pre-inbox-headers-${it.id}`}
                              style={{
                                margin: 0, padding: 8, background: "#0a1218", border: "1px solid #1f2d3d",
                                color: "#cde3ee", borderRadius: 3, fontSize: 11, whiteSpace: "pre-wrap",
                                maxHeight: 160, overflow: "auto", fontFamily: "monospace",
                              }}
                            >{formatJson(it.rawHeaders)}</pre>
                          ) : (
                            <span data-testid={`text-inbox-headers-empty-${it.id}`} style={{ fontSize: 11, opacity: 0.5 }}>
                              Ingen headers lagret for denne hendelsen.
                            </span>
                          )}
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
              {(inboxQ.data?.inbox ?? []).length === 0 ? <span style={{ opacity: 0.6 }}>Ingen mottatte events ennå.</span> : null}
            </div>
          </div>
        ) : null}
      </div>
    </Card>
  );
}

function ConfigFieldInput({ field, value, onChange }: {
  field: ConnectorField;
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  const inputStyle = { padding: 6, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4, width: "100%" } as const;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "200px 1fr", gap: 8, alignItems: "center", marginBottom: 6 }}>
      <label title={field.helpText}>{field.label}{field.required ? " *" : ""}</label>
      {field.type === "select" && field.options ? (
        <select
          data-testid={`select-config-${field.key}`}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
          style={inputStyle}
        >
          <option value="">— velg —</option>
          {field.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      ) : field.type === "boolean" ? (
        <input
          type="checkbox"
          data-testid={`checkbox-config-${field.key}`}
          checked={Boolean(value)}
          onChange={(e) => onChange(e.target.checked)}
        />
      ) : field.type === "json" ? (
        <textarea
          data-testid={`textarea-config-${field.key}`}
          value={typeof value === "string" ? value : value ? JSON.stringify(value, null, 2) : ""}
          onChange={(e) => onChange(e.target.value)}
          rows={5}
          style={{ ...inputStyle, fontFamily: "monospace" }}
        />
      ) : (
        <input
          type="text"
          data-testid={`input-config-${field.key}`}
          value={String(value ?? "")}
          placeholder={field.placeholder}
          onChange={(e) => onChange(e.target.value)}
          style={inputStyle}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------------
// MappingEditor — visuell editor for webhook-mappinger.
//
// Admin limer inn en eksempel-payload (eller bruker en av de innebygde
// presetene), klikker i payload-treet for å plukke et felt, og UI
// foreslår JSONPath + viser uttrukket verdi via backend-evaluatoren
// (`/api/admin/connectors/mappings/evaluate-path`). Knappen "Test alle"
// kjører hele settet (lagrede + utkast) mot test-payloaden og rendrer
// per-regel-rapport pluss det sammenslåtte event-objektet.
// ------------------------------------------------------------------
const TRANSFORM_OPTIONS = ["identity", "uppercase", "lowercase", "trim", "to_int", "to_bool", "iso_date"] as const;
type TransformName = typeof TRANSFORM_OPTIONS[number];

interface DraftRule {
  sourceEventType: string;
  sourcePath: string;
  targetEvent: string;
  transform: TransformName;
}

interface PerRuleResult {
  id?: string;
  source: "stored" | "draft";
  sourceEventType: string;
  sourcePath: string;
  targetEvent: string;
  transform: TransformName;
  raw?: unknown;
  value?: unknown;
  skipped?: boolean;
  reason?: string;
  error?: string;
}

const SAMPLE_PAYLOADS: Array<{ label: string; value: string }> = [
  {
    label: "Resend e-post",
    value: JSON.stringify(
      {
        type: "email.delivered",
        created_at: "2026-04-30T10:00:00Z",
        data: { email_id: "em_abc123", to: ["kunde@matrixcore.no"], subject: "Velkommen" },
      },
      null,
      2,
    ),
  },
  {
    label: "Shopify ordre",
    value: JSON.stringify(
      {
        id: 4711,
        email: "Kunde@Eksempel.NO",
        total_price: "1499.00",
        line_items: [
          { sku: "MX-001", quantity: 2 },
          { sku: "MX-002", quantity: 1 },
        ],
      },
      null,
      2,
    ),
  },
];

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

// Bygg JSONPath-segment for en property-key. Bruker dot-notasjon hvis
// nøkkelen er en gyldig identifier, ellers bracket-notasjon.
function pathSegmentForKey(key: string): string {
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) return `.${key}`;
  return `["${key.replace(/"/g, '\\"')}"]`;
}

function MappingEditor({
  connectorId,
  mappings,
  health,
  totalInbox,
  inbox,
}: {
  connectorId: string;
  mappings: WebhookMapping[];
  health: MappingHealthRow[];
  totalInbox: number;
  inbox: InboxItem[];
}) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<DraftRule>({ sourceEventType: "*", sourcePath: "$", targetEvent: "", transform: "identity" });
  const [payloadText, setPayloadText] = useState<string>(SAMPLE_PAYLOADS[0].value);
  const [parsedPayload, setParsedPayload] = useState<unknown>(() => {
    try { return JSON.parse(SAMPLE_PAYLOADS[0].value); } catch { return null; }
  });
  const [parseError, setParseError] = useState<string | null>(null);
  const [eventTypeForTest, setEventTypeForTest] = useState<string>("*");
  const [testReport, setTestReport] = useState<{ result: Record<string, unknown>; perRule: PerRuleResult[] } | null>(null);
  // Task #514 — admin åpner full payload-debugger fra helse-merkelappen.
  const [debugTarget, setDebugTarget] = useState<{ mapping: WebhookMapping; inboxId: string } | null>(null);

  function applyPayloadText(text: string) {
    setPayloadText(text);
    try {
      const obj = JSON.parse(text);
      setParsedPayload(obj);
      setParseError(null);
    } catch (err) {
      setParseError(String((err as Error).message));
      setParsedPayload(null);
    }
  }

  function loadInboxItem(item: InboxItem) {
    const text = JSON.stringify(item.rawPayload, null, 2);
    applyPayloadText(text);
    // Sett event-type fra raden om vi har en, ellers tilbakestill til "*"
    // så vi ikke arver et stale filter fra forrige valg.
    setEventTypeForTest(item.eventType ?? "*");
  }

  // Begrens til de 10 nyeste innboks-radene som faktisk har en payload
  // — admin kan da spille av en ekte hendelse og bygge mappinger mot den
  // istedenfor å lime inn syntetisk JSON.
  const recentInbox = useMemo(
    () => inbox.filter((i) => i.rawPayload !== null && i.rawPayload !== undefined).slice(0, 10),
    [inbox],
  );

  // Live evaluator: kall backend hver gang sti / payload / transform endres.
  const liveQ = useQuery<{ ok: boolean; raw?: unknown; value?: unknown; error?: string }>({
    queryKey: ["mapping-evaluate", draft.sourcePath, draft.transform, payloadText],
    queryFn: () => api("/api/admin/connectors/mappings/evaluate-path", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ payload: parsedPayload, path: draft.sourcePath, transform: draft.transform }),
    }),
    enabled: parsedPayload !== null && draft.sourcePath.length > 0 && draft.sourcePath !== "$",
    staleTime: 0,
    retry: false,
  });

  const createM = useMutation({
    mutationFn: () => api(`/api/admin/connectors/${connectorId}/mappings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...draft, isActive: true }),
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [`/api/admin/connectors/${connectorId}/mappings`] });
      setDraft({ sourceEventType: "*", sourcePath: "$", targetEvent: "", transform: "identity" });
    },
  });
  const deleteM = useMutation({
    mutationFn: (id: string) => api(`/api/admin/connectors/mappings/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [`/api/admin/connectors/${connectorId}/mappings`] }),
  });
  const testAllM = useMutation({
    mutationFn: (body: { payload: unknown; eventType: string; draftRules?: DraftRule[] }) =>
      api<{ ok: boolean; result: Record<string, unknown>; perRule: PerRuleResult[] }>(
        `/api/admin/connectors/${connectorId}/mappings/test`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
      ),
    onSuccess: (r) => setTestReport({ result: r.result, perRule: r.perRule }),
  });

  const liveValueText = useMemo(() => {
    if (parsedPayload === null) return "— lim inn gyldig JSON-payload først —";
    if (draft.sourcePath === "$" || draft.sourcePath.length === 0) return "— velg felt i treet —";
    if (liveQ.isLoading) return "evaluerer…";
    if (!liveQ.data) return "";
    if (!liveQ.data.ok) return `feil: ${liveQ.data.error ?? "ukjent"}`;
    const v = liveQ.data.value;
    if (v === undefined) return "undefined";
    if (v === null) return "null";
    if (typeof v === "string") return JSON.stringify(v);
    if (Array.isArray(v) || typeof v === "object") return JSON.stringify(v);
    return String(v);
  }, [parsedPayload, draft.sourcePath, liveQ.isLoading, liveQ.data]);

  return (
    <div data-testid="section-mapping-editor">
      <h4 style={{ margin: "0 0 8px" }}>Webhook-mappinger (visuell editor)</h4>

      {/* ------ Last fra innboks ------ */}
      <div
        data-testid="section-inbox-replay"
        style={{ padding: 8, background: "#0e1620", border: "1px solid #1f2d3d", borderRadius: 4, marginBottom: 12 }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
          <strong style={{ fontSize: 13 }}>Last fra innboks (siste 10 med payload)</strong>
          <span style={{ fontSize: 11, opacity: 0.6 }}>
            Klikk en rad for å laste rå payload + event-type inn i test-feltet
          </span>
        </div>
        {recentInbox.length === 0 ? (
          <span style={{ fontSize: 12, opacity: 0.6 }} data-testid="text-inbox-empty">
            Ingen mottatte webhooks ennå — bruk presetene under inntil ekte trafikk kommer inn.
          </span>
        ) : (
          <div style={{ display: "grid", gap: 4 }}>
            {recentInbox.map((it) => (
              <button
                key={it.id}
                type="button"
                data-testid={`button-load-inbox-${it.id}`}
                onClick={() => loadInboxItem(it)}
                style={{
                  textAlign: "left", display: "grid",
                  gridTemplateColumns: "180px 90px 1fr 130px", gap: 8,
                  padding: "4px 6px", fontSize: 12,
                  background: "#0a1218", border: "1px solid #1f2d3d", borderRadius: 3,
                  color: "#cde3ee", cursor: "pointer", fontFamily: "inherit",
                }}
                title={`Last payload fra ${it.id}`}
              >
                <span style={{ opacity: 0.85 }}>{it.eventType ?? "—"}</span>
                <span style={{ opacity: 0.7 }}>{it.status}</span>
                <span style={{ opacity: 0.6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {it.externalEventId ?? it.id}
                </span>
                <span style={{ opacity: 0.6, fontSize: 11 }}>
                  {new Date(it.createdAt).toLocaleString("nb-NO")}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ------ Test-payload ------ */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 12 }}>
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
            <strong style={{ fontSize: 13 }}>Test-payload (JSON)</strong>
            <select
              data-testid="select-sample-payload"
              onChange={(e) => { if (e.target.value) applyPayloadText(e.target.value); }}
              defaultValue=""
              style={{ padding: 4, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4, fontSize: 11 }}
            >
              <option value="">Last preset…</option>
              {SAMPLE_PAYLOADS.map((p) => (
                <option key={p.label} value={p.value}>{p.label}</option>
              ))}
            </select>
          </div>
          <textarea
            data-testid="textarea-test-payload"
            value={payloadText}
            onChange={(e) => applyPayloadText(e.target.value)}
            rows={12}
            spellCheck={false}
            style={{ width: "100%", padding: 6, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4, fontFamily: "monospace", fontSize: 12 }}
          />
          {parseError ? (
            <span data-testid="text-payload-parse-error" style={{ color: "#ef9c9c", fontSize: 11 }}>JSON-feil: {parseError}</span>
          ) : null}
        </div>

        {/* ------ Klikkbart tre ------ */}
        <div>
          <strong style={{ fontSize: 13, display: "block", marginBottom: 4 }}>
            Klikk i treet for å bygge sti
          </strong>
          <div
            data-testid="json-tree"
            style={{ padding: 8, background: "#0a1218", border: "1px solid #1f2d3d", borderRadius: 4, fontFamily: "monospace", fontSize: 12, maxHeight: 280, overflow: "auto" }}
          >
            {parsedPayload === null ? (
              <span style={{ opacity: 0.5 }}>— ingen gyldig payload —</span>
            ) : (
              <JsonTreeNode
                value={parsedPayload}
                path="$"
                selectedPath={draft.sourcePath}
                onSelect={(p) => setDraft((d) => ({ ...d, sourcePath: p }))}
              />
            )}
          </div>
        </div>
      </div>

      {/* ------ Utkast: bygg én mapping ------ */}
      <div style={{ padding: 10, background: "#0e1620", border: "1px solid #1f2d3d", borderRadius: 4, marginBottom: 12 }}>
        <strong style={{ fontSize: 13, display: "block", marginBottom: 6 }}>Ny mapping</strong>
        <div style={{ display: "grid", gridTemplateColumns: "180px 1fr 1fr 120px auto", gap: 8, marginBottom: 6 }}>
          <input data-testid="input-mapping-source-event" placeholder="event-type (* = alle)" value={draft.sourceEventType} onChange={(e) => setDraft((d) => ({ ...d, sourceEventType: e.target.value }))} style={{ padding: 6, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4 }} />
          <input data-testid="input-mapping-source-path" placeholder="$.data.email_id" value={draft.sourcePath} onChange={(e) => setDraft((d) => ({ ...d, sourcePath: e.target.value }))} style={{ padding: 6, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4, fontFamily: "monospace" }} />
          <input data-testid="input-mapping-target" placeholder="order.created.id" value={draft.targetEvent} onChange={(e) => setDraft((d) => ({ ...d, targetEvent: e.target.value }))} style={{ padding: 6, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4 }} />
          <select data-testid="select-mapping-transform" value={draft.transform} onChange={(e) => setDraft((d) => ({ ...d, transform: e.target.value as TransformName }))} style={{ padding: 6, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4 }}>
            {TRANSFORM_OPTIONS.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <button data-testid="button-add-mapping" onClick={() => createM.mutate()} disabled={!draft.targetEvent || draft.sourcePath === "$" || draft.sourcePath.length === 0} style={{ padding: "6px 12px", border: "1px solid #2d4a5e", background: "#143047", color: "#cde3ee", borderRadius: 4 }}>Legg til</button>
        </div>
        <div style={{ fontSize: 12, opacity: 0.85 }}>
          <span style={{ opacity: 0.6 }}>Live verdi: </span>
          <code data-testid="text-live-value" style={{ color: "#7be07b" }}>{liveValueText}</code>
        </div>
      </div>

      {/* ------ Lagrede mappinger ------ */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6 }}>
        <strong style={{ fontSize: 13 }}>
          Lagrede mappinger ({mappings.length})
        </strong>
        <span data-testid="text-mapping-health-summary" style={{ fontSize: 11, opacity: 0.7 }}>
          Drift-helse basert på siste {totalInbox} webhook{totalInbox === 1 ? "" : "s"}
        </span>
      </div>
      <div style={{ display: "grid", gap: 4, marginBottom: 12 }}>
        {mappings.length === 0 ? (
          <span style={{ opacity: 0.6, fontSize: 12 }}>Ingen mappinger lagret ennå.</span>
        ) : null}
        {mappings.map((m) => {
          const report = testReport?.perRule.find((r) => r.id === m.id);
          const h = health.find((row) => row.mappingId === m.id);
          return (
            <div key={m.id} data-testid={`row-mapping-${m.id}`} style={{ display: "grid", gridTemplateColumns: "180px 1fr 1fr 110px 140px 1fr auto", gap: 8, fontSize: 12, padding: 6, background: "#0e1620", borderRadius: 4, alignItems: "center" }}>
              <span>{m.sourceEventType}</span>
              <code>{m.sourcePath}</code>
              <code>→ {m.targetEvent}</code>
              <span>{m.transform}</span>
              <MappingHealthBadge
                mappingId={m.id}
                health={h}
                onOpenDebug={(inboxId) => setDebugTarget({ mapping: m, inboxId })}
              />
              <span data-testid={`text-mapping-result-${m.id}`} style={{ fontFamily: "monospace", fontSize: 11, color: report?.error ? "#ef9c9c" : report?.skipped ? "#c0c0a0" : "#7be07b" }}>
                {report?.error ? `feil: ${report.error}` : report?.skipped ? `skip: ${report.reason}` : report ? formatValue(report.value) : ""}
              </span>
              <button data-testid={`button-delete-mapping-${m.id}`} onClick={() => deleteM.mutate(m.id)} style={{ padding: "2px 8px", border: "1px solid #5e2d2d", background: "#3a1414", color: "#eecdcd", borderRadius: 3 }}>Slett</button>
            </div>
          );
        })}
      </div>

      {/* ------ Test alle mappinger ------ */}
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
        <label style={{ fontSize: 12, opacity: 0.8 }}>Innkommende event-type:</label>
        <input
          data-testid="input-test-event-type"
          value={eventTypeForTest}
          onChange={(e) => setEventTypeForTest(e.target.value)}
          placeholder="* eller f.eks. order.created"
          style={{ padding: 4, width: 220, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4, fontSize: 12 }}
        />
        <button
          data-testid="button-test-all-mappings"
          disabled={parsedPayload === null || testAllM.isPending}
          onClick={() => testAllM.mutate({
            payload: parsedPayload,
            eventType: eventTypeForTest || "*",
            // Inkluder utkastet hvis det har en sti satt og target — så
            // admin kan teste regelen før den lagres.
            draftRules: draft.targetEvent && draft.sourcePath !== "$" ? [draft] : undefined,
          })}
          style={{ padding: "6px 12px", border: "1px solid #2d4a5e", background: "#143047", color: "#cde3ee", borderRadius: 4 }}
        >Test alle mappinger</button>
        {testAllM.isPending ? <span style={{ opacity: 0.6, fontSize: 12 }}>kjører…</span> : null}
      </div>

      {/* ------ Resultat: sammenslått event-objekt ------ */}
      {testReport ? (
        <div data-testid="test-result-panel" style={{ padding: 8, background: "#0a1218", border: "1px solid #2d4a5e", borderRadius: 4 }}>
          <strong style={{ fontSize: 12, display: "block", marginBottom: 4 }}>
            Sammenslått event-objekt (det dispatcher ville fått)
          </strong>
          <pre data-testid="text-test-result-json" style={{ margin: 0, fontSize: 11, color: "#cde3ee", maxHeight: 200, overflow: "auto" }}>
            {JSON.stringify(testReport.result, null, 2)}
          </pre>
          {testReport.perRule.some((r) => r.source === "draft") ? (
            <div style={{ marginTop: 6, fontSize: 11, opacity: 0.8 }}>
              Inkluderer utkast-regelen ({testReport.perRule.filter((r) => r.source === "draft").length} stk) som ennå ikke er lagret.
            </div>
          ) : null}
        </div>
      ) : null}

      {debugTarget ? (
        <FailurePayloadModal
          connectorId={connectorId}
          mapping={debugTarget.mapping}
          inboxId={debugTarget.inboxId}
          onClose={() => setDebugTarget(null)}
        />
      ) : null}
    </div>
  );
}

// Task #495 — Drift-helse-merkelapp pr. mapping. Viser hits/total + prosent
// og fargelegger basert på terskler. Tooltip (title-attribute) gir et
// klipp av en payload hvor regelen feilet.
function MappingHealthBadge({
  mappingId,
  health,
  onOpenDebug,
}: {
  mappingId: string;
  health: MappingHealthRow | undefined;
  // Task #514 — kalles når admin klikker på en feilet helse-merkelapp
  // for å åpne full payload-debugger.
  onOpenDebug?: (inboxId: string) => void;
}) {
  const baseStyle: CSSProperties = {
    fontSize: 11,
    fontFamily: "monospace",
    padding: "2px 6px",
    borderRadius: 3,
    border: "1px solid",
    cursor: "help",
    whiteSpace: "nowrap",
    textAlign: "center",
  };
  if (!health) {
    return (
      <span
        data-testid={`text-mapping-health-${mappingId}`}
        style={{ ...baseStyle, color: "#7d8a96", borderColor: "#1f2d3d", background: "#0a1218" }}
        title="Drift-helse lastes…"
      >
        …
      </span>
    );
  }
  if (health.evaluated === 0) {
    return (
      <span
        data-testid={`text-mapping-health-${mappingId}`}
        style={{ ...baseStyle, color: "#9bb0c0", borderColor: "#2d3d4f", background: "#101820" }}
        title="Ingen webhooks med matchende event-type i utvalget — ikke nok data til å vurdere drift-helse."
      >
        ingen data
      </span>
    );
  }
  const pct = Math.round((health.hitRate ?? 0) * 100);
  const isWarn = pct < 50;
  const isPerfect = pct === 100;
  const color = isWarn ? "#ef9c9c" : isPerfect ? "#7be07b" : "#e0c97b";
  const border = isWarn ? "#5e2d2d" : isPerfect ? "#2d5e3a" : "#5e4f2d";
  const bg = isWarn ? "#3a1414" : isPerfect ? "#10241a" : "#2a2210";

  // Bygg tooltip — mest verdifullt: et eksempel på en payload som feilet,
  // slik at admin raskt ser hvorfor regelen ikke matcher.
  const tooltipParts: string[] = [
    `${health.hits} av ${health.evaluated} webhooks ga en verdi (${pct}%).`,
  ];
  if (isWarn) tooltipParts.push("⚠ Under 50% — sjekk om sourcePath er ute av synk med leverandørens payload.");
  if (health.failureExample) {
    const fe = health.failureExample;
    tooltipParts.push("");
    tooltipParts.push(`Eksempel på webhook som feilet (${fe.createdAt}):`);
    if (fe.eventType) tooltipParts.push(`  event-type: ${fe.eventType}`);
    tooltipParts.push(
      fe.reason === "error"
        ? `  feil: ${fe.errorMessage ?? "ukjent"}`
        : "  regelen returnerte undefined for denne payloaden",
    );
    tooltipParts.push(`  payload: ${fe.payloadPreview}`);
    tooltipParts.push("");
    tooltipParts.push("Klikk for å åpne full payload-debugger.");
  }

  // Task #514 — gjør merkelappen klikkbar når vi har et failureExample
  // å vise. Bruk button-element så det er tilgjengelig via tastatur, men
  // bevar det visuelle uttrykket fra span-varianten.
  const inboxId = health.failureExample?.inboxId;
  if (inboxId && onOpenDebug) {
    return (
      <button
        type="button"
        data-testid={`button-mapping-health-${mappingId}`}
        data-warn={isWarn ? "true" : "false"}
        onClick={() => onOpenDebug(inboxId)}
        style={{
          ...baseStyle,
          color,
          borderColor: border,
          background: bg,
          cursor: "pointer",
          font: "inherit",
          fontSize: 11,
          fontFamily: "monospace",
        }}
        title={tooltipParts.join("\n")}
      >
        {isWarn ? "⚠ " : ""}{pct}% ({health.hits}/{health.evaluated})
      </button>
    );
  }

  return (
    <span
      data-testid={`text-mapping-health-${mappingId}`}
      data-warn={isWarn ? "true" : "false"}
      style={{ ...baseStyle, color, borderColor: border, background: bg }}
      title={tooltipParts.join("\n")}
    >
      {isWarn ? "⚠ " : ""}{pct}% ({health.hits}/{health.evaluated})
    </span>
  );
}

function formatValue(v: unknown): string {
  if (v === undefined) return "undefined";
  if (v === null) return "null";
  if (typeof v === "string") return JSON.stringify(v);
  if (Array.isArray(v) || typeof v === "object") {
    const s = JSON.stringify(v);
    return s.length > 60 ? s.slice(0, 57) + "…" : s;
  }
  return String(v);
}

// Rekursiv tre-render for JSON. Klikk på en node setter sourcePath på utkastet.
function JsonTreeNode({
  value,
  path,
  selectedPath,
  onSelect,
  defaultOpen = true,
}: {
  value: unknown;
  path: string;
  selectedPath: string;
  onSelect: (path: string) => void;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const isSelected = path === selectedPath;
  const isLeaf = !isPlainObject(value) && !Array.isArray(value);

  const baseRowStyle: CSSProperties = {
    padding: "1px 4px",
    borderRadius: 3,
    cursor: "pointer",
    background: isSelected ? "#1a3a4a" : "transparent",
    display: "inline-block",
  };

  if (isLeaf) {
    return (
      <span
        data-testid={`tree-leaf-${path}`}
        onClick={() => onSelect(path)}
        title={`Velg ${path}`}
        style={baseRowStyle}
      >
        <span style={{ color: typeof value === "string" ? "#a0d0a0" : typeof value === "number" ? "#d0c080" : "#c0a0d0" }}>
          {value === null ? "null" : typeof value === "string" ? `"${value}"` : String(value)}
        </span>
      </span>
    );
  }

  if (Array.isArray(value)) {
    return (
      <span>
        <span
          data-testid={`tree-node-${path}`}
          onClick={(e) => { e.stopPropagation(); onSelect(path); setOpen((o) => !o); }}
          style={baseRowStyle}
        >
          [{open ? "" : `${value.length}`}]
        </span>
        {value.length > 0 ? (
          <span
            data-testid={`tree-wildcard-${path}`}
            onClick={(e) => { e.stopPropagation(); onSelect(`${path}[*]`); }}
            style={{ marginLeft: 6, padding: "1px 4px", fontSize: 10, background: selectedPath === `${path}[*]` ? "#1a3a4a" : "#142028", border: "1px solid #2d4a5e", borderRadius: 3, cursor: "pointer", color: "#9bd0e0" }}
            title={`Bruk ${path}[*] (alle elementer)`}
          >
            [*]
          </span>
        ) : null}
        {open ? (
          <div style={{ marginLeft: 16 }}>
            {value.map((item, i) => {
              const childPath = `${path}[${i}]`;
              return (
                <div key={i}>
                  <span style={{ opacity: 0.6 }}>{i}: </span>
                  <JsonTreeNode value={item} path={childPath} selectedPath={selectedPath} onSelect={onSelect} defaultOpen={false} />
                </div>
              );
            })}
          </div>
        ) : null}
      </span>
    );
  }

  // Plain object
  const entries = Object.entries(value as Record<string, unknown>);
  return (
    <span>
      <span
        data-testid={`tree-node-${path}`}
        onClick={(e) => { e.stopPropagation(); onSelect(path); setOpen((o) => !o); }}
        style={baseRowStyle}
      >
        {`{${open ? "" : `${entries.length}`}}`}
      </span>
      {open ? (
        <div style={{ marginLeft: 16 }}>
          {entries.map(([k, v]) => {
            const childPath = `${path}${pathSegmentForKey(k)}`;
            return (
              <div key={k}>
                <span
                  data-testid={`tree-key-${childPath}`}
                  onClick={(e) => { e.stopPropagation(); onSelect(childPath); }}
                  style={{ color: "#9bd0e0", cursor: "pointer", padding: "1px 2px", borderRadius: 2, background: selectedPath === childPath ? "#1a3a4a" : "transparent" }}
                  title={`Velg ${childPath}`}
                >
                  {k}
                </span>
                <span style={{ opacity: 0.5 }}>: </span>
                <JsonTreeNode value={v} path={childPath} selectedPath={selectedPath} onSelect={onSelect} defaultOpen={typeof v !== "object" || v === null} />
              </div>
            );
          })}
        </div>
      ) : null}
    </span>
  );
}

// ------------------------------------------------------------------
// Task #490 — WebhookInboxPanel: global oversikt over alle innkomne
// webhooks på tvers av connectors. Filter på connector og status,
// utvidbar rad for rå payload + last_error, "Prøv igjen"-knapp.
// ------------------------------------------------------------------
function WebhookInboxPanel({ installed, installedById }: {
  installed: InstalledConnector[];
  installedById: Map<string, InstalledConnector>;
}) {
  const qc = useQueryClient();
  const [connectorFilter, setConnectorFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<InboxStatusFilter>("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [replayResult, setReplayResult] = useState<Record<string, { ok: boolean; message: string }>>({});

  const queryKey = ["/api/admin/connectors/inbox", { connectorId: connectorFilter, status: statusFilter }];
  const inboxQ = useQuery<{ inbox: InboxItem[] }>({
    queryKey,
    queryFn: () => {
      const params = new URLSearchParams();
      if (connectorFilter) params.set("connectorId", connectorFilter);
      if (statusFilter !== "all") params.set("status", statusFilter);
      const qs = params.toString();
      return api(`/api/admin/connectors/inbox${qs ? `?${qs}` : ""}`);
    },
  });

  const replayM = useMutation({
    mutationFn: (inboxId: string) =>
      api<{ status: "processed" | "failed" | "dead" }>(`/api/admin/connectors/inbox/${inboxId}/replay`, { method: "POST" }),
    onSuccess: (res, inboxId) => {
      setReplayResult((prev) => ({
        ...prev,
        [inboxId]: { ok: res.status === "processed", message: `Resultat: ${res.status}` },
      }));
      qc.invalidateQueries({ queryKey: ["/api/admin/connectors/inbox"] });
    },
    onError: (_err, inboxId) => {
      setReplayResult((prev) => ({ ...prev, [inboxId]: { ok: false, message: "Replay feilet" } }));
    },
  });

  const rows = inboxQ.data?.inbox ?? [];
  const counts = useMemo(() => {
    const byStatus: Record<string, number> = {};
    for (const r of rows) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
    return byStatus;
  }, [rows]);

  return (
    <Card title="Webhook-innboks (på tvers av connectors)">
      <div style={{ display: "grid", gap: 12 }} data-testid="panel-webhook-inbox">
        {/* Filter-rad */}
        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}>
            <span style={{ opacity: 0.75 }}>Connector:</span>
            <select
              data-testid="select-inbox-connector-filter"
              value={connectorFilter}
              onChange={(e) => setConnectorFilter(e.target.value)}
              style={{ padding: 6, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4 }}
            >
              <option value="">Alle</option>
              {installed.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.displayName ?? i.provider} ({i.provider})
                </option>
              ))}
            </select>
          </label>
          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}>
            <span style={{ opacity: 0.75 }}>Status:</span>
            <select
              data-testid="select-inbox-status-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as InboxStatusFilter)}
              style={{ padding: 6, background: "#0a1218", border: "1px solid #1f2d3d", color: "#cde3ee", borderRadius: 4 }}
            >
              <option value="all">Alle</option>
              <option value="pending">pending</option>
              <option value="processing">processing</option>
              <option value="processed">processed</option>
              <option value="failed">failed</option>
              <option value="dead">dead</option>
            </select>
          </label>
          <button
            data-testid="button-inbox-refresh"
            onClick={() => qc.invalidateQueries({ queryKey: ["/api/admin/connectors/inbox"] })}
            style={{ padding: "6px 12px", borderRadius: 4, border: "1px solid #2d4a5e", background: "#143047", color: "#cde3ee", cursor: "pointer" }}
          >Oppdater</button>
          <span data-testid="text-inbox-summary" style={{ marginLeft: "auto", fontSize: 12, opacity: 0.75 }}>
            {rows.length} rader
            {Object.keys(counts).length > 0 ? (
              <> · {Object.entries(counts).map(([s, n]) => `${s}: ${n}`).join(" · ")}</>
            ) : null}
          </span>
        </div>

        {inboxQ.isLoading ? <LoadingPanel label="Laster webhook-innboks…" /> : null}
        {inboxQ.isError ? <ErrorBanner detail="Kunne ikke laste webhook-innboks." /> : null}

        {/* Rad-liste */}
        <div style={{ display: "grid", gap: 4 }}>
          {/* Header */}
          <div style={{
            display: "grid",
            gridTemplateColumns: "100px 180px 200px 1fr 60px 140px 110px",
            gap: 8, padding: "6px 8px", fontSize: 11, textTransform: "uppercase",
            opacity: 0.6, borderBottom: "1px solid #1f2d3d",
          }}>
            <span>Status</span>
            <span>Connector</span>
            <span>Event-type</span>
            <span>Last error</span>
            <span>Retries</span>
            <span>Mottatt</span>
            <span></span>
          </div>

          {rows.map((it) => {
            const conn = installedById.get(it.connectorId);
            const isExpanded = expandedId === it.id;
            const isFailed = it.status === "failed" || it.status === "dead";
            const replayState = replayResult[it.id];
            return (
              <div key={it.id} data-testid={`row-inbox-${it.id}`} style={{ background: "#0e1620", borderRadius: 4 }}>
                <div style={{
                  display: "grid",
                  gridTemplateColumns: "100px 180px 200px 1fr 60px 140px 110px",
                  gap: 8, padding: "8px", fontSize: 12, alignItems: "center",
                }}>
                  <StatusPill tone={it.status === "processed" ? "ok" : isFailed ? "crit" : "warn"}>
                    {it.status}
                  </StatusPill>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {conn?.displayName ?? conn?.provider ?? it.provider}
                    <span style={{ opacity: 0.6 }}> · {it.kind}</span>
                  </span>
                  <span style={{ opacity: 0.85, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {it.eventType ?? "—"}
                  </span>
                  <span
                    style={{ color: isFailed ? "#ef9c9c" : "#cde3ee", opacity: it.lastError ? 0.9 : 0.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                    title={it.lastError ?? undefined}
                    data-testid={`text-inbox-error-${it.id}`}
                  >
                    {it.lastError ?? "—"}
                  </span>
                  <span data-testid={`text-inbox-retries-${it.id}`}>{it.retries}</span>
                  <span style={{ opacity: 0.7 }}>{new Date(it.createdAt).toLocaleString("nb-NO")}</span>
                  <div style={{ display: "flex", gap: 4 }}>
                    <button
                      data-testid={`button-inbox-toggle-${it.id}`}
                      onClick={() => setExpandedId(isExpanded ? null : it.id)}
                      style={{ padding: "4px 8px", border: "1px solid #2d4a5e", background: "#0a1218", color: "#cde3ee", borderRadius: 3, fontSize: 11, cursor: "pointer" }}
                    >{isExpanded ? "Skjul" : "Vis"}</button>
                    {it.status !== "processed" ? (
                      <button
                        data-testid={`button-inbox-retry-${it.id}`}
                        onClick={() => replayM.mutate(it.id)}
                        disabled={replayM.isPending && replayM.variables === it.id}
                        style={{ padding: "4px 8px", border: "1px solid #2d4a5e", background: "#143047", color: "#cde3ee", borderRadius: 3, fontSize: 11, cursor: "pointer" }}
                      >Prøv igjen</button>
                    ) : null}
                  </div>
                </div>

                {replayState ? (
                  <div
                    data-testid={`text-inbox-replay-result-${it.id}`}
                    style={{ padding: "0 8px 6px", fontSize: 11, color: replayState.ok ? "#7be07b" : "#ef9c9c" }}
                  >
                    {replayState.ok ? "✓" : "✗"} {replayState.message}
                  </div>
                ) : null}

                {isExpanded ? (
                  <div style={{ padding: "8px 8px 12px", display: "grid", gap: 8, borderTop: "1px solid #1f2d3d" }}>
                    {it.lastError ? (
                      <div>
                        <div style={{ fontSize: 11, opacity: 0.6, marginBottom: 2 }}>Feilmelding</div>
                        <pre style={{
                          margin: 0, padding: 8, background: "#1a0e0e", border: "1px solid #3a1414",
                          color: "#eecdcd", borderRadius: 3, fontSize: 11, whiteSpace: "pre-wrap", maxHeight: 160, overflow: "auto",
                        }} data-testid={`pre-inbox-error-${it.id}`}>{it.lastError}</pre>
                      </div>
                    ) : null}
                    <div>
                      <div style={{ fontSize: 11, opacity: 0.6, marginBottom: 2 }}>
                        Rå payload {it.externalEventId ? `(external_event_id: ${it.externalEventId})` : ""}
                      </div>
                      <pre
                        data-testid={`pre-inbox-payload-${it.id}`}
                        style={{
                          margin: 0, padding: 8, background: "#0a1218", border: "1px solid #1f2d3d",
                          color: "#cde3ee", borderRadius: 3, fontSize: 11, whiteSpace: "pre-wrap",
                          maxHeight: 320, overflow: "auto", fontFamily: "monospace",
                        }}
                      >{formatJson(it.rawPayload)}</pre>
                    </div>
                    {it.rawHeaders && Object.keys(it.rawHeaders).length > 0 ? (
                      <div>
                        <div style={{ fontSize: 11, opacity: 0.6, marginBottom: 2 }}>Headers</div>
                        <pre style={{
                          margin: 0, padding: 8, background: "#0a1218", border: "1px solid #1f2d3d",
                          color: "#cde3ee", borderRadius: 3, fontSize: 11, whiteSpace: "pre-wrap",
                          maxHeight: 160, overflow: "auto", fontFamily: "monospace",
                        }}>{formatJson(it.rawHeaders)}</pre>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}

          {!inboxQ.isLoading && rows.length === 0 ? (
            <span style={{ opacity: 0.6, padding: 12, textAlign: "center" }} data-testid="text-inbox-empty">
              Ingen webhook-events {connectorFilter || statusFilter !== "all" ? "med valgte filter" : "mottatt ennå"}.
            </span>
          ) : null}
        </div>
      </div>
    </Card>
  );
}

function formatJson(value: unknown): string {
  if (value === null || value === undefined) return "—";
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

// Task #514 — Modal som viser hele payloaden bak en feilet mapping. Lar
// admin klikke i JSON-treet for å plukke ny sourcePath, kopiere stien,
// oppdatere eksisterende mapping, eller lagre den som en ny mapping ved
// siden av den gamle (nyttig hvis leverandøren støtter to varianter).
function FailurePayloadModal({
  connectorId,
  mapping,
  inboxId,
  onClose,
}: {
  connectorId: string;
  mapping: WebhookMapping;
  inboxId: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [pickedPath, setPickedPath] = useState<string>(mapping.sourcePath);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const [actionError, setActionError] = useState<string | null>(null);

  const inboxQ = useQuery<{ inbox: InboxItem }>({
    queryKey: [`/api/admin/connectors/inbox/${inboxId}`],
    queryFn: () => api(`/api/admin/connectors/inbox/${inboxId}`),
  });
  const inbox = inboxQ.data?.inbox;
  const payload = inbox?.rawPayload ?? null;

  // Live-eval for valgt sti mot full payload — gir umiddelbar feedback
  // på om den nye stien faktisk gir en verdi før admin lagrer.
  const liveQ = useQuery<{ ok: boolean; raw?: unknown; value?: unknown; error?: string }>({
    queryKey: ["mapping-evaluate", pickedPath, mapping.transform, inboxId],
    queryFn: () => api("/api/admin/connectors/mappings/evaluate-path", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ payload, path: pickedPath, transform: mapping.transform }),
    }),
    enabled: payload !== null && pickedPath.length > 0 && pickedPath !== "$",
    staleTime: 0,
    retry: false,
  });

  const updateM = useMutation({
    mutationFn: () => api(`/api/admin/connectors/mappings/${mapping.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sourcePath: pickedPath }),
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [`/api/admin/connectors/${connectorId}/mappings`] });
      qc.invalidateQueries({ queryKey: [`/api/admin/connectors/${connectorId}/mappings/health`] });
      onClose();
    },
    onError: (err) => setActionError(`Kunne ikke oppdatere: ${(err as Error).message}`),
  });

  const createM = useMutation({
    mutationFn: () => api(`/api/admin/connectors/${connectorId}/mappings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        sourceEventType: mapping.sourceEventType,
        sourcePath: pickedPath,
        targetEvent: mapping.targetEvent,
        transform: mapping.transform,
        isActive: true,
      }),
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [`/api/admin/connectors/${connectorId}/mappings`] });
      qc.invalidateQueries({ queryKey: [`/api/admin/connectors/${connectorId}/mappings/health`] });
      onClose();
    },
    onError: (err) => setActionError(`Kunne ikke lagre: ${(err as Error).message}`),
  });

  async function copyPath() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(pickedPath);
      } else {
        // Fallback for usikre kontekster — bruk en midlertidig textarea.
        const ta = document.createElement("textarea");
        ta.value = pickedPath;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      setCopyState("copied");
      window.setTimeout(() => setCopyState("idle"), 1500);
    } catch {
      setCopyState("error");
      window.setTimeout(() => setCopyState("idle"), 1500);
    }
  }

  const liveValueText = (() => {
    if (payload === null) return "— ingen payload —";
    if (pickedPath === "$" || pickedPath.length === 0) return "— velg felt i treet —";
    if (liveQ.isLoading) return "evaluerer…";
    if (!liveQ.data) return "";
    if (!liveQ.data.ok) return `feil: ${liveQ.data.error ?? "ukjent"}`;
    const v = liveQ.data.value;
    if (v === undefined) return "undefined";
    if (v === null) return "null";
    if (typeof v === "string") return JSON.stringify(v);
    if (Array.isArray(v) || typeof v === "object") return JSON.stringify(v);
    return String(v);
  })();

  const pathChanged = pickedPath !== mapping.sourcePath && pickedPath !== "$" && pickedPath.length > 0;
  const liveValueOk = liveQ.data?.ok && liveQ.data.value !== undefined && liveQ.data.value !== null;

  return (
    <div
      data-testid="modal-failure-payload"
      onClick={onClose}
      style={{
        position: "fixed", inset: 0, background: "rgba(0,0,0,0.65)",
        display: "flex", alignItems: "center", justifyContent: "center",
        zIndex: 1000, padding: 24,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "#0e1620", border: "1px solid #2d4a5e", borderRadius: 6,
          width: "min(960px, 100%)", maxHeight: "90vh", display: "flex",
          flexDirection: "column", color: "#cde3ee",
        }}
      >
        {/* Header */}
        <div style={{
          display: "flex", justifyContent: "space-between", alignItems: "flex-start",
          padding: "12px 16px", borderBottom: "1px solid #1f2d3d",
        }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 14 }}>Debug feilet mapping</h3>
            <div style={{ fontSize: 12, opacity: 0.75, marginTop: 4 }}>
              <code>{mapping.sourceEventType}</code> →{" "}
              <code>{mapping.targetEvent}</code> · transform:{" "}
              <code>{mapping.transform}</code>
            </div>
            <div style={{ fontSize: 11, opacity: 0.6, marginTop: 2 }}>
              Inbox-id: <code>{inboxId}</code>
              {inbox?.eventType ? <> · event-type: <code>{inbox.eventType}</code></> : null}
              {inbox?.createdAt ? <> · mottatt: {new Date(inbox.createdAt).toLocaleString("nb-NO")}</> : null}
            </div>
          </div>
          <button
            type="button"
            data-testid="button-close-failure-payload"
            onClick={onClose}
            style={{
              padding: "4px 10px", border: "1px solid #2d4a5e", background: "#0a1218",
              color: "#cde3ee", borderRadius: 3, fontSize: 12, cursor: "pointer",
            }}
          >Lukk</button>
        </div>

        {/* Body */}
        <div style={{ padding: 16, overflow: "auto", display: "grid", gap: 12 }}>
          {inboxQ.isLoading ? <LoadingPanel label="Henter full payload…" /> : null}
          {inboxQ.isError ? <ErrorBanner detail="Kunne ikke laste inbox-rad." /> : null}

          {payload !== null ? (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "180px 1fr", gap: 8, alignItems: "start" }}>
                <div style={{ fontSize: 12, opacity: 0.7 }}>Nåværende sourcePath</div>
                <code data-testid="text-current-source-path" style={{ fontSize: 12 }}>{mapping.sourcePath}</code>

                <div style={{ fontSize: 12, opacity: 0.7 }}>Valgt ny sourcePath</div>
                <div style={{ display: "flex", gap: 6 }}>
                  <input
                    data-testid="input-picked-source-path"
                    value={pickedPath}
                    onChange={(e) => setPickedPath(e.target.value)}
                    style={{
                      flex: 1, padding: 6, background: "#0a1218", border: "1px solid #1f2d3d",
                      color: "#cde3ee", borderRadius: 4, fontFamily: "monospace", fontSize: 12,
                    }}
                  />
                  <button
                    type="button"
                    data-testid="button-copy-source-path"
                    onClick={copyPath}
                    title="Kopier valgt sti til utklippstavla"
                    style={{
                      padding: "6px 10px", border: "1px solid #2d4a5e", background: "#143047",
                      color: "#cde3ee", borderRadius: 4, fontSize: 12, cursor: "pointer", whiteSpace: "nowrap",
                    }}
                  >
                    {copyState === "copied" ? "✓ Kopiert" : copyState === "error" ? "✗ Feil" : "Kopier sti"}
                  </button>
                </div>

                <div style={{ fontSize: 12, opacity: 0.7 }}>Live verdi</div>
                <code data-testid="text-failure-live-value" style={{ fontSize: 12, color: liveValueOk ? "#7be07b" : "#e0c97b" }}>
                  {liveValueText}
                </code>
              </div>

              <div>
                <div style={{ fontSize: 12, opacity: 0.7, marginBottom: 4 }}>
                  Full payload — klikk i treet for å bygge sti
                </div>
                <div
                  data-testid="failure-json-tree"
                  style={{
                    padding: 8, background: "#0a1218", border: "1px solid #1f2d3d", borderRadius: 4,
                    fontFamily: "monospace", fontSize: 12, maxHeight: 360, overflow: "auto",
                  }}
                >
                  <JsonTreeNode
                    value={payload}
                    path="$"
                    selectedPath={pickedPath}
                    onSelect={(p) => setPickedPath(p)}
                  />
                </div>
              </div>
            </>
          ) : null}

          {actionError ? (
            <div data-testid="text-failure-action-error" style={{ color: "#ef9c9c", fontSize: 12 }}>
              {actionError}
            </div>
          ) : null}
        </div>

        {/* Footer-handlinger */}
        <div style={{
          display: "flex", justifyContent: "flex-end", gap: 8,
          padding: "10px 16px", borderTop: "1px solid #1f2d3d",
        }}>
          <button
            type="button"
            data-testid="button-update-mapping-from-debug"
            onClick={() => { setActionError(null); updateM.mutate(); }}
            disabled={!pathChanged || updateM.isPending || createM.isPending}
            style={{
              padding: "6px 12px", border: "1px solid #2d4a5e",
              background: pathChanged ? "#143047" : "#0a1218",
              color: "#cde3ee", borderRadius: 4, fontSize: 12,
              cursor: pathChanged ? "pointer" : "not-allowed", opacity: pathChanged ? 1 : 0.5,
            }}
          >
            {updateM.isPending ? "Oppdaterer…" : "Oppdater eksisterende mapping"}
          </button>
          <button
            type="button"
            data-testid="button-create-mapping-from-debug"
            onClick={() => { setActionError(null); createM.mutate(); }}
            disabled={!pathChanged || updateM.isPending || createM.isPending}
            style={{
              padding: "6px 12px", border: "1px solid #2d5e3a",
              background: pathChanged ? "#10241a" : "#0a1218",
              color: "#cde3ee", borderRadius: 4, fontSize: 12,
              cursor: pathChanged ? "pointer" : "not-allowed", opacity: pathChanged ? 1 : 0.5,
            }}
          >
            {createM.isPending ? "Lagrer…" : "Lagre som ny mapping"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default Integrasjoner;
