// Task #2440 + #2500 — Live event-stream + utvidet event-explorer.
//
// To moduser:
//  - "live": polles hvert 5. sekund (siste N events, dedup på id).
//  - "søk":  query mot /events/search med eventName/type/profileId/
//            anonymousId/q/from/to-filter; "Eksporter CSV" laster ned
//            samme filter-sett via /events/export.csv.
import { useEffect, useMemo, useRef, useState } from "react";
import { apiRequest } from "@/lib/queryClient";

interface CdpEventRow {
  id: string;
  type: string;
  eventName: string;
  frontId: string | null;
  profileId: string | null;
  anonymousId: string | null;
  properties: Record<string, unknown>;
  context?: Record<string, unknown>;
  occurredAt: string;
}

const POLL_MS = 5_000;
const MAX_ROWS = 500;

type Mode = "live" | "search";

export default function CdpEventStream() {
  const [mode, setMode] = useState<Mode>("live");
  const [events, setEvents] = useState<CdpEventRow[]>([]);
  const [paused, setPaused] = useState(false);
  const [filter, setFilter] = useState("");
  const [type, setType] = useState("");
  const [profileId, setProfileId] = useState("");
  const [anonymousId, setAnonymousId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const lastFetchRef = useRef<string | null>(null);

  function buildSearchParams(): URLSearchParams {
    const p = new URLSearchParams();
    if (filter.trim()) p.set("eventName", filter.trim());
    if (type) p.set("type", type);
    if (profileId.trim()) p.set("profileId", profileId.trim());
    if (anonymousId.trim()) p.set("anonymousId", anonymousId.trim());
    if (q.trim()) p.set("q", q.trim());
    if (from) p.set("from", new Date(from).toISOString());
    if (to) p.set("to", new Date(to).toISOString());
    return p;
  }

  // LIVE-modus poller event-stream-endepunktet.
  useEffect(() => {
    if (mode !== "live") return;
    let cancelled = false;
    async function poll() {
      if (paused) return;
      try {
        const params = new URLSearchParams({ limit: "200" });
        if (lastFetchRef.current) params.set("since", lastFetchRef.current);
        if (filter.trim()) params.set("eventName", filter.trim());
        const res = await apiRequest("GET", `/api/admin/cdp/events/stream?${params.toString()}`);
        const json = (await res.json()) as { events: CdpEventRow[] };
        if (cancelled) return;
        setError(null);
        if (json.events.length > 0) {
          lastFetchRef.current = json.events[0].occurredAt;
          setEvents((prev) => {
            const seen = new Set(prev.map((e) => e.id));
            const fresh = json.events.filter((e) => !seen.has(e.id));
            return [...fresh, ...prev].slice(0, MAX_ROWS);
          });
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    }
    void poll();
    const id = window.setInterval(poll, POLL_MS);
    return () => { cancelled = true; window.clearInterval(id); };
  }, [paused, filter, mode]);

  async function runSearch() {
    setSearching(true);
    setError(null);
    try {
      const params = buildSearchParams();
      params.set("limit", "500");
      const res = await apiRequest("GET", `/api/admin/cdp/events/search?${params.toString()}`);
      const json = (await res.json()) as { events: CdpEventRow[] };
      setEvents(json.events ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSearching(false);
    }
  }

  function exportCsv() {
    const params = buildSearchParams();
    params.set("limit", "10000");
    const url = `/api/admin/cdp/events/export.csv?${params.toString()}`;
    window.location.href = url;
  }

  const summary = useMemo(() => {
    const byName = new Map<string, number>();
    for (const e of events) byName.set(e.eventName, (byName.get(e.eventName) ?? 0) + 1);
    return Array.from(byName.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [events]);

  const inputStyle: React.CSSProperties = { padding: "6px 10px", background: "#161616", color: "#eee", border: "1px solid #333", borderRadius: 4 };
  const btnStyle: React.CSSProperties = { padding: "6px 12px", background: "#222", color: "#eee", border: "1px solid #444", borderRadius: 4, cursor: "pointer" };

  return (
    <div className="admin-nerve-scope" style={{ padding: 24, color: "#eee" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
        <h1 style={{ fontSize: 24, flex: 1 }}>CDP — Event-explorer</h1>
        <div style={{ display: "flex", gap: 4, padding: 2, background: "#161616", border: "1px solid #2a2a2a", borderRadius: 6 }}>
          <button
            data-testid="button-mode-live"
            onClick={() => { setMode("live"); setEvents([]); lastFetchRef.current = null; }}
            style={{ ...btnStyle, background: mode === "live" ? "#d4af37" : "transparent", color: mode === "live" ? "#000" : "#aaa", border: "none" }}
          >
            Live
          </button>
          <button
            data-testid="button-mode-search"
            onClick={() => setMode("search")}
            style={{ ...btnStyle, background: mode === "search" ? "#d4af37" : "transparent", color: mode === "search" ? "#000" : "#aaa", border: "none" }}
          >
            Søk + eksport
          </button>
        </div>
      </div>

      {mode === "live" && (
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
          <input data-testid="input-event-filter" placeholder="Filtrer event-navn" value={filter} onChange={(e) => setFilter(e.target.value)} style={inputStyle} />
          <button data-testid="button-pause-stream" onClick={() => setPaused((p) => !p)} style={{ ...btnStyle, background: paused ? "#d4af37" : "#222", color: paused ? "#000" : "#eee" }}>
            {paused ? "Fortsett" : "Pause"}
          </button>
          <button data-testid="button-clear-stream" onClick={() => { setEvents([]); lastFetchRef.current = null; }} style={btnStyle}>Tøm</button>
        </div>
      )}

      {mode === "search" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8, marginBottom: 12 }}>
          <input data-testid="input-search-event-name" placeholder="event_name" value={filter} onChange={(e) => setFilter(e.target.value)} style={inputStyle} />
          <select data-testid="select-search-type" value={type} onChange={(e) => setType(e.target.value)} style={inputStyle}>
            <option value="">(alle typer)</option>
            <option value="track">track</option>
            <option value="identify">identify</option>
            <option value="page">page</option>
            <option value="screen">screen</option>
            <option value="group">group</option>
          </select>
          <input data-testid="input-search-profile" placeholder="profile_id" value={profileId} onChange={(e) => setProfileId(e.target.value)} style={inputStyle} />
          <input data-testid="input-search-anonymous" placeholder="anonymous_id" value={anonymousId} onChange={(e) => setAnonymousId(e.target.value)} style={inputStyle} />
          <input data-testid="input-search-from" type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} style={inputStyle} />
          <input data-testid="input-search-to" type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} style={inputStyle} />
          <input data-testid="input-search-q" placeholder="Søk i properties/context (ILIKE)" value={q} onChange={(e) => setQ(e.target.value)} style={{ ...inputStyle, gridColumn: "span 2" }} />
          <button data-testid="button-run-search" onClick={runSearch} disabled={searching} style={{ ...btnStyle, background: "#d4af37", color: "#000" }}>
            {searching ? "Søker…" : "Søk"}
          </button>
          <button data-testid="button-export-csv" onClick={exportCsv} style={btnStyle}>Eksporter CSV</button>
          <button data-testid="button-search-clear" onClick={() => setEvents([])} style={btnStyle}>Tøm resultat</button>
        </div>
      )}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        {summary.map(([name, count]) => (
          <span key={name} style={{ fontSize: 12, padding: "4px 8px", background: "#161616", border: "1px solid #2a2a2a", borderRadius: 999 }}>
            {name} <span style={{ color: "#d4af37" }}>{count}</span>
          </span>
        ))}
        {summary.length === 0 && <span style={{ fontSize: 12, color: "#666" }}>{mode === "live" ? "Venter på events…" : "Ingen treff."}</span>}
      </div>

      {error && (
        <div data-testid="banner-stream-error" style={{ padding: 12, background: "#3b1a1a", border: "1px solid #6b2a2a", color: "#f5d0d0", borderRadius: 4, marginBottom: 12 }}>
          Feil: {error}
        </div>
      )}

      <div style={{ background: "#161616", border: "1px solid #2a2a2a", borderRadius: 6, overflow: "hidden" }}>
        <div style={{ display: "grid", gridTemplateColumns: "180px 100px 1fr 240px 240px", padding: "10px 12px", background: "#1d1d1d", fontSize: 11, color: "#888", textTransform: "uppercase", letterSpacing: 0.5 }}>
          <div>Tidspunkt</div>
          <div>Type</div>
          <div>Event</div>
          <div>Profil / Anonym</div>
          <div>Properties</div>
        </div>
        {events.length === 0 && (
          <div style={{ padding: 24, color: "#666", textAlign: "center" }}>Ingen events ennå.</div>
        )}
        {events.map((e) => (
          <div
            key={e.id}
            data-testid={`row-event-${e.id}`}
            style={{ display: "grid", gridTemplateColumns: "180px 100px 1fr 240px 240px", padding: "8px 12px", borderTop: "1px solid #222", fontSize: 12 }}
          >
            <div style={{ color: "#aaa" }}>{new Date(e.occurredAt).toLocaleString()}</div>
            <div style={{ color: "#d4af37" }}>{e.type}</div>
            <div>{e.eventName}</div>
            <div style={{ color: "#888", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {e.profileId ?? e.anonymousId ?? "—"}
            </div>
            <div style={{ color: "#666", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontFamily: "monospace" }}>
              {Object.keys(e.properties).length === 0 ? "—" : JSON.stringify(e.properties)}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
