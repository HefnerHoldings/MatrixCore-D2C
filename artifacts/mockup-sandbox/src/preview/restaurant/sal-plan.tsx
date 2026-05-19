import { useState } from "react";
import type { CSSProperties } from "react";
import { SideSkall } from "../sider/_skall";
import { SAL_BORD, type Bord, type BordForm } from "./_data";

const PANEL: CSSProperties = {
  background: "white",
  borderRadius: 12,
  padding: 16,
  boxShadow: "0 1px 3px rgba(15,23,42,0.08)",
};

const SAL_BG: CSSProperties = {
  position: "relative",
  width: "100%",
  height: 480,
  background:
    "repeating-linear-gradient(0deg, #f8fafc 0, #f8fafc 39px, #e2e8f0 39px, #e2e8f0 40px)," +
    "repeating-linear-gradient(90deg, #f8fafc 0, #f8fafc 39px, #e2e8f0 39px, #e2e8f0 40px)",
  border: "2px dashed #94a3b8",
  borderRadius: 12,
  overflow: "hidden",
};

const STATUS_FARGE: Record<string, string> = {
  ledig: "#16a34a",
  reservert: "#dc2626",
  valgt: "#2563eb",
};

function bordStyle(b: Bord, valgt: boolean): CSSProperties {
  const base: CSSProperties = {
    position: "absolute",
    left: `${b.x}%`,
    top: `${b.y}%`,
    background: valgt ? STATUS_FARGE.valgt : STATUS_FARGE[b.status ?? "ledig"],
    color: "white",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    fontSize: 11,
    fontWeight: 600,
    cursor: "pointer",
    boxShadow: valgt ? "0 0 0 3px #93c5fd" : "0 2px 4px rgba(0,0,0,0.15)",
    transition: "all 0.15s",
  };
  const seterTxt = `${b.seter}p`;
  if (b.form === "rund") {
    const d = 60 + (b.seter - 2) * 6;
    return { ...base, width: d, height: d, borderRadius: "50%" };
  }
  if (b.form === "kvadrat") {
    const d = 56 + (b.seter - 2) * 4;
    return { ...base, width: d, height: d, borderRadius: 6 };
  }
  return { ...base, width: 90 + (b.seter - 4) * 12, height: 56, borderRadius: 6, fontSize: 12, paddingBottom: 2 };
}

function FormKnapp({
  form,
  aktiv,
  onClick,
  children,
}: {
  form: BordForm;
  aktiv: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      data-testid={`button-form-${form}`}
      onClick={onClick}
      style={{
        padding: "8px 12px",
        borderRadius: 8,
        border: aktiv ? "2px solid #2563eb" : "1px solid #cbd5e1",
        background: aktiv ? "#dbeafe" : "white",
        color: "#0f172a",
        fontWeight: 500,
        cursor: "pointer",
      }}
    >
      {children}
    </button>
  );
}

export default function Preview() {
  const [valgteForm, setValgteForm] = useState<BordForm>("rund");
  const [valgtBord, setValgtBord] = useState<string | null>("b3");
  const [seter, setSeter] = useState(4);

  const valgt = SAL_BORD.find((b) => b.id === valgtBord);

  return (
    <SideSkall
      side="restaurant / sal-plan (admin)"
      beskrivelse="Tegne sal-plan: form (rund / rektangel / kvadrat), plass-antall, plassering"
    >
      <div style={{ display: "grid", gridTemplateColumns: "260px 1fr 280px", gap: 16 }}>
        <aside style={PANEL} data-testid="panel-verktoy">
          <h3 style={{ margin: 0, marginBottom: 12, fontSize: 14, textTransform: "uppercase", letterSpacing: 0.5, color: "#475569" }}>
            Legg til bord
          </h3>
          <div style={{ display: "grid", gap: 8, marginBottom: 16 }}>
            <FormKnapp form="rund" aktiv={valgteForm === "rund"} onClick={() => setValgteForm("rund")}>
              Rundt bord
            </FormKnapp>
            <FormKnapp form="rektangel" aktiv={valgteForm === "rektangel"} onClick={() => setValgteForm("rektangel")}>
              Rektangulært
            </FormKnapp>
            <FormKnapp form="kvadrat" aktiv={valgteForm === "kvadrat"} onClick={() => setValgteForm("kvadrat")}>
              Kvadratisk
            </FormKnapp>
          </div>
          <label style={{ fontSize: 13, color: "#475569", display: "block", marginBottom: 6 }}>
            Plass-antall: <strong>{seter}</strong>
          </label>
          <input
            data-testid="input-seter"
            type="range"
            min={1}
            max={12}
            value={seter}
            onChange={(e) => setSeter(Number(e.target.value))}
            style={{ width: "100%" }}
          />
          <button
            data-testid="button-legg-til-bord"
            style={{
              marginTop: 12,
              width: "100%",
              padding: "10px",
              background: "#0f172a",
              color: "white",
              border: "none",
              borderRadius: 8,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            + Plasser i sal
          </button>
          <hr style={{ margin: "16px 0", border: 0, borderTop: "1px solid #e2e8f0" }} />
          <h4 style={{ margin: 0, marginBottom: 8, fontSize: 12, color: "#475569" }}>Status-fargekoder</h4>
          <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 6, fontSize: 12 }}>
            {Object.entries(STATUS_FARGE).map(([k, v]) => (
              <li key={k} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ width: 12, height: 12, background: v, borderRadius: 3, display: "inline-block" }} />
                <span style={{ textTransform: "capitalize" }}>{k}</span>
              </li>
            ))}
          </ul>
        </aside>

        <div style={PANEL}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <div>
              <strong style={{ fontSize: 15 }}>Hovedsal — 1. etasje</strong>
              <div style={{ fontSize: 12, color: "#64748b" }}>
                {SAL_BORD.length} bord · {SAL_BORD.reduce((s, b) => s + b.seter, 0)} sitteplasser totalt
              </div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button data-testid="button-lagre-layout" style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid #cbd5e1", background: "white", cursor: "pointer", fontWeight: 500 }}>
                Lagre layout
              </button>
              <button data-testid="button-publiser-layout" style={{ padding: "8px 14px", borderRadius: 8, border: "none", background: "#16a34a", color: "white", cursor: "pointer", fontWeight: 600 }}>
                Publiser
              </button>
            </div>
          </div>
          <div style={SAL_BG} data-testid="canvas-sal-plan">
            {SAL_BORD.map((b) => (
              <button
                key={b.id}
                data-testid={`button-bord-${b.id}`}
                onClick={() => setValgtBord(b.id)}
                style={bordStyle(b, b.id === valgtBord)}
                title={`Bord ${b.navn} · ${b.seter} plasser · ${b.status}`}
              >
                <span style={{ fontSize: 13 }}>{b.navn}</span>
                <span style={{ opacity: 0.85 }}>{b.seter}p</span>
              </button>
            ))}
            <div
              style={{
                position: "absolute",
                left: 8,
                bottom: 8,
                background: "rgba(15,23,42,0.85)",
                color: "white",
                padding: "4px 10px",
                borderRadius: 999,
                fontSize: 11,
              }}
            >
              Drag-and-drop · Klikk for detaljer
            </div>
          </div>
        </div>

        <aside style={PANEL} data-testid="panel-detaljer">
          <h3 style={{ margin: 0, marginBottom: 12, fontSize: 14, textTransform: "uppercase", letterSpacing: 0.5, color: "#475569" }}>
            Detaljer
          </h3>
          {valgt ? (
            <div style={{ display: "grid", gap: 10, fontSize: 13 }}>
              <div>
                <div style={{ color: "#64748b", fontSize: 11, textTransform: "uppercase" }}>Bord</div>
                <strong style={{ fontSize: 22 }}>{valgt.navn}</strong>
              </div>
              <div>
                <div style={{ color: "#64748b", fontSize: 11, textTransform: "uppercase" }}>Form</div>
                <div style={{ textTransform: "capitalize" }}>{valgt.form}</div>
              </div>
              <div>
                <div style={{ color: "#64748b", fontSize: 11, textTransform: "uppercase" }}>Plass-antall</div>
                <div>{valgt.seter} personer</div>
              </div>
              <div>
                <div style={{ color: "#64748b", fontSize: 11, textTransform: "uppercase" }}>Status</div>
                <span
                  style={{
                    display: "inline-block",
                    padding: "3px 10px",
                    borderRadius: 999,
                    background: STATUS_FARGE[valgt.status ?? "ledig"],
                    color: "white",
                    fontWeight: 500,
                    textTransform: "capitalize",
                  }}
                >
                  {valgt.status}
                </span>
              </div>
              <hr style={{ border: 0, borderTop: "1px solid #e2e8f0" }} />
              <button data-testid="button-fjern-bord" style={{ padding: "8px", borderRadius: 8, border: "1px solid #fecaca", background: "#fef2f2", color: "#b91c1c", cursor: "pointer", fontWeight: 500 }}>
                Fjern bord
              </button>
            </div>
          ) : (
            <div style={{ color: "#64748b", fontSize: 13 }}>Klikk på et bord i salen for å se detaljer.</div>
          )}
        </aside>
      </div>
    </SideSkall>
  );
}
