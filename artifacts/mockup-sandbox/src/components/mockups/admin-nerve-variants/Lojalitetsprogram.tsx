import { useCallback } from "react";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, LineChart, ACCENTS, useNerveNavSelect } from "./_shell";
import { MedlemDetaljDrawerOverlay, MedlemRecord } from "./MedlemDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";

const accent = ACCENTS.blue;

const nav = nettbutikkNav("loyal");

type NivaaKey = "Bronze" | "Silver" | "Gold" | "VIP";

const nivaaer: { key: NivaaKey; range: string; rabatt: string; ekstra?: string; medlemmer: number; bg: string; ring: string; fg: string; pct: number }[] = [
  { key: "Bronze", range: "0–499 pt",     rabatt: "5%",  ekstra: "Velkomst-pakke",     medlemmer: 4124, bg: "bg-amber-100",  ring: "ring-amber-300",  fg: "text-amber-800",  pct: 49 },
  { key: "Silver", range: "500–1499 pt",  rabatt: "10%", ekstra: "Bursdag-bonus",       medlemmer: 3285, bg: "bg-slate-200",  ring: "ring-slate-400",  fg: "text-slate-700",  pct: 39 },
  { key: "Gold",   range: "1500–3499 pt", rabatt: "15%", ekstra: "Gratis frakt",        medlemmer: 879,  bg: "bg-yellow-100", ring: "ring-yellow-400", fg: "text-yellow-700", pct: 10 },
  { key: "VIP",    range: "3500+ pt",     rabatt: "20%", ekstra: "Tidlig-tilgang + invitasjon", medlemmer: 124, bg: "bg-violet-100", ring: "ring-violet-400", fg: "text-violet-700", pct: 1 },
];

type Medlem = {
  navn: string;
  initialer: string;
  niva: NivaaKey;
  poeng: number;
  livstid: string;
  siste: string;
  progress: number;
  nesteNiva: NivaaKey | "—";
};

const topp: Medlem[] = [
  { navn: "Ingrid Halvorsen", initialer: "IH", niva: "VIP",    poeng: 5184, livstid: "kr 84 200", siste: "for 2 d",  progress: 100, nesteNiva: "—"      },
  { navn: "Anna Bergersen",   initialer: "AB", niva: "Gold",   poeng: 3284, livstid: "kr 71 800", siste: "for 4 d",  progress: 89,  nesteNiva: "VIP"    },
  { navn: "Marius Olsen",     initialer: "MO", niva: "Gold",   poeng: 2748, livstid: "kr 48 350", siste: "for 1 d",  progress: 62,  nesteNiva: "VIP"    },
  { navn: "Solveig Eide",     initialer: "SE", niva: "Gold",   poeng: 1894, livstid: "kr 32 600", siste: "for 12 d", progress: 25,  nesteNiva: "VIP"    },
  { navn: "Henrik Vatn",      initialer: "HV", niva: "Silver", poeng: 1320, livstid: "kr 28 400", siste: "for 8 d",  progress: 82,  nesteNiva: "Gold"   },
  { navn: "Lars Pedersen",    initialer: "LP", niva: "Silver", poeng: 988,  livstid: "kr 18 940", siste: "for 6 d",  progress: 49,  nesteNiva: "Gold"   },
  { navn: "Kari Nordmann",    initialer: "KN", niva: "Silver", poeng: 712,  livstid: "kr 12 480", siste: "for 14 d", progress: 21,  nesteNiva: "Gold"   },
  { navn: "Marte Lie",        initialer: "ML", niva: "Bronze", poeng: 384,  livstid: "kr 5 850",  siste: "for 3 d",  progress: 77,  nesteNiva: "Silver" },
];

const nivaPill: Record<NivaaKey, string> = {
  Bronze: "bg-amber-100 text-amber-800",
  Silver: "bg-slate-200 text-slate-700",
  Gold:   "bg-yellow-100 text-yellow-700",
  VIP:    "bg-violet-100 text-violet-700",
};

const utstedt = [3800, 4200, 4600, 5100, 5400, 6200, 6800, 7400, 7100, 7900, 8400, 8900, 9100, 9300, 9000, 9600, 10100, 10800, 11200, 11900, 12400, 12900, 13200, 13800, 14400, 15100, 15400, 15900, 16200, 16800];
const dager = ["1", "5", "10", "15", "20", "25", "30"];

const belonninger = [
  { navn: "Gratis frakt",                poeng: 200,  tilgjengelig: "Ubegrenset", innloest: 1284, paa: true  },
  { navn: "100kr-kupong",                poeng: 500,  tilgjengelig: "Ubegrenset", innloest: 487,  paa: true  },
  { navn: "Eksklusiv produkt-tester",    poeng: 1200, tilgjengelig: "20 igjen",   innloest: 32,   paa: true  },
  { navn: "VIP-event-invitasjon",        poeng: 2500, tilgjengelig: "12 igjen",   innloest: 8,    paa: true  },
  { navn: "Bursdagsgave",                poeng: 0,    tilgjengelig: "Auto",       innloest: 218,  paa: true  },
  { navn: "Surprise-pakke",              poeng: 1800, tilgjengelig: "Pauset",     innloest: 0,    paa: false },
];

const slugifyMedlem = (n: string) => n.replace(/\s+/g, "-").toLowerCase();

export default function Lojalitetsprogram() {
  const buildMedlem = (m: Medlem): MedlemRecord => ({
    id: slugifyMedlem(m.navn),
    navn: m.navn,
    initialer: m.initialer,
    niva: m.niva,
    poeng: m.poeng,
    livstid: m.livstid,
    siste: m.siste,
    progress: m.progress,
    nesteNiva: m.nesteNiva,
  });
  const resolveMedlem = useCallback((id: string): MedlemRecord | null => {
    const m = topp.find((x) => slugifyMedlem(x.navn) === id);
    return m ? buildMedlem(m) : null;
  }, []);
  const [valgtMedlem, setValgtMedlem] = useOverlayParam<MedlemRecord>("medlem", resolveMedlem);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");
  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Lojalitetsprogram"]}
      pageTitle="Lojalitetsprogram"
      pageSubtitle="Royal Tan Club — poeng, nivåer og medlems-fordeler"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-eksporter-medlemmer">↗ Eksporter medlemmer</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-ny-belonning">+ Ny belønning</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Royal Tan Club</div>
        <div className="text-sm text-slate-500 mt-0.5">8 412 aktive medlemmer · 124 VIP · 184 000 poeng utstedt siste 30 d.</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="AKTIVE MEDLEMMER"     value="8 412"     sub="61% av kundebasen"        delta="+184 vs forrige mnd" deltaTone="up"   icon="◉" />
        <KpiCard accent={accent} label="POENG UTSTEDT 30d"    value="184 000"   sub="snitt 22 pt / kunde"      delta="+12 % MoM"           deltaTone="up"   icon="★" />
        <KpiCard accent={accent} label="INNLØST 30d"          value="62 000"    sub="34 % innløsings-rate"     delta="+4 % MoM"            deltaTone="up"   icon="✓" />
        <KpiCard accent={accent} label="VIP-MEDLEMMER"        value="124"       sub="snitt LTV kr 84 200"      delta="+8 nye denne mnd"     deltaTone="up"   icon="◈" />
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "MULIGHET · WIN-BACK", text: "382 medlemmer er 200 poeng fra Gull-nivå — kjør win-back-kampanje", sub: "Anbefaler dobbel-poeng-uke + personlig e-post fra Anna Bergersen i KS-team.", onClick: goto("kunder"), testId: "ai-loyal-0" },
          { tone: "advarsel", label: "ADVARSEL · CHURN",   text: "12% av Gull-medlemmer har vært inaktive 60+ dager — risiko for nedgradering", sub: "Send eksklusivt tilbud (gratis Bronze Glow Drops 30ml) for å reaktivere.", onClick: goto("kunder"), testId: "ai-loyal-1" },
          { tone: "kritisk",  label: "INFO · OPPSIDE",     text: "Snitt-ordre fra medlem er 1,4x høyere enn ikke-medlem (kr 1 240 vs kr 890)", sub: "Vurder synlig Club-CTA i checkout for å øke konverteringen til medlem.", onClick: goto("rapport"), testId: "ai-loyal-2" },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Nivåer" subtitle="4 nivåer · 8 412 medlemmer" className="col-span-4">
          <ul className="space-y-3">
            {nivaaer.map((n) => (
              <li key={n.key} className={`rounded-md border border-slate-200 p-3 ${n.bg}/40`} data-testid={`niva-${n.key.toLowerCase()}`}>
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-2">
                    <span className={`text-[10px] font-bold tracking-wider px-2 py-0.5 rounded ${n.bg} ${n.fg}`}>{n.key.toUpperCase()}</span>
                    <span className="text-[11px] text-slate-500">{n.range}</span>
                  </div>
                  <span className="text-[12px] font-semibold tabular-nums text-slate-700">{n.medlemmer.toLocaleString("nb-NO")}</span>
                </div>
                <div className="text-[12px] text-slate-700">
                  <span className="font-semibold">{n.rabatt} rabatt</span>
                  {n.ekstra && <span className="text-slate-500"> · {n.ekstra}</span>}
                </div>
                <div className="mt-2 h-1 bg-white/70 rounded-full overflow-hidden">
                  <div className={`h-full ${n.fg} bg-current`} style={{ width: `${n.pct}%`, opacity: 0.6 }} />
                </div>
                <div className="text-[10px] text-slate-500 mt-1">{n.pct}% av medlemsbasen</div>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Topp-medlemmer" subtitle="Sortert etter livstidsverdi" className="col-span-8">
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Medlem</th>
                <th className="text-left">Nivå</th>
                <th className="text-right">Poeng</th>
                <th className="text-right">Livstid</th>
                <th className="text-right">Sist</th>
                <th className="text-left pl-4">Til neste nivå</th>
                <th className="text-right">Handling</th>
              </tr>
            </thead>
            <tbody>
              {topp.map((m) => (
                <tr
                  key={m.navn}
                  className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50 transition"
                  onClick={() => setValgtMedlem(buildMedlem(m), slugifyMedlem(m.navn))}
                  data-testid={`row-medlem-${slugifyMedlem(m.navn)}`}
                >
                  <td className="py-2.5">
                    <div className="flex items-center gap-2">
                      <div className={`w-7 h-7 rounded-full ${accent.bg} text-white text-[10px] grid place-items-center font-semibold`}>{m.initialer}</div>
                      <span className="font-medium text-slate-800">{m.navn}</span>
                    </div>
                  </td>
                  <td><span className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${nivaPill[m.niva]}`}>{m.niva}</span></td>
                  <td className="text-right font-semibold tabular-nums">{m.poeng.toLocaleString("nb-NO")}</td>
                  <td className="text-right tabular-nums text-slate-700">{m.livstid}</td>
                  <td className="text-right text-slate-500 text-[12px]">{m.siste}</td>
                  <td className="pl-4">
                    <div className="flex items-center gap-2 max-w-[160px]">
                      <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div className={`h-full ${accent.bg}`} style={{ width: `${m.progress}%` }} />
                      </div>
                      <span className="text-[11px] tabular-nums text-slate-500">{m.nesteNiva === "—" ? "Topp" : `${m.progress}% → ${m.nesteNiva}`}</span>
                    </div>
                  </td>
                  <td className="text-right">
                    <button className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-tilbud-${m.navn.replace(/\s+/g, "-").toLowerCase()}`}>Send tilbud →</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Poeng-aktivitet siste 30d" subtitle="Utstedt vs innløst — daglig" className="col-span-7">
          <LineChart series={utstedt} color={accent.hex} labels={dager} />
          <div className="flex items-center justify-between text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">
            <div className="flex items-center gap-4">
              <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full" style={{ background: accent.hex }} />Utstedt: <span className="font-semibold text-slate-800">184 000</span></span>
              <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-emerald-500" />Innløst: <span className="font-semibold text-slate-800">62 000</span></span>
            </div>
            <span className="text-emerald-600">Innløsing-rate 33,7% · +2,1 pp vs uka</span>
          </div>
        </Card>

        <Card title="Belønnings-katalog" subtitle="6 aktive belønninger" className="col-span-5">
          <ul className="divide-y divide-slate-100">
            {belonninger.map((b, i) => (
              <li key={i} className="py-3 flex items-center gap-3 first:pt-0 last:pb-0" data-testid={`row-belonning-${i}`}>
                <div className={`w-9 h-9 rounded-md ${accent.soft} ${accent.text} grid place-items-center text-sm shrink-0`}>★</div>
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] font-medium text-slate-800">{b.navn}</div>
                  <div className="text-[11px] text-slate-500">{b.poeng === 0 ? "Auto-tildeles" : `${b.poeng} pt`} · {b.tilgjengelig} · innløst 30d: {b.innloest}</div>
                </div>
                <button
                  className={`relative w-9 h-5 rounded-full shrink-0 transition ${b.paa ? accent.bg : "bg-slate-200"}`}
                  data-testid={`toggle-belonning-${i}`}
                  aria-pressed={b.paa}
                >
                  <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition ${b.paa ? "left-[18px]" : "left-0.5"}`} />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </NerveShell>
    {valgtMedlem && <MedlemDetaljDrawerOverlay record={valgtMedlem} onClose={() => setValgtMedlem(null)} />}
    </>
  );
}
