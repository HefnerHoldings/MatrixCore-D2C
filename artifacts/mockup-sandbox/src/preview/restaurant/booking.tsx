import { useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { SideSkall } from "../sider/_skall";
import { SAL_BORD, MENY, TIDS_SPOR, type Bord } from "./_data";

const PANEL: CSSProperties = {
  background: "white",
  borderRadius: 12,
  padding: 18,
  boxShadow: "0 1px 3px rgba(15,23,42,0.08)",
};

const STATUS_FARGE: Record<string, string> = {
  ledig: "#16a34a",
  reservert: "#94a3b8",
  valgt: "#2563eb",
};

function formatOre(ore: number): string {
  return `${(ore / 100).toLocaleString("nb-NO")} kr`;
}

function MiniBord({ b, valgt, onClick }: { b: Bord; valgt: boolean; onClick: () => void }) {
  const ledig = b.status !== "reservert";
  const farge = !ledig ? STATUS_FARGE.reservert : valgt ? STATUS_FARGE.valgt : STATUS_FARGE.ledig;
  const base: CSSProperties = {
    position: "absolute",
    left: `${b.x}%`,
    top: `${b.y}%`,
    background: farge,
    color: "white",
    fontWeight: 600,
    fontSize: 11,
    border: "none",
    cursor: ledig ? "pointer" : "not-allowed",
    opacity: ledig ? 1 : 0.55,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    boxShadow: valgt ? "0 0 0 3px #bfdbfe" : "0 1px 3px rgba(0,0,0,0.15)",
  };
  const dim =
    b.form === "rund"
      ? { width: 52 + (b.seter - 2) * 5, height: 52 + (b.seter - 2) * 5, borderRadius: "50%" as const }
      : b.form === "kvadrat"
        ? { width: 50 + (b.seter - 2) * 3, height: 50 + (b.seter - 2) * 3, borderRadius: 4 }
        : { width: 80 + (b.seter - 4) * 10, height: 46, borderRadius: 4 };
  return (
    <button data-testid={`button-velg-bord-${b.id}`} disabled={!ledig} onClick={onClick} style={{ ...base, ...dim }}>
      <span>{b.navn}</span>
      <span style={{ opacity: 0.85, fontSize: 10 }}>{b.seter}p</span>
    </button>
  );
}

export default function Preview() {
  const [dato] = useState("Lør 23. mai 2026");
  const [tid, setTid] = useState("19:00");
  const [sittetid, setSittetid] = useState(120);
  const [antall, setAntall] = useState(4);
  const [bordId, setBordId] = useState<string | null>("b3");
  const [bestillinger, setBestillinger] = useState<Record<string, number>>({ m1: 2, m3: 2, m4: 2, m9: 1 });

  const aktuelleBord = useMemo(
    () => SAL_BORD.filter((b) => b.seter >= antall || b.seter >= antall - 1),
    [antall],
  );
  const valgtBord = SAL_BORD.find((b) => b.id === bordId);

  function endre(id: string, delta: number): void {
    setBestillinger((prev) => {
      const ny = Math.max(0, (prev[id] ?? 0) + delta);
      const out = { ...prev, [id]: ny };
      if (ny === 0) delete out[id];
      return out;
    });
  }

  const meny_subtotal = Object.entries(bestillinger).reduce((s, [id, n]) => {
    const r = MENY.find((m) => m.id === id);
    return s + (r ? r.pris * n : 0);
  }, 0);

  const kategorier: Array<["forrett" | "hovedrett" | "dessert" | "drikke", string]> = [
    ["forrett", "Forretter"],
    ["hovedrett", "Hovedretter"],
    ["dessert", "Desserter"],
    ["drikke", "Drikke"],
  ];

  return (
    <SideSkall
      side="restaurant / booking (storefront)"
      beskrivelse="Velg dato + sittetid → bord i sal-plan → forhåndsbestill fra meny"
    >
      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: 16 }}>
        <div style={{ display: "grid", gap: 16 }}>
          <div style={PANEL}>
            <h3 style={{ margin: 0, marginBottom: 12, fontSize: 16 }}>1. Når kommer dere?</h3>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12, marginBottom: 14 }}>
              <div>
                <label style={{ fontSize: 12, color: "#64748b" }}>Dato</label>
                <div style={{ padding: "10px 12px", border: "1px solid #cbd5e1", borderRadius: 8, marginTop: 4, fontWeight: 500 }}>{dato}</div>
              </div>
              <div>
                <label style={{ fontSize: 12, color: "#64748b" }}>Antall gjester</label>
                <select
                  data-testid="select-antall"
                  value={antall}
                  onChange={(e) => setAntall(Number(e.target.value))}
                  style={{ width: "100%", padding: "10px 12px", border: "1px solid #cbd5e1", borderRadius: 8, marginTop: 4, fontWeight: 500 }}
                >
                  {[2, 3, 4, 5, 6, 8].map((n) => (
                    <option key={n} value={n}>
                      {n} personer
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label style={{ fontSize: 12, color: "#64748b" }}>Sittetid</label>
                <select
                  data-testid="select-sittetid"
                  value={sittetid}
                  onChange={(e) => setSittetid(Number(e.target.value))}
                  style={{ width: "100%", padding: "10px 12px", border: "1px solid #cbd5e1", borderRadius: 8, marginTop: 4, fontWeight: 500 }}
                >
                  <option value={90}>1t 30min</option>
                  <option value={120}>2t</option>
                  <option value={150}>2t 30min</option>
                  <option value={180}>3t</option>
                </select>
              </div>
            </div>
            <div style={{ fontSize: 12, color: "#64748b", marginBottom: 6 }}>Ankomst-tid</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {TIDS_SPOR.map((t) => {
                const aktiv = t === tid;
                const lukket = t === "20:30" || t === "21:00";
                return (
                  <button
                    key={t}
                    data-testid={`button-tid-${t.replace(":", "")}`}
                    disabled={lukket}
                    onClick={() => setTid(t)}
                    style={{
                      padding: "8px 12px",
                      borderRadius: 999,
                      border: aktiv ? "2px solid #2563eb" : "1px solid #cbd5e1",
                      background: aktiv ? "#dbeafe" : lukket ? "#f1f5f9" : "white",
                      color: lukket ? "#94a3b8" : "#0f172a",
                      fontWeight: 500,
                      cursor: lukket ? "not-allowed" : "pointer",
                      textDecoration: lukket ? "line-through" : "none",
                    }}
                  >
                    {t}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={PANEL}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 12, alignItems: "center" }}>
              <h3 style={{ margin: 0, fontSize: 16 }}>2. Velg bord</h3>
              <span style={{ fontSize: 12, color: "#64748b" }}>
                Grønn = ledig · Grå = opptatt · Blå = ditt valg
              </span>
            </div>
            <div
              style={{
                position: "relative",
                width: "100%",
                height: 360,
                background: "#f8fafc",
                border: "1px dashed #cbd5e1",
                borderRadius: 10,
                overflow: "hidden",
              }}
              data-testid="canvas-bord-velger"
            >
              {aktuelleBord.map((b) => (
                <MiniBord key={b.id} b={b} valgt={b.id === bordId} onClick={() => setBordId(b.id)} />
              ))}
            </div>
            {valgtBord && (
              <div style={{ marginTop: 10, fontSize: 13, color: "#0f172a" }} data-testid="text-bord-valg">
                Valgt: <strong>Bord {valgtBord.navn}</strong> ({valgtBord.seter} plasser · {valgtBord.form})
              </div>
            )}
          </div>

          <div style={PANEL}>
            <h3 style={{ margin: 0, marginBottom: 4, fontSize: 16 }}>3. Forhåndsbestill fra meny</h3>
            <p style={{ margin: 0, marginBottom: 14, fontSize: 13, color: "#64748b" }}>
              Kjøkkenet får retter klare til ankomst — sparer ventetid.
            </p>
            {kategorier.map(([kat, tittel]) => (
              <div key={kat} style={{ marginBottom: 16 }}>
                <h4 style={{ margin: 0, marginBottom: 8, fontSize: 13, textTransform: "uppercase", letterSpacing: 0.5, color: "#475569" }}>
                  {tittel}
                </h4>
                <div style={{ display: "grid", gap: 8 }}>
                  {MENY.filter((m) => m.kategori === kat).map((r) => {
                    const n = bestillinger[r.id] ?? 0;
                    return (
                      <div
                        key={r.id}
                        data-testid={`row-rett-${r.id}`}
                        style={{
                          display: "grid",
                          gridTemplateColumns: "1fr auto auto",
                          gap: 12,
                          alignItems: "center",
                          padding: "10px 12px",
                          background: n > 0 ? "#eff6ff" : "#f8fafc",
                          borderRadius: 8,
                          border: n > 0 ? "1px solid #bfdbfe" : "1px solid transparent",
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 14 }}>{r.navn}</div>
                          <div style={{ fontSize: 12, color: "#64748b" }}>
                            {r.beskrivelse}
                            {r.allergener && (
                              <span style={{ marginLeft: 8, fontSize: 10, color: "#94a3b8" }}>
                                · allergener: {r.allergener.join(", ")}
                              </span>
                            )}
                          </div>
                        </div>
                        <div style={{ fontWeight: 600, fontSize: 14, color: "#0f172a" }}>{formatOre(r.pris)}</div>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <button
                            data-testid={`button-minus-${r.id}`}
                            onClick={() => endre(r.id, -1)}
                            disabled={n === 0}
                            style={{ width: 28, height: 28, borderRadius: "50%", border: "1px solid #cbd5e1", background: "white", cursor: n === 0 ? "not-allowed" : "pointer", opacity: n === 0 ? 0.4 : 1 }}
                          >
                            −
                          </button>
                          <span data-testid={`text-antall-${r.id}`} style={{ minWidth: 18, textAlign: "center", fontWeight: 600 }}>{n}</span>
                          <button
                            data-testid={`button-pluss-${r.id}`}
                            onClick={() => endre(r.id, 1)}
                            style={{ width: 28, height: 28, borderRadius: "50%", border: "1px solid #cbd5e1", background: "white", cursor: "pointer" }}
                          >
                            +
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>

        <aside style={{ ...PANEL, position: "sticky", top: 16, alignSelf: "start" }} data-testid="panel-oppsummering">
          <h3 style={{ margin: 0, marginBottom: 12, fontSize: 16 }}>Din booking</h3>
          <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 12px", margin: 0, fontSize: 13 }}>
            <dt style={{ color: "#64748b" }}>Dato</dt>
            <dd style={{ margin: 0, fontWeight: 500 }}>{dato}</dd>
            <dt style={{ color: "#64748b" }}>Ankomst</dt>
            <dd style={{ margin: 0, fontWeight: 500 }}>kl {tid}</dd>
            <dt style={{ color: "#64748b" }}>Sittetid</dt>
            <dd style={{ margin: 0, fontWeight: 500 }}>{sittetid} min</dd>
            <dt style={{ color: "#64748b" }}>Gjester</dt>
            <dd style={{ margin: 0, fontWeight: 500 }}>{antall} personer</dd>
            <dt style={{ color: "#64748b" }}>Bord</dt>
            <dd style={{ margin: 0, fontWeight: 500 }}>{valgtBord ? `Bord ${valgtBord.navn}` : "Ikke valgt"}</dd>
          </dl>

          <hr style={{ margin: "16px 0", border: 0, borderTop: "1px solid #e2e8f0" }} />

          <h4 style={{ margin: 0, marginBottom: 8, fontSize: 13, textTransform: "uppercase", letterSpacing: 0.5, color: "#475569" }}>
            Forhåndsbestilte retter
          </h4>
          {Object.keys(bestillinger).length === 0 ? (
            <p style={{ margin: 0, fontSize: 13, color: "#64748b" }}>Ingen retter valgt enda.</p>
          ) : (
            <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 6, fontSize: 13 }}>
              {Object.entries(bestillinger).map(([id, n]) => {
                const r = MENY.find((m) => m.id === id);
                if (!r) return null;
                return (
                  <li key={id} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <span>
                      <strong>{n}×</strong> {r.navn}
                    </span>
                    <span style={{ color: "#475569" }}>{formatOre(r.pris * n)}</span>
                  </li>
                );
              })}
            </ul>
          )}

          <hr style={{ margin: "16px 0", border: 0, borderTop: "1px solid #e2e8f0" }} />

          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}>
            <span style={{ color: "#475569" }}>Forhåndsbestilling</span>
            <strong data-testid="text-subtotal">{formatOre(meny_subtotal)}</strong>
          </div>
          <div style={{ fontSize: 11, color: "#64748b", marginTop: 4 }}>
            Restaurant-besøk og drikke ut over forhåndsbestilling betales på stedet.
          </div>

          <button
            data-testid="button-bekreft-booking"
            style={{
              marginTop: 16,
              width: "100%",
              padding: "12px",
              background: "#0f172a",
              color: "white",
              border: "none",
              borderRadius: 10,
              fontWeight: 600,
              fontSize: 15,
              cursor: "pointer",
            }}
          >
            Bekreft booking
          </button>
          <button
            data-testid="button-bestill-uten-meny"
            style={{
              marginTop: 8,
              width: "100%",
              padding: "10px",
              background: "white",
              color: "#475569",
              border: "1px solid #cbd5e1",
              borderRadius: 10,
              fontWeight: 500,
              cursor: "pointer",
            }}
          >
            Hopp over meny, bestill kun bord
          </button>
        </aside>
      </div>
    </SideSkall>
  );
}
