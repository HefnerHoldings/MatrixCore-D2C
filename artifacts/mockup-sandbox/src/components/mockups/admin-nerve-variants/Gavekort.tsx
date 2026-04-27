import { useCallback } from "react";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, Bars, StatusPill, ACCENTS, useNerveNavSelect } from "./_shell";
import { GavekortDetaljDrawerOverlay, GavekortRecord } from "./GavekortDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";

const accent = ACCENTS.blue;

const nav = nettbutikkNav("gavekort");

type KortStatus = "Aktiv" | "Brukt opp" | "Utløpt" | "Sperret";
const statusTone: Record<KortStatus, "info" | "neutral" | "warn" | "crit"> = {
  "Aktiv":     "info",
  "Brukt opp": "neutral",
  "Utløpt":    "warn",
  "Sperret":   "crit",
};

type Kort = {
  kode: string;
  kjopt: string;
  kjoper: string;
  mottaker: string;
  verdi: string;
  gjenstaar: string;
  utlop: string;
  status: KortStatus;
};

const kort: Kort[] = [
  { kode: "RT-4821-9938", kjopt: "12.04.2026", kjoper: "Anna Bergersen",   mottaker: "Marit Bergersen",  verdi: "kr 1 000", gjenstaar: "kr 1 000", utlop: "12.04.2028", status: "Aktiv"     },
  { kode: "RT-4821-7441", kjopt: "08.04.2026", kjoper: "Marius Olsen",     mottaker: "Sofie Olsen",      verdi: "kr 500",   gjenstaar: "kr 0",     utlop: "08.04.2028", status: "Brukt opp" },
  { kode: "RT-4821-3920", kjopt: "02.04.2026", kjoper: "Solveig Eide",     mottaker: "Henrik Eide",      verdi: "kr 2 000", gjenstaar: "kr 1 240", utlop: "02.04.2028", status: "Aktiv"     },
  { kode: "RT-4820-1184", kjopt: "28.03.2026", kjoper: "Henrik Vatn",      mottaker: "Lise Vatn",        verdi: "kr 500",   gjenstaar: "kr 500",   utlop: "28.03.2028", status: "Aktiv"     },
  { kode: "RT-4820-0312", kjopt: "20.03.2026", kjoper: "Ingrid Halvorsen", mottaker: "Truls Halvorsen",  verdi: "kr 1 000", gjenstaar: "kr 280",   utlop: "20.03.2028", status: "Aktiv"     },
  { kode: "RT-4819-8847", kjopt: "12.03.2026", kjoper: "Lars Pedersen",    mottaker: "Oda Pedersen",     verdi: "kr 250",   gjenstaar: "kr 0",     utlop: "12.03.2028", status: "Brukt opp" },
  { kode: "RT-4818-5520", kjopt: "01.10.2024", kjoper: "Kari Nordmann",    mottaker: "Eskild Knutsen",   verdi: "kr 500",   gjenstaar: "kr 500",   utlop: "01.10.2024", status: "Utløpt"    },
  { kode: "RT-4818-1102", kjopt: "14.02.2026", kjoper: "Marte Lie",        mottaker: "Jonas Strand",     verdi: "kr 1 000", gjenstaar: "kr 1 000", utlop: "14.02.2028", status: "Sperret"   },
];

type Innloest = {
  kode: string;
  ordre: string;
  kunde: string;
  dato: string;
  brukt: string;
  rest: string;
};

const innloestList: Innloest[] = [
  { kode: "RT-4821-7441", ordre: "#4892", kunde: "Sofie Olsen",      dato: "23.04.2026", brukt: "kr 500",   rest: "kr 0"     },
  { kode: "RT-4821-3920", ordre: "#4890", kunde: "Henrik Eide",      dato: "22.04.2026", brukt: "kr 760",   rest: "kr 1 240" },
  { kode: "RT-4820-0312", ordre: "#4886", kunde: "Truls Halvorsen",  dato: "20.04.2026", brukt: "kr 720",   rest: "kr 280"   },
  { kode: "RT-4819-8847", ordre: "#4881", kunde: "Oda Pedersen",     dato: "18.04.2026", brukt: "kr 250",   rest: "kr 0"     },
  { kode: "RT-4819-2204", ordre: "#4878", kunde: "Camilla Berg",     dato: "16.04.2026", brukt: "kr 1 000", rest: "kr 0"     },
  { kode: "RT-4818-9091", ordre: "#4874", kunde: "Eskild Knutsen",   dato: "14.04.2026", brukt: "kr 500",   rest: "kr 500"   },
  { kode: "RT-4818-4422", ordre: "#4870", kunde: "Marte Lie",        dato: "11.04.2026", brukt: "kr 380",   rest: "kr 120"   },
  { kode: "RT-4817-7716", ordre: "#4866", kunde: "Jonas Strand",     dato: "08.04.2026", brukt: "kr 1 240", rest: "kr 760"   },
];

const salgPerMnd = [4200, 4800, 5100, 5400, 5800, 6200, 7100, 7800, 8200, 8900, 9400, 18400];
const mndLabels = ["Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Des", "Jan", "Feb", "Mar", "Apr"];

const valorer = [
  { v: "kr 250",  paa: true },
  { v: "kr 500",  paa: true },
  { v: "kr 1 000", paa: true },
  { v: "kr 2 000", paa: true },
];

const designVarianter = [
  { id: "klassisk",   navn: "Klassisk gull",   bg: "linear-gradient(135deg, #d4af37 0%, #8a6d1f 100%)", aktiv: true  },
  { id: "minimal",    navn: "Minimalistisk",   bg: "linear-gradient(135deg, #1f2937 0%, #0f172a 100%)", aktiv: false },
  { id: "sommer",     navn: "Sommer-edition",  bg: "linear-gradient(135deg, #f59e0b 0%, #ec4899 100%)", aktiv: false },
];

const innstillingToggles = [
  { label: "Send som e-post",       paa: true,  desc: "Mottaker får digitalt gavekort i innboksen umiddelbart." },
  { label: "Skriv ut PDF",          paa: false, desc: "Kjøper får PDF-versjon for utskrift som fysisk gavekort." },
  { label: "Påminnelse før utløp",  paa: true,  desc: "Mottaker får påminnelse 30 dager før gavekortet utløper." },
];

export default function Gavekort() {
  const buildKort = (k: Kort): GavekortRecord => ({ id: k.kode, ...k });
  const resolveKort = useCallback((id: string): GavekortRecord | null => {
    const k = kort.find((x) => x.kode === id);
    return k ? buildKort(k) : null;
  }, []);
  const [valgtKort, setValgtKort] = useOverlayParam<GavekortRecord>("gavekort", resolveKort);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");
  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Gavekort"]}
      pageTitle="Gavekort"
      pageSubtitle="Salg, innløsing og saldo-administrasjon for digitale gavekort"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-eksporter-gavekort">↗ Eksporter</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-utsted-gavekort">+ Utsted gavekort</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Gavekort-oversikt</div>
        <div className="text-sm text-slate-500 mt-0.5">124 aktive kort · kr 84 200 solgt siste 30 d · snitt-verdi kr 678.</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="SOLGT 30d"     value="kr 84 200" sub="124 kort utstedt"     delta="+18 % MoM"        deltaTone="up"   icon="$" />
        <KpiCard accent={accent} label="INNLØST 30d"   value="kr 62 800" sub="74 % innløsings-rate" delta="+8 % MoM"         deltaTone="up"   icon="✓" />
        <KpiCard accent={accent} label="AKTIVE KORT"   value="124"       sub="kr 32 400 saldo"      delta="+12 vs forrige mnd" deltaTone="up"   icon="◈" />
        <KpiCard accent={accent} label="SNITT-VERDI"   value="kr 678"    sub="modus: kr 500"        delta="+kr 42 vs snitt"   deltaTone="up"   icon="↗" />
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "MULIGHET · KAMPANJE", text: "Julen øker gavekort-salg 4x — start kampanje 15. november for maks effekt", sub: "Anbefaler eget landingside med limited-edition design og bonus-poeng for kjøp over kr 1 000.", onClick: goto("rapport"), testId: "ai-gavekort-0" },
          { tone: "advarsel", label: "ADVARSEL · DORMANT",  text: "3 kort har vært ubrukt over 18 måneder — totalt kr 2 480 i ubrukt saldo", sub: "Send påminnelse til mottakere før utløp og tilby bonus 100 pt ved bruk.", onClick: goto("kunder"), testId: "ai-gavekort-1" },
          { tone: "kritisk",  label: "INFO · KANAL",        text: "Digitale gavekort har 1,8x høyere innløsings-rate enn fysiske", sub: "Vurder å fase ut PDF-utskrift og standardisere på e-post-versjon.", onClick: goto("rapport"), testId: "ai-gavekort-2" },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Aktive gavekort" subtitle="8 av 124 kort — sortert nyeste først" className="col-span-7">
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Kort-kode</th>
                <th className="text-left">Kjøpt</th>
                <th className="text-left">Kjøper</th>
                <th className="text-left">Mottaker</th>
                <th className="text-right">Verdi</th>
                <th className="text-right">Gjenstår</th>
                <th className="text-left pl-3">Utløp</th>
                <th className="text-left pl-3">Status</th>
                <th className="text-right">Handling</th>
              </tr>
            </thead>
            <tbody>
              {kort.map((k) => (
                <tr
                  key={k.kode}
                  className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50 transition"
                  onClick={() => setValgtKort(buildKort(k), k.kode)}
                  data-testid={`row-kort-${k.kode}`}
                >
                  <td className="py-2.5 font-mono text-[12px] text-slate-800">{k.kode}</td>
                  <td className="text-slate-500 text-[12px] tabular-nums">{k.kjopt}</td>
                  <td className="text-slate-700 text-[13px]">{k.kjoper}</td>
                  <td className="text-slate-700 text-[13px]">{k.mottaker}</td>
                  <td className="text-right tabular-nums text-slate-700">{k.verdi}</td>
                  <td className="text-right font-semibold tabular-nums">{k.gjenstaar}</td>
                  <td className="pl-3 text-slate-500 text-[12px] tabular-nums">{k.utlop}</td>
                  <td className="pl-3"><StatusPill tone={statusTone[k.status]}>{k.status}</StatusPill></td>
                  <td className="text-right">
                    <button className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-vis-kort-${k.kode}`}>Vis →</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card title="Salg per måned siste 12 mnd" subtitle="NOK · desember markert" className="col-span-5">
          <Bars data={salgPerMnd} color={accent.hex} labels={mndLabels} height={180} highlight={7} />
          <div className="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-500">
            Topp-måned: <span className="font-semibold text-amber-600">Desember — kr 18 400</span> · 4x snittet på kr 4 600.
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Innløs-historikk" subtitle="8 siste innløsninger" className="col-span-7">
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Kort-kode</th>
                <th className="text-left">Ordre</th>
                <th className="text-left">Kunde</th>
                <th className="text-left">Dato</th>
                <th className="text-right">Brukt-beløp</th>
                <th className="text-right">Gjenstår-etter</th>
              </tr>
            </thead>
            <tbody>
              {innloestList.map((i) => (
                <tr key={i.kode + i.ordre} className="border-b border-slate-50 last:border-0" data-testid={`row-innloest-${i.kode}`}>
                  <td className="py-2.5 font-mono text-[12px] text-slate-800">{i.kode}</td>
                  <td className="font-medium text-slate-800 tabular-nums">{i.ordre}</td>
                  <td className="text-slate-700 text-[13px]">{i.kunde}</td>
                  <td className="text-slate-500 text-[12px] tabular-nums">{i.dato}</td>
                  <td className="text-right font-semibold tabular-nums">{i.brukt}</td>
                  <td className="text-right tabular-nums text-slate-500">{i.rest}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card title="Gavekort-design & innstillinger" subtitle="Aktive valg for nye gavekort" className="col-span-5">
          <div className="space-y-5">
            <div>
              <div className="text-[10px] tracking-[0.15em] text-slate-500 uppercase mb-2">Design-preview</div>
              <div className="grid grid-cols-3 gap-2">
                {designVarianter.map((d) => (
                  <button
                    key={d.id}
                    className={`relative rounded-md p-3 text-white text-[11px] aspect-[7/4] flex flex-col justify-between transition ${d.aktiv ? `ring-2 ${accent.ring}` : "ring-1 ring-slate-200"}`}
                    style={{ background: d.bg }}
                    data-testid={`design-${d.id}`}
                  >
                    <span className="font-semibold tracking-wider text-[10px] uppercase">Royal Tan</span>
                    <span className="text-[9px] opacity-80">{d.navn}</span>
                    {d.aktiv && <span className="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-white shadow" />}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-[10px] tracking-[0.15em] text-slate-500 uppercase mb-2">Faste valører</div>
              <div className="flex flex-wrap gap-2">
                {valorer.map((v, i) => (
                  <button
                    key={i}
                    className={`text-[12px] px-3 py-1.5 rounded-md border ${v.paa ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500"}`}
                    data-testid={`valor-${i}`}
                  >
                    {v.v}
                  </button>
                ))}
                <button className="text-[12px] px-3 py-1.5 rounded-md border border-dashed border-slate-300 text-slate-500 hover:bg-slate-50" data-testid="valor-custom">+ Tillat egen verdi</button>
              </div>
            </div>

            <div>
              <div className="text-[10px] tracking-[0.15em] text-slate-500 uppercase mb-2">Gyldighets-periode</div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  defaultValue={24}
                  className="w-20 text-[13px] bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5 focus:outline-none focus:bg-white tabular-nums"
                  data-testid="input-gyldighet"
                />
                <span className="text-[12px] text-slate-600">måneder fra utstedelse</span>
              </div>
            </div>

            <div>
              <div className="text-[10px] tracking-[0.15em] text-slate-500 uppercase mb-2">Levering & varsler</div>
              <ul className="divide-y divide-slate-100">
                {innstillingToggles.map((t, i) => (
                  <li key={i} className="py-2.5 flex items-start gap-3 first:pt-0 last:pb-0">
                    <button
                      className={`relative w-9 h-5 rounded-full shrink-0 transition ${t.paa ? accent.bg : "bg-slate-200"}`}
                      data-testid={`toggle-innstilling-${i}`}
                      aria-pressed={t.paa}
                    >
                      <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition ${t.paa ? "left-[18px]" : "left-0.5"}`} />
                    </button>
                    <div className="flex-1 min-w-0">
                      <div className="text-[12px] font-medium text-slate-800">{t.label}</div>
                      <div className="text-[10px] text-slate-500 mt-0.5">{t.desc}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Card>
      </div>
    </NerveShell>
    {valgtKort && <GavekortDetaljDrawerOverlay record={valgtKort} onClose={() => setValgtKort(null)} />}
    </>
  );
}
