// Task #2500 — Probabilistisk identity-merge-kø.
//
// Viser kandidat-par hvor en anonym profil sannsynligvis er samme
// person som en kjent kunde (basert på delt IP, user-agent eller
// fingerprint, score >= 80%). Admin kan godkjenne (utfører merge) eller
// avvise. "Kjør skann"-knappen trigger en ny scan on-demand.
import { useEffect, useState } from "react";
import { apiRequest } from "@/lib/queryClient";

interface Candidate {
  id: string;
  tenantId: string | null;
  anonymousProfileId: string;
  knownProfileId: string;
  scorePct: number;
  scoreBp: number;
  signals: {
    ipMatches?: number;
    uaMatches?: number;
    fingerprintMatches?: number;
    sharedIps?: string[];
    sharedUserAgents?: string[];
    sharedFingerprints?: string[];
  };
  status: string;
  reviewedAt: string | null;
  createdAt: string;
  anonLastSeenAt: string | null;
  knownEmail: string | null;
  knownPhone: string | null;
  knownCustomerId: string | null;
}

const STATUS_OPTIONS = [
  { value: "pending", label: "Venter" },
  { value: "merged", label: "Merget" },
  { value: "rejected", label: "Avvist" },
  { value: "expired", label: "Utløpt" },
];

export default function CdpIdentitetsKandidater() {
  const [items, setItems] = useState<Candidate[]>([]);
  const [status, setStatus] = useState("pending");
  const [loading, setLoading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest("GET", `/api/admin/cdp/identity-candidates?status=${encodeURIComponent(status)}&limit=200`);
      const json = (await res.json()) as { candidates: Candidate[] };
      setItems(json.candidates ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, [status]);

  async function approve(id: string) {
    if (!window.confirm("Bekreft sammenslåing? Den anonyme profilen merges inn i den kjente.")) return;
    try {
      await apiRequest("POST", `/api/admin/cdp/identity-candidates/${id}/approve`, {});
      setInfo("Profilene er slått sammen.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function reject(id: string) {
    const note = window.prompt("Notat (valgfritt):") ?? undefined;
    try {
      await apiRequest("POST", `/api/admin/cdp/identity-candidates/${id}/reject`, { note });
      setInfo("Kandidaten er avvist.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function runScan() {
    setScanning(true);
    setError(null);
    setInfo(null);
    try {
      const res = await apiRequest("POST", `/api/admin/cdp/identity-candidates/scan`, {});
      const json = (await res.json()) as { scanned: number; candidatesCreated: number; candidatesUpdated: number };
      setInfo(`Skann fullført: ${json.scanned} sjekket, ${json.candidatesCreated} nye, ${json.candidatesUpdated} oppdaterte.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setScanning(false);
    }
  }

  return (
    <div className="admin-nerve-scope" style={{ padding: 24, color: "#eee" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
        <h1 style={{ fontSize: 24, flex: 1 }}>CDP — Identitets-sammenslåing</h1>
        <select
          data-testid="select-candidate-status"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          style={{ padding: "6px 10px", background: "#161616", color: "#eee", border: "1px solid #333", borderRadius: 4 }}
        >
          {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <button
          data-testid="button-run-scan"
          onClick={runScan}
          disabled={scanning}
          style={{ padding: "6px 12px", background: "#d4af37", color: "#000", border: "1px solid #444", borderRadius: 4, cursor: scanning ? "wait" : "pointer" }}
        >
          {scanning ? "Skanner…" : "Kjør skann"}
        </button>
        <button
          data-testid="button-refresh"
          onClick={() => void load()}
          style={{ padding: "6px 12px", background: "#222", color: "#eee", border: "1px solid #444", borderRadius: 4, cursor: "pointer" }}
        >
          Oppdater
        </button>
      </div>

      <p style={{ color: "#888", fontSize: 13, marginBottom: 16 }}>
        Kandidater med score ≥ 80% basert på delt IP, user-agent eller fingerprint
        innenfor samme tenant. Godkjenning utfører umiddelbar profil-sammenslåing.
      </p>

      {info && (
        <div data-testid="banner-info" style={{ padding: 10, background: "#1a2e1a", border: "1px solid #2f5a2f", color: "#cfeacf", borderRadius: 4, marginBottom: 12 }}>
          {info}
        </div>
      )}
      {error && (
        <div data-testid="banner-error" style={{ padding: 10, background: "#3b1a1a", border: "1px solid #6b2a2a", color: "#f5d0d0", borderRadius: 4, marginBottom: 12 }}>
          Feil: {error}
        </div>
      )}

      <div style={{ background: "#161616", border: "1px solid #2a2a2a", borderRadius: 6, overflow: "hidden" }}>
        <div style={{ display: "grid", gridTemplateColumns: "80px 1fr 1fr 1fr 220px", padding: "10px 12px", background: "#1d1d1d", fontSize: 11, color: "#888", textTransform: "uppercase", letterSpacing: 0.5 }}>
          <div>Score</div>
          <div>Kjent kunde</div>
          <div>Anonym profil</div>
          <div>Signaler</div>
          <div>Handling</div>
        </div>
        {loading && <div style={{ padding: 24, color: "#666", textAlign: "center" }}>Laster…</div>}
        {!loading && items.length === 0 && (
          <div data-testid="text-empty" style={{ padding: 24, color: "#666", textAlign: "center" }}>Ingen kandidater i status "{status}".</div>
        )}
        {items.map((c) => (
          <div
            key={c.id}
            data-testid={`row-candidate-${c.id}`}
            style={{ display: "grid", gridTemplateColumns: "80px 1fr 1fr 1fr 220px", padding: "10px 12px", borderTop: "1px solid #222", fontSize: 12, alignItems: "center" }}
          >
            <div data-testid={`text-score-${c.id}`} style={{ fontSize: 16, fontWeight: 600, color: c.scorePct >= 90 ? "#7fd87f" : "#d4af37" }}>
              {c.scorePct}%
            </div>
            <div>
              <div style={{ color: "#eee" }}>{c.knownEmail ?? c.knownPhone ?? c.knownCustomerId ?? c.knownProfileId}</div>
              <div style={{ color: "#666", fontFamily: "monospace", fontSize: 10 }}>{c.knownProfileId.slice(0, 8)}…</div>
            </div>
            <div>
              <div style={{ color: "#aaa" }}>Anonym</div>
              <div style={{ color: "#666", fontFamily: "monospace", fontSize: 10 }}>{c.anonymousProfileId.slice(0, 8)}… · sist sett {c.anonLastSeenAt ? new Date(c.anonLastSeenAt).toLocaleDateString() : "—"}</div>
            </div>
            <div style={{ color: "#aaa", fontSize: 11 }}>
              {[
                c.signals.ipMatches ? `${c.signals.ipMatches}× IP` : null,
                c.signals.uaMatches ? `${c.signals.uaMatches}× UA` : null,
                c.signals.fingerprintMatches ? `${c.signals.fingerprintMatches}× FP` : null,
              ].filter(Boolean).join(" · ") || "—"}
              {(c.signals.sharedIps ?? []).length > 0 && (
                <div style={{ color: "#555", fontFamily: "monospace", fontSize: 10, marginTop: 2 }}>
                  {(c.signals.sharedIps ?? []).slice(0, 2).join(", ")}
                </div>
              )}
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              {c.status === "pending" ? (
                <>
                  <button
                    data-testid={`button-approve-${c.id}`}
                    onClick={() => approve(c.id)}
                    style={{ padding: "5px 10px", background: "#2f5a2f", color: "#cfeacf", border: "1px solid #3a6e3a", borderRadius: 4, cursor: "pointer" }}
                  >
                    Godkjenn
                  </button>
                  <button
                    data-testid={`button-reject-${c.id}`}
                    onClick={() => reject(c.id)}
                    style={{ padding: "5px 10px", background: "#3b1a1a", color: "#f5d0d0", border: "1px solid #6b2a2a", borderRadius: 4, cursor: "pointer" }}
                  >
                    Avvis
                  </button>
                </>
              ) : (
                <span style={{ color: "#666", fontSize: 11 }}>
                  {c.status} {c.reviewedAt ? `(${new Date(c.reviewedAt).toLocaleDateString()})` : ""}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
