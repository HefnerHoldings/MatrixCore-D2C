import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, LineChart, StatusPill, ACCENTS, useNerveNavSelect } from "./_shell";

const accent = ACCENTS.blue;

const nav = nettbutikkNav("svindel");

type RiskStatus = "Kvarantene" | "Manuell-sjekk" | "Auto-blokkert" | "Frigitt";
const riskStatusTone: Record<RiskStatus, "info" | "warn" | "crit" | "ok"> = {
  "Kvarantene":    "warn",
  "Manuell-sjekk": "info",
  "Auto-blokkert": "crit",
  "Frigitt":       "ok",
};

type Recommend = "Avvis" | "Tillat" | "Eskaler";
const recChip: Record<Recommend, string> = {
  "Avvis":   "bg-rose-50 text-rose-700",
  "Tillat":  "bg-emerald-50 text-emerald-700",
  "Eskaler": "bg-amber-50 text-amber-700",
};

type RiskRow = {
  id: string;
  tid: string;
  kunde: string;
  belop: string;
  score: number;
  arsaker: string[];
  status: RiskStatus;
  rec: Recommend;
};

const riskKo: RiskRow[] = [
  { id: "#4892", tid: "for 12 min", kunde: "Marius Olsen",     belop: "kr 3 480", score: 92, arsaker: ["Ny IP", "Mismatch adresse", "Stort beløp"], status: "Kvarantene",    rec: "Avvis"   },
  { id: "#4891", tid: "for 28 min", kunde: "Henrik Vatn",      belop: "kr 1 290", score: 84, arsaker: ["Ny IP", "Mange forsøk"],                       status: "Manuell-sjekk", rec: "Eskaler" },
  { id: "#4890", tid: "for 41 min", kunde: "Ingrid Halvorsen", belop: "kr 2 180", score: 78, arsaker: ["Mismatch adresse", "Mange forsøk"],            status: "Manuell-sjekk", rec: "Eskaler" },
  { id: "#4888", tid: "for 1 t",    kunde: "Lars Pedersen",    belop: "kr 4 920", score: 96, arsaker: ["Ny IP", "Mismatch adresse", "Stort beløp"],    status: "Auto-blokkert", rec: "Avvis"   },
  { id: "#4886", tid: "for 1 t",    kunde: "Solveig Eide",     belop: "kr 690",   score: 71, arsaker: ["Ny IP", "Vipps OK"],                           status: "Manuell-sjekk", rec: "Tillat"  },
  { id: "#4884", tid: "for 2 t",    kunde: "Anna Bergersen",   belop: "kr 1 240", score: 62, arsaker: ["Mismatch adresse"],                            status: "Frigitt",       rec: "Tillat"  },
  { id: "#4882", tid: "for 2 t",    kunde: "Marte Lie",        belop: "kr 2 940", score: 88, arsaker: ["Ny IP", "Stort beløp", "Mange forsøk"],        status: "Auto-blokkert", rec: "Avvis"   },
  { id: "#4880", tid: "for 3 t",    kunde: "Jonas Strand",     belop: "kr 980",   score: 76, arsaker: ["Mismatch adresse", "Mange forsøk"],            status: "Manuell-sjekk", rec: "Eskaler" },
];

function scoreColor(score: number): string {
  if (score >= 85) return "#E11D48";
  if (score >= 70) return "#F59E0B";
  return "#10B981";
}

const sammeKort = [
  { mask: "**** **** **** 4821", ordre: 4, total: "kr 8 920" },
  { mask: "**** **** **** 1138", ordre: 3, total: "kr 5 480" },
  { mask: "**** **** **** 9072", ordre: 2, total: "kr 3 240" },
];

const sammeIp = [
  { ip: "84.213.45.92",   ordre: 5, total: "kr 12 400" },
  { ip: "188.94.221.18",  ordre: 3, total: "kr 6 870" },
];

const epostAlias = [
  { base: "marius.olsen@gmail.com", varianter: 4, total: "kr 4 280" },
  { base: "anna.b@gmail.com",       varianter: 3, total: "kr 2 940" },
];

const adresseLikhet = [
  { adresse: "Storgata 12B, Oslo",    kunder: 4, total: "kr 6 480" },
  { adresse: "Bryggegata 7, Bergen",  kunder: 3, total: "kr 4 120" },
];

const chargebackSerie = [4, 6, 5, 8, 7, 9, 6, 8, 11, 9, 12, 14];
const chargebackLabels = ["des", "jan", "feb", "mar", "apr", "mai", "jun", "jul", "aug", "sep", "okt", "nov"];

type CbStatus = "Åpen" | "Bestridt" | "Tapt" | "Vunnet";
const cbStatusTone: Record<CbStatus, "info" | "warn" | "crit" | "ok"> = {
  "Åpen":     "warn",
  "Bestridt": "info",
  "Tapt":     "crit",
  "Vunnet":   "ok",
};

const chargebackSaker: { ordre: string; belop: string; arsak: string; status: CbStatus; frist: string }[] = [
  { ordre: "#4720", belop: "kr 1 480", arsak: "Frukt-protest",   status: "Åpen",     frist: "om 3 dager"  },
  { ordre: "#4694", belop: "kr 690",   arsak: "Aldri-mottatt",   status: "Bestridt", frist: "om 7 dager"  },
  { ordre: "#4651", belop: "kr 2 940", arsak: "Uautorisert",     status: "Bestridt", frist: "om 12 dager" },
  { ordre: "#4612", belop: "kr 980",   arsak: "Frukt-protest",   status: "Tapt",     frist: "utløpt"      },
  { ordre: "#4584", belop: "kr 1 290", arsak: "Aldri-mottatt",   status: "Vunnet",   frist: "avsluttet"   },
  { ordre: "#4521", belop: "kr 3 480", arsak: "Uautorisert",     status: "Vunnet",   frist: "avsluttet"   },
];

const svindelRegler: { label: string; sub: string; on: boolean }[] = [
  { label: "Blokker IP fra høy-risiko-land",            sub: "12 land i listen — auto-oppdatert ukentlig", on: true  },
  { label: "Krev 3DS over kr 3 000",                    sub: "Sterk autentisering for store beløp",         on: true  },
  { label: "Match kort-adresse mot leverings-adresse",  sub: "Toleranse: by + postnr må matche",            on: true  },
  { label: "Maks 3 forsøk per kort/15 min",             sub: "Brute-force-vern på betaling",                on: true  },
  { label: "Flagg ny e-post + ny adresse",              sub: "Send til manuell sjekk-kø",                   on: false },
  { label: "AI risiko-score over 75 = manuell sjekk",   sub: "Terskel kan justeres per produkt-kategori",   on: true  },
];

const vippsBeskyttelse: { label: string; sub: string; on: boolean }[] = [
  { label: "Sterk autentisering",   sub: "BankID via Vipps for nye kunder",       on: true  },
  { label: "3DS",                   sub: "Aktivert for alle kort-transaksjoner",  on: true  },
  { label: "Risiko-API",            sub: "Sanntids risiko-score fra Vipps",       on: true  },
  { label: "Refusjon-flagg",        sub: "Auto-flagg ordre fra refusjon-historikk", on: false },
];

const klarnaBeskyttelse: { label: string; sub: string; on: boolean }[] = [
  { label: "Klarna Risk Suite",         sub: "ML-basert svindel-deteksjon",            on: true  },
  { label: "Auto-decline-regler",       sub: "12 aktive regler · 6 fra Royal Tan",     on: true  },
  { label: "Manual review-kø",          sub: "Ordre med score 60-80 til manuell sjekk", on: true  },
  { label: "Faktura-svindel-deteksjon", sub: "Identitets-verifisering for faktura",    on: false },
];

function ToggleRow({ label, sub, on, testId }: { label: string; sub: string; on: boolean; testId: string }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2.5 border-b border-slate-50 last:border-0" data-testid={testId}>
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-slate-800 leading-snug">{label}</div>
        <div className="text-[11px] text-slate-500 mt-0.5">{sub}</div>
      </div>
      <button
        type="button"
        className={`relative shrink-0 w-9 h-5 rounded-full transition ${on ? accent.bg : "bg-slate-200"}`}
        data-testid={`toggle-${testId}`}
        aria-pressed={on}
      >
        <span className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
      </button>
    </div>
  );
}

export default function SvindelSenter() {
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");
  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Svindel-senter"]}
      pageTitle="Svindel-senter"
      pageSubtitle="AI-risiko-scoring av ordre, mønster-deteksjon og chargeback-håndtering"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-export-rapport">⊕ Eksporter rapport</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-ny-regel">+ Ny svindel-regel</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Svindel-senter</div>
        <div className="text-sm text-slate-500 mt-0.5">6 ordre i risiko-kø · 23 blokkert siste 7 dager · chargeback-rate 0,18 %.</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="HØY-RISIKO-ORDRE"    value="6"      sub="venter manuell sjekk"  delta="+2 siste time"     deltaTone="down" icon="◔" />
        <KpiCard accent={accent} label="BLOKKERT 7d"         value="23"     sub="auto-avvist av regler" delta="+8 vs forrige uke" deltaTone="up"   icon="!" />
        <KpiCard accent={accent} label="FALSE POSITIVES 7d"  value="2"      sub="frigitt etter sjekk"   delta="-3 vs forrige uke" deltaTone="up"   icon="✓" />
        <KpiCard accent={accent} label="CHARGEBACK-RATE"     value="0,18 %" sub="rullende 30 dager"     delta="+0,06 pp MoM"      deltaTone="down" icon="$" />
      </div>

      <AiInsightRow
        items={[
          { tone: "kritisk",  label: "KRITISK · IP-MØNSTER", text: "3 ordre fra samme IP-blokk siste time, totalt kr 12 400", sub: "84.213.45.92 — auto-blokkert av regel «Maks 3 forsøk per kort».", onClick: goto("ordre"), testId: "ai-svindel-0" },
          { tone: "advarsel", label: "ADVARSEL · KLARNA",    text: "Klarna-chargeback-rate steg fra 0,12 % til 0,18 %",        sub: "Mønster: 4 av 6 saker knyttet til Express Bronze Tan på .se-domenet.", onClick: goto("ref"), testId: "ai-svindel-1" },
          { tone: "mulighet", label: "MULIGHET · REGEL",     text: "Ny regel ville fanget 4 av 5 siste-måneds-svindler",       sub: "Foreslått: «Flagg ny e-post + ny adresse + beløp over kr 1 500».", onClick: goto("rapport"), testId: "ai-svindel-2" },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Risiko-kø" subtitle="Sortert etter risiko-score" className="col-span-7">
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Ordre</th>
                <th className="text-left">Tid</th>
                <th className="text-left">Kunde</th>
                <th className="text-right">Beløp</th>
                <th className="text-left pl-3">Risiko</th>
                <th className="text-left pl-3">Årsaker</th>
                <th className="text-left pl-3">Status</th>
                <th className="text-left pl-3">AI</th>
                <th className="text-right">Handling</th>
              </tr>
            </thead>
            <tbody>
              {riskKo.map((r) => (
                <tr key={r.id} className="border-b border-slate-50 last:border-0 align-top" data-testid={`row-risk-${r.id.replace("#", "")}`}>
                  <td className="py-2.5 font-medium text-slate-800 tabular-nums">{r.id}</td>
                  <td className="text-slate-500 text-xs">{r.tid}</td>
                  <td className="text-slate-800">{r.kunde}</td>
                  <td className="text-right font-semibold tabular-nums">{r.belop}</td>
                  <td className="pl-3 min-w-[110px]">
                    <div className="flex items-center gap-2">
                      <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full rounded-full" style={{ width: `${r.score}%`, background: scoreColor(r.score) }} />
                      </div>
                      <span className="text-[11px] font-semibold tabular-nums" style={{ color: scoreColor(r.score) }}>{r.score}</span>
                    </div>
                  </td>
                  <td className="pl-3">
                    <div className="flex flex-wrap gap-1 max-w-[180px]">
                      {r.arsaker.map((a, i) => (
                        <span key={i} className="text-[10px] px-1.5 py-0.5 bg-slate-100 text-slate-600 rounded">{a}</span>
                      ))}
                    </div>
                  </td>
                  <td className="pl-3"><StatusPill tone={riskStatusTone[r.status]}>{r.status}</StatusPill></td>
                  <td className="pl-3"><span className={`text-[10px] font-medium px-2 py-0.5 rounded ${recChip[r.rec]}`}>{r.rec}</span></td>
                  <td className="text-right whitespace-nowrap">
                    <button className="text-[11px] text-emerald-600 font-medium hover:underline mr-2" data-testid={`btn-tillat-${r.id.replace("#", "")}`}>Tillat</button>
                    <button className="text-[11px] text-rose-600 font-medium hover:underline" data-testid={`btn-avvis-${r.id.replace("#", "")}`}>Avvis</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card title="Mønster-deteksjon" subtitle="Aktive svindel-mønstre siste 24 t" className="col-span-5">
          <div className="space-y-4">
            <div>
              <div className="text-[11px] font-semibold text-slate-700 uppercase tracking-wider mb-2">Samme kort, ulike kunder</div>
              {sammeKort.map((s, i) => (
                <div key={i} className="flex items-center justify-between py-1.5 border-b border-slate-50 last:border-0" data-testid={`pattern-kort-${i}`}>
                  <div className="text-[12px] font-mono text-slate-700">{s.mask}</div>
                  <div className="flex items-center gap-3">
                    <span className="text-[11px] text-slate-500">{s.ordre} ordre</span>
                    <span className="text-[11px] font-semibold text-slate-800 tabular-nums">{s.total}</span>
                    <button className={`text-[11px] ${accent.text} hover:underline`} data-testid={`btn-undersok-kort-${i}`}>Undersøk →</button>
                  </div>
                </div>
              ))}
            </div>

            <div>
              <div className="text-[11px] font-semibold text-slate-700 uppercase tracking-wider mb-2">Samme IP, ulike adresser</div>
              {sammeIp.map((s, i) => (
                <div key={i} className="flex items-center justify-between py-1.5 border-b border-slate-50 last:border-0" data-testid={`pattern-ip-${i}`}>
                  <div className="text-[12px] font-mono text-slate-700">{s.ip}</div>
                  <div className="flex items-center gap-3">
                    <span className="text-[11px] text-slate-500">{s.ordre} ordre</span>
                    <span className="text-[11px] font-semibold text-slate-800 tabular-nums">{s.total}</span>
                    <button className={`text-[11px] ${accent.text} hover:underline`} data-testid={`btn-undersok-ip-${i}`}>Undersøk →</button>
                  </div>
                </div>
              ))}
            </div>

            <div>
              <div className="text-[11px] font-semibold text-slate-700 uppercase tracking-wider mb-2">E-post-aliaser (gmail+)</div>
              {epostAlias.map((s, i) => (
                <div key={i} className="flex items-center justify-between py-1.5 border-b border-slate-50 last:border-0" data-testid={`pattern-epost-${i}`}>
                  <div className="text-[12px] text-slate-700 truncate max-w-[180px]">{s.base}</div>
                  <div className="flex items-center gap-3">
                    <span className="text-[11px] text-slate-500">{s.varianter} varianter</span>
                    <span className="text-[11px] font-semibold text-slate-800 tabular-nums">{s.total}</span>
                    <button className={`text-[11px] ${accent.text} hover:underline`} data-testid={`btn-undersok-epost-${i}`}>Undersøk →</button>
                  </div>
                </div>
              ))}
            </div>

            <div>
              <div className="text-[11px] font-semibold text-slate-700 uppercase tracking-wider mb-2">Adresse-likhet (fuzzy match)</div>
              {adresseLikhet.map((s, i) => (
                <div key={i} className="flex items-center justify-between py-1.5 border-b border-slate-50 last:border-0" data-testid={`pattern-adresse-${i}`}>
                  <div className="text-[12px] text-slate-700 truncate max-w-[180px]">{s.adresse}</div>
                  <div className="flex items-center gap-3">
                    <span className="text-[11px] text-slate-500">{s.kunder} kunder</span>
                    <span className="text-[11px] font-semibold text-slate-800 tabular-nums">{s.total}</span>
                    <button className={`text-[11px] ${accent.text} hover:underline`} data-testid={`btn-undersok-adresse-${i}`}>Undersøk →</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Chargeback-historikk siste 12 mnd" subtitle="Vipps + Klarna samlet" className="col-span-8">
          <LineChart series={chargebackSerie} color={accent.hex} labels={chargebackLabels} />
          <div className="flex justify-between text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">
            <div>Total siste 12 mnd: <span className="font-semibold text-slate-800">99 saker</span></div>
            <div className="text-rose-600">Trend: +24 % vs forrige periode</div>
          </div>

          <div className="mt-4">
            <div className="text-[11px] font-semibold text-slate-700 uppercase tracking-wider mb-2">Aktive chargeback-saker</div>
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Ordre</th>
                  <th className="text-right">Beløp</th>
                  <th className="text-left pl-3">Årsak</th>
                  <th className="text-left pl-3">Status</th>
                  <th className="text-left pl-3">Frist</th>
                  <th className="text-right">Handling</th>
                </tr>
              </thead>
              <tbody>
                {chargebackSaker.map((c, i) => (
                  <tr key={i} className="border-b border-slate-50 last:border-0" data-testid={`row-chargeback-${i}`}>
                    <td className="py-2 font-medium text-slate-800 tabular-nums">{c.ordre}</td>
                    <td className="text-right font-semibold tabular-nums">{c.belop}</td>
                    <td className="pl-3 text-slate-700 text-[12px]">{c.arsak}</td>
                    <td className="pl-3"><StatusPill tone={cbStatusTone[c.status]}>{c.status}</StatusPill></td>
                    <td className="pl-3 text-[12px] text-slate-500">{c.frist}</td>
                    <td className="text-right">
                      <button className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-bestrid-${i}`}>Bestrid</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card title="Aktive svindel-regler" subtitle="6 regler · sist endret i går" className="col-span-4">
          <div>
            {svindelRegler.map((r, i) => (
              <ToggleRow key={i} label={r.label} sub={r.sub} on={r.on} testId={`regel-${i}`} />
            ))}
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Vipps & Klarna-integrering" subtitle="Tilgjengelige beskyttelses-funksjoner per leverandør" className="col-span-12">
          <div className="grid grid-cols-2 gap-6">
            <div>
              <div className="flex items-center gap-2 mb-3">
                <span className="inline-grid place-items-center w-6 h-6 rounded text-[10px] font-bold text-white bg-[#FF5B24]">V</span>
                <div className="text-[13px] font-semibold text-slate-800">Vipps</div>
                <span className="text-[10px] text-emerald-600 ml-1">3 av 4 aktive</span>
              </div>
              {vippsBeskyttelse.map((b, i) => (
                <ToggleRow key={i} label={b.label} sub={b.sub} on={b.on} testId={`vipps-${i}`} />
              ))}
            </div>

            <div>
              <div className="flex items-center gap-2 mb-3">
                <span className="inline-grid place-items-center w-6 h-6 rounded text-[10px] font-bold text-black bg-[#FFB3C7]">K</span>
                <div className="text-[13px] font-semibold text-slate-800">Klarna</div>
                <span className="text-[10px] text-emerald-600 ml-1">3 av 4 aktive</span>
              </div>
              {klarnaBeskyttelse.map((b, i) => (
                <ToggleRow key={i} label={b.label} sub={b.sub} on={b.on} testId={`klarna-${i}`} />
              ))}
            </div>
          </div>
        </Card>
      </div>
    </NerveShell>
  );
}
