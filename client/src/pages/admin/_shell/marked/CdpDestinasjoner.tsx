// Task #2305 — CDP V2: Destinasjoner (Reverse-ETL).
//
// Admin-UI for å koble CDP-segmenter til eksterne audience-mottakere
// (Meta, Google, TikTok, Klaviyo, Mailchimp, Brevo, webhook). Lar admin
// opprette/endre/slette destinasjoner, kjøre manuell sync og se
// sync-historikk.
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";

const TYPES = [
  "meta_audiences",
  "google_customer_match",
  "tiktok_audiences",
  "klaviyo",
  "mailchimp",
  "brevo",
  "webhook",
] as const;
type DestType = typeof TYPES[number];
const FREQUENCIES = ["realtime", "hourly", "daily", "manual"] as const;

interface Destination {
  id: string;
  type: DestType;
  name: string;
  segmentId: string | null;
  syncFrequency: string;
  status: string;
  settings: Record<string, unknown>;
  hasCredentials: boolean;
  credentialsInSecretStore?: boolean;
  credentialsRef?: string | null;
  respectSuppression: boolean;
  lastSyncAt: string | null;
  lastSyncStatus: string | null;
  lastRealtimeAt: string | null;
  lastRealtimeStatus: string | null;
}

interface Segment { id: string; name: string; memberCount: number }

interface SyncRow {
  id: string;
  trigger: string;
  status: string;
  membersTotal: number;
  membersSent: number;
  membersSuppressed: number;
  membersFailed: number;
  errorMessage: string | null;
  startedAt: string;
  finishedAt: string | null;
}

// Per destinasjons-type: hvilke felt-nøkler er secrets. Speiler
// `CDP_DESTINATION_CREDENTIAL_KEYS` på serveren slik at vi kan vise
// rotasjons-rader selv før første respons fra /secrets-endepunktet.
const CREDENTIAL_KEYS: Record<DestType, readonly string[]> = {
  meta_audiences: ["accessToken"],
  google_customer_match: ["accessToken", "developerToken", "refreshToken", "loginCustomerId"],
  tiktok_audiences: ["accessToken"],
  klaviyo: ["apiKey"],
  mailchimp: ["apiKey"],
  brevo: ["apiKey"],
  webhook: ["secret"],
};

interface SecretMeta {
  key: string;
  isSet: boolean;
  lastRotatedAt: string | null;
  keyVersion: number | null;
  preview: string | null;
}

const TYPE_LABEL: Record<DestType, string> = {
  meta_audiences: "Meta Custom Audiences",
  google_customer_match: "Google Customer Match",
  tiktok_audiences: "TikTok Custom Audiences",
  klaviyo: "Klaviyo",
  mailchimp: "Mailchimp",
  brevo: "Brevo",
  webhook: "Generisk webhook",
};

async function fetchJson<T>(url: string): Promise<T> {
  const res = await apiRequest("GET", url);
  return res.json() as Promise<T>;
}

export default function CdpDestinasjoner() {
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: ["cdp-destinations"],
    queryFn: () => fetchJson<{ destinations: Destination[] }>("/api/admin/cdp/destinations"),
  });
  const segments = useQuery({
    queryKey: ["cdp-segments"],
    queryFn: () => fetchJson<{ segments: Segment[] }>("/api/admin/cdp/segments"),
  });
  const [editing, setEditing] = useState<Destination | "new" | null>(null);
  const [showSyncs, setShowSyncs] = useState<string | null>(null);

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/admin/cdp/destinations/${id}`);
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cdp-destinations"] }),
  });

  const sync = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/admin/cdp/destinations/${id}/sync`, {});
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cdp-destinations"] }),
  });

  return (
    <div className="admin-nerve-scope" style={{ padding: 24 }}>
      <div style={{ display: "flex", alignItems: "center", marginBottom: 16, gap: 12 }}>
        <h1 style={{ fontSize: 24, flex: 1 }}>CDP — Destinasjoner</h1>
        <button
          data-testid="button-new-destination"
          onClick={() => setEditing("new")}
          style={{ padding: "6px 12px", background: "#d4af37", color: "#111", border: "none", borderRadius: 4, cursor: "pointer" }}
        >
          Ny destinasjon
        </button>
      </div>

      <p style={{ color: "#888", fontSize: 13, marginBottom: 16 }}>
        Send segmenter til eksterne kanaler. PII (e-post + telefon) hashes med SHA-256 før den sendes til Meta, Google og TikTok.
        Suppression-lister (avmeldte e-post + SMS-stop) respekteres automatisk når flagget er på.
      </p>

      {list.isLoading && <div>Laster…</div>}
      {list.data && list.data.destinations.length === 0 && (
        <div style={{ color: "#666", padding: 24, border: "1px dashed #333", borderRadius: 6 }}>
          Ingen destinasjoner ennå. Klikk "Ny destinasjon" for å koble et segment til Meta, Google, TikTok eller en e-post-plattform.
        </div>
      )}

      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
        <thead>
          <tr style={{ borderBottom: "1px solid #333", textAlign: "left" }}>
            <th style={{ padding: 8 }}>Navn</th>
            <th style={{ padding: 8 }}>Type</th>
            <th style={{ padding: 8 }}>Segment</th>
            <th style={{ padding: 8 }}>Frekvens</th>
            <th style={{ padding: 8 }}>Status</th>
            <th style={{ padding: 8 }}>Sist sync</th>
            <th style={{ padding: 8 }}>Sist realtime</th>
            <th style={{ padding: 8 }}></th>
          </tr>
        </thead>
        <tbody>
          {list.data?.destinations.map((d) => {
            const seg = segments.data?.segments.find((s) => s.id === d.segmentId);
            return (
              <tr key={d.id} data-testid={`row-destination-${d.id}`} style={{ borderBottom: "1px solid #222" }}>
                <td style={{ padding: 8 }}>
                  <strong>{d.name}</strong>
                  {!d.hasCredentials && <span style={{ marginLeft: 6, color: "#a01a3a", fontSize: 11 }}>(mangler nøkler)</span>}
                  {d.hasCredentials && d.credentialsInSecretStore && (
                    <span
                      data-testid={`badge-secret-store-${d.id}`}
                      title="API-nøklene ligger kryptert i nøkkellageret (SecretStore)."
                      style={{ marginLeft: 6, color: "#3fb05a", fontSize: 11 }}
                    >
                      lagret i nøkkellager
                    </span>
                  )}
                </td>
                <td style={{ padding: 8 }}>{TYPE_LABEL[d.type]}</td>
                <td style={{ padding: 8 }}>{seg?.name ?? <span style={{ color: "#666" }}>—</span>}</td>
                <td style={{ padding: 8 }}>{d.syncFrequency}</td>
                <td style={{ padding: 8 }}>
                  <span style={{ color: d.status === "active" ? "#3fb05a" : d.status === "error" ? "#a01a3a" : "#888" }}>
                    {d.status}
                  </span>
                </td>
                <td style={{ padding: 8, fontSize: 12, color: "#888" }}>
                  {d.lastSyncAt ? new Date(d.lastSyncAt).toLocaleString("nb-NO") : "—"}
                  {d.lastSyncStatus && <div style={{ fontSize: 11 }}>{d.lastSyncStatus}</div>}
                </td>
                <td
                  style={{ padding: 8, fontSize: 12, color: "#888" }}
                  data-testid={`text-last-realtime-${d.id}`}
                >
                  {d.lastRealtimeAt
                    ? new Date(d.lastRealtimeAt).toLocaleString("nb-NO")
                    : d.syncFrequency === "realtime" ? "venter" : "—"}
                  {d.lastRealtimeStatus && (
                    <div style={{
                      fontSize: 11,
                      color: d.lastRealtimeStatus === "success" ? "#3fb05a"
                        : d.lastRealtimeStatus === "failed" ? "#a01a3a"
                        : d.lastRealtimeStatus === "partial" ? "#eab308"
                        : "#888",
                    }}>{d.lastRealtimeStatus}</div>
                  )}
                </td>
                <td style={{ padding: 8, textAlign: "right" }}>
                  <button data-testid={`button-sync-${d.id}`} onClick={() => sync.mutate(d.id)} disabled={sync.isPending}
                    style={{ marginRight: 6, padding: "4px 8px", background: "#333", color: "#eee", border: "1px solid #444", borderRadius: 4, cursor: "pointer" }}>
                    Synk nå
                  </button>
                  <button data-testid={`button-history-${d.id}`} onClick={() => setShowSyncs(d.id)}
                    style={{ marginRight: 6, padding: "4px 8px", background: "#222", color: "#eee", border: "1px solid #444", borderRadius: 4, cursor: "pointer" }}>
                    Historikk
                  </button>
                  <button data-testid={`button-edit-${d.id}`} onClick={() => setEditing(d)}
                    style={{ marginRight: 6, padding: "4px 8px", background: "#222", color: "#eee", border: "1px solid #444", borderRadius: 4, cursor: "pointer" }}>
                    Rediger
                  </button>
                  <button data-testid={`button-delete-${d.id}`} onClick={() => { if (confirm(`Slette "${d.name}"?`)) remove.mutate(d.id); }}
                    style={{ padding: "4px 8px", background: "#3a0e1a", color: "#eee", border: "1px solid #5a1a2a", borderRadius: 4, cursor: "pointer" }}>
                    Slett
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {editing && (
        <DestinationEditor
          destination={editing === "new" ? null : editing}
          segments={segments.data?.segments ?? []}
          onClose={() => { setEditing(null); qc.invalidateQueries({ queryKey: ["cdp-destinations"] }); }}
        />
      )}
      {showSyncs && (
        <SyncHistoryModal destinationId={showSyncs} onClose={() => setShowSyncs(null)} />
      )}

      <WatchdogRecipientsPanel />
    </div>
  );
}

// Task #3047 — Watchdog-mottakere. Lar tenant-admin legge til/fjerne
// e-post-adresser og lime inn Slack incoming-webhook uten å redigere
// system_settings.cdp_destination_alert_recipients direkte i DB-en.
interface RecipientsState {
  email: string[];
  slackWebhook: string | null;
}
interface RecipientsResponse {
  scope: "global" | "tenant";
  tenantId: string | null;
  recipients: RecipientsState;
  globalFallback: RecipientsState | null;
  // Task #3053 — siste sendte testvarsel for revisjons-sporing
  lastTest: {
    adminUser: string;
    adminDisplay: string | null;
    at: string;
    ok: boolean | null;
    emailRecipientCount: number | null;
    slackConfigured: boolean | null;
  } | null;
}

// Task #3048 — Send-test resultat-shape fra
// POST /api/admin/cdp/activation/alert-recipients/test
interface AlertTestResponse {
  ok: boolean;
  tenantId: string | null;
  result: {
    email: { configured: boolean; recipients: string[]; ok: boolean; error?: string };
    slack: { configured: boolean; webhookHost: string | null; ok: boolean; error?: string };
  };
}

// Task #3050 — Superadmin-overview shape fra
// GET /api/admin/cdp/activation/alert-recipients/all
interface AllRecipientsResponse {
  global: RecipientsState;
  perTenant: Array<{
    tenantId: string;
    tenantName: string | null;
    tenantSlug: string | null;
    tenantStatus: string | null;
    recipients: RecipientsState;
    // Task #3057 — Tidspunkt for siste drift-/silent-varsel som ble
    // sendt for denne tenanten. null = aldri varslet (eller eldre enn
    // orb_notifications-historikken vi har lagret).
    lastAlertAt: string | null;
    // Task #3060 — Antall watchdog-varsler siste 7 dager. 0 = ingen.
    alertCount7d: number;
  }>;
  // Task #3054 — Aktive tenanter uten egen override som faller på
  // global fallback. Brukes til "Legg til override"-knapp.
  withoutOverride: Array<{
    tenantId: string;
    tenantName: string;
    tenantSlug: string;
    tenantStatus: string;
    // Task #3057 — Tidspunkt for siste varsel også for tenanter på
    // global fallback, slik at admin kan prioritere hvem som trenger
    // egne mottakere.
    lastAlertAt: string | null;
    // Task #3060 — Antall watchdog-varsler siste 7 dager. 0 = ingen.
    alertCount7d: number;
  }>;
}

function WatchdogRecipientsPanel() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["cdp-alert-recipients"],
    queryFn: () => fetchJson<RecipientsResponse>("/api/admin/cdp/activation/alert-recipients"),
  });
  const [emails, setEmails] = useState<string[]>([]);
  const [slackWebhook, setSlackWebhook] = useState<string>("");
  const [newEmail, setNewEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  // Task #3048 — Send test-varsel via samme dispatch-pipeline som ekte
  // drift-brudd, slik at mottakerne kan bekrefte at e-post + Slack når
  // frem uten å vente på neste reelle hendelse.
  const [testResult, setTestResult] = useState<AlertTestResponse | null>(null);
  const sendTest = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/cdp/activation/alert-recipients/test", {});
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        // Task #3053 — Vis rate-limit-melding fra serveren slik at
        // admin forstår at testen ble blokkert, ikke at den feilet.
        const msg = err.message ?? err.error ?? "test_failed";
        throw new Error(msg);
      }
      return res.json() as Promise<AlertTestResponse>;
    },
    onSuccess: (data) => {
      setTestResult(data);
      // Task #3053 — Refresh "sist sendt"-stempelet etter en vellykket test.
      qc.invalidateQueries({ queryKey: ["cdp-alert-recipients"] });
    },
  });

  // Speil server-state inn i lokal state ved første lasting / scope-bytte.
  const serverKey = q.data ? `${q.data.scope}:${q.data.tenantId ?? ""}` : null;
  if (q.data && serverKey !== loadedKey) {
    setEmails(q.data.recipients.email);
    setSlackWebhook(q.data.recipients.slackWebhook ?? "");
    setLoadedKey(serverKey);
  }

  // Task #3050 — Superadmin uten valgt tenant (scope "global") får
  // også oversikten over alle tenanter med konfigurerte mottakere.
  const isSuperadminGlobal = q.data?.scope === "global";

  const save = useMutation({
    mutationFn: async () => {
      const body = {
        email: emails,
        slackWebhook: slackWebhook.trim() === "" ? null : slackWebhook.trim(),
      };
      const res = await apiRequest("PUT", "/api/admin/cdp/activation/alert-recipients", body);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        const msg = err.issues?.[0]?.message ?? err.message ?? err.error ?? "save_failed";
        throw new Error(msg);
      }
      return res.json();
    },
    onSuccess: () => {
      setError(null);
      setSavedAt(Date.now());
      qc.invalidateQueries({ queryKey: ["cdp-alert-recipients"] });
      qc.invalidateQueries({ queryKey: ["cdp-alert-recipients-all"] });
    },
    onError: (err: Error) => setError(err.message),
  });

  const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const addEmail = () => {
    const v = newEmail.trim();
    if (!v) return;
    if (!emailRe.test(v)) { setError("Ugyldig e-post-adresse"); return; }
    if (emails.includes(v)) { setError("E-posten er allerede lagt til"); return; }
    setEmails([...emails, v]);
    setNewEmail("");
    setError(null);
  };
  const removeEmail = (e: string) => setEmails(emails.filter((x) => x !== e));

  const scopeLabel = q.data?.scope === "global"
    ? "Global fallback (alle tenanter)"
    : "Denne tenanten";

  return (
    <div
      data-testid="panel-watchdog-recipients"
      style={{ marginTop: 32, padding: 16, border: "1px solid #2a2a2a", borderRadius: 6, background: "#0e0e0e" }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 8 }}>
        <h2 style={{ fontSize: 18, flex: 1 }}>Watchdog-mottakere</h2>
        <span style={{ fontSize: 11, color: "#888" }}>Scope: {scopeLabel}</span>
      </div>
      <p style={{ color: "#888", fontSize: 12, marginBottom: 12 }}>
        Når CDP-watchdog oppdager drift, silent destinasjon eller kritisk delivery-rate,
        sendes varsel til disse mottakerne i tillegg til admin-bjelle og Orb.
        La lista stå tom for kun in-app-varsler.
        {q.data?.scope === "tenant" && q.data.globalFallback && (q.data.globalFallback.email.length > 0 || q.data.globalFallback.slackWebhook) && (
          <span style={{ display: "block", marginTop: 6, color: "#999" }}>
            Global fallback aktiv:
            {q.data.globalFallback.email.length > 0 && ` ${q.data.globalFallback.email.length} e-post`}
            {q.data.globalFallback.slackWebhook && " + Slack-webhook"}
            . Tenant-spesifikke e-poster legges på toppen av global; Slack-webhook overstyrer.
          </span>
        )}
      </p>

      {q.isLoading && <div style={{ color: "#888", fontSize: 13 }}>Laster…</div>}

      {!q.isLoading && (
        <div style={{ display: "grid", gap: 16 }}>
          <div>
            <div style={{ fontSize: 13, marginBottom: 6 }}>E-post-mottakere</div>
            <div style={{ display: "grid", gap: 4, marginBottom: 8 }}>
              {emails.length === 0 && (
                <div data-testid="text-no-emails" style={{ fontSize: 12, color: "#666" }}>
                  Ingen e-post-mottakere lagt til.
                </div>
              )}
              {emails.map((e) => (
                <div
                  key={e}
                  data-testid={`row-email-${e}`}
                  style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 8px", border: "1px solid #2a2a2a", borderRadius: 4, background: "#141414" }}
                >
                  <span style={{ fontFamily: "monospace", fontSize: 12, color: "#ddd", flex: 1 }}>{e}</span>
                  <button
                    data-testid={`button-remove-email-${e}`}
                    onClick={() => removeEmail(e)}
                    style={{ padding: "2px 8px", background: "#3a0e1a", color: "#eee", border: "1px solid #5a1a2a", borderRadius: 4, cursor: "pointer", fontSize: 11 }}
                  >
                    Fjern
                  </button>
                </div>
              ))}
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <input
                data-testid="input-new-email"
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addEmail(); } }}
                placeholder="drift@selskap.no"
                style={{ flex: 1, padding: 6, fontFamily: "monospace", fontSize: 12, background: "#1a1a1a", border: "1px solid #333", color: "#eee" }}
              />
              <button
                data-testid="button-add-email"
                onClick={addEmail}
                style={{ padding: "4px 12px", background: "#222", color: "#eee", border: "1px solid #444", borderRadius: 4, cursor: "pointer", fontSize: 12 }}
              >
                Legg til
              </button>
            </div>
          </div>

          <label>
            <div style={{ fontSize: 13, marginBottom: 6 }}>Slack incoming-webhook (URL)</div>
            <input
              data-testid="input-slack-webhook"
              type="url"
              value={slackWebhook}
              onChange={(e) => setSlackWebhook(e.target.value)}
              placeholder="https://hooks.slack.com/services/…"
              style={{ width: "100%", padding: 6, fontFamily: "monospace", fontSize: 12, background: "#1a1a1a", border: "1px solid #333", color: "#eee" }}
            />
            <div style={{ fontSize: 11, color: "#888", marginTop: 4 }}>
              La feltet stå tomt for å fjerne webhook. URL valideres ved lagring.
            </div>
          </label>

          {error && (
            <div data-testid="error-recipients" style={{ color: "#a01a3a", fontSize: 12 }}>
              Feil: {error}
            </div>
          )}
          {savedAt && !error && !save.isPending && (
            <div data-testid="text-saved" style={{ color: "#3fb05a", fontSize: 12 }}>
              Lagret.
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <button
              data-testid="button-send-test-alert"
              onClick={() => { setTestResult(null); sendTest.mutate(); }}
              disabled={
                sendTest.isPending ||
                save.isPending ||
                (emails.length === 0 && slackWebhook.trim() === "")
              }
              title={emails.length === 0 && slackWebhook.trim() === ""
                ? "Legg til e-post-mottaker eller Slack-webhook først"
                : "Sender et syntetisk drift-varsel via samme pipeline som ekte alerts."}
              style={{
                padding: "6px 14px",
                background: "#222",
                color: "#eee",
                border: "1px solid #444",
                borderRadius: 4,
                cursor: sendTest.isPending ? "not-allowed" : "pointer",
                fontSize: 13,
              }}
            >
              {sendTest.isPending ? "Sender test…" : "Send test-varsel"}
            </button>
            <button
              data-testid="button-save-recipients"
              onClick={() => save.mutate()}
              disabled={save.isPending}
              style={{ padding: "6px 14px", background: "#d4af37", color: "#111", border: "none", borderRadius: 4, cursor: "pointer", fontSize: 13 }}
            >
              {save.isPending ? "Lagrer…" : "Lagre mottakere"}
            </button>
          </div>

          {sendTest.isError && (
            <div data-testid="text-alert-test-error" style={{ color: "#a01a3a", fontSize: 12 }}>
              Klarte ikke sende test-varsel: {(sendTest.error as Error)?.message ?? "ukjent feil"}
            </div>
          )}

          {/* Task #3053 — Audit-spor: hvem sendte siste testvarsel og når. */}
          {q.data?.lastTest && (
            <div
              data-testid="text-last-test"
              style={{ fontSize: 12, color: "#888", marginTop: 4 }}
            >
              Sist sendt testvarsel:{" "}
              <span data-testid="text-last-test-at" style={{ color: "#ccc" }}>
                {new Date(q.data.lastTest.at).toLocaleString("nb-NO")}
              </span>
              {" av "}
              <span data-testid="text-last-test-admin" style={{ color: "#ccc" }}>
                {q.data.lastTest.adminDisplay ?? q.data.lastTest.adminUser}
              </span>
              {typeof q.data.lastTest.emailRecipientCount === "number" && (
                <span style={{ marginLeft: 6 }}>
                  ({q.data.lastTest.emailRecipientCount} e-post-mottaker(e)
                  {q.data.lastTest.slackConfigured ? " + Slack" : ""})
                </span>
              )}
              {q.data.lastTest.ok === false && (
                <span style={{ color: "#a01a3a", marginLeft: 6 }}>— minst én kanal feilet</span>
              )}
            </div>
          )}

          {testResult && (
            <div
              data-testid="panel-alert-test-result"
              style={{
                marginTop: 4,
                padding: 10,
                border: `1px solid ${testResult.ok ? "#2e6b3a" : "#6b2e3a"}`,
                borderRadius: 4,
                background: "#0a0a0b",
                fontSize: 12,
              }}
            >
              <div style={{ marginBottom: 6, fontWeight: 600 }}>
                {testResult.ok
                  ? "Test-varsel sendt — kanalene returnerte OK."
                  : "Test-varsel kjørt, men minst én kanal feilet."}
              </div>
              <div data-testid="text-test-result-email">
                E-post:{" "}
                {!testResult.result.email.configured
                  ? <span style={{ color: "#888" }}>ikke konfigurert</span>
                  : testResult.result.email.ok
                    ? <span style={{ color: "#3fb05a" }}>OK</span>
                    : <span style={{ color: "#a01a3a" }}>FEIL{testResult.result.email.error ? ` — ${testResult.result.email.error}` : ""}</span>}
                {testResult.result.email.configured && testResult.result.email.recipients.length > 0 && (
                  <span style={{ color: "#888", marginLeft: 6 }}>
                    ({testResult.result.email.recipients.length} mottaker(e))
                  </span>
                )}
              </div>
              <div data-testid="text-test-result-slack">
                Slack:{" "}
                {!testResult.result.slack.configured
                  ? <span style={{ color: "#888" }}>ikke konfigurert</span>
                  : testResult.result.slack.ok
                    ? <span style={{ color: "#3fb05a" }}>OK</span>
                    : <span style={{ color: "#a01a3a" }}>FEIL{testResult.result.slack.error ? ` — ${testResult.result.slack.error}` : ""}</span>}
                {testResult.result.slack.webhookHost && (
                  <span style={{ color: "#888", marginLeft: 6 }}>
                    ({testResult.result.slack.webhookHost})
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {isSuperadminGlobal && <SuperadminTenantOverridesPanel />}
    </div>
  );
}

// Task #3050 — Superadmin-only oversikt over per-tenant overrides.
// Vises kun når innlogget plattform-admin er i global scope (ingen
// valgt tenant). Lar admin redigere/fjerne en hvilken som helst tenant
// sin watchdog-mottaker-liste uten å bytte tenant-kontekst.
function SuperadminTenantOverridesPanel() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["cdp-alert-recipients-all"],
    queryFn: () => fetchJson<AllRecipientsResponse>("/api/admin/cdp/activation/alert-recipients/all"),
  });
  const [editingTenantId, setEditingTenantId] = useState<string | null>(null);
  const [editingTenantName, setEditingTenantName] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);
  // Task #3054 — Skjul suspended tenants i lista uten override som
  // standard; plattform-admin trenger sjelden å aksjonere på dem.
  const [showSuspended, setShowSuspended] = useState(false);

  const remove = useMutation({
    mutationFn: async (tenantId: string) => {
      const res = await apiRequest(
        "DELETE",
        `/api/admin/cdp/activation/alert-recipients?tenantId=${encodeURIComponent(tenantId)}`,
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error ?? "delete_failed");
      }
      return res.json();
    },
    onSuccess: () => {
      setFeedback({ kind: "ok", msg: "Tenant-override fjernet" });
      qc.invalidateQueries({ queryKey: ["cdp-alert-recipients-all"] });
      qc.invalidateQueries({ queryKey: ["cdp-alert-recipients"] });
    },
    onError: (err: Error) => setFeedback({ kind: "err", msg: err.message }),
  });

  return (
    <div
      data-testid="panel-tenant-overrides"
      style={{ marginTop: 24, padding: 16, border: "1px solid #2a2a2a", borderRadius: 6, background: "#0e0e0e" }}
    >
      <h3 style={{ fontSize: 15, marginBottom: 6 }}>Per-tenant overrides (superadmin)</h3>
      <p style={{ color: "#888", fontSize: 12, marginBottom: 12 }}>
        Tenanter med egne watchdog-mottakere overstyrer global fallback over.
        Tenanter uten oppføring her bruker automatisk global-mottakerne.
      </p>

      {q.isLoading && <div style={{ color: "#888", fontSize: 13 }}>Laster oversikt…</div>}
      {q.error && (
        <div data-testid="error-tenant-overrides" style={{ color: "#a01a3a", fontSize: 12 }}>
          Kunne ikke laste oversikt: {String(q.error)}
        </div>
      )}

      {q.data && q.data.perTenant.length === 0 && (
        <div data-testid="text-no-tenant-overrides" style={{ color: "#666", fontSize: 12 }}>
          Ingen tenanter har egne mottakere — alle bruker global fallback.
        </div>
      )}

      {q.data && q.data.perTenant.length > 0 && (
        <div style={{ display: "grid", gap: 8 }}>
          {q.data.perTenant.map((row) => (
            <div
              key={row.tenantId}
              data-testid={`row-tenant-override-${row.tenantId}`}
              style={{ border: "1px solid #2a2a2a", borderRadius: 4, padding: 10, background: "#141414" }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                <div style={{ flex: 1 }}>
                  <strong style={{ fontSize: 13 }}>
                    {row.tenantName ?? <em style={{ color: "#888" }}>(slettet tenant)</em>}
                  </strong>
                  {row.tenantSlug && (
                    <span style={{ marginLeft: 8, fontSize: 11, color: "#888", fontFamily: "monospace" }}>
                      {row.tenantSlug}
                    </span>
                  )}
                  <div style={{ fontSize: 11, color: "#666", fontFamily: "monospace" }}>{row.tenantId}</div>
                </div>
                {row.tenantStatus && (
                  <TenantStatusBadge status={row.tenantStatus} testId={`badge-status-${row.tenantId}`} />
                )}
                <AlertCount7dBadge
                  count={row.alertCount7d}
                  testId={`badge-alert-count-7d-${row.tenantId}`}
                />
                <LastAlertBadge
                  at={row.lastAlertAt}
                  tenantId={row.tenantId}
                  tenantName={row.tenantName ?? row.tenantSlug ?? row.tenantId}
                  testId={`badge-last-alert-${row.tenantId}`}
                />
                <button
                  data-testid={`button-edit-tenant-override-${row.tenantId}`}
                  onClick={() => {
                    setEditingTenantId(row.tenantId);
                    setEditingTenantName(row.tenantName);
                    setFeedback(null);
                  }}
                  style={{ padding: "4px 10px", background: "#222", color: "#eee", border: "1px solid #444", borderRadius: 4, cursor: "pointer", fontSize: 12 }}
                >
                  Rediger
                </button>
                <button
                  data-testid={`button-remove-tenant-override-${row.tenantId}`}
                  onClick={() => {
                    if (confirm(`Fjerne watchdog-override for ${row.tenantName ?? row.tenantId}? Tenanten faller da tilbake til global liste.`)) {
                      remove.mutate(row.tenantId);
                    }
                  }}
                  disabled={remove.isPending}
                  style={{ padding: "4px 10px", background: "#3a0e1a", color: "#eee", border: "1px solid #5a1a2a", borderRadius: 4, cursor: "pointer", fontSize: 12 }}
                >
                  Fjern
                </button>
              </div>
              <div style={{ fontSize: 12, color: "#bbb" }}>
                {row.recipients.email.length > 0 ? (
                  <span data-testid={`text-emails-${row.tenantId}`}>
                    {row.recipients.email.length} e-post: {row.recipients.email.join(", ")}
                  </span>
                ) : (
                  <span style={{ color: "#666" }}>Ingen e-post-mottakere</span>
                )}
                <span style={{ marginLeft: 8 }}>
                  {row.recipients.slackWebhook ? (
                    <span style={{ color: "#3fb05a" }}>· Slack-webhook satt</span>
                  ) : (
                    <span style={{ color: "#666" }}>· ingen Slack</span>
                  )}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {q.data && q.data.withoutOverride.length > 0 && (() => {
        const active = q.data.withoutOverride.filter((t) => t.tenantStatus === "active");
        const trial = q.data.withoutOverride.filter((t) => t.tenantStatus === "trial");
        const suspended = q.data.withoutOverride.filter((t) => t.tenantStatus === "suspended");
        const other = q.data.withoutOverride.filter(
          (t) => !["active", "trial", "suspended"].includes(t.tenantStatus),
        );
        const visible = [...active, ...trial, ...other, ...(showSuspended ? suspended : [])];
        return (
          <div style={{ marginTop: 20 }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: 10, marginBottom: 6 }}>
              <h4 style={{ fontSize: 13, margin: 0 }}>
                Tenanter på global fallback ({active.length + trial.length + other.length}
                {suspended.length > 0 && ` + ${suspended.length} suspended`})
              </h4>
              {suspended.length > 0 && (
                <button
                  data-testid="button-toggle-suspended"
                  onClick={() => setShowSuspended((v) => !v)}
                  style={{ padding: "2px 8px", background: "transparent", color: "#888", border: "1px solid #333", borderRadius: 4, cursor: "pointer", fontSize: 11 }}
                >
                  {showSuspended ? "Skjul suspended" : "Vis suspended"}
                </button>
              )}
            </div>
            <p style={{ color: "#888", fontSize: 11, marginBottom: 10 }}>
              Disse tenantene mottar watchdog-varsler via global-mottakerne.
              Større kunder med egen drift bør få egne kontaktpunkter.
            </p>
            <div style={{ display: "grid", gap: 4 }}>
              {visible.map((t) => (
                <div
                  key={t.tenantId}
                  data-testid={`row-tenant-no-override-${t.tenantId}`}
                  style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 10px", border: "1px solid #222", borderRadius: 4, background: "#0a0a0a" }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ fontSize: 12, color: "#ddd" }}>{t.tenantName}</span>
                    <span style={{ marginLeft: 8, fontSize: 11, color: "#666", fontFamily: "monospace" }}>
                      {t.tenantSlug}
                    </span>
                  </div>
                  <TenantStatusBadge status={t.tenantStatus} testId={`badge-no-override-status-${t.tenantId}`} />
                  <AlertCount7dBadge
                    count={t.alertCount7d}
                    testId={`badge-alert-count-7d-no-override-${t.tenantId}`}
                  />
                  <LastAlertBadge
                    at={t.lastAlertAt}
                    tenantId={t.tenantId}
                    tenantName={t.tenantName}
                    testId={`badge-last-alert-no-override-${t.tenantId}`}
                  />
                  <button
                    data-testid={`button-add-override-${t.tenantId}`}
                    onClick={() => {
                      setEditingTenantId(t.tenantId);
                      setEditingTenantName(t.tenantName);
                      setFeedback(null);
                    }}
                    style={{ padding: "3px 10px", background: "#1a3a1f", color: "#eee", border: "1px solid #2e6b3a", borderRadius: 4, cursor: "pointer", fontSize: 11 }}
                  >
                    Legg til override
                  </button>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {feedback && (
        <div
          data-testid="feedback-tenant-override"
          style={{ marginTop: 10, fontSize: 12, color: feedback.kind === "ok" ? "#3fb05a" : "#a01a3a" }}
        >
          {feedback.msg}
        </div>
      )}

      {editingTenantId && q.data && (
        <TenantOverrideEditor
          tenantId={editingTenantId}
          tenantName={
            q.data.perTenant.find((r) => r.tenantId === editingTenantId)?.tenantName
              ?? editingTenantName
          }
          initial={
            q.data.perTenant.find((r) => r.tenantId === editingTenantId)?.recipients
              ?? { email: [], slackWebhook: null }
          }
          onClose={() => { setEditingTenantId(null); setEditingTenantName(null); }}
          onSaved={() => {
            setFeedback({ kind: "ok", msg: "Tenant-override lagret" });
            qc.invalidateQueries({ queryKey: ["cdp-alert-recipients-all"] });
            qc.invalidateQueries({ queryKey: ["cdp-alert-recipients"] });
            setEditingTenantId(null);
            setEditingTenantName(null);
          }}
        />
      )}
    </div>
  );
}

// Task #3057 / #3059 — Vis "siste watchdog-varsel" pr. tenant. Markerer
// tydelig hvis det er sendt et varsel i løpet av de siste 7 dagene
// slik at plattform-admin kan prioritere hvem som trenger egne
// kontaktpunkter. Klikkbar når tenanten faktisk er varslet — åpner en
// popover med de siste 3-5 cdp_destination_drift-varslene, slik at
// admin slipper å bytte tenant-kontekst og lete i Orb-historikken for
// å forstå hva varselet handlet om.
interface RecentAlert {
  id: string;
  createdAt: string;
  severity: string;
  title: string;
  message: string;
  destinationId: string | null;
  destinationName: string | null;
  destinationType: string | null;
  kinds: string[];
  dropRate: number | null;
  successRate: number | null;
  deliveryRate: number | null;
  hoursSinceLastSuccess: number | null;
  totalEvents: number | null;
}
interface RecentAlertsResponse {
  tenantId: string;
  alerts: RecentAlert[];
}

const KIND_LABEL: Record<string, string> = {
  drop_rate: "Drop-rate",
  success_rate: "Suksess-rate",
  p95_latency: "P95-latens",
  silent: "Silent destinasjon",
  delivery_rate: "Levering-rate",
};

function formatRelative(at: string): string {
  const ts = new Date(at);
  const now = Date.now();
  const ageMs = now - ts.getTime();
  const dayMs = 24 * 60 * 60 * 1000;
  const ageDays = ageMs / dayMs;
  if (ageDays < 1) {
    const hours = Math.max(1, Math.round(ageMs / (60 * 60 * 1000)));
    return `${hours}t siden`;
  }
  return `${Math.round(ageDays)}d siden`;
}

function LastAlertBadge({ at, tenantId, tenantName, testId }: {
  at: string | null;
  tenantId: string;
  tenantName: string;
  testId: string;
}) {
  const [open, setOpen] = useState(false);
  if (!at) {
    return (
      <span
        data-testid={testId}
        style={{ fontSize: 11, color: "#555", fontStyle: "italic" }}
      >
        Aldri varslet
      </span>
    );
  }
  const ts = new Date(at);
  const now = Date.now();
  const ageMs = now - ts.getTime();
  const dayMs = 24 * 60 * 60 * 1000;
  const ageDays = ageMs / dayMs;
  const recent = ageDays <= 7;
  const fmt = ts.toLocaleString("nb-NO", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <>
      <button
        data-testid={testId}
        type="button"
        onClick={() => setOpen(true)}
        title={`Siste watchdog-varsel: ${fmt}\nKlikk for detaljer`}
        style={{
          fontSize: 11,
          padding: "1px 6px",
          borderRadius: 3,
          fontFamily: "monospace",
          background: recent ? "#3a1a1a" : "#1a1a1a",
          color: recent ? "#ffb3a8" : "#888",
          border: recent ? "1px solid #6b2e2e" : "1px solid #2a2a2a",
          cursor: "pointer",
        }}
      >
        {recent ? "● " : ""}Siste varsel: {formatRelative(at)}
      </button>
      {open && (
        <RecentAlertsPopover
          tenantId={tenantId}
          tenantName={tenantName}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function RecentAlertsPopover({ tenantId, tenantName, onClose }: {
  tenantId: string;
  tenantName: string;
  onClose: () => void;
}) {
  const q = useQuery({
    queryKey: ["cdp-recent-alerts", tenantId],
    queryFn: () =>
      fetchJson<RecentAlertsResponse>(
        `/api/admin/cdp/activation/alert-recipients/${encodeURIComponent(tenantId)}/recent-alerts?limit=5`,
      ),
  });
  return (
    <div
      data-testid={`popover-recent-alerts-${tenantId}`}
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.5)",
        zIndex: 1000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 20,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "#111",
          border: "1px solid #333",
          borderRadius: 6,
          padding: 16,
          maxWidth: 560,
          width: "100%",
          maxHeight: "80vh",
          overflow: "auto",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
          <div style={{ flex: 1 }}>
            <h3 style={{ fontSize: 15, margin: 0 }}>Siste watchdog-varsler</h3>
            <div style={{ fontSize: 11, color: "#888", marginTop: 2 }}>{tenantName}</div>
          </div>
          <button
            data-testid={`button-close-recent-alerts-${tenantId}`}
            type="button"
            onClick={onClose}
            style={{ padding: "4px 10px", background: "#222", color: "#eee", border: "1px solid #444", borderRadius: 4, cursor: "pointer", fontSize: 12 }}
          >
            Lukk
          </button>
        </div>

        {q.isLoading && <div style={{ color: "#888", fontSize: 13 }}>Laster…</div>}
        {q.error && (
          <div data-testid={`error-recent-alerts-${tenantId}`} style={{ color: "#a01a3a", fontSize: 12 }}>
            Kunne ikke laste varsler: {String(q.error)}
          </div>
        )}
        {q.data && q.data.alerts.length === 0 && (
          <div data-testid={`text-no-recent-alerts-${tenantId}`} style={{ color: "#666", fontSize: 12 }}>
            Ingen drift-varsler funnet for denne tenanten.
          </div>
        )}
        {q.data && q.data.alerts.length > 0 && (
          <div style={{ display: "grid", gap: 8 }}>
            {q.data.alerts.map((a) => {
              const ts = new Date(a.createdAt);
              const fmt = ts.toLocaleString("nb-NO", {
                year: "numeric", month: "2-digit", day: "2-digit",
                hour: "2-digit", minute: "2-digit",
              });
              const severityColor =
                a.severity === "critical" || a.severity === "error" ? "#ffb3a8"
                  : a.severity === "warning" ? "#eab308"
                    : "#aaa";
              return (
                <div
                  key={a.id}
                  data-testid={`row-recent-alert-${a.id}`}
                  style={{ border: "1px solid #2a2a2a", borderRadius: 4, padding: 10, background: "#141414" }}
                >
                  <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 4 }}>
                    <strong style={{ fontSize: 13, color: "#eee", flex: 1 }}>
                      {a.destinationName ?? <em style={{ color: "#888" }}>(ukjent destinasjon)</em>}
                      {a.destinationType && (
                        <span style={{ marginLeft: 6, fontSize: 11, color: "#888", fontFamily: "monospace" }}>
                          {a.destinationType}
                        </span>
                      )}
                    </strong>
                    <span style={{ fontSize: 10, color: severityColor, textTransform: "uppercase", fontFamily: "monospace" }}>
                      {a.severity}
                    </span>
                    <span style={{ fontSize: 11, color: "#888", fontFamily: "monospace" }} title={fmt}>
                      {formatRelative(a.createdAt)}
                    </span>
                  </div>
                  {a.kinds.length > 0 && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 6 }}>
                      {a.kinds.map((k) => (
                        <span
                          key={k}
                          data-testid={`tag-kind-${a.id}-${k}`}
                          style={{ fontSize: 10, padding: "1px 6px", background: "#2a1a1a", color: "#ffb3a8", border: "1px solid #5a2a2a", borderRadius: 3, fontFamily: "monospace" }}
                        >
                          {KIND_LABEL[k] ?? k}
                        </span>
                      ))}
                    </div>
                  )}
                  <div style={{ fontSize: 12, color: "#bbb", marginBottom: 6, whiteSpace: "pre-wrap" }}>
                    {a.message}
                  </div>
                  <div style={{ fontSize: 11, color: "#888", display: "flex", flexWrap: "wrap", gap: 10 }}>
                    {a.dropRate !== null && <span>drop: {(a.dropRate * 100).toFixed(1)}%</span>}
                    {a.successRate !== null && <span>suksess: {(a.successRate * 100).toFixed(1)}%</span>}
                    {a.deliveryRate !== null && <span>levering: {(a.deliveryRate * 100).toFixed(1)}%</span>}
                    {a.hoursSinceLastSuccess !== null && <span>{a.hoursSinceLastSuccess.toFixed(1)}t siden suksess</span>}
                    {a.totalEvents !== null && <span>{a.totalEvents} events</span>}
                  </div>
                  {a.destinationId && (
                    <div style={{ marginTop: 8 }}>
                      <a
                        data-testid={`link-open-destination-${a.id}`}
                        href={`/admin/_shell/cdp-aktivering?destinasjon=${encodeURIComponent(a.destinationId)}`}
                        style={{ fontSize: 11, color: "#d4af37", textDecoration: "none" }}
                      >
                        Åpne i CDP-aktiverings-konsollen →
                      </a>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// Task #3060 — Vis antall watchdog-varsler de siste 7 dagene pr.
// tenant. Skiller engangshendelser fra kronisk dårlig leveranse:
// 0 varsler vises ikke (unngår støy), 1-2 vises dempet, 3+ markeres
// kraftig slik at plattform-admin kan prioritere egne kontaktpunkter.
function AlertCount7dBadge({ count, testId }: { count: number; testId: string }) {
  if (!count || count <= 0) return null;
  const chronic = count >= 3;
  return (
    <span
      data-testid={testId}
      title={`${count} watchdog-varsel${count === 1 ? "" : "er"} siste 7 dager`}
      style={{
        fontSize: 11,
        padding: "1px 6px",
        borderRadius: 3,
        fontFamily: "monospace",
        background: chronic ? "#5a1320" : "#2a1a1a",
        color: chronic ? "#ffd0c8" : "#d8a0a0",
        border: chronic ? "1px solid #a8324a" : "1px solid #4a2a2a",
        fontWeight: chronic ? 700 : 400,
      }}
    >
      {chronic ? "⚠ " : ""}{count} varsel{count === 1 ? "" : "er"}/7d
    </span>
  );
}

// Task #3054 — Statusbadge brukt både i override-listen og i lista
// over tenanter på global fallback. Holder farger konsistente med
// resten av admin-shell-en.
function TenantStatusBadge({ status, testId }: { status: string; testId: string }) {
  const map: Record<string, { bg: string; fg: string; label: string }> = {
    active: { bg: "#1a3a1f", fg: "#a8e6b2", label: "active" },
    trial: { bg: "#3a3a1a", fg: "#e6dca8", label: "trial" },
    suspended: { bg: "#3a1a1a", fg: "#e6a8a8", label: "suspended" },
  };
  const cfg = map[status] ?? { bg: "#222", fg: "#aaa", label: status };
  return (
    <span
      data-testid={testId}
      style={{
        padding: "1px 6px",
        background: cfg.bg,
        color: cfg.fg,
        borderRadius: 3,
        fontSize: 10,
        fontFamily: "monospace",
        textTransform: "uppercase",
        letterSpacing: 0.5,
      }}
    >
      {cfg.label}
    </span>
  );
}

function TenantOverrideEditor({ tenantId, tenantName, initial, onClose, onSaved }: {
  tenantId: string;
  tenantName: string | null;
  initial: RecipientsState;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [emails, setEmails] = useState<string[]>(initial.email);
  const [slackWebhook, setSlackWebhook] = useState<string>(initial.slackWebhook ?? "");
  const [newEmail, setNewEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Task #3055 — Send et test-varsel mot akkurat denne tenantens lagrede
  // mottakere via samme dispatch-pipeline som ekte watchdog-alerts.
  // Bruker den lagrede konfigurasjonen — usavde endringer må lagres
  // først for å tas med i testen.
  const [testResult, setTestResult] = useState<AlertTestResponse | null>(null);
  const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  const save = useMutation({
    mutationFn: async () => {
      const body = {
        email: emails,
        slackWebhook: slackWebhook.trim() === "" ? null : slackWebhook.trim(),
      };
      const res = await apiRequest(
        "PUT",
        `/api/admin/cdp/activation/alert-recipients?tenantId=${encodeURIComponent(tenantId)}`,
        body,
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        const msg = err.issues?.[0]?.message ?? err.message ?? err.error ?? "save_failed";
        throw new Error(msg);
      }
      return res.json();
    },
    onSuccess: () => onSaved(),
    onError: (err: Error) => setError(err.message),
  });

  const sendTest = useMutation({
    mutationFn: async () => {
      const res = await apiRequest(
        "POST",
        "/api/admin/cdp/activation/alert-recipients/test",
        { tenantId },
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error ?? "test_failed");
      }
      return res.json() as Promise<AlertTestResponse>;
    },
    onSuccess: (data) => setTestResult(data),
  });

  const addEmail = () => {
    const v = newEmail.trim();
    if (!v) return;
    if (!emailRe.test(v)) { setError("Ugyldig e-post-adresse"); return; }
    if (emails.includes(v)) { setError("E-posten er allerede lagt til"); return; }
    setEmails([...emails, v]);
    setNewEmail("");
    setError(null);
  };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100 }}>
      <div style={{ background: "#0e0e0e", border: "1px solid #333", borderRadius: 8, padding: 24, width: "min(640px, 95vw)", maxHeight: "90vh", overflowY: "auto" }}>
        <h3 style={{ fontSize: 16, marginBottom: 4 }}>
          Rediger watchdog-mottakere
        </h3>
        <div style={{ fontSize: 12, color: "#888", marginBottom: 16 }}>
          Tenant: <strong>{tenantName ?? tenantId}</strong>
          <span style={{ marginLeft: 8, fontFamily: "monospace" }}>{tenantId}</span>
        </div>

        <div style={{ display: "grid", gap: 16 }}>
          <div>
            <div style={{ fontSize: 13, marginBottom: 6 }}>E-post-mottakere</div>
            <div style={{ display: "grid", gap: 4, marginBottom: 8 }}>
              {emails.length === 0 && (
                <div style={{ fontSize: 12, color: "#666" }}>Ingen e-post-mottakere lagt til.</div>
              )}
              {emails.map((e) => (
                <div
                  key={e}
                  data-testid={`row-tenant-email-${e}`}
                  style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 8px", border: "1px solid #2a2a2a", borderRadius: 4, background: "#141414" }}
                >
                  <span style={{ fontFamily: "monospace", fontSize: 12, color: "#ddd", flex: 1 }}>{e}</span>
                  <button
                    data-testid={`button-remove-tenant-email-${e}`}
                    onClick={() => setEmails(emails.filter((x) => x !== e))}
                    style={{ padding: "2px 8px", background: "#3a0e1a", color: "#eee", border: "1px solid #5a1a2a", borderRadius: 4, cursor: "pointer", fontSize: 11 }}
                  >
                    Fjern
                  </button>
                </div>
              ))}
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <input
                data-testid="input-new-tenant-email"
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addEmail(); } }}
                placeholder="drift@selskap.no"
                style={{ flex: 1, padding: 6, fontFamily: "monospace", fontSize: 12, background: "#1a1a1a", border: "1px solid #333", color: "#eee" }}
              />
              <button
                data-testid="button-add-tenant-email"
                onClick={addEmail}
                style={{ padding: "4px 12px", background: "#222", color: "#eee", border: "1px solid #444", borderRadius: 4, cursor: "pointer", fontSize: 12 }}
              >
                Legg til
              </button>
            </div>
          </div>

          <label>
            <div style={{ fontSize: 13, marginBottom: 6 }}>Slack incoming-webhook (URL)</div>
            <input
              data-testid="input-tenant-slack-webhook"
              type="url"
              value={slackWebhook}
              onChange={(e) => setSlackWebhook(e.target.value)}
              placeholder="https://hooks.slack.com/services/…"
              style={{ width: "100%", padding: 6, fontFamily: "monospace", fontSize: 12, background: "#1a1a1a", border: "1px solid #333", color: "#eee" }}
            />
          </label>

          {error && (
            <div data-testid="error-tenant-editor" style={{ color: "#a01a3a", fontSize: 12 }}>
              Feil: {error}
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <button
              data-testid="button-send-test-tenant-override"
              onClick={() => { setTestResult(null); sendTest.mutate(); }}
              disabled={
                sendTest.isPending ||
                save.isPending ||
                (initial.email.length === 0 && !initial.slackWebhook)
              }
              title={initial.email.length === 0 && !initial.slackWebhook
                ? "Lagre minst én e-post-mottaker eller Slack-webhook før du tester."
                : "Sender testvarsel til den lagrede mottaker-lista for denne tenanten."}
              style={{
                padding: "6px 12px",
                background: "#222",
                color: "#eee",
                border: "1px solid #444",
                borderRadius: 4,
                cursor: sendTest.isPending ? "not-allowed" : "pointer",
                fontSize: 13,
              }}
            >
              {sendTest.isPending ? "Sender test…" : "Send test-varsel"}
            </button>
            <button
              data-testid="button-cancel-tenant-override"
              onClick={onClose}
              style={{ padding: "6px 12px", background: "#222", color: "#eee", border: "1px solid #444", borderRadius: 4, cursor: "pointer" }}
            >
              Avbryt
            </button>
            <button
              data-testid="button-save-tenant-override"
              onClick={() => save.mutate()}
              disabled={save.isPending}
              style={{ padding: "6px 14px", background: "#d4af37", color: "#111", border: "none", borderRadius: 4, cursor: "pointer", fontSize: 13 }}
            >
              {save.isPending ? "Lagrer…" : "Lagre"}
            </button>
          </div>

          {sendTest.isError && (
            <div data-testid="text-tenant-test-error" style={{ color: "#a01a3a", fontSize: 12 }}>
              Klarte ikke sende test-varsel.
            </div>
          )}

          {testResult && (
            <div
              data-testid="panel-tenant-test-result"
              style={{
                marginTop: 4,
                padding: 10,
                border: `1px solid ${testResult.ok ? "#2e6b3a" : "#6b2e3a"}`,
                borderRadius: 4,
                background: "#0a0a0b",
                fontSize: 12,
              }}
            >
              <div style={{ marginBottom: 6, fontWeight: 600 }}>
                {testResult.ok
                  ? "Test-varsel sendt — kanalene returnerte OK."
                  : "Test-varsel kjørt, men minst én kanal feilet."}
              </div>
              <div data-testid="text-tenant-test-email">
                E-post:{" "}
                {!testResult.result.email.configured
                  ? <span style={{ color: "#888" }}>ikke konfigurert</span>
                  : testResult.result.email.ok
                    ? <span style={{ color: "#3fb05a" }}>OK</span>
                    : <span style={{ color: "#a01a3a" }}>FEIL{testResult.result.email.error ? ` — ${testResult.result.email.error}` : ""}</span>}
                {testResult.result.email.configured && testResult.result.email.recipients.length > 0 && (
                  <span style={{ color: "#888", marginLeft: 6 }}>
                    ({testResult.result.email.recipients.length} mottaker(e))
                  </span>
                )}
              </div>
              <div data-testid="text-tenant-test-slack">
                Slack:{" "}
                {!testResult.result.slack.configured
                  ? <span style={{ color: "#888" }}>ikke konfigurert</span>
                  : testResult.result.slack.ok
                    ? <span style={{ color: "#3fb05a" }}>OK</span>
                    : <span style={{ color: "#a01a3a" }}>FEIL{testResult.result.slack.error ? ` — ${testResult.result.slack.error}` : ""}</span>}
                {testResult.result.slack.webhookHost && (
                  <span style={{ color: "#888", marginLeft: 6 }}>
                    ({testResult.result.slack.webhookHost})
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function DestinationEditor({ destination, segments, onClose }: {
  destination: Destination | null;
  segments: Segment[];
  onClose: () => void;
}) {
  const isNew = destination === null;
  const [type, setType] = useState<DestType>(destination?.type ?? "meta_audiences");
  const [name, setName] = useState(destination?.name ?? "");
  const [segmentId, setSegmentId] = useState(destination?.segmentId ?? "");
  const [syncFrequency, setSyncFrequency] = useState(destination?.syncFrequency ?? "daily");
  const [status, setStatus] = useState(destination?.status ?? "active");
  const [respectSuppression, setRespectSuppression] = useState(destination?.respectSuppression ?? true);
  const [settingsJson, setSettingsJson] = useState(JSON.stringify(destination?.settings ?? {}, null, 2));
  // Task #2365 — egne felt for Mailchimp-polling så drift kan heve
  // timeout for store lister (50k+) uten å redigere rå JSON.
  // Tomt felt = bruk system_settings-fallback eller hardkodet default.
  const initialPolling = (destination?.settings as { polling?: { initialDelayMs?: number; maxDelayMs?: number; timeoutMs?: number } } | undefined)?.polling;
  const msToSecStr = (ms?: number): string => (typeof ms === "number" ? String(Math.round(ms / 1000)) : "");
  const [pollTimeoutSec, setPollTimeoutSec] = useState<string>(msToSecStr(initialPolling?.timeoutMs));
  const [pollInitialDelayMs, setPollInitialDelayMs] = useState<string>(initialPolling?.initialDelayMs !== undefined ? String(initialPolling.initialDelayMs) : "");
  const [pollMaxDelayMs, setPollMaxDelayMs] = useState<string>(initialPolling?.maxDelayMs !== undefined ? String(initialPolling.maxDelayMs) : "");
  // For NY destinasjon: samle initielle credentials i state pr. felt og
  // send som ett objekt i POST. For eksisterende destinasjon roteres
  // hver nøkkel via eget endepunkt (se SecretRotationPanel).
  const [newCredentials, setNewCredentials] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: async () => {
      let settings: Record<string, unknown>;
      try { settings = JSON.parse(settingsJson || "{}"); } catch { throw new Error("Settings må være gyldig JSON"); }
      // Task #2365 — flett inn Mailchimp-polling fra de dedikerte feltene.
      // Tomme felt = ikke send (fall tilbake til system_settings/default).
      if (type === "mailchimp") {
        const polling: Record<string, number> = {};
        if (pollTimeoutSec.trim() !== "") {
          const n = Number(pollTimeoutSec);
          if (!Number.isFinite(n) || n < 1 || n > 30 * 60) {
            throw new Error("Timeout må være mellom 1 og 1800 sekunder");
          }
          polling.timeoutMs = Math.round(n * 1000);
        }
        if (pollInitialDelayMs.trim() !== "") {
          const n = Number(pollInitialDelayMs);
          if (!Number.isFinite(n) || n < 50 || n > 60_000) {
            throw new Error("Initial-delay må være mellom 50 og 60000 ms");
          }
          polling.initialDelayMs = Math.round(n);
        }
        if (pollMaxDelayMs.trim() !== "") {
          const n = Number(pollMaxDelayMs);
          if (!Number.isFinite(n) || n < 50 || n > 60_000) {
            throw new Error("Max-delay må være mellom 50 og 60000 ms");
          }
          polling.maxDelayMs = Math.round(n);
        }
        if (Object.keys(polling).length > 0) {
          settings = { ...settings, polling };
        } else if ("polling" in settings) {
          const { polling: _drop, ...rest } = settings as { polling?: unknown };
          void _drop;
          settings = rest;
        }
      }
      const credentials = isNew
        ? Object.fromEntries(Object.entries(newCredentials).filter(([, v]) => v.length > 0))
        : undefined;
      const body: Record<string, unknown> = {
        type, name, segmentId: segmentId || null, syncFrequency, status, settings, respectSuppression,
      };
      if (credentials && Object.keys(credentials).length > 0) body.credentials = credentials;
      const res = await apiRequest(isNew ? "POST" : "PUT", isNew ? "/api/admin/cdp/destinations" : `/api/admin/cdp/destinations/${destination!.id}`, body);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error ?? "save_failed");
      }
      return res.json();
    },
    onSuccess: () => onClose(),
    onError: (err: Error) => setError(err.message),
  });

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100 }}>
      <div style={{ background: "#0e0e0e", border: "1px solid #333", borderRadius: 8, padding: 24, width: "min(720px, 95vw)", maxHeight: "90vh", overflowY: "auto" }}>
        <h2 style={{ fontSize: 18, marginBottom: 16 }}>{isNew ? "Ny destinasjon" : `Rediger ${destination!.name}`}</h2>
        <div style={{ display: "grid", gap: 12 }}>
          <label>Navn
            <input data-testid="input-name" value={name} onChange={(e) => setName(e.target.value)}
              style={{ width: "100%", padding: 6, background: "#1a1a1a", border: "1px solid #333", color: "#eee" }} />
          </label>
          <label>Type
            <select data-testid="select-type" value={type} onChange={(e) => setType(e.target.value as DestType)}
              style={{ width: "100%", padding: 6, background: "#1a1a1a", border: "1px solid #333", color: "#eee" }}>
              {TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
            </select>
          </label>
          <label>Segment
            <select data-testid="select-segment" value={segmentId} onChange={(e) => setSegmentId(e.target.value)}
              style={{ width: "100%", padding: 6, background: "#1a1a1a", border: "1px solid #333", color: "#eee" }}>
              <option value="">— Ingen —</option>
              {segments.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.memberCount})</option>)}
            </select>
          </label>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <label>Frekvens
              <select data-testid="select-frequency" value={syncFrequency} onChange={(e) => setSyncFrequency(e.target.value)}
                style={{ width: "100%", padding: 6, background: "#1a1a1a", border: "1px solid #333", color: "#eee" }}>
                {FREQUENCIES.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
            </label>
            <label>Status
              <select data-testid="select-status" value={status} onChange={(e) => setStatus(e.target.value)}
                style={{ width: "100%", padding: 6, background: "#1a1a1a", border: "1px solid #333", color: "#eee" }}>
                <option value="active">active</option>
                <option value="paused">paused</option>
                <option value="error">error</option>
              </select>
            </label>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input data-testid="checkbox-suppression" type="checkbox" checked={respectSuppression} onChange={(e) => setRespectSuppression(e.target.checked)} />
            Respekter suppression-lister (avmelding e-post + SMS-stop)
          </label>
          <label>Settings (JSON)
            <textarea data-testid="textarea-settings" value={settingsJson} onChange={(e) => setSettingsJson(e.target.value)}
              rows={6} style={{ width: "100%", padding: 6, fontFamily: "monospace", fontSize: 12, background: "#1a1a1a", border: "1px solid #333", color: "#eee" }} />
          </label>
          {type === "mailchimp" && (
            <div
              data-testid="panel-mailchimp-polling"
              style={{ border: "1px solid #2a2a2a", borderRadius: 4, padding: 10, background: "#141414" }}
            >
              <div style={{ fontSize: 13, marginBottom: 4 }}>Polling av Mailchimp batch-status</div>
              <div style={{ fontSize: 11, color: "#888", marginBottom: 8 }}>
                Store lister (50k+ medlemmer) kan bruke flere minutter på å fullføre en bolk på 500 ops.
                La feltene stå tomme for å bruke fallback fra system-innstillinger eller standardverdier
                (timeout 60s, initial-delay 500ms, max-delay 5000ms).
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
                <label style={{ fontSize: 12, color: "#bbb" }}>
                  Timeout (sekunder)
                  <input
                    data-testid="input-polling-timeout-sec"
                    type="number"
                    min={1}
                    max={1800}
                    value={pollTimeoutSec}
                    onChange={(e) => setPollTimeoutSec(e.target.value)}
                    placeholder="60"
                    style={{ width: "100%", padding: 6, fontFamily: "monospace", fontSize: 12, background: "#1a1a1a", border: "1px solid #333", color: "#eee" }}
                  />
                </label>
                <label style={{ fontSize: 12, color: "#bbb" }}>
                  Initial-delay (ms)
                  <input
                    data-testid="input-polling-initial-delay-ms"
                    type="number"
                    min={50}
                    max={60000}
                    value={pollInitialDelayMs}
                    onChange={(e) => setPollInitialDelayMs(e.target.value)}
                    placeholder="500"
                    style={{ width: "100%", padding: 6, fontFamily: "monospace", fontSize: 12, background: "#1a1a1a", border: "1px solid #333", color: "#eee" }}
                  />
                </label>
                <label style={{ fontSize: 12, color: "#bbb" }}>
                  Max-delay (ms)
                  <input
                    data-testid="input-polling-max-delay-ms"
                    type="number"
                    min={50}
                    max={60000}
                    value={pollMaxDelayMs}
                    onChange={(e) => setPollMaxDelayMs(e.target.value)}
                    placeholder="5000"
                    style={{ width: "100%", padding: 6, fontFamily: "monospace", fontSize: 12, background: "#1a1a1a", border: "1px solid #333", color: "#eee" }}
                  />
                </label>
              </div>
            </div>
          )}
          {isNew ? (
            <div>
              <div style={{ fontSize: 13, marginBottom: 6 }}>API-nøkler</div>
              <div style={{ display: "grid", gap: 8 }}>
                {(CREDENTIAL_KEYS[type] ?? []).map((key) => (
                  <label key={key} style={{ display: "grid", gridTemplateColumns: "180px 1fr", gap: 8, alignItems: "center" }}>
                    <span style={{ fontSize: 12, color: "#bbb", fontFamily: "monospace" }}>{key}</span>
                    <input
                      data-testid={`input-credential-${key}`}
                      type="password"
                      autoComplete="off"
                      value={newCredentials[key] ?? ""}
                      onChange={(e) => setNewCredentials((prev) => ({ ...prev, [key]: e.target.value }))}
                      placeholder={`Verdi for ${key}`}
                      style={{ padding: 6, fontFamily: "monospace", fontSize: 12, background: "#1a1a1a", border: "1px solid #333", color: "#eee" }}
                    />
                  </label>
                ))}
              </div>
              <div style={{ fontSize: 11, color: "#888", marginTop: 6 }}>
                Nøklene lagres kryptert i nøkkellageret (SecretStore) — aldri i klartekst i databasen.
              </div>
            </div>
          ) : (
            <SecretRotationPanel destinationId={destination!.id} type={type} />
          )}
          {error && <div data-testid="error-save" style={{ color: "#a01a3a" }}>Feil: {error}</div>}
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
          <button data-testid="button-cancel" onClick={onClose}
            style={{ padding: "6px 12px", background: "#222", color: "#eee", border: "1px solid #444", borderRadius: 4, cursor: "pointer" }}>
            Avbryt
          </button>
          <button data-testid="button-save" onClick={() => save.mutate()} disabled={save.isPending}
            style={{ padding: "6px 12px", background: "#d4af37", color: "#111", border: "none", borderRadius: 4, cursor: "pointer" }}>
            {save.isPending ? "Lagrer…" : "Lagre"}
          </button>
        </div>
      </div>
    </div>
  );
}

function SecretRotationPanel({ destinationId, type }: { destinationId: string; type: DestType }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["cdp-destination-secrets", destinationId],
    queryFn: () => fetchJson<{ secrets: SecretMeta[] }>(`/api/admin/cdp/destinations/${destinationId}/secrets`),
  });
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [draftValue, setDraftValue] = useState("");
  const [feedback, setFeedback] = useState<{ key: string; kind: "ok" | "err"; msg: string } | null>(null);

  const rotate = useMutation({
    mutationFn: async ({ key, value }: { key: string; value: string }) => {
      const res = await apiRequest("PUT", `/api/admin/cdp/destinations/${destinationId}/secrets/${encodeURIComponent(key)}`, { value });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error ?? "rotate_failed");
      }
      return res.json() as Promise<{ ok: true; rotated: boolean }>;
    },
    onSuccess: (data, vars) => {
      setEditingKey(null);
      setDraftValue("");
      setFeedback({ key: vars.key, kind: "ok", msg: data.rotated ? "Rotert" : "Lagret" });
      qc.invalidateQueries({ queryKey: ["cdp-destination-secrets", destinationId] });
      qc.invalidateQueries({ queryKey: ["cdp-destinations"] });
    },
    onError: (err: Error, vars) => setFeedback({ key: vars.key, kind: "err", msg: err.message }),
  });

  const remove = useMutation({
    mutationFn: async (key: string) => {
      const res = await apiRequest("DELETE", `/api/admin/cdp/destinations/${destinationId}/secrets/${encodeURIComponent(key)}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error ?? "delete_failed");
      }
      return key;
    },
    onSuccess: (key) => {
      setFeedback({ key, kind: "ok", msg: "Slettet" });
      qc.invalidateQueries({ queryKey: ["cdp-destination-secrets", destinationId] });
      qc.invalidateQueries({ queryKey: ["cdp-destinations"] });
    },
    onError: (err: Error) => setFeedback({ key: "", kind: "err", msg: err.message }),
  });

  // Hvis serveren ikke vet om noen secrets ennå (f.eks. ikke-migrert
  // legacy), fall tilbake på de kjente nøklene for typen.
  const rows: SecretMeta[] = q.data?.secrets?.length
    ? q.data.secrets
    : (CREDENTIAL_KEYS[type] ?? []).map((key) => ({ key, isSet: false, lastRotatedAt: null, keyVersion: null, preview: null }));

  return (
    <div data-testid="panel-secret-rotation">
      <div style={{ fontSize: 13, marginBottom: 6, display: "flex", alignItems: "center", gap: 8 }}>
        <span>API-nøkler</span>
        <span style={{ fontSize: 11, color: "#888" }}>Rotér ett felt om gangen — øvrige nøkler beholdes uendret.</span>
      </div>
      {q.isLoading && <div style={{ fontSize: 12, color: "#888" }}>Laster nøkler…</div>}
      <div style={{ display: "grid", gap: 6 }}>
        {rows.map((s) => {
          const isEditing = editingKey === s.key;
          return (
            <div
              key={s.key}
              data-testid={`row-secret-${s.key}`}
              style={{ border: "1px solid #2a2a2a", borderRadius: 4, padding: 8, background: "#141414" }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontFamily: "monospace", fontSize: 12, color: "#ddd", minWidth: 160 }}>{s.key}</span>
                <span style={{ fontFamily: "monospace", fontSize: 12, color: s.isSet ? "#3fb05a" : "#888", flex: 1 }}>
                  {s.isSet ? (s.preview ?? "••••••") : "(ikke satt)"}
                </span>
                <span style={{ fontSize: 11, color: "#888" }}>
                  {s.lastRotatedAt ? `Sist rotert ${new Date(s.lastRotatedAt).toLocaleString("nb-NO")}` : "Aldri rotert"}
                </span>
                {!isEditing && (
                  <>
                    <button
                      data-testid={`button-rotate-${s.key}`}
                      onClick={() => { setEditingKey(s.key); setDraftValue(""); setFeedback(null); }}
                      style={{ padding: "4px 8px", background: "#222", color: "#eee", border: "1px solid #444", borderRadius: 4, cursor: "pointer", fontSize: 12 }}
                    >
                      {s.isSet ? "Rotér" : "Sett"}
                    </button>
                    {s.isSet && (
                      <button
                        data-testid={`button-delete-secret-${s.key}`}
                        onClick={() => { if (confirm(`Slette "${s.key}"? Adapteren slutter å virke uten den.`)) remove.mutate(s.key); }}
                        disabled={remove.isPending}
                        style={{ padding: "4px 8px", background: "#3a0e1a", color: "#eee", border: "1px solid #5a1a2a", borderRadius: 4, cursor: "pointer", fontSize: 12 }}
                      >
                        Slett
                      </button>
                    )}
                  </>
                )}
              </div>
              {isEditing && (
                <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                  <input
                    data-testid={`input-rotate-${s.key}`}
                    type="password"
                    autoComplete="off"
                    value={draftValue}
                    onChange={(e) => setDraftValue(e.target.value)}
                    placeholder={`Ny verdi for ${s.key}`}
                    style={{ flex: 1, padding: 6, fontFamily: "monospace", fontSize: 12, background: "#1a1a1a", border: "1px solid #333", color: "#eee" }}
                  />
                  <button
                    data-testid={`button-confirm-rotate-${s.key}`}
                    onClick={() => { if (draftValue.length > 0) rotate.mutate({ key: s.key, value: draftValue }); }}
                    disabled={rotate.isPending || draftValue.length === 0}
                    style={{ padding: "4px 10px", background: "#d4af37", color: "#111", border: "none", borderRadius: 4, cursor: "pointer", fontSize: 12 }}
                  >
                    {rotate.isPending ? "Lagrer…" : "Lagre"}
                  </button>
                  <button
                    data-testid={`button-cancel-rotate-${s.key}`}
                    onClick={() => { setEditingKey(null); setDraftValue(""); }}
                    style={{ padding: "4px 10px", background: "#222", color: "#eee", border: "1px solid #444", borderRadius: 4, cursor: "pointer", fontSize: 12 }}
                  >
                    Avbryt
                  </button>
                </div>
              )}
              {feedback && feedback.key === s.key && (
                <div
                  data-testid={`feedback-${s.key}`}
                  style={{ marginTop: 6, fontSize: 11, color: feedback.kind === "ok" ? "#3fb05a" : "#a01a3a" }}
                >
                  {feedback.msg}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SyncHistoryModal({ destinationId, onClose }: { destinationId: string; onClose: () => void }) {
  const q = useQuery({
    queryKey: ["cdp-destination-syncs", destinationId],
    queryFn: () => fetchJson<{ syncs: SyncRow[] }>(`/api/admin/cdp/destinations/${destinationId}/syncs?limit=50`),
  });
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100 }}>
      <div style={{ background: "#0e0e0e", border: "1px solid #333", borderRadius: 8, padding: 24, width: "min(880px, 95vw)", maxHeight: "85vh", overflowY: "auto" }}>
        <div style={{ display: "flex", alignItems: "center", marginBottom: 16 }}>
          <h2 style={{ fontSize: 18, flex: 1 }}>Sync-historikk</h2>
          <button data-testid="button-close" onClick={onClose}
            style={{ padding: "4px 10px", background: "#222", color: "#eee", border: "1px solid #444", borderRadius: 4, cursor: "pointer" }}>
            Lukk
          </button>
        </div>
        {q.isLoading && <div>Laster…</div>}
        {q.data && q.data.syncs.length === 0 && <div style={{ color: "#888" }}>Ingen sync ennå.</div>}
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr style={{ borderBottom: "1px solid #333", textAlign: "left" }}>
              <th style={{ padding: 6 }}>Tidspunkt</th>
              <th style={{ padding: 6 }}>Trigger</th>
              <th style={{ padding: 6 }}>Status</th>
              <th style={{ padding: 6 }}>Total</th>
              <th style={{ padding: 6 }}>Sendt</th>
              <th style={{ padding: 6 }}>Suppr.</th>
              <th style={{ padding: 6 }}>Feil</th>
              <th style={{ padding: 6 }}>Melding</th>
            </tr>
          </thead>
          <tbody>
            {q.data?.syncs.map((s) => (
              <tr key={s.id} data-testid={`row-sync-${s.id}`} style={{ borderBottom: "1px solid #222" }}>
                <td style={{ padding: 6, fontSize: 12 }}>{new Date(s.startedAt).toLocaleString("nb-NO")}</td>
                <td style={{ padding: 6 }}>{s.trigger}</td>
                <td style={{ padding: 6, color: s.status === "success" ? "#3fb05a" : s.status === "failed" ? "#a01a3a" : s.status === "partial" ? "#eab308" : "#888" }}>
                  {s.status}
                </td>
                <td style={{ padding: 6 }}>{s.membersTotal}</td>
                <td style={{ padding: 6 }}>{s.membersSent}</td>
                <td style={{ padding: 6 }}>{s.membersSuppressed}</td>
                <td style={{ padding: 6 }}>{s.membersFailed}</td>
                <td style={{ padding: 6, fontSize: 11, color: "#888" }}>{s.errorMessage ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
