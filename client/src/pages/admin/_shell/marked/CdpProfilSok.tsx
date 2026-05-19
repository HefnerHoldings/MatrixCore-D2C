// Task #2300 — CDP profil-søk + detaljer (MVP).
// Søker i unified_profiles på e-post/telefon/navn og viser timeline +
// identifiers + segmenter for valgt profil. Manuell merge fra detalj-
// visningen.
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";

interface UnifiedProfile {
  id: string;
  primaryEmail: string | null;
  primaryPhone: string | null;
  firstName: string | null;
  lastName: string | null;
  customerId: string | null;
  tenantId: string | null;
  traits: Record<string, unknown>;
  computedAttributes: Record<string, unknown>;
  firstSeenAt: string;
  lastSeenAt: string;
  version: number;
}
interface IdentityLink { id: string; identifierType: string; identifierValue: string; confidence: number; linkedAt: string; }
interface CdpEvent { id: string; type: string; eventName: string; properties: Record<string, unknown>; occurredAt: string; }
interface Prediction {
  id: string;
  model: string;
  score: number;
  outcome: Record<string, unknown>;
  modelVersion: string;
  computedAt: string;
}
interface MergeLogEntry {
  id: string;
  survivingProfileId: string;
  mergedProfileId: string;
  reason: string;
  source: string;
  mergedByUserId: string | null;
  mergedAt: string;
}
interface ProfileView {
  profile: UnifiedProfile;
  identifiers: IdentityLink[];
  timeline: CdpEvent[];
  segments: { id: string; name: string }[];
  predictions: Prediction[];
  mergeLog: MergeLogEntry[];
}

function formatPrediction(p: Prediction): { label: string; value: string; sub?: string } {
  switch (p.model) {
    case "churn":
      return { label: "Churn-risiko", value: `${(p.score / 100).toFixed(1)} %`, sub: "Sannsynlighet for å falle av (0–100)" };
    case "clv":
      return { label: "Forventet livstidsverdi", value: `${(p.score / 100).toLocaleString("nb-NO")} kr`, sub: "Akkumulert prognose i kroner" };
    case "next_purchase":
      return { label: "Neste kjøp (30 d)", value: `${p.score} %`, sub: "Sannsynlighet for ordre neste 30 dager" };
    case "best_channel": {
      const value = typeof p.outcome.value === "string" ? p.outcome.value : "—";
      return { label: "Beste kanal", value };
    }
    case "best_send_time": {
      const value = typeof p.outcome.value === "string" ? p.outcome.value : "—";
      return { label: "Beste send-tidspunkt", value };
    }
    default:
      return { label: p.model, value: String(p.score) };
  }
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await apiRequest("GET", url);
  return res.json() as Promise<T>;
}

export default function CdpProfilSok() {
  const [q, setQ] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const list = useQuery({
    queryKey: ["cdp-profiles", q],
    queryFn: () => fetchJson<{ profiles: UnifiedProfile[] }>(`/api/admin/cdp/profiles?q=${encodeURIComponent(q)}&limit=50`),
  });

  return (
    <div className="admin-nerve-scope" style={{ padding: 24 }}>
      <h1 style={{ fontSize: 24, marginBottom: 16 }}>CDP — Profiler</h1>
      <div style={{ display: "flex", gap: 16 }}>
        <div style={{ flex: "0 0 380px" }}>
          <input
            data-testid="input-cdp-search"
            type="search"
            placeholder="Søk e-post, telefon, navn"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            style={{ width: "100%", padding: 8, marginBottom: 12, borderRadius: 6, border: "1px solid #444", background: "#111", color: "#eee" }}
          />
          <div style={{ maxHeight: "70vh", overflowY: "auto" }}>
            {list.isLoading && <div>Laster…</div>}
            {list.data?.profiles.map((p) => (
              <button
                key={p.id}
                data-testid={`button-profile-${p.id}`}
                onClick={() => setSelectedId(p.id)}
                style={{
                  display: "block",
                  width: "100%",
                  textAlign: "left",
                  padding: 10,
                  marginBottom: 6,
                  background: selectedId === p.id ? "#2a1f0f" : "#181818",
                  border: "1px solid #333",
                  borderRadius: 6,
                  color: "#eee",
                  cursor: "pointer",
                }}
              >
                <div style={{ fontWeight: 600 }}>
                  {p.firstName || p.lastName ? `${p.firstName ?? ""} ${p.lastName ?? ""}`.trim() : p.primaryEmail ?? p.primaryPhone ?? "(uten navn)"}
                </div>
                <div style={{ fontSize: 12, color: "#aaa" }}>{p.primaryEmail ?? "—"} · {p.primaryPhone ?? "—"}</div>
              </button>
            ))}
            {list.data && list.data.profiles.length === 0 && <div style={{ color: "#888" }}>Ingen treff.</div>}
          </div>
        </div>
        <div style={{ flex: 1 }}>
          {selectedId ? <ProfileDetail id={selectedId} /> : <div style={{ color: "#888" }}>Velg en profil for å se detaljer.</div>}
        </div>
      </div>
    </div>
  );
}

function ProfileDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const view = useQuery({
    queryKey: ["cdp-profile", id],
    queryFn: () => fetchJson<ProfileView>(`/api/admin/cdp/profiles/${id}`),
  });
  const [mergeId, setMergeId] = useState("");
  const [mergeReason, setMergeReason] = useState("");
  const [splitType, setSplitType] = useState<"email" | "phone" | "external_id" | "customer_id" | "anonymous_id">("email");
  const [splitValue, setSplitValue] = useState("");
  const [splitReason, setSplitReason] = useState("");

  const mergeMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/cdp/profiles/merge", {
        survivingProfileId: id,
        mergedProfileId: mergeId.trim(),
        reason: mergeReason.trim() || "manual merge fra admin",
      });
      return res.json();
    },
    onSuccess: () => {
      setMergeId("");
      setMergeReason("");
      qc.invalidateQueries({ queryKey: ["cdp-profile"] });
      qc.invalidateQueries({ queryKey: ["cdp-profiles"] });
    },
  });

  const splitMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/cdp/profiles/split", {
        sourceProfileId: id,
        identifierType: splitType,
        identifierValue: splitValue.trim(),
        reason: splitReason.trim() || "manual split fra admin",
      });
      return res.json();
    },
    onSuccess: () => {
      setSplitValue("");
      setSplitReason("");
      qc.invalidateQueries({ queryKey: ["cdp-profile"] });
      qc.invalidateQueries({ queryKey: ["cdp-profiles"] });
    },
  });

  if (view.isLoading) return <div>Laster profil…</div>;
  if (!view.data) return <div>Fant ikke profil.</div>;
  const { profile, identifiers, timeline, segments, predictions, mergeLog } = view.data;

  type TimelineItem =
    | { kind: "event"; id: string; ts: string; event: CdpEvent }
    | { kind: "merge"; id: string; ts: string; merge: MergeLogEntry };

  const combinedTimeline: TimelineItem[] = [
    ...timeline.map<TimelineItem>((e) => ({ kind: "event", id: `e-${e.id}`, ts: e.occurredAt, event: e })),
    ...mergeLog.map<TimelineItem>((m) => ({ kind: "merge", id: `m-${m.id}`, ts: m.mergedAt, merge: m })),
  ].sort((a, b) => new Date(b.ts).getTime() - new Date(a.ts).getTime());

  return (
    <div data-testid={`text-profile-${profile.id}`}>
      <h2 style={{ fontSize: 20, marginBottom: 12 }}>
        {profile.firstName || profile.lastName ? `${profile.firstName ?? ""} ${profile.lastName ?? ""}`.trim() : profile.primaryEmail ?? "(uten navn)"}
      </h2>
      <div style={{ color: "#aaa", marginBottom: 16, fontSize: 13 }}>
        Profil-ID: <code>{profile.id}</code> · v{profile.version}
        {profile.customerId && <> · Kunde-ID: <code>{profile.customerId}</code></>}
      </div>

      <Section title="Identifikatorer">
        {identifiers.length === 0 && <div style={{ color: "#888" }}>Ingen.</div>}
        {identifiers.map((i) => (
          <div key={i.id} style={{ padding: 6, fontSize: 13 }}>
            <span style={{ color: "#888", display: "inline-block", width: 110 }}>{i.identifierType}</span>
            <code>{i.identifierValue}</code>
          </div>
        ))}
      </Section>

      <Section title="Segmenter">
        {segments.length === 0 && <div style={{ color: "#888" }}>Ingen.</div>}
        {segments.map((s) => (
          <span key={s.id} style={{ display: "inline-block", padding: "4px 8px", margin: 4, background: "#2a1f0f", borderRadius: 999, fontSize: 12 }}>
            {s.name}
          </span>
        ))}
      </Section>

      <Section title="Beregnede attributter">
        <pre style={{ fontSize: 12, background: "#0c0c0c", padding: 8, borderRadius: 6, overflow: "auto" }}>
          {JSON.stringify(profile.computedAttributes, null, 2)}
        </pre>
      </Section>

      <Section title="Traits">
        <pre style={{ fontSize: 12, background: "#0c0c0c", padding: 8, borderRadius: 6, overflow: "auto" }}>
          {JSON.stringify(profile.traits, null, 2)}
        </pre>
      </Section>

      <Section title={`Prediksjoner (${predictions.length})`}>
        {predictions.length === 0 && <div style={{ color: "#888" }}>Ingen prediksjoner beregnet ennå.</div>}
        {predictions.length > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 10 }}>
            {predictions.map((p) => {
              const f = formatPrediction(p);
              return (
                <div
                  key={p.id}
                  data-testid={`card-prediction-${p.model}`}
                  style={{ padding: 12, background: "#101010", border: "1px solid #2a2a2a", borderRadius: 8 }}
                >
                  <div style={{ fontSize: 11, color: "#888", textTransform: "uppercase", letterSpacing: 1 }}>{f.label}</div>
                  <div data-testid={`text-prediction-value-${p.model}`} style={{ fontSize: 22, color: "#d4af37", margin: "6px 0" }}>{f.value}</div>
                  {f.sub && <div style={{ fontSize: 11, color: "#666", marginBottom: 6 }}>{f.sub}</div>}
                  <div style={{ fontSize: 11, color: "#666" }}>
                    Modell <code>{p.modelVersion}</code> · {new Date(p.computedAt).toLocaleString()}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Section>

      <Section title={`Tidslinje (${combinedTimeline.length})`}>
        <div style={{ maxHeight: 360, overflowY: "auto" }}>
          {combinedTimeline.map((item) => {
            if (item.kind === "event") {
              const e = item.event;
              return (
                <div key={item.id} data-testid={`row-timeline-event-${e.id}`} style={{ padding: 6, fontSize: 13, borderBottom: "1px solid #222" }}>
                  <span style={{ color: "#888", display: "inline-block", width: 160 }}>{new Date(e.occurredAt).toLocaleString()}</span>
                  <strong>{e.eventName}</strong>
                  <span style={{ color: "#666", marginLeft: 8 }}>({e.type})</span>
                </div>
              );
            }
            const m = item.merge;
            const wasSurvivor = m.survivingProfileId === profile.id;
            return (
              <div key={item.id} data-testid={`row-timeline-merge-${m.id}`} style={{ padding: 6, fontSize: 13, borderBottom: "1px solid #222", background: "#1a140a" }}>
                <span style={{ color: "#888", display: "inline-block", width: 160 }}>{new Date(m.mergedAt).toLocaleString()}</span>
                <strong style={{ color: "#d4af37" }}>Identity-merge</strong>
                <span style={{ color: "#aaa", marginLeft: 8 }}>
                  {wasSurvivor
                    ? <>profil <code>{m.mergedProfileId}</code> ble merget inn</>
                    : <>denne profilen ble merget inn i <code>{m.survivingProfileId}</code></>}
                </span>
                <span style={{ color: "#666", marginLeft: 8 }}>· kilde: {m.source}</span>
                {m.mergedByUserId && <span style={{ color: "#666", marginLeft: 8 }}>· av {m.mergedByUserId}</span>}
                <div style={{ color: "#888", marginLeft: 160, marginTop: 2, fontSize: 12 }}>{m.reason}</div>
              </div>
            );
          })}
          {combinedTimeline.length === 0 && <div style={{ color: "#888" }}>Ingen events ennå.</div>}
        </div>
      </Section>

      <Section title="Manuell merge">
        <div style={{ fontSize: 13, color: "#aaa", marginBottom: 8 }}>
          Slå sammen en annen profil INN i denne. Den andre profilens events, identifikatorer og segmenter flyttes hit; den gamle profilen markeres som merget.
        </div>
        <input
          data-testid="input-merge-id"
          placeholder="Profil-ID som skal merges inn"
          value={mergeId}
          onChange={(e) => setMergeId(e.target.value)}
          style={{ width: "100%", padding: 6, marginBottom: 6, background: "#111", color: "#eee", border: "1px solid #444", borderRadius: 4 }}
        />
        <input
          data-testid="input-merge-reason"
          placeholder="Begrunnelse (audit-log)"
          value={mergeReason}
          onChange={(e) => setMergeReason(e.target.value)}
          style={{ width: "100%", padding: 6, marginBottom: 6, background: "#111", color: "#eee", border: "1px solid #444", borderRadius: 4 }}
        />
        <button
          data-testid="button-merge"
          onClick={() => mergeMutation.mutate()}
          disabled={!mergeId.trim() || mergeMutation.isPending}
          style={{ padding: "6px 12px", background: "#8b1e3f", color: "#fff", border: "none", borderRadius: 4, cursor: "pointer" }}
        >
          {mergeMutation.isPending ? "Merger…" : "Merge inn"}
        </button>
        {mergeMutation.isError && <div style={{ color: "#f88", marginTop: 6 }}>Merge feilet.</div>}
        {mergeMutation.isSuccess && <div style={{ color: "#8f8", marginTop: 6 }}>Merge fullført.</div>}
      </Section>

      <Section title="Manuell split">
        <div style={{ fontSize: 13, color: "#aaa", marginBottom: 8 }}>
          Peel én identifikator av denne profilen og knytt den til en NY tom profil. Brukes når en deterministisk merge har slått sammen to personer som deler en identifikator (typisk en delt familie-mail).
        </div>
        <select
          data-testid="select-split-type"
          value={splitType}
          onChange={(e) => setSplitType(e.target.value as typeof splitType)}
          style={{ padding: 6, marginBottom: 6, background: "#111", color: "#eee", border: "1px solid #444", borderRadius: 4 }}
        >
          <option value="email">E-post</option>
          <option value="phone">Telefon</option>
          <option value="external_id">Ekstern ID</option>
          <option value="customer_id">Kunde-ID</option>
          <option value="anonymous_id">Anonym ID</option>
        </select>
        <input
          data-testid="input-split-value"
          placeholder="Verdi som skal peeles av (f.eks. familie@example.no)"
          value={splitValue}
          onChange={(e) => setSplitValue(e.target.value)}
          style={{ width: "100%", padding: 6, marginTop: 6, marginBottom: 6, background: "#111", color: "#eee", border: "1px solid #444", borderRadius: 4 }}
        />
        <input
          data-testid="input-split-reason"
          placeholder="Begrunnelse (audit-log)"
          value={splitReason}
          onChange={(e) => setSplitReason(e.target.value)}
          style={{ width: "100%", padding: 6, marginBottom: 6, background: "#111", color: "#eee", border: "1px solid #444", borderRadius: 4 }}
        />
        <button
          data-testid="button-split"
          onClick={() => splitMutation.mutate()}
          disabled={!splitValue.trim() || splitMutation.isPending}
          style={{ padding: "6px 12px", background: "#3b3b6a", color: "#fff", border: "none", borderRadius: 4, cursor: "pointer" }}
        >
          {splitMutation.isPending ? "Splitter…" : "Split av"}
        </button>
        {splitMutation.isError && <div style={{ color: "#f88", marginTop: 6 }}>Split feilet.</div>}
        {splitMutation.isSuccess && <div style={{ color: "#8f8", marginTop: 6 }}>Split fullført.</div>}
      </Section>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 20, padding: 12, background: "#161616", borderRadius: 8, border: "1px solid #2a2a2a" }}>
      <h3 style={{ fontSize: 14, color: "#d4af37", marginBottom: 8, textTransform: "uppercase", letterSpacing: 1 }}>{title}</h3>
      {children}
    </div>
  );
}
