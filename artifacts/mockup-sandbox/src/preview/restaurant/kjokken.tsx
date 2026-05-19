import { useState } from "react";
import type { CSSProperties } from "react";
import { SideSkall } from "../sider/_skall";
import { MENY } from "./_data";

interface BookingOrdre {
  id: string;
  bord: string;
  gjester: number;
  ankomst: string;
  status: "venter" | "i_gang" | "klar" | "servert";
  retter: { rettId: string; antall: number; notat?: string }[];
}

const ORDRER_INIT: BookingOrdre[] = [
  {
    id: "b-118",
    bord: "3",
    gjester: 4,
    ankomst: "18:30",
    status: "i_gang",
    retter: [
      { rettId: "m1", antall: 2 },
      { rettId: "m2", antall: 2 },
      { rettId: "m3", antall: 2 },
      { rettId: "m4", antall: 2, notat: "Glutenfri" },
    ],
  },
  {
    id: "b-119",
    bord: "7",
    gjester: 6,
    ankomst: "19:00",
    status: "venter",
    retter: [
      { rettId: "m1", antall: 3 },
      { rettId: "m3", antall: 3 },
      { rettId: "m5", antall: 3 },
      { rettId: "m9", antall: 2 },
    ],
  },
  {
    id: "b-120",
    bord: "8",
    gjester: 8,
    ankomst: "19:00",
    status: "venter",
    retter: [
      { rettId: "m2", antall: 4 },
      { rettId: "m4", antall: 4 },
      { rettId: "m5", antall: 4 },
      { rettId: "m6", antall: 6 },
    ],
  },
  {
    id: "b-121",
    bord: "5",
    gjester: 4,
    ankomst: "19:30",
    status: "venter",
    retter: [
      { rettId: "m1", antall: 2, notat: "Uten fennikel" },
      { rettId: "m3", antall: 4 },
      { rettId: "m7", antall: 2 },
    ],
  },
  {
    id: "b-122",
    bord: "4",
    gjester: 4,
    ankomst: "20:00",
    status: "venter",
    retter: [
      { rettId: "m2", antall: 2 },
      { rettId: "m4", antall: 4 },
      { rettId: "m6", antall: 4 },
    ],
  },
];

const STATUS_LABEL: Record<BookingOrdre["status"], { txt: string; bg: string }> = {
  venter: { txt: "Venter", bg: "#64748b" },
  i_gang: { txt: "I gang", bg: "#f59e0b" },
  klar: { txt: "Klar til servering", bg: "#16a34a" },
  servert: { txt: "Servert", bg: "#94a3b8" },
};

const PANEL: CSSProperties = {
  background: "white",
  borderRadius: 12,
  padding: 14,
  boxShadow: "0 1px 3px rgba(15,23,42,0.08)",
};

function nesteStatus(s: BookingOrdre["status"]): BookingOrdre["status"] {
  if (s === "venter") return "i_gang";
  if (s === "i_gang") return "klar";
  if (s === "klar") return "servert";
  return "servert";
}

export default function Preview() {
  const [ordrer, setOrdrer] = useState<BookingOrdre[]>(ORDRER_INIT);

  function avansere(id: string): void {
    setOrdrer((prev) => prev.map((o) => (o.id === id ? { ...o, status: nesteStatus(o.status) } : o)));
  }

  const grupper: Record<string, BookingOrdre[]> = {};
  for (const o of ordrer) {
    (grupper[o.ankomst] ??= []).push(o);
  }
  const tider = Object.keys(grupper).sort();

  const aggMengde: Record<string, number> = {};
  for (const o of ordrer) {
    if (o.status === "servert") continue;
    for (const r of o.retter) {
      aggMengde[r.rettId] = (aggMengde[r.rettId] ?? 0) + r.antall;
    }
  }

  return (
    <SideSkall
      side="restaurant / kjøkken-skjerm"
      beskrivelse="Forhåndsbestilte retter gruppert per ankomst-tid + aggregert mise-en-place"
    >
      <div style={{ display: "grid", gridTemplateColumns: "1fr 280px", gap: 16 }}>
        <div style={{ display: "grid", gap: 14 }}>
          {tider.map((tid) => (
            <section key={tid} data-testid={`section-tid-${tid.replace(":", "")}`}>
              <div style={{ display: "flex", alignItems: "baseline", gap: 12, marginBottom: 8 }}>
                <h2 style={{ margin: 0, fontSize: 22, color: "#0f172a" }}>kl {tid}</h2>
                <span style={{ fontSize: 12, color: "#64748b" }}>
                  {grupper[tid].length} booking · {grupper[tid].reduce((s, o) => s + o.gjester, 0)} gjester
                </span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 12 }}>
                {grupper[tid].map((o) => {
                  const st = STATUS_LABEL[o.status];
                  return (
                    <article
                      key={o.id}
                      data-testid={`card-ordre-${o.id}`}
                      style={{
                        ...PANEL,
                        borderLeft: `5px solid ${st.bg}`,
                        opacity: o.status === "servert" ? 0.6 : 1,
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                        <div>
                          <strong style={{ fontSize: 18 }}>Bord {o.bord}</strong>
                          <span style={{ marginLeft: 8, fontSize: 12, color: "#64748b" }}>{o.gjester} gj. · #{o.id}</span>
                        </div>
                        <span
                          style={{
                            background: st.bg,
                            color: "white",
                            padding: "3px 10px",
                            borderRadius: 999,
                            fontSize: 11,
                            fontWeight: 600,
                            textTransform: "uppercase",
                            letterSpacing: 0.4,
                          }}
                        >
                          {st.txt}
                        </span>
                      </div>
                      <ul style={{ listStyle: "none", padding: 0, margin: "0 0 10px 0", display: "grid", gap: 4, fontSize: 13 }}>
                        {o.retter.map((r, i) => {
                          const meny = MENY.find((m) => m.id === r.rettId);
                          if (!meny) return null;
                          return (
                            <li key={i} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                              <span>
                                <strong>{r.antall}×</strong> {meny.navn}
                                {r.notat && (
                                  <span style={{ marginLeft: 6, background: "#fef3c7", color: "#92400e", fontSize: 10, padding: "1px 6px", borderRadius: 999 }}>
                                    {r.notat}
                                  </span>
                                )}
                              </span>
                              <span style={{ color: "#94a3b8", fontSize: 11, textTransform: "uppercase" }}>{meny.kategori}</span>
                            </li>
                          );
                        })}
                      </ul>
                      {o.status !== "servert" && (
                        <button
                          data-testid={`button-avanser-${o.id}`}
                          onClick={() => avansere(o.id)}
                          style={{
                            width: "100%",
                            padding: "8px",
                            background: "#0f172a",
                            color: "white",
                            border: "none",
                            borderRadius: 8,
                            fontWeight: 600,
                            cursor: "pointer",
                            fontSize: 13,
                          }}
                        >
                          Marker som «{STATUS_LABEL[nesteStatus(o.status)].txt}»
                        </button>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>

        <aside style={{ ...PANEL, position: "sticky", top: 16, alignSelf: "start" }} data-testid="panel-mise-en-place">
          <h3 style={{ margin: 0, marginBottom: 12, fontSize: 15, textTransform: "uppercase", letterSpacing: 0.5, color: "#475569" }}>
            Mise en place — i kveld
          </h3>
          <p style={{ margin: 0, marginBottom: 12, fontSize: 12, color: "#64748b" }}>
            Aggregert antall fra alle aktive forhåndsbestillinger.
          </p>
          <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
            {Object.entries(aggMengde)
              .sort(([, a], [, b]) => b - a)
              .map(([id, n]) => {
                const r = MENY.find((m) => m.id === id);
                if (!r) return null;
                return (
                  <li
                    key={id}
                    data-testid={`row-mise-${id}`}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "8px 10px",
                      background: "#f8fafc",
                      borderRadius: 8,
                      fontSize: 13,
                    }}
                  >
                    <span>
                      <span style={{ color: "#94a3b8", fontSize: 10, textTransform: "uppercase", marginRight: 6 }}>{r.kategori}</span>
                      {r.navn}
                    </span>
                    <strong style={{ fontSize: 16, color: "#0f172a" }}>{n}</strong>
                  </li>
                );
              })}
          </ul>
        </aside>
      </div>
    </SideSkall>
  );
}
