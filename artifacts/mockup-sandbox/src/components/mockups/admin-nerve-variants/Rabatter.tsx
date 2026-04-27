import { useCallback, useState } from "react";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, StatusPill, ACCENTS, useNerveNavSelect } from "./_shell";
import { RabattKodeDetaljDrawerOverlay, RabattKodeRecord } from "./RabattKodeDetaljDrawer";
import { RabattSkaperOverlay } from "./RabattSkaper";
import { useOverlayParam } from "./useOverlayParam";

const accent = ACCENTS.blue;

const nav = nettbutikkNav("rabatt");

type Type = "%" | "kr" | "Frakt-fri" | "1+1";
const typeChip: Record<Type, string> = {
  "%":         "bg-blue-50 text-blue-700",
  "kr":        "bg-emerald-50 text-emerald-700",
  "Frakt-fri": "bg-cyan-50 text-cyan-700",
  "1+1":       "bg-violet-50 text-violet-700",
};

type Status = "Aktiv" | "Pauset" | "Utløpt" | "Planlagt";
const statusTone: Record<Status, "ok" | "warn" | "neutral" | "info"> = {
  "Aktiv":    "ok",
  "Pauset":   "warn",
  "Utløpt":   "neutral",
  "Planlagt": "info",
};

type CodeRow = {
  kode: string;
  type: Type;
  verdi: string;
  bruk: string;
  bruk30d: string;
  konv: string;
  utlop: string;
  status: Status;
};

const koder: CodeRow[] = [
  { kode: "SOMMER25",     type: "%",         verdi: "25 %",   bruk: "182 / 500",   bruk30d: "182", konv: "+18 %", utlop: "30. sep 2026", status: "Aktiv"    },
  { kode: "VIP10",        type: "%",         verdi: "10 %",   bruk: "412 / ∞",     bruk30d: "84",  konv: "+12 %", utlop: "ingen",        status: "Aktiv"    },
  { kode: "NYBEGYNNER",   type: "kr",        verdi: "kr 100", bruk: "284 / 1 000", bruk30d: "62",  konv: "+22 %", utlop: "31. des 2026", status: "Aktiv"    },
  { kode: "FRAKTFRI",     type: "Frakt-fri", verdi: "—",      bruk: "624 / ∞",     bruk30d: "118", konv: "+8 %",  utlop: "ingen",        status: "Aktiv"    },
  { kode: "BRONZE1PLUS1", type: "1+1",       verdi: "Bronze", bruk: "92 / 200",    bruk30d: "92",  konv: "+34 %", utlop: "30. apr 2026", status: "Aktiv"    },
  { kode: "PASKE20",      type: "%",         verdi: "20 %",   bruk: "248 / 300",   bruk30d: "0",   konv: "+16 %", utlop: "12. apr 2026", status: "Utløpt"   },
  { kode: "INFLUX-ANNA",  type: "%",         verdi: "15 %",   bruk: "68 / 200",    bruk30d: "42",  konv: "+24 %", utlop: "31. mai 2026", status: "Aktiv"    },
  { kode: "VINTER10",     type: "%",         verdi: "10 %",   bruk: "0 / 500",     bruk30d: "0",   konv: "—",     utlop: "01. nov 2026", status: "Planlagt" },
  { kode: "SOLVEIG-SE",   type: "kr",        verdi: "kr 150", bruk: "38 / 100",    bruk30d: "24",  konv: "+18 %", utlop: "31. mai 2026", status: "Aktiv"    },
  { kode: "STUDENT15",    type: "%",         verdi: "15 %",   bruk: "124 / 500",   bruk30d: "0",   konv: "+10 %", utlop: "ingen",        status: "Pauset"   },
];

type ToppRow = { kode: string; oms: string; ordre: number; aov: string };
const toppKoder: ToppRow[] = [
  { kode: "BRONZE1PLUS1", oms: "kr 184 280", ordre: 92,  aov: "+kr 320" },
  { kode: "FRAKTFRI",     oms: "kr 142 680", ordre: 118, aov: "+kr 180" },
  { kode: "SOMMER25",     oms: "kr 128 940", ordre: 182, aov: "+kr 240" },
  { kode: "VIP10",        oms: "kr  84 320", ordre: 84,  aov: "+kr 140" },
  { kode: "INFLUX-ANNA",  oms: "kr  62 480", ordre: 42,  aov: "+kr 280" },
];

type FlaggRow = { kode: string; flagg: string; antall: string; tone: "warn" | "crit" };
const misbruk: FlaggRow[] = [
  { kode: "VIP10",        flagg: "Samme IP brukt 12 ganger på 1 t",          antall: "12 ordre", tone: "crit" },
  { kode: "FRAKTFRI",     flagg: "Lavt-verdi-flom — snitt-ordre kr 89",      antall: "28 ordre", tone: "warn" },
  { kode: "SOMMER25",     flagg: "Bot-mønster · gjest-checkout uten konto",  antall: "6 ordre",  tone: "warn" },
  { kode: "INFLUX-ANNA",  flagg: "Brukt utenfor influencerens målgruppe",    antall: "4 ordre",  tone: "warn" },
];

const flaggTone: Record<"warn" | "crit", string> = {
  warn: "text-amber-600",
  crit: "text-rose-600",
};

const filterChips: { label: string; count: number; active?: boolean }[] = [
  { label: "Alle",     count: 28, active: true },
  { label: "Aktive",   count: 18 },
  { label: "Pauset",   count: 4 },
  { label: "Utløpt",   count: 5 },
  { label: "Planlagt", count: 1 },
];

export default function Rabatter() {
  const buildKode = (k: CodeRow): RabattKodeRecord => ({ id: k.kode, ...k });
  const resolveKode = useCallback((id: string): RabattKodeRecord | null => {
    const k = koder.find((x) => x.kode === id);
    return k ? buildKode(k) : null;
  }, []);
  const [valgtKode, setValgtKode] = useOverlayParam<RabattKodeRecord>("kode", resolveKode);
  const [visSkaper, setVisSkaper] = useState(false);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");
  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Rabatter & koder"]}
      pageTitle="Rabatter & koder"
      pageSubtitle="Administrer rabatt-koder, mål konverterings-løft og overvåk misbruk"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-import-codes">↥ Importer fra fil</button>
          <button onClick={() => setVisSkaper(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-code">+ Ny kode</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Rabatt-koder</div>
        <div className="text-sm text-slate-500 mt-0.5">18 aktive koder genererte 412 ordre med +14 % konverterings-løft siste 30 d.</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="AKTIVE KODER"           value="18"     sub="av 28 totalt"      delta="+3 denne uka"      deltaTone="up"   icon="%" />
        <KpiCard accent={accent} label="BRUKT 30d"              value="412"    sub="snitt 14 / dag"    delta="+22 % MoM"         deltaTone="up"   icon="◎" />
        <KpiCard accent={accent} label="RABATT-BELØP 30d"       value="38,2k"  sub="NOK · 2,8 % av salg" delta="+12 % MoM"        deltaTone="down" icon="$" />
        <KpiCard accent={accent} label="KONVERTERINGS-LØFT"     value="+14 %"  sub="vs ingen kode"     delta="+2 pp denne uka"   deltaTone="up"   icon="↗" />
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "MULIGHET · KAMPANJE", text: "BRONZE1PLUS1 har +34 % konverterings-løft — vurder å skalere 200 → 500", sub: "Estimert +kr 92 000 omsetning ved å åpne for 300 nye bruksturer.", onClick: goto("rapport"), testId: "ai-rabatt-0" },
          { tone: "advarsel", label: "ADVARSEL · MISBRUK", text: "VIP10 brukt 12 ganger fra samme IP siste time", sub: "Mulig bot-aktivitet — vurder rate-limit eller krev konto-innlogging.", onClick: goto("svindel"), testId: "ai-rabatt-1" },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
      <Card title="Rabatt-koder" subtitle="Sortert etter sist endret" className="col-span-12"
        action={
          <div className="flex gap-1.5 flex-wrap">
            {filterChips.map((c, i) => (
              <button
                key={i}
                className={`text-[11px] px-2.5 py-1 rounded-full border ${c.active ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                data-testid={`chip-filter-${c.label.toLowerCase()}`}
              >
                {c.label} ({c.count})
              </button>
            ))}
          </div>
        }
      >
        <table className="w-full text-sm">
          <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
            <tr>
              <th className="text-left py-2">Kode</th>
              <th className="text-left">Type</th>
              <th className="text-left">Verdi</th>
              <th className="text-left">Bruk</th>
              <th className="text-right">Bruk 30d</th>
              <th className="text-right">Konv.-løft</th>
              <th className="text-left pl-4">Utløper</th>
              <th className="text-left">Status</th>
              <th className="text-right">Handling</th>
            </tr>
          </thead>
          <tbody>
            {koder.map((k) => (
              <tr
                key={k.kode}
                className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50 transition"
                onClick={() => setValgtKode(buildKode(k), k.kode)}
                data-testid={`row-kode-${k.kode}`}
              >
                <td className="py-2.5 font-mono text-[12px] font-semibold text-slate-800">{k.kode}</td>
                <td><span className={`text-[11px] font-medium px-2 py-0.5 rounded ${typeChip[k.type]}`}>{k.type}</span></td>
                <td className="text-slate-700 tabular-nums">{k.verdi}</td>
                <td className="text-[12px] text-slate-600 tabular-nums">{k.bruk}</td>
                <td className="text-right tabular-nums font-semibold">{k.bruk30d}</td>
                <td className="text-right tabular-nums text-emerald-600 font-medium">{k.konv}</td>
                <td className="pl-4 text-[12px] text-slate-500">{k.utlop}</td>
                <td><StatusPill tone={statusTone[k.status]}>{k.status}</StatusPill></td>
                <td className="text-right">
                  <button className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-rediger-${k.kode}`}>Rediger →</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Topp-presterende koder" subtitle="Omsetning siste 30 dager" className="col-span-7"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-all-codes">Se alle →</button>}
        >
          <ul className="divide-y divide-slate-100">
            {toppKoder.map((t, i) => (
              <li key={t.kode} className="py-3 flex items-center gap-3" data-testid={`row-topp-${i}`}>
                <div className={`w-8 h-8 rounded grid place-items-center ${accent.soft} ${accent.text} font-mono text-[11px] font-semibold shrink-0`}>{i + 1}</div>
                <div className="flex-1 min-w-0">
                  <div className="font-mono text-[13px] font-semibold text-slate-800">{t.kode}</div>
                  <div className="text-[11px] text-slate-500">{t.ordre} ordre · AOV-løft {t.aov}</div>
                </div>
                <div className="text-right tabular-nums">
                  <div className="text-sm font-semibold text-slate-800">{t.oms}</div>
                  <div className="text-[10px] text-slate-500 uppercase tracking-wider">omsetning</div>
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Misbruk-overvåking" subtitle="AI-flaggede mønstre siste 24 t" className="col-span-5"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-fraud-rules">Regler →</button>}
        >
          <ul className="divide-y divide-slate-100">
            {misbruk.map((f, i) => (
              <li key={i} className="py-3 flex items-start gap-3" data-testid={`row-misbruk-${i}`}>
                <span className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${f.tone === "crit" ? "bg-rose-500" : "bg-amber-500"}`} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className="font-mono text-[12px] font-semibold text-slate-800">{f.kode}</span>
                    <span className="text-[10px] text-slate-400 tabular-nums">· {f.antall}</span>
                  </div>
                  <div className={`text-[12px] ${flaggTone[f.tone]}`}>{f.flagg}</div>
                </div>
                <button className={`text-[11px] ${accent.text} font-medium hover:underline shrink-0`} data-testid={`btn-undersok-${i}`}>Undersøk →</button>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </NerveShell>
    {valgtKode && <RabattKodeDetaljDrawerOverlay record={valgtKode} onClose={() => setValgtKode(null)} />}
    {visSkaper && <RabattSkaperOverlay onClose={() => setVisSkaper(false)} />}
    </>
  );
}
