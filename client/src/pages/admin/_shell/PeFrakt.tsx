// Task #2372 — Vedlikehold av frakt-rate-cards.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";

interface RateCard {
  id: string;
  carrier: string;
  serviceCode: string;
  destinationZone: string;
  weightMinGrams: number;
  weightMaxGrams: number;
  baseCostOre: number;
  perKgOre: number;
  fuelSurchargePct: string;
  originCountry: string | null;
}

const inputStyle: React.CSSProperties = { background: "#111", color: "#eee", border: "1px solid #444", padding: "6px 8px", borderRadius: 4, width: "100%" };
const cell: React.CSSProperties = { padding: "6px 10px", borderBottom: "1px solid #2a2a2a", fontSize: 12 };

export default function PeFrakt() {
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: ["pe-shipping-rates"],
    queryFn: async () => (await apiRequest("GET", "/api/admin/profit-engine/shipping-rates")).json() as Promise<{ rateCards: RateCard[] }>,
  });

  const [carrier, setCarrier] = useState("postnord");
  const [serviceCode, setServiceCode] = useState("MyPack");
  const [zone, setZone] = useState("NO");
  const [originCountry, setOriginCountry] = useState("NO");
  const [weightMin, setWeightMin] = useState("0");
  const [weightMax, setWeightMax] = useState("5000");
  const [baseKr, setBaseKr] = useState("");
  const [perKgKr, setPerKgKr] = useState("");
  const [fuelPct, setFuelPct] = useState("0");

  const create = useMutation({
    mutationFn: async () => {
      const body = {
        carrier, serviceCode, destinationZone: zone, originCountry,
        weightMinGrams: parseInt(weightMin, 10),
        weightMaxGrams: parseInt(weightMax, 10),
        baseCostOre: Math.round(Number(baseKr || "0") * 100),
        perKgOre: Math.round(Number(perKgKr || "0") * 100),
        fuelSurchargePct: fuelPct,
      };
      return (await apiRequest("POST", "/api/admin/profit-engine/shipping-rates", body)).json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["pe-shipping-rates"] }),
  });

  const del = useMutation({
    mutationFn: async (id: string) => (await apiRequest("DELETE", `/api/admin/profit-engine/shipping-rates/${id}`)).json(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["pe-shipping-rates"] }),
  });

  return (
    <div className="admin-nerve-scope" style={{ padding: 24 }} data-testid="page-pe-frakt">
      <h1 style={{ fontSize: 24, marginBottom: 4 }}>Frakt — rate-cards</h1>
      <p style={{ color: "#aaa", marginBottom: 16 }}>
        Vekt- og sone-baserte frakt-priser. Brukes av kalkulatoren når en frakt-sone oppgis.
      </p>
      <div style={{ background: "#0e0e0e", border: "1px solid #2a2a2a", padding: 12, marginBottom: 16, display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
        <label style={{ fontSize: 11 }}>Fraktselskap<input data-testid="input-carrier" style={inputStyle} value={carrier} onChange={(e) => setCarrier(e.target.value)} /></label>
        <label style={{ fontSize: 11 }}>Tjeneste-kode<input data-testid="input-service" style={inputStyle} value={serviceCode} onChange={(e) => setServiceCode(e.target.value)} /></label>
        <label style={{ fontSize: 11 }}>Sone<input data-testid="input-zone" style={inputStyle} value={zone} onChange={(e) => setZone(e.target.value)} /></label>
        <label style={{ fontSize: 11 }}>Opprinnelse-land<input data-testid="input-origin" style={inputStyle} value={originCountry} onChange={(e) => setOriginCountry(e.target.value)} /></label>
        <label style={{ fontSize: 11 }}>Vekt min (g)<input data-testid="input-weight-min" style={inputStyle} value={weightMin} onChange={(e) => setWeightMin(e.target.value)} /></label>
        <label style={{ fontSize: 11 }}>Vekt maks (g)<input data-testid="input-weight-max" style={inputStyle} value={weightMax} onChange={(e) => setWeightMax(e.target.value)} /></label>
        <label style={{ fontSize: 11 }}>Grunnpris (kr)<input data-testid="input-base" style={inputStyle} value={baseKr} onChange={(e) => setBaseKr(e.target.value)} /></label>
        <label style={{ fontSize: 11 }}>Per kg (kr)<input data-testid="input-per-kg" style={inputStyle} value={perKgKr} onChange={(e) => setPerKgKr(e.target.value)} /></label>
        <label style={{ fontSize: 11 }}>Drivstoff-tillegg (%)<input data-testid="input-fuel" style={inputStyle} value={fuelPct} onChange={(e) => setFuelPct(e.target.value)} /></label>
        <button data-testid="button-create" onClick={() => create.mutate()} disabled={create.isPending} style={{ gridColumn: "span 4", padding: 8, background: "#d4af37", color: "#000", border: "none", borderRadius: 4, fontWeight: 600, cursor: "pointer" }}>
          {create.isPending ? "Lagrer…" : "Legg til rate-card"}
        </button>
      </div>
      <div style={{ background: "#0e0e0e", border: "1px solid #2a2a2a" }}>
        <div style={{ ...cell, display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr 1fr 1fr 60px", color: "#888" }}>
          <span>Fraktselskap</span><span>Tjeneste</span><span>Sone</span><span>Vekt</span><span>Grunnpris</span><span>Per kg</span><span></span>
        </div>
        {list.data?.rateCards?.map((r) => (
          <div key={r.id} data-testid={`row-rate-${r.id}`} style={{ ...cell, display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr 1fr 1fr 60px" }}>
            <span>{r.carrier}</span><span>{r.serviceCode}</span><span>{r.destinationZone}</span>
            <span>{r.weightMinGrams}–{r.weightMaxGrams} g</span>
            <span>{(r.baseCostOre / 100).toFixed(2)} kr</span>
            <span>{(r.perKgOre / 100).toFixed(2)} kr</span>
            <button data-testid={`button-delete-${r.id}`} onClick={() => del.mutate(r.id)} style={{ background: "#311", color: "#f88", border: "1px solid #533", borderRadius: 4, cursor: "pointer", fontSize: 11 }}>Slett</button>
          </div>
        ))}
      </div>
    </div>
  );
}
