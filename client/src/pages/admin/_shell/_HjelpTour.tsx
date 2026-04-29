import { useEffect, useState } from "react";
import { useEscClose } from "./_shell";

type NavItem = { label: string; icon: string; highlighted?: boolean };

const navSections: { label: string; items: NavItem[] }[] = [
  {
    label: "OVERSIKT",
    items: [
      { label: "Sentralpanel", icon: "⌂" },
      { label: "Rapporter", icon: "≡" },
    ],
  },
  {
    label: "SALG",
    items: [
      { label: "Ordre", icon: "$" },
      { label: "Abonnementer", icon: "↻" },
      { label: "Refusjoner", icon: "↶" },
    ],
  },
  {
    label: "MARKED",
    items: [
      { label: "Markedsplassen", icon: "◎", highlighted: true },
      { label: "Annonser", icon: "★" },
      { label: "Målgrupper", icon: "◐" },
    ],
  },
  {
    label: "INNHOLD",
    items: [
      { label: "Innholds-studio", icon: "◧" },
      { label: "Mediebibliotek", icon: "▦" },
    ],
  },
];

type Steg = {
  spotTop: number;
  spotLabel: string;
  spotIkon: string;
  popTop: number;
  tittel: string;
  tekst: string;
};

// 7 steg som peker på utvalgte sidebar-elementer i bakgrunns-mockupen.
// Spotlight-/popover-koordinater holder seg innenfor venstre sidebar (y-offset
// regnes fra topp av viewport — sidebar starter etter 48px topp-bar).
const STEG: Steg[] = [
  { spotTop: 90,  spotLabel: "Sentralpanel",     spotIkon: "⌂", popTop: 64,  tittel: "Velkommen til MatrixCore", tekst: "Sentralpanelet samler de viktigste tallene fra hele virksomheten — fra salg til marked og innhold." },
  { spotTop: 124, spotLabel: "Rapporter",        spotIkon: "≡", popTop: 98,  tittel: "Bygg dine egne rapporter", tekst: "Rapport-byggeren lar deg sette sammen dashboards med dra-og-slipp og dele dem med teamet." },
  { spotTop: 188, spotLabel: "Ordre",            spotIkon: "$", popTop: 162, tittel: "Salg samlet på ett sted", tekst: "Alle ordre fra alle butikker kommer inn her — sorter, filtrer og åpne hver ordre i detalj." },
  { spotTop: 286, spotLabel: "Markedsplassen",   spotIkon: "◎", popTop: 260, tittel: "Sjekk dine kampanjer her", tekst: "Markedsplassen samler alle annonser, kampanjer og rabatter på ett sted." },
  { spotTop: 320, spotLabel: "Annonser",         spotIkon: "★", popTop: 294, tittel: "Annonser på tvers av kanaler", tekst: "Følg ytelsen til hver annonse på Meta, Google og TikTok i én tabell." },
  { spotTop: 388, spotLabel: "Innholds-studio",  spotIkon: "◧", popTop: 362, tittel: "Innholds-studio", tekst: "Generer artikler, produktbeskrivelser og landingssider med AI — eller skriv selv." },
  { spotTop: 422, spotLabel: "Mediebibliotek",   spotIkon: "▦", popTop: 396, tittel: "Bilder og video samlet", tekst: "Bulk-opplasting, organisering og automatisk metadata for alt visuelt innhold." },
];

export default function HjelpTour({ onClose }: { onClose: () => void }) {
  const [steg, setSteg] = useState(0);
  useEscClose(onClose);

  // Lås body-scroll mens overlay er åpen så bakgrunnen ikke skroller bak.
  useEffect(() => {
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = original;
    };
  }, []);

  const aktiv = STEG[steg];
  const erFørste = steg === 0;
  const erSiste = steg === STEG.length - 1;

  const neste = () => {
    if (erSiste) {
      onClose();
      return;
    }
    setSteg((s) => s + 1);
  };
  const tilbake = () => {
    if (erFørste) return;
    setSteg((s) => s - 1);
  };

  return (
    <div className="fixed inset-0 z-50" style={{ fontFamily: "Inter, system-ui, sans-serif" }} data-testid="overlay-hjelp-tour">
      <div className="absolute inset-0 opacity-40 pointer-events-none">
        <div className="h-12 bg-zinc-900" />
        <div className="flex">
          <div className="w-60 bg-white border-r border-slate-200 min-h-screen p-3 space-y-4">
            {navSections.map((s) => (
              <div key={s.label}>
                <div className="text-[10px] tracking-wider text-slate-400 px-2 mb-1">{s.label}</div>
                <ul className="space-y-0.5">
                  {s.items.map((it) => (
                    <li
                      key={it.label}
                      className="px-2 py-1.5 rounded text-[13px] text-slate-700 flex items-center gap-2"
                    >
                      <span className="w-4 text-center text-slate-500">{it.icon}</span>
                      <span>{it.label}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="flex-1 p-8 space-y-3">
            <div className="h-7 w-72 bg-slate-200 rounded" />
            <div className="h-4 w-96 bg-slate-100 rounded" />
            <div className="grid grid-cols-4 gap-3 mt-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-20 bg-white rounded border border-slate-200" />
              ))}
            </div>
            <div className="bg-white rounded border border-slate-200 mt-3 h-64" />
          </div>
        </div>
      </div>

      <div className="absolute inset-0 bg-black/55" onClick={onClose} data-testid="backdrop-hjelp-tour" />

      <div
        className="absolute z-10 left-[80px] w-[200px] h-[36px] rounded-md ring-2 ring-amber-400 transition-all duration-200"
        style={{ top: aktiv.spotTop, boxShadow: "0 0 0 9999px rgba(0,0,0,0.55), 0 0 24px 6px rgba(251,191,36,0.55)" }}
        data-testid="spotlight-tour"
      >
        <div className="bg-amber-50/95 rounded-md px-2.5 py-1.5 flex items-center gap-2 h-full border border-amber-300">
          <span className="w-4 text-center text-amber-700">{aktiv.spotIkon}</span>
          <span className="text-[13px] font-semibold text-slate-800">{aktiv.spotLabel}</span>
        </div>
      </div>

      <div
        className="absolute z-20 left-[300px] w-[340px] bg-white rounded-lg shadow-2xl border border-slate-200 transition-all duration-200"
        style={{ top: aktiv.popTop }}
        data-testid="popover-tour-step"
      >
        <div className="absolute -left-2 top-6 w-4 h-4 bg-white border-l border-b border-slate-200 rotate-45" />
        <div className="px-4 py-3 border-b border-slate-100 flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] tracking-wider text-amber-600 font-semibold">RUNDTUR</div>
            <div className="text-[15px] font-semibold text-slate-900 mt-0.5" data-testid="text-tour-title">{aktiv.tittel}</div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 text-lg leading-none px-1"
            aria-label="Lukk rundtur"
            data-testid="btn-lukk-tour"
          >
            ×
          </button>
        </div>
        <div className="px-4 py-3 text-[13px] text-slate-600">
          {aktiv.tekst}
        </div>
        <div className="px-4 pt-1 pb-3">
          <div className="flex items-center justify-between">
            <div className="text-[11px] text-slate-500" data-testid="text-tour-step">Steg {steg + 1} av {STEG.length}</div>
            <div className="flex items-center gap-1.5" data-testid="dots-tour-progress">
              {STEG.map((_, i) => (
                <span
                  key={i}
                  className={`w-1.5 h-1.5 rounded-full ${i <= steg ? "bg-amber-500" : "bg-slate-200"}`}
                />
              ))}
            </div>
          </div>
        </div>
        <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/60 rounded-b-lg flex items-center justify-between">
          <button onClick={onClose} className="text-[12px] text-slate-500 hover:underline" data-testid="link-hopp-over-tour">Hopp over tour</button>
          <div className="flex items-center gap-2">
            <button
              onClick={tilbake}
              disabled={erFørste}
              className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
              data-testid="btn-tour-tilbake"
            >
              Tilbake
            </button>
            <button
              onClick={neste}
              className="text-[12px] bg-amber-500 text-white rounded-md px-3 py-1.5 hover:bg-amber-600"
              data-testid="btn-tour-neste"
            >
              {erSiste ? "Fullfør" : "Neste →"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
