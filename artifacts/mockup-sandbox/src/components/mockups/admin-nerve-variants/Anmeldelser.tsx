import { useCallback } from "react";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, Bars, StatusPill, ACCENTS, useNerveNavSelect } from "./_shell";
import { AnmeldelseDetaljDrawerOverlay, AnmeldelseRecord } from "./AnmeldelseDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";

const accent = ACCENTS.blue;

const nav = nettbutikkNav("anm");

type AiCheck = "Ren" | "Sjekk" | "Banneord";
const aiCheckTone: Record<AiCheck, { bg: string; fg: string }> = {
  "Ren":      { bg: "bg-emerald-50", fg: "text-emerald-700" },
  "Sjekk":    { bg: "bg-amber-50",   fg: "text-amber-700"   },
  "Banneord": { bg: "bg-rose-50",    fg: "text-rose-700"    },
};

type Review = {
  rating: number;
  navn: string;
  verifisert: boolean;
  produkt: string;
  dato: string;
  tekst: string;
  ai: AiCheck;
};

const anmeldelser: Review[] = [
  {
    rating: 5,
    navn: "Anna Bergersen",
    verifisert: true,
    produkt: "Self-Tan Mousse Light",
    dato: "for 2 t",
    tekst: "Endelig en selvbruning som ikke setter striper! Brukte den før jobb i går — fikk fem komplimenter på én dag. Dufter friskt og tørker raskt. Skal definitivt bestille på abonnement.",
    ai: "Ren",
  },
  {
    rating: 5,
    navn: "Marius Olsen",
    verifisert: true,
    produkt: "Bronze Glow Drops",
    dato: "for 4 t",
    tekst: "Tre dråper i kremen om morgenen er alt jeg trenger. Fargen blir naturlig og jevn — ingen oransje-skjær. Anbefaler til alle som vil ha en subtil glød uten å overgjøre det.",
    ai: "Ren",
  },
  {
    rating: 4,
    navn: "Solveig Eide",
    verifisert: true,
    produkt: "SPF50 Mineral",
    dato: "for 6 t",
    tekst: "God beskyttelse og ingen hvitt skjær på huden, noe jeg har slitt med før. Trekker en stjerne fordi den føles litt klissete på varme dager. Ellers et trygt valg for sensitiv hud.",
    ai: "Ren",
  },
  {
    rating: 2,
    navn: "Henrik Vatn",
    verifisert: true,
    produkt: "After-Sun Balm",
    dato: "for 8 t",
    tekst: "Dufter for sterkt for min smak — minner om gammel parfyme. Selve kremen er grei nok, men jeg kommer ikke til å kjøpe den igjen. Synd, fordi flasken er fin.",
    ai: "Sjekk",
  },
  {
    rating: 5,
    navn: "Ingrid Halvorsen",
    verifisert: false,
    produkt: "Self-Tan Mousse Light",
    dato: "i går",
    tekst: "Wow! Beste selvbruning jeg har prøvd noensinne. Glad jeg fant Royal Tan via Anna sin Insta-story — vil anbefale til mamma og søster også!",
    ai: "Sjekk",
  },
  {
    rating: 1,
    navn: "Lars Pedersen",
    verifisert: true,
    produkt: "Bronze Glow Drops",
    dato: "i går",
    tekst: "Helt ubrukelig produkt. Forventet noe helt annet og det lukter rart. Bortkastede penger, hva i [...] tenkte de på da de utviklet dette?",
    ai: "Banneord",
  },
];

const filterChips: { label: string; count: number; active?: boolean }[] = [
  { label: "Alle",       count: 7, active: true },
  { label: "Med bilde",  count: 2 },
  { label: "Negativ",    count: 2 },
  { label: "Flagget",    count: 2 },
];

const perProdukt = [42, 38, 28, 24, 18, 14, 12, 9, 6, 4];
const perProduktLabels = [
  "Mousse Light",
  "Bronze Drops",
  "SPF50",
  "After-Sun",
  "Spray Tan",
  "Tinted",
  "Olje",
  "Mitt",
  "Refill",
  "Mini",
];

export default function Anmeldelser() {
  const resolveAnmeldelse = useCallback((id: string): AnmeldelseRecord | null => {
    const idx = parseInt(id, 10);
    if (isNaN(idx) || idx < 0 || idx >= anmeldelser.length) return null;
    return { id: String(idx), ...anmeldelser[idx] };
  }, []);
  const [valgtAnmeldelse, setValgtAnmeldelse] = useOverlayParam<AnmeldelseRecord>("anmeldelse", resolveAnmeldelse);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");
  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Anmeldelser"]}
      pageTitle="Anmeldelser"
      pageSubtitle="Modereringskø, AI-flagg og innstillinger for kunde-anmeldelser"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-filter-flagged">◐ Filter på flagg</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-send-email-request">✉ Send e-post-forespørsel</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Modereringskø</div>
        <div className="text-sm text-slate-500 mt-0.5">7 anmeldelser venter behandling · gjennomsnittlig rating 4,6 av 5.</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="VENTER MODERERING"  value="7"      sub="2 over 6 t gamle"   delta="-3 vs i går"      deltaTone="up"   icon="!" />
        <KpiCard accent={accent} label="GJ.SNITT-RATING"    value="4,6"    sub="av 5 stjerner"      delta="+0,2 denne mnd"   deltaTone="up"   icon="★" />
        <KpiCard accent={accent} label="SVAR-RATE 3d"       value="84 %"   sub="anmeldelser besvart" delta="+12 pp denne uka" deltaTone="up"   icon="✉" />
        <KpiCard accent={accent} label="FLAGGEDE"           value="2"      sub="for innholds-sjekk"  delta="+1 siste 24 t"    deltaTone="down" icon="◐" />
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "MULIGHET · KATEGORI", text: "Selvbruning-mousse-anmeldelser er overveldende positive (snitt 4,8)", sub: "Løft inntil 3 anmeldelser til produktsiden — estimert +6 % konvertering.", onClick: goto("prod"), testId: "ai-anm-0" },
          { tone: "advarsel", label: "AI-MODERERING", text: "AI har auto-godkjent 14 anmeldelser i dag · 2 flagget for manuell sjekk", sub: "Banneord-filter slo ut på Lars P. sin anmeldelse — krever beslutning.", onClick: goto("rapport"), testId: "ai-anm-1" },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Modereringskø" subtitle="6 anmeldelser venter avgjørelse" className="col-span-8"
          action={
            <div className="flex gap-1.5 flex-wrap">
              {filterChips.map((c, i) => (
                <button
                  key={i}
                  className={`text-[11px] px-2.5 py-1 rounded-full border ${c.active ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                  data-testid={`chip-filter-${c.label.toLowerCase().replace(/\s+/g, "-")}`}
                >
                  {c.label} ({c.count})
                </button>
              ))}
            </div>
          }
        >
          <ul className="space-y-3">
            {anmeldelser.map((r, i) => (
              <li
                key={i}
                className="border border-slate-100 rounded-lg p-3.5 bg-white cursor-pointer hover:border-slate-200 transition"
                onClick={() => setValgtAnmeldelse({ id: String(i), ...r }, String(i))}
                data-testid={`review-card-${i}`}
              >
                <div className="flex items-start justify-between gap-3 mb-2">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-amber-500 tracking-tight" aria-label={`${r.rating} av 5 stjerner`}>
                        {"★".repeat(r.rating)}<span className="text-slate-200">{"★".repeat(5 - r.rating)}</span>
                      </span>
                      <span className="text-sm font-semibold text-slate-800">{r.navn}</span>
                      {r.verifisert && (
                        <span className="text-[10px] font-semibold tracking-wider px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">✓ VERIFISERT</span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {r.produkt} · <span className="font-mono">{r.dato}</span>
                    </div>
                  </div>
                  <span className={`text-[10px] font-semibold tracking-wider px-2 py-0.5 rounded ${aiCheckTone[r.ai].bg} ${aiCheckTone[r.ai].fg} shrink-0`}>
                    AI: {r.ai}
                  </span>
                </div>
                <p className="text-[13px] text-slate-700 leading-relaxed mb-3">{r.tekst}</p>
                <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                  <button onClick={(e) => e.stopPropagation()} className="text-[11px] bg-emerald-600 text-white rounded-md px-3 py-1.5 hover:bg-emerald-700" data-testid={`btn-godkjenn-${i}`}>✓ Godkjenn</button>
                  <button onClick={(e) => e.stopPropagation()} className="text-[11px] border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700" data-testid={`btn-avvis-${i}`}>! Avvis</button>
                  <button
                    onClick={(e) => { e.stopPropagation(); setValgtAnmeldelse({ id: String(i), ...r }, String(i)); }}
                    className={`text-[11px] ${accent.text} ml-auto hover:underline`}
                    data-testid={`btn-svar-${i}`}
                  >
                    Svar kunden →
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Filter & innstillinger" subtitle="Begrens kø og automatiser" className="col-span-4">
          <div className="space-y-4 text-sm">
            <div>
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Vis</div>
              <div className="space-y-1.5">
                <label className="flex items-center gap-2 text-slate-700" data-testid="filter-flagged">
                  <input type="checkbox" className="rounded border-slate-300" data-testid="checkbox-flagged" />
                  <span>Vis kun flaggede</span>
                </label>
                <label className="flex items-center gap-2 text-slate-700" data-testid="filter-ai-critical">
                  <input type="checkbox" className="rounded border-slate-300" data-testid="checkbox-ai-critical" />
                  <span>AI-vurdert kritisk</span>
                </label>
                <label className="flex items-center gap-2 text-slate-700" data-testid="filter-with-image">
                  <input type="checkbox" className="rounded border-slate-300" data-testid="checkbox-with-image" />
                  <span>Med bilde</span>
                </label>
                <label className="flex items-center gap-2 text-slate-700" data-testid="filter-negative">
                  <input type="checkbox" className="rounded border-slate-300" data-testid="checkbox-negative" />
                  <span>Negativ (≤ 2 ★)</span>
                </label>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-4">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Automatisering</div>
              <div className="space-y-3">
                <label className="flex items-center justify-between text-slate-700" data-testid="toggle-auto-approve">
                  <span className="flex-1 pr-2">Auto-godkjenn ≥ 4 ★</span>
                  <input type="checkbox" defaultChecked className="rounded border-slate-300" data-testid="checkbox-auto-approve" />
                </label>
                <label className="flex items-center justify-between text-slate-700" data-testid="toggle-require-email">
                  <span className="flex-1 pr-2">Krev e-post for anonyme</span>
                  <input type="checkbox" defaultChecked className="rounded border-slate-300" data-testid="checkbox-require-email" />
                </label>
                <label className="flex items-center justify-between text-slate-700" data-testid="toggle-banword-block">
                  <span className="flex-1 pr-2">Blokker banneord automatisk</span>
                  <input type="checkbox" defaultChecked className="rounded border-slate-300" data-testid="checkbox-banword-block" />
                </label>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-4">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">SLA</div>
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-slate-600">Svar innen</span>
                <span className="font-semibold text-slate-800">3 dager</span>
              </div>
              <div className="flex items-center justify-between text-[12px] mt-1">
                <span className="text-slate-600">Status</span>
                <StatusPill tone="ok">På spor</StatusPill>
              </div>
            </div>
          </div>
        </Card>

        <Card title="Anmeldelser per produkt" subtitle="Topp 10 siste 30 dager" className="col-span-12">
          <Bars data={perProdukt} color={accent.hex} labels={perProduktLabels} height={160} highlight={0} />
          <div className="flex justify-between text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">
            <div>Totalt: <span className="font-semibold text-slate-800">195 anmeldelser</span></div>
            <div>Topp: <span className="font-semibold text-slate-800">Self-Tan Mousse Light — 42 anmeldelser</span></div>
          </div>
        </Card>
      </div>
    </NerveShell>
    {valgtAnmeldelse && <AnmeldelseDetaljDrawerOverlay record={valgtAnmeldelse} onClose={() => setValgtAnmeldelse(null)} />}
    </>
  );
}
