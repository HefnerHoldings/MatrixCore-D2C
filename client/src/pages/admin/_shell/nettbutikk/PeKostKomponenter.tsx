// Task #2372 — Vedlikehold av kost-komponenter (Lønnsomhetsmotor Fase 1).
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";

interface Component {
  id: string;
  productId: string | null;
  brandId: string | null;
  categoryId: string | null;
  componentType: string;
  channel: string;
  fulfillmentMethod: string;
  cycleIndex: number | null;
  cycleIndexMin: number | null;
  cycleIndexMax: number | null;
  amountOre: number | null;
  amountPct: string | null;
  source: string;
  notes: string | null;
}

const TYPES = ["cogs", "fulfillment", "shipping", "psp_fee", "fixed_overhead", "marketing_attribution", "tax_offset", "discount_provision", "platform_fee"];

const inputStyle: React.CSSProperties = { background: "#111", color: "#eee", border: "1px solid #444", padding: "6px 8px", borderRadius: 4, width: "100%" };
const cell: React.CSSProperties = { padding: "6px 10px", borderBottom: "1px solid #2a2a2a", fontSize: 12 };

export default function PeKostKomponenter() {
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: ["pe-cost-components"],
    queryFn: async () => (await apiRequest("GET", "/api/admin/profit-engine/cost-components")).json() as Promise<{ components: Component[] }>,
  });

  const [productId, setProductId] = useState("");
  const [componentType, setComponentType] = useState("cogs");
  const [channel, setChannel] = useState("all");
  const [fulfillment, setFulfillment] = useState("all");
  const [amountKr, setAmountKr] = useState("");
  const [amountPct, setAmountPct] = useState("");
  const [cycleIndex, setCycleIndex] = useState("");
  const [notes, setNotes] = useState("");

  const create = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = {
        componentType, channel, fulfillmentMethod: fulfillment, source: "manual", notes: notes || null,
      };
      if (productId) body.productId = productId;
      if (cycleIndex) body.cycleIndex = parseInt(cycleIndex, 10);
      if (amountKr) body.amountOre = Math.round(Number(amountKr) * 100);
      else if (amountPct) body.amountPct = amountPct;
      const res = await apiRequest("POST", "/api/admin/profit-engine/cost-components", body);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["pe-cost-components"] });
      setAmountKr(""); setAmountPct(""); setNotes("");
    },
  });

  const del = useMutation({
    mutationFn: async (id: string) => (await apiRequest("DELETE", `/api/admin/profit-engine/cost-components/${id}`)).json(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["pe-cost-components"] }),
  });

  return (
    <div className="admin-nerve-scope" style={{ padding: 24 }} data-testid="page-pe-kost-komponenter">
      <h1 style={{ fontSize: 24, marginBottom: 4 }}>Kost-komponenter</h1>
      <p style={{ color: "#aaa", marginBottom: 16 }}>
        Pleier alle kost-ledd som inngår i lønnsomhets-beregningen. Bruk produkt-, kategori- eller brand-scope.
        Mer spesifikk match vinner. Beløp i kroner; bruk enten beløp eller prosent.
      </p>

      <div style={{ background: "#0e0e0e", border: "1px solid #2a2a2a", padding: 12, marginBottom: 16, display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
        <label style={{ fontSize: 11 }}>Produkt-ID (valgfri)<input data-testid="input-product-id" style={inputStyle} value={productId} onChange={(e) => setProductId(e.target.value)} /></label>
        <label style={{ fontSize: 11 }}>Type<select data-testid="select-type" style={inputStyle} value={componentType} onChange={(e) => setComponentType(e.target.value)}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
        <label style={{ fontSize: 11 }}>Kanal<select data-testid="select-channel" style={inputStyle} value={channel} onChange={(e) => setChannel(e.target.value)}><option>all</option><option>b2c</option><option>b2b</option><option>subscription</option><option>pos</option></select></label>
        <label style={{ fontSize: 11 }}>Fulfillment<select data-testid="select-fulfillment" style={inputStyle} value={fulfillment} onChange={(e) => setFulfillment(e.target.value)}><option>all</option><option>own_warehouse</option><option>third_party_3pl</option><option>dropship</option><option>cross_dock</option></select></label>
        <label style={{ fontSize: 11 }}>Beløp (kr)<input data-testid="input-amount-kr" style={inputStyle} value={amountKr} onChange={(e) => setAmountKr(e.target.value)} /></label>
        <label style={{ fontSize: 11 }}>Eller prosent<input data-testid="input-amount-pct" style={inputStyle} value={amountPct} onChange={(e) => setAmountPct(e.target.value)} /></label>
        <label style={{ fontSize: 11 }}>Sykel-indeks<input data-testid="input-cycle" style={inputStyle} value={cycleIndex} onChange={(e) => setCycleIndex(e.target.value)} /></label>
        <label style={{ fontSize: 11 }}>Notat<input data-testid="input-notes" style={inputStyle} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        <button data-testid="button-create" onClick={() => create.mutate()} disabled={create.isPending} style={{ gridColumn: "span 4", padding: 8, background: "#d4af37", color: "#000", border: "none", borderRadius: 4, fontWeight: 600, cursor: "pointer" }}>
          {create.isPending ? "Lagrer…" : "Legg til komponent"}
        </button>
      </div>

      <div style={{ background: "#0e0e0e", border: "1px solid #2a2a2a" }}>
        <div style={{ ...cell, display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr 1fr 60px", color: "#888" }}>
          <span>Type</span><span>Scope</span><span>Kanal/Ful.</span><span>Beløp</span><span>Sykel</span><span></span>
        </div>
        {list.data?.components?.map((c) => (
          <div key={c.id} data-testid={`row-component-${c.id}`} style={{ ...cell, display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr 1fr 60px" }}>
            <span>{c.componentType}</span>
            <span>{c.productId ? `produkt ${c.productId.slice(0, 8)}` : c.brandId ? `brand ${c.brandId.slice(0, 8)}` : c.categoryId ? `kat ${c.categoryId.slice(0, 8)}` : "tenant"}</span>
            <span>{c.channel}/{c.fulfillmentMethod}</span>
            <span>{c.amountOre != null ? `${(c.amountOre / 100).toFixed(2)} kr` : c.amountPct != null ? `${c.amountPct} %` : "—"}</span>
            <span>{c.cycleIndex ?? (c.cycleIndexMin ? `${c.cycleIndexMin}+` : "—")}</span>
            <button data-testid={`button-delete-${c.id}`} onClick={() => del.mutate(c.id)} style={{ background: "#311", color: "#f88", border: "1px solid #533", borderRadius: 4, cursor: "pointer", fontSize: 11 }}>Slett</button>
          </div>
        ))}
      </div>
    </div>
  );
}
