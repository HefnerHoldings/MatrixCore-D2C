import { useMemo, useState } from "react";
import { useEscClose } from "./_shell";

import { useTranslation } from "react-i18next";
function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-72 bg-slate-200 rounded" />
          <div className="grid grid-cols-3 gap-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-32 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

type Kort = { id: string; ikon: string; tittel: string; sub: string; valgt: boolean };
const kort: Kort[] = [
  { id: "konv",   ikon: "◈", tittel: "Konvertering",       sub: "Direkte salg — ROAS-mål — Vipps-checkout",     valgt: true  },
  { id: "native", ikon: "◇", tittel: "Native Advertorial", sub: "Sponset historie i nettavis-stil",            valgt: false },
  { id: "edit",   ikon: "▤", tittel: "Editorial Review",   sub: "Anmeldelse fra anerkjent journalist",         valgt: false },
  { id: "brand",  ikon: "★", tittel: "Brand Awareness",    sub: "Synlighet — rekkevidde — merkevare-løft",     valgt: false },
];

const info = [
  { ikon: "◉", tittel: "Tydelig konverterings-mål",   tekst: "ROAS-mål 3.5x — CPA-tak kr 480 — spores via Vipps + GA4." },
  { ikon: "⚙", tittel: "Auto-optimalisering",         tekst: "Algoritmen flytter budsjett mellom annonser hver 4 t." },
  { ikon: "◐", tittel: "Målgruppe-pakke følger",      tekst: "VIP-kunder + Lookalike 1 % blir foreslått i steg 3." },
];

type Forslag = {
  id: string;
  segmentKey: string;
  rolle: "inkluder" | "ekskluder";
  navn: string;
  storrelse: string;
  beskrivelse: string;
  synk: string;
};

const malgruppeForslag: Forslag[] = [
  {
    id: "engasjerte-produktlesere",
    segmentKey: "scroll_engaged_product_readers_50",
    rolle: "inkluder",
    navn: "Engasjerte produktlesere",
    storrelse: "≈ 4 820 brukere",
    beskrivelse: "Har scrollet ≥ 50 % på en produktside siste 30 dager — varmt retargeting-publikum.",
    synk: "Synkes til Meta Custom Audience + Google Customer Match",
  },
  {
    id: "dyptlesende-interesserte",
    segmentKey: "scroll_deep_readers_90",
    rolle: "inkluder",
    navn: "Dyptlesende interesserte",
    storrelse: "≈ 1 240 brukere",
    beskrivelse: "Har scrollet ≥ 90 % — leste hele produktsiden uten å konvertere.",
    synk: "Synkes til Meta Custom Audience + Google Customer Match",
  },
  {
    id: "glansere",
    segmentKey: "scroll_skimmers_under_25",
    rolle: "ekskluder",
    navn: "Glansere",
    storrelse: "≈ 12 600 brukere",
    beskrivelse: "Forlot produktsiden før scroll-dybde 25 % — lav intensjon, ekskluderes for å spare budsjett.",
    synk: "Sendes som ekskluderingsliste til Meta + Google",
  },
];

const SCROLL_DOC_PATH = "/docs/architecture/scroll-engagement-signal.md";

export function KampanjeWizardOverlay({ onClose }: { onClose: () => void }) {
  useEscClose(onClose);
  const [valgteSegmenter, setValgteSegmenter] = useState<Record<string, boolean>>(
    () => Object.fromEntries(malgruppeForslag.map((f) => [f.segmentKey, true])),
  );

  const valgtePayload = useMemo(() => {
    const inkluder: string[] = [];
    const ekskluder: string[] = [];
    for (const f of malgruppeForslag) {
      if (!valgteSegmenter[f.segmentKey]) continue;
      if (f.rolle === "inkluder") inkluder.push(f.segmentKey);
      else ekskluder.push(f.segmentKey);
    }
    return { inkluder, ekskluder };
  }, [valgteSegmenter]);

  const togglerSegment = (segmentKey: string) =>
    setValgteSegmenter((prev) => ({ ...prev, [segmentKey]: !prev[segmentKey] }));

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-kampanje-wizard">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-kampanje-wizard" />
      <div className="relative z-10 min-h-screen grid place-items-center p-8 pointer-events-none">
        <div className="bg-white rounded-lg shadow-2xl w-full max-w-3xl border border-slate-200 pointer-events-auto" data-testid="modal-kampanje-wizard">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <div>
              <div className="text-base font-semibold text-slate-900">{"Ny kampanje — Steg 1 av 4"}</div>
              <div className="text-[12px] text-slate-500 mt-0.5">Royal Tan — Kanal velges i steg 2</div>
            </div>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-modal">Lukk</button>
          </div>

          <div className="px-6 py-5 space-y-5">
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-3">{"Velg kampanje-type"}</div>
              <div className="grid grid-cols-2 gap-3">
                {kort.map((k) => (
                  <button
                    key={k.id}
                    className={`relative text-left p-4 rounded-lg border transition ${k.valgt ? "border-slate-900 bg-slate-50 ring-2 ring-slate-900/5" : "border-slate-200 hover:border-slate-300 hover:bg-slate-50"}`}
                    data-testid={`card-type-${k.id}`}
                  >
                    {k.valgt && (
                      <span className="absolute top-2 right-2 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-2 py-0.5" data-testid="pill-valgt">
                        ✓ Valgt
                      </span>
                    )}
                    <div className="text-2xl text-slate-800">{k.ikon}</div>
                    <div className="text-sm font-semibold text-slate-900 mt-2">{k.tittel}</div>
                    <div className="text-[12px] text-slate-500 mt-1 leading-snug">{k.sub}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              {info.map((i, idx) => (
                <div key={idx} className="rounded-md border border-slate-200 p-3" data-testid={`info-${idx}`}>
                  <div className="text-base text-slate-700">{i.ikon}</div>
                  <div className="text-[12px] font-semibold text-slate-800 mt-1">{i.tittel}</div>
                  <div className="text-[11px] text-slate-500 mt-1 leading-snug">{i.tekst}</div>
                </div>
              ))}
            </div>

            <div className="rounded-lg border border-slate-200 bg-white" data-testid="seksjon-malgruppe-forslag">
              <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-slate-100">
                <div>
                  <div className="text-[11px] tracking-wider text-slate-500 uppercase">Foreslåtte målgrupper</div>
                  <div className="text-sm font-semibold text-slate-900 mt-0.5">Scroll-engasjement på produktside</div>
                  <div className="text-[12px] text-slate-500 mt-0.5">
                    Forslagene under er forhåndsvalgt og synkes automatisk til Meta &amp; Google når kampanjen publiseres.
                  </div>
                </div>
                <span className="text-[10px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-full px-2 py-0.5 whitespace-nowrap" data-testid="badge-nytt-signal">
                  Nytt signal
                </span>
              </div>

              <div className="divide-y divide-slate-100">
                {malgruppeForslag.map((f) => {
                  const erInkl = f.rolle === "inkluder";
                  const erValgt = !!valgteSegmenter[f.segmentKey];
                  return (
                    <label
                      key={f.id}
                      className="flex items-start gap-3 px-4 py-3 hover:bg-slate-50 cursor-pointer"
                      data-testid={`forslag-${f.id}`}
                      data-segment-key={f.segmentKey}
                      data-rolle={f.rolle}
                      data-valgt={erValgt ? "true" : "false"}
                    >
                      <input
                        type="checkbox"
                        checked={erValgt}
                        onChange={() => togglerSegment(f.segmentKey)}
                        className="mt-1 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                        data-testid={`checkbox-${f.id}`}
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-slate-900">{f.navn}</span>
                          <span
                            className={`text-[10px] font-semibold rounded-full px-2 py-0.5 border ${
                              erInkl
                                ? "text-emerald-700 bg-emerald-50 border-emerald-200"
                                : "text-rose-700 bg-rose-50 border-rose-200"
                            }`}
                            data-testid={`pill-rolle-${f.id}`}
                          >
                            {erInkl ? "Inkluder" : "Ekskluder"}
                          </span>
                          <span className="text-[11px] text-slate-500">{f.storrelse}</span>
                        </div>
                        <div className="text-[12px] text-slate-600 mt-1 leading-snug">{f.beskrivelse}</div>
                        <div className="text-[11px] text-slate-400 mt-1">{f.synk}</div>
                      </div>
                    </label>
                  );
                })}
              </div>

              <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/60 rounded-b-lg" data-testid="hjelpetekst-scroll">
                <div className="flex items-start gap-2">
                  <span className="text-base text-slate-500 leading-none mt-0.5">ⓘ</span>
                  <div className="text-[12px] text-slate-600 leading-snug">
                    <span className="font-semibold text-slate-800">Hva er scroll-engasjement?</span>{" "}
                    Vi måler hvor langt en bruker scroller på produktsiden. Brukere som leser ≥ 50 % regnes som
                    varme retargeting-kandidater, mens de som forlater før 25 % filtreres ut for å unngå bortkastet
                    annonse-budsjett.{" "}
                    <a
                      href={SCROLL_DOC_PATH}
                      className="text-slate-900 underline underline-offset-2 hover:text-slate-700"
                      data-testid="lenke-scroll-doks"
                    >
                      Les hele dokumentasjonen →
                    </a>
                  </div>
                </div>
              </div>

              <div
                className="px-4 py-2 border-t border-slate-100 bg-white rounded-b-lg flex items-center justify-between gap-3"
                data-testid="oppsummering-malgruppe"
                data-inkluder={valgtePayload.inkluder.join(",")}
                data-ekskluder={valgtePayload.ekskluder.join(",")}
              >
                <div className="text-[11px] text-slate-500">
                  <span className="font-semibold text-slate-700">{valgtePayload.inkluder.length}</span> inkluder ·{" "}
                  <span className="font-semibold text-slate-700">{valgtePayload.ekskluder.length}</span> ekskluder
                </div>
                <div className="text-[11px] text-slate-400">
                  Lagres i kampanjens målgruppe-payload (steg 3) → Meta &amp; Google sync.
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between px-6 py-3 border-t border-slate-200 bg-slate-50/60 rounded-b-lg">
            <div className="flex items-center gap-2 text-slate-400" data-testid="progress-steps">
              <span className="text-sm text-slate-900">●</span>
              <span className="text-sm">◯</span>
              <span className="text-sm">◯</span>
              <span className="text-sm">◯</span>
              <span className="text-[11px] text-slate-500 ml-2">Steg 1 av 4</span>
            </div>
            <div className="flex gap-2">
              <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-avbryt">{"Avbryt"}</button>
              <button className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-neste">Neste →</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function KampanjeWizard() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <KampanjeWizardOverlay onClose={() => {}} />
    </div>
  );
}
