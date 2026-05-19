// Task #2372 — Vedlikehold av PSP-gebyr-skjemaer.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";

interface Schedule {
  id: string;
  provider: string;
  scheme: string;
  fixedFeeOre: number;
  percentFee: string;
  minFeeOre: number | null;
  maxFeeOre: number | null;
  currency: string;
}

const inputStyle: React.CSSProperties = { background: "#111", color: "#eee", border: "1px solid #444", padding: "6px 8px", borderRadius: 4, width: "100%" };
const cell: React.CSSProperties = { padding: "6px 10px", borderBottom: "1px solid #2a2a2a", fontSize: 12 };

export default function PePsp() {
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: ["pe-psp-fees"],
    queryFn: async () => (await apiRequest("GET", "/api/admin/profit-engine/psp-fees")).json() as Promise<{ schedules: Schedule[] }>,
  });

  const [provider, setProvider] = useState("stripe");
  const [scheme, setScheme] = useState("card");
  const [fixedKr, setFixedKr] = useState("0");
  const [percent, setPercent] = useState("1.4");
  const [currency, setCurrency] = useState("NOK");

  const create = useMutation({
    mutationFn: async () => {
      const body = {
        provider, scheme, currency,
        fixedFeeOre: Math.round(Number(fixedKr || "0") * 100),
        percentFee: percent,
      };
      return (await apiRequest("POST", "/api/admin/profit-engine/psp-fees", body)).json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["pe-psp-fees"] }),
  });

  const del = useMutation({
    mutationFn: async (id: string) => (await apiRequest("DELETE", `/api/admin/profit-engine/psp-fees/${id}`)).json(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["pe-psp-fees"] }),
  });

  return (
    <div className="admin-nerve-scope" style={{ padding: 24 }} data-testid="page-pe-psp">
      <h1 style={{ fontSize: 24, marginBottom: 4 }}>PSP-gebyrer</h1>
      <p style={{ color: "#aaa", marginBottom: 16 }}>
        Faste + prosent-baserte gebyrer per leverandør (Stripe, Vipps, Klarna). Brukes når kalkulatoren får oppgitt PSP.
      </p>
      <div style={{ background: "#0e0e0e", border: "1px solid #2a2a2a", padding: 12, marginBottom: 16, display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 8 }}>
        <label style={{ fontSize: 11 }}>Leverandør<input data-testid="input-provider" style={inputStyle} value={provider} onChange={(e) => setProvider(e.target.value)} /></label>
        <label style={{ fontSize: 11 }}>Scheme<input data-testid="input-scheme" style={inputStyle} value={scheme} onChange={(e) => setScheme(e.target.value)} /></label>
        <label style={{ fontSize: 11 }}>Fast (kr)<input data-testid="input-fixed" style={inputStyle} value={fixedKr} onChange={(e) => setFixedKr(e.target.value)} /></label>
        <label style={{ fontSize: 11 }}>Prosent<input data-testid="input-percent" style={inputStyle} value={percent} onChange={(e) => setPercent(e.target.value)} /></label>
        <label style={{ fontSize: 11 }}>Valuta<input data-testid="input-currency" style={inputStyle} value={currency} onChange={(e) => setCurrency(e.target.value)} /></label>
        <button data-testid="button-create" onClick={() => create.mutate()} disabled={create.isPending} style={{ gridColumn: "span 5", padding: 8, background: "#d4af37", color: "#000", border: "none", borderRadius: 4, fontWeight: 600, cursor: "pointer" }}>
          {create.isPending ? "Lagrer…" : "Legg til gebyr"}
        </button>
      </div>
      <div style={{ background: "#0e0e0e", border: "1px solid #2a2a2a" }}>
        <div style={{ ...cell, display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr 1fr 60px", color: "#888" }}>
          <span>Leverandør</span><span>Scheme</span><span>Valuta</span><span>Fast</span><span>Prosent</span><span></span>
        </div>
        {list.data?.schedules?.map((s) => (
          <div key={s.id} data-testid={`row-psp-${s.id}`} style={{ ...cell, display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr 1fr 60px" }}>
            <span>{s.provider}</span><span>{s.scheme}</span><span>{s.currency}</span>
            <span>{(s.fixedFeeOre / 100).toFixed(2)} kr</span>
            <span>{s.percentFee} %</span>
            <button data-testid={`button-delete-${s.id}`} onClick={() => del.mutate(s.id)} style={{ background: "#311", color: "#f88", border: "1px solid #533", borderRadius: 4, cursor: "pointer", fontSize: 11 }}>Slett</button>
          </div>
        ))}
      </div>
    </div>
  );
}
