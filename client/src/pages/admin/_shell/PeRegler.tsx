// Task #2372 — Vedlikehold av prising-regler (min margin / min pris).
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";

interface Rule {
  id: string;
  scope: string;
  scopeId: string | null;
  channel: string;
  fulfillmentMethod: string;
  minMarginPct: string | null;
  minPriceOre: number | null;
  severity: string;
  active: boolean;
  notes: string | null;
}

const inputStyle: React.CSSProperties = { background: "#111", color: "#eee", border: "1px solid #444", padding: "6px 8px", borderRadius: 4, width: "100%" };
const cell: React.CSSProperties = { padding: "6px 10px", borderBottom: "1px solid #2a2a2a", fontSize: 12 };

export default function PeRegler() {
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: ["pe-pricing-rules"],
    queryFn: async () => (await apiRequest("GET", "/api/admin/profit-engine/pricing-rules")).json() as Promise<{ rules: Rule[] }>,
  });

  const [scope, setScope] = useState("tenant");
  const [scopeId, setScopeId] = useState("");
  const [channel, setChannel] = useState("all");
  const [fulfillment, setFulfillment] = useState("all");
  const [minMarginPct, setMinMarginPct] = useState("");
  const [minPriceKr, setMinPriceKr] = useState("");
  const [severity, setSeverity] = useState("warn");
  const [notes, setNotes] = useState("");

  const create = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = {
        scope, channel, fulfillmentMethod: fulfillment, severity, notes: notes || null, active: true,
      };
      if (scopeId) body.scopeId = scopeId;
      if (minMarginPct) body.minMarginPct = minMarginPct;
      if (minPriceKr) body.minPriceOre = Math.round(Number(minPriceKr) * 100);
      return (await apiRequest("POST", "/api/admin/profit-engine/pricing-rules", body)).json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["pe-pricing-rules"] }),
  });

  const del = useMutation({
    mutationFn: async (id: string) => (await apiRequest("DELETE", `/api/admin/profit-engine/pricing-rules/${id}`)).json(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["pe-pricing-rules"] }),
  });

  return (
    <div className="admin-nerve-scope" style={{ padding: 24 }} data-testid="page-pe-regler">
      <h1 style={{ fontSize: 24, marginBottom: 4 }}>Prising-regler</h1>
      <p style={{ color: "#aaa", marginBottom: 16 }}>
        Min-margin og min-pris-vakter. Bryter en pris regelen, vises advarsel (warn) eller blokkeres (block) i kalkulatoren og senere i sales engine.
      </p>
      <div style={{ background: "#0e0e0e", border: "1px solid #2a2a2a", padding: 12, marginBottom: 16, display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
        <label style={{ fontSize: 11 }}>Scope<select data-testid="select-scope" style={inputStyle} value={scope} onChange={(e) => setScope(e.target.value)}><option>tenant</option><option>brand</option><option>category</option><option>product</option></select></label>
        <label style={{ fontSize: 11 }}>Scope-ID (om ikke tenant)<input data-testid="input-scope-id" style={inputStyle} value={scopeId} onChange={(e) => setScopeId(e.target.value)} /></label>
        <label style={{ fontSize: 11 }}>Kanal<select data-testid="select-channel" style={inputStyle} value={channel} onChange={(e) => setChannel(e.target.value)}><option>all</option><option>b2c</option><option>b2b</option><option>subscription</option><option>pos</option></select></label>
        <label style={{ fontSize: 11 }}>Fulfillment<select data-testid="select-fulfillment" style={inputStyle} value={fulfillment} onChange={(e) => setFulfillment(e.target.value)}><option>all</option><option>own_warehouse</option><option>third_party_3pl</option><option>dropship</option><option>cross_dock</option></select></label>
        <label style={{ fontSize: 11 }}>Min margin (%)<input data-testid="input-min-margin" style={inputStyle} value={minMarginPct} onChange={(e) => setMinMarginPct(e.target.value)} /></label>
        <label style={{ fontSize: 11 }}>Min pris (kr)<input data-testid="input-min-price" style={inputStyle} value={minPriceKr} onChange={(e) => setMinPriceKr(e.target.value)} /></label>
        <label style={{ fontSize: 11 }}>Alvorlighet<select data-testid="select-severity" style={inputStyle} value={severity} onChange={(e) => setSeverity(e.target.value)}><option>warn</option><option>block</option></select></label>
        <label style={{ fontSize: 11 }}>Notat<input data-testid="input-notes" style={inputStyle} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        <button data-testid="button-create" onClick={() => create.mutate()} disabled={create.isPending} style={{ gridColumn: "span 4", padding: 8, background: "#d4af37", color: "#000", border: "none", borderRadius: 4, fontWeight: 600, cursor: "pointer" }}>
          {create.isPending ? "Lagrer…" : "Legg til regel"}
        </button>
      </div>
      <div style={{ background: "#0e0e0e", border: "1px solid #2a2a2a" }}>
        <div style={{ ...cell, display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr 1fr 1fr 60px", color: "#888" }}>
          <span>Scope</span><span>Kanal</span><span>Ful.</span><span>Min margin</span><span>Min pris</span><span>Alvor</span><span></span>
        </div>
        {list.data?.rules?.map((r) => (
          <div key={r.id} data-testid={`row-rule-${r.id}`} style={{ ...cell, display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr 1fr 1fr 60px" }}>
            <span>{r.scope}{r.scopeId ? ` ${r.scopeId.slice(0, 8)}` : ""}</span>
            <span>{r.channel}</span><span>{r.fulfillmentMethod}</span>
            <span>{r.minMarginPct ?? "—"}</span>
            <span>{r.minPriceOre != null ? `${(r.minPriceOre / 100).toFixed(2)} kr` : "—"}</span>
            <span>{r.severity}</span>
            <button data-testid={`button-delete-${r.id}`} onClick={() => del.mutate(r.id)} style={{ background: "#311", color: "#f88", border: "1px solid #533", borderRadius: 4, cursor: "pointer", fontSize: 11 }}>Slett</button>
          </div>
        ))}
      </div>
    </div>
  );
}
