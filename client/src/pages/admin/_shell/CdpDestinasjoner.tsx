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
  const [credentialsJson, setCredentialsJson] = useState("{}");
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: async () => {
      let settings: Record<string, unknown>;
      let credentials: Record<string, unknown> | undefined;
      try { settings = JSON.parse(settingsJson || "{}"); } catch { throw new Error("Settings må være gyldig JSON"); }
      try {
        const c = JSON.parse(credentialsJson || "{}");
        credentials = Object.keys(c).length > 0 ? c : undefined;
      } catch { throw new Error("Credentials må være gyldig JSON"); }
      const body = { type, name, segmentId: segmentId || null, syncFrequency, status, settings, credentials, respectSuppression };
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
          <label>API-nøkler (JSON — la stå tom for å beholde eksisterende)
            <textarea data-testid="textarea-credentials" value={credentialsJson} onChange={(e) => setCredentialsJson(e.target.value)}
              rows={4} placeholder={`{"accessToken":"…"}`}
              style={{ width: "100%", padding: 6, fontFamily: "monospace", fontSize: 12, background: "#1a1a1a", border: "1px solid #333", color: "#eee" }} />
            <div style={{ fontSize: 11, color: "#888", marginTop: 4 }}>
              {destination?.credentialsInSecretStore
                ? "Eksisterende nøkler ligger kryptert i nøkkellageret. Lim inn nye verdier kun for å rotere."
                : "Nøklene lagres kryptert i nøkkellageret (SecretStore) — aldri i klartekst i databasen."}
            </div>
          </label>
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
