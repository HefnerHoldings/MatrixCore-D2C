// Task #2440 — Live event-stream for CDP MVP-1.
//
// Polles hvert 5. sekund. Viser de siste N events; hvert nytt poll
// merger inn rader vi ikke har sett før (id-deduplisering) slik at
// brukeren får et "live tail"-inntrykk uten WebSocket-infrastruktur.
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
  occurredAt: string;
}

const POLL_MS = 5_000;
const MAX_ROWS = 500;

export default function CdpEventStream() {
  const [events, setEvents] = useState<CdpEventRow[]>([]);
  const [paused, setPaused] = useState(false);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const lastFetchRef = useRef<string | null>(null);

  useEffect(() => {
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
            const merged = [...fresh, ...prev].slice(0, MAX_ROWS);
            return merged;
          });
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    }
    void poll();
    const id = window.setInterval(poll, POLL_MS);
    return () => { cancelled = true; window.clearInterval(id); };
  }, [paused, filter]);

  const summary = useMemo(() => {
    const byName = new Map<string, number>();
    for (const e of events) byName.set(e.eventName, (byName.get(e.eventName) ?? 0) + 1);
    return Array.from(byName.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [events]);

  return (
    <div className="admin-nerve-scope" style={{ padding: 24, color: "#eee" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
        <h1 style={{ fontSize: 24, flex: 1 }}>CDP — Live event-stream</h1>
        <input
          data-testid="input-event-filter"
          placeholder="Filtrer event-navn"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          style={{ padding: "6px 10px", background: "#161616", color: "#eee", border: "1px solid #333", borderRadius: 4 }}
        />
        <button
          data-testid="button-pause-stream"
          onClick={() => setPaused((p) => !p)}
          style={{ padding: "6px 12px", background: paused ? "#d4af37" : "#222", color: paused ? "#000" : "#eee", border: "1px solid #444", borderRadius: 4, cursor: "pointer" }}
        >
          {paused ? "Fortsett" : "Pause"}
        </button>
        <button
          data-testid="button-clear-stream"
          onClick={() => { setEvents([]); lastFetchRef.current = null; }}
          style={{ padding: "6px 12px", background: "#222", color: "#eee", border: "1px solid #444", borderRadius: 4, cursor: "pointer" }}
        >
          Tøm
        </button>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        {summary.map(([name, count]) => (
          <span key={name} style={{ fontSize: 12, padding: "4px 8px", background: "#161616", border: "1px solid #2a2a2a", borderRadius: 999 }}>
            {name} <span style={{ color: "#d4af37" }}>{count}</span>
          </span>
        ))}
        {summary.length === 0 && <span style={{ fontSize: 12, color: "#666" }}>Venter på events…</span>}
      </div>

      {error && (
        <div data-testid="banner-stream-error" style={{ padding: 12, background: "#3b1a1a", border: "1px solid #6b2a2a", color: "#f5d0d0", borderRadius: 4, marginBottom: 12 }}>
          Polling-feil: {error}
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
