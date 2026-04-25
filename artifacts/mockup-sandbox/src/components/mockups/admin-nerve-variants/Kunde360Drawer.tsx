import { useEscClose } from "./_shell";

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-48 bg-slate-200 rounded" />
          <div className="space-y-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-10 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

type Kpi = { label: string; verdi: string };
type Tag = { navn: string; tone: string };
type Ordre = { id: string; dato: string; belop: string; status: string };
type Hendelse = { ikon: string; tekst: string; tid: string };
type Adresse = { gate: string; postnr: string; by: string; type: string };

type KundeDetalj = {
  kpiRader: Kpi[];
  tagger: Tag[];
  ordrer: Ordre[];
  totalAntallOrdrer: number;
  interaksjoner: Hendelse[];
  adresse: Adresse;
};

export type KundeRecord = {
  id: string;
  navn: string;
  initialer: string;
  segment?: string;
};

const standardRecord: KundeRecord = {
  id: "AB",
  navn: "Anna Bergersen",
  initialer: "AB",
  segment: "VIP",
};

const tagTone: Record<string, string> = {
  VIP:    "bg-amber-50 text-amber-700",
  Loyal:  "bg-emerald-50 text-emerald-700",
  Steady: "bg-cyan-50 text-cyan-700",
  Risiko: "bg-rose-50 text-rose-700",
  Tapt:   "bg-slate-100 text-slate-500",
  Ny:     "bg-blue-50 text-blue-700",
};

function tonePill(navn: string) {
  return tagTone[navn] ?? "bg-slate-100 text-slate-700";
}

const detaljerByKunde: Record<string, KundeDetalj> = {
  "AB": {
    kpiRader: [
      { label: "CLV",       verdi: "kr 12 480" },
      { label: "Ordre",     verdi: "8" },
      { label: "RFM",       verdi: "5 / 5 / 4" },
      { label: "Sist sett", verdi: "2 t siden" },
    ],
    tagger: [{ navn: "VIP", tone: tonePill("VIP") }, { navn: "Lojal", tone: tonePill("Loyal") }, { navn: "Oslo", tone: "bg-slate-100 text-slate-700" }],
    ordrer: [
      { id: "#RT-10847", dato: "24 apr 2026", belop: "kr 1 890", status: "Betalt"  },
      { id: "#RT-10821", dato: "10 apr 2026", belop: "kr 980",   status: "Levert"  },
      { id: "#RT-10792", dato: "28 mar 2026", belop: "kr 2 340", status: "Levert"  },
      { id: "#RT-10744", dato: "12 mar 2026", belop: "kr 1 120", status: "Levert"  },
    ],
    totalAntallOrdrer: 8,
    interaksjoner: [
      { ikon: "✉", tekst: "Åpnet e-post «Sommer-kampanje 2026»", tid: "for 2 t" },
      { ikon: "◉", tekst: "Klikket på kampanje «Bronze Glow»",   tid: "for 6 t" },
      { ikon: "$", tekst: "Ny ordre #RT-10847",                  tid: "i går" },
      { ikon: "★", tekst: "La igjen 5-stjerners anmeldelse",     tid: "for 4 dager" },
    ],
    adresse: { gate: "Storgata 12", postnr: "0184", by: "Oslo", type: "Standard adresse — Posten" },
  },
  "IH": {
    kpiRader: [
      { label: "CLV",       verdi: "kr 84 200" },
      { label: "Ordre",     verdi: "38" },
      { label: "RFM",       verdi: "5 / 5 / 5" },
      { label: "Sist sett", verdi: "2 d siden" },
    ],
    tagger: [{ navn: "VIP", tone: tonePill("VIP") }, { navn: "Tromsø", tone: "bg-slate-100 text-slate-700" }, { navn: "B2B", tone: "bg-violet-50 text-violet-700" }],
    ordrer: [
      { id: "#4890", dato: "i dag",         belop: "kr 2 480", status: "Behandles" },
      { id: "#4812", dato: "20 apr 2026",   belop: "kr 3 120", status: "Levert"    },
      { id: "#4781", dato: "08 apr 2026",   belop: "kr 1 890", status: "Levert"    },
      { id: "#4750", dato: "27 mar 2026",   belop: "kr 2 715", status: "Levert"    },
    ],
    totalAntallOrdrer: 38,
    interaksjoner: [
      { ikon: "$", tekst: "Ny ordre #4890 — 5 produkter",      tid: "i dag 10:36" },
      { ikon: "✉", tekst: "Åpnet «B2B-tilbud Q2»",              tid: "for 3 d"     },
      { ikon: "◉", tekst: "Klikket på «SPF50 Mineral 6-pack»",   tid: "for 5 d"     },
      { ikon: "★", tekst: "La igjen 5-stjerners anmeldelse — Bronze Glow Drops", tid: "for 11 dager" },
    ],
    adresse: { gate: "Sjøgata 18", postnr: "9008", by: "Tromsø", type: "Bedriftsadresse — PostNord" },
  },
  "KB": {
    kpiRader: [
      { label: "CLV",       verdi: "kr 71 800" },
      { label: "Ordre",     verdi: "32" },
      { label: "RFM",       verdi: "5 / 4 / 5" },
      { label: "Sist sett", verdi: "5 d siden" },
    ],
    tagger: [{ navn: "VIP", tone: tonePill("VIP") }, { navn: "Bergen", tone: "bg-slate-100 text-slate-700" }],
    ordrer: [
      { id: "#4842", dato: "20 apr 2026", belop: "kr 1 980", status: "Levert" },
      { id: "#4801", dato: "12 apr 2026", belop: "kr 2 410", status: "Levert" },
      { id: "#4762", dato: "01 apr 2026", belop: "kr 3 020", status: "Levert" },
      { id: "#4720", dato: "20 mar 2026", belop: "kr 2 150", status: "Levert" },
    ],
    totalAntallOrdrer: 32,
    interaksjoner: [
      { ikon: "✉", tekst: "Åpnet e-post «VIP-eksklusiv pre-launch»", tid: "for 4 d" },
      { ikon: "$", tekst: "Ny ordre #4842 — 4 produkter",            tid: "for 5 d" },
      { ikon: "◉", tekst: "Klikket på «Spray Tan Original»",          tid: "for 7 d" },
    ],
    adresse: { gate: "Vågsgaten 14", postnr: "5003", by: "Bergen", type: "Standard adresse — Posten" },
  },
  "MS": {
    kpiRader: [
      { label: "CLV",       verdi: "kr 48 350" },
      { label: "Ordre",     verdi: "24" },
      { label: "RFM",       verdi: "5 / 4 / 4" },
      { label: "Sist sett", verdi: "1 d siden" },
    ],
    tagger: [{ navn: "Loyal", tone: tonePill("Loyal") }, { navn: "Trondheim", tone: "bg-slate-100 text-slate-700" }],
    ordrer: [
      { id: "#4870", dato: "23 apr 2026", belop: "kr 1 540", status: "Levert"    },
      { id: "#4828", dato: "15 apr 2026", belop: "kr 2 100", status: "Levert"    },
      { id: "#4781", dato: "08 apr 2026", belop: "kr 1 280", status: "Levert"    },
      { id: "#4742", dato: "26 mar 2026", belop: "kr 2 420", status: "Levert"    },
    ],
    totalAntallOrdrer: 24,
    interaksjoner: [
      { ikon: "✉", tekst: "Åpnet «Vinterkampanje 2026»",               tid: "for 1 d"  },
      { ikon: "◉", tekst: "Klikket på «After-sun bundle»",              tid: "for 1 d"  },
      { ikon: "$", tekst: "Ny ordre #4870 — 3 produkter",                tid: "for 1 d"  },
      { ikon: "★", tekst: "La igjen 4-stjerners anmeldelse",             tid: "for 9 dager" },
    ],
    adresse: { gate: "Munkegata 31", postnr: "7011", by: "Trondheim", type: "Standard adresse — Posten" },
  },
  "PL": {
    kpiRader: [
      { label: "CLV",       verdi: "kr 32 600" },
      { label: "Ordre",     verdi: "19" },
      { label: "RFM",       verdi: "3 / 4 / 2" },
      { label: "Sist sett", verdi: "12 d siden" },
    ],
    tagger: [{ navn: "Loyal", tone: tonePill("Loyal") }, { navn: "Oslo", tone: "bg-slate-100 text-slate-700" }, { navn: "Klage", tone: "bg-rose-50 text-rose-700" }],
    ordrer: [
      { id: "#4108", dato: "13 apr 2026", belop: "kr 1 240", status: "Forsinket" },
      { id: "#4061", dato: "01 apr 2026", belop: "kr 920",   status: "Levert"    },
      { id: "#4020", dato: "20 mar 2026", belop: "kr 1 480", status: "Levert"    },
      { id: "#3981", dato: "07 mar 2026", belop: "kr 1 100", status: "Levert"    },
    ],
    totalAntallOrdrer: 19,
    interaksjoner: [
      { ikon: "!", tekst: "Henvendelse: pakke ikke mottatt — 8 dager", tid: "for 27 min" },
      { ikon: "✉", tekst: "Åpnet «Sporings-oppdatering»",               tid: "for 2 d"    },
      { ikon: "$", tekst: "Ny ordre #4108 — 2 produkter",                tid: "for 12 d"   },
    ],
    adresse: { gate: "Schweigaards gate 21", postnr: "0191", by: "Oslo", type: "Standard adresse — Posten" },
  },
  "EK": {
    kpiRader: [
      { label: "CLV",       verdi: "kr 28 400" },
      { label: "Ordre",     verdi: "14" },
      { label: "RFM",       verdi: "1 / 3 / 5" },
      { label: "Sist sett", verdi: "94 d siden" },
    ],
    tagger: [{ navn: "Risiko", tone: tonePill("Risiko") }, { navn: "Win-back", tone: "bg-amber-50 text-amber-700" }, { navn: "Drammen", tone: "bg-slate-100 text-slate-700" }],
    ordrer: [
      { id: "#3654", dato: "21 jan 2026", belop: "kr 1 980", status: "Levert" },
      { id: "#3580", dato: "08 jan 2026", belop: "kr 2 220", status: "Levert" },
      { id: "#3501", dato: "20 des 2025", belop: "kr 1 740", status: "Levert" },
      { id: "#3422", dato: "05 des 2025", belop: "kr 1 410", status: "Levert" },
    ],
    totalAntallOrdrer: 14,
    interaksjoner: [
      { ikon: "✉", tekst: "Ikke åpnet «Vi savner deg — 15 % rabatt»",   tid: "for 2 d"  },
      { ikon: "✉", tekst: "Ikke åpnet «Eksklusiv VIP-rabatt»",           tid: "for 30 d" },
      { ikon: "$", tekst: "Siste ordre #3654",                            tid: "for 94 d" },
    ],
    adresse: { gate: "Bragernes torg 4", postnr: "3017", by: "Drammen", type: "Standard adresse — Posten" },
  },
  "SN": {
    kpiRader: [
      { label: "CLV",       verdi: "kr 5 850" },
      { label: "Ordre",     verdi: "3" },
      { label: "RFM",       verdi: "5 / 2 / 2" },
      { label: "Sist sett", verdi: "3 d siden" },
    ],
    tagger: [{ navn: "Ny", tone: tonePill("Ny") }, { navn: "Kampanje-trafikk", tone: "bg-violet-50 text-violet-700" }, { navn: "Oslo", tone: "bg-slate-100 text-slate-700" }],
    ordrer: [
      { id: "#4855", dato: "22 apr 2026", belop: "kr 1 950", status: "Levert" },
      { id: "#4801", dato: "10 apr 2026", belop: "kr 2 010", status: "Levert" },
      { id: "#4744", dato: "28 mar 2026", belop: "kr 1 890", status: "Levert" },
    ],
    totalAntallOrdrer: 3,
    interaksjoner: [
      { ikon: "?", tekst: "Henvendelse: spør om størrelse på Spray Tan", tid: "for 1 t"  },
      { ikon: "$", tekst: "Ny ordre #4855 — 3 produkter",                 tid: "for 3 d"  },
      { ikon: "✉", tekst: "Tilmelding til nyhetsbrev",                    tid: "for 12 d" },
    ],
    adresse: { gate: "Pilestredet 56", postnr: "0167", by: "Oslo", type: "Standard adresse — Posten" },
  },
  "nytt-segment": {
    kpiRader: [
      { label: "Kunder",     verdi: "0" },
      { label: "Regler",     verdi: "0" },
      { label: "Estimat",    verdi: "—" },
      { label: "Sist endret", verdi: "—" },
    ],
    tagger: [{ navn: "Utkast", tone: "bg-slate-100 text-slate-500" }],
    ordrer: [],
    totalAntallOrdrer: 0,
    interaksjoner: [],
    adresse: { gate: "—", postnr: "", by: "", type: "Segment under bygging" },
  },
};

function fallbackDetalj(r: KundeRecord): KundeDetalj {
  const segment = r.segment ?? "Loyal";
  return {
    kpiRader: [
      { label: "CLV",       verdi: "kr —" },
      { label: "Ordre",     verdi: "—" },
      { label: "RFM",       verdi: "— / — / —" },
      { label: "Sist sett", verdi: "ukjent" },
    ],
    tagger: [{ navn: segment, tone: tonePill(segment) }],
    ordrer: [],
    totalAntallOrdrer: 0,
    interaksjoner: [],
    adresse: { gate: "Adresse ikke tilgjengelig", postnr: "", by: "", type: "Standard adresse — Posten" },
  };
}

export function Kunde360DrawerOverlay({ onClose, record }: { onClose: () => void; record?: KundeRecord }) {
  useEscClose(onClose);
  const r = record ?? standardRecord;
  const detalj = detaljerByKunde[r.id] ?? fallbackDetalj(r);
  const visteOrdrer = detalj.ordrer.slice(0, 4);
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-kunde-360">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-kunde-360" />
      <div className="absolute right-0 top-0 bottom-0 w-[640px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-kunde-360">
        <div className="px-6 py-5 border-b border-slate-200">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-amber-100 grid place-items-center text-amber-700 text-base font-semibold" data-testid="text-kunde-initialer">{r.initialer}</div>
              <div>
                <div className="text-base font-semibold text-slate-900" data-testid="text-kunde-navn">{r.navn}</div>
                <div className="text-[12px] text-slate-500 mt-0.5">
                  Kunde-id: <span className="font-mono">{r.id}</span>{r.segment ? ` — ${r.segment}` : ""}
                </div>
              </div>
            </div>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
          </div>

          <div className="grid grid-cols-4 gap-2 mt-4">
            {detalj.kpiRader.map((k, i) => (
              <div key={i} className="rounded-md border border-slate-200 p-2.5" data-testid={`card-kpi-${i}`}>
                <div className="text-[10px] tracking-wider text-slate-500 uppercase">{k.label}</div>
                <div className="text-sm font-semibold text-slate-900 mt-1 tabular-nums">{k.verdi}</div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-1.5 mt-3">
            {detalj.tagger.map((t, i) => (
              <span key={i} className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${t.tone}`} data-testid={`tag-${t.navn.toLowerCase()}`}>
                {t.navn}
              </span>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <section>
            <div className="flex items-center justify-between mb-2">
              <div className="text-[11px] tracking-wider text-slate-500 uppercase">Siste {visteOrdrer.length} ordrer</div>
              {detalj.totalAntallOrdrer > visteOrdrer.length && (
                <button className="text-[11px] text-slate-600 hover:underline" data-testid="link-alle-ordrer">Se alle ({detalj.totalAntallOrdrer}) →</button>
              )}
            </div>
            {visteOrdrer.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-ordrer-tom">
                Ingen ordrer å vise for denne kunden ennå.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                {visteOrdrer.map((o, i) => (
                  <li key={o.id} className="px-3 py-2.5 flex items-center justify-between" data-testid={`row-ordre-${i}`}>
                    <div>
                      <div className="text-sm font-mono text-slate-800">{o.id}</div>
                      <div className="text-[11px] text-slate-500">{o.dato} — {o.status}</div>
                    </div>
                    <div className="text-sm font-semibold tabular-nums">{o.belop}</div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Siste interaksjoner</div>
            {detalj.interaksjoner.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-interaksjoner-tom">
                Ingen interaksjoner registrert.
              </div>
            ) : (
              <ol className="relative border-l border-slate-200 ml-2 space-y-3 pl-4">
                {detalj.interaksjoner.map((it, i) => (
                  <li key={i} className="relative" data-testid={`event-${i}`}>
                    <span className="absolute -left-[22px] top-0 w-4 h-4 rounded-full bg-slate-100 grid place-items-center text-[10px] text-slate-700">{it.ikon}</span>
                    <div className="text-sm text-slate-800">{it.tekst}</div>
                    <div className="text-[11px] text-slate-500">{it.tid}</div>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Adresser</div>
            <div className="rounded-md border border-slate-200 p-3 text-sm leading-snug text-slate-700" data-testid="text-adresse">
              <div className="font-medium text-slate-900">Levering</div>
              <div>{detalj.adresse.gate}{detalj.adresse.postnr ? `, ${detalj.adresse.postnr} ${detalj.adresse.by}` : ""}</div>
              <div className="text-[11px] text-slate-500 mt-1">{detalj.adresse.type}</div>
            </div>
          </section>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-send-epost">Send e-post ✉</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-merge-duplikater">Slå sammen duplikater</button>
          <button onClick={onClose} className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-lukk-footer">Lukk</button>
        </div>
      </div>
    </div>
  );
}

export default function Kunde360Drawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <Kunde360DrawerOverlay onClose={() => {}} />
    </div>
  );
}
