import { useState } from "react";
import { useEscClose, NerveShell, KpiCard, AiInsightRow, Card, ACCENTS, innholdNav, useNerveNavSelect } from "./_shell";

const accent = ACCENTS.violet;

export function AbTestOppsetterOverlay({ onClose }: { onClose: () => void }) {
  useEscClose(onClose);
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-abtest-oppsetter">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-abtest-oppsetter" />
      <div className="relative z-10 min-h-screen grid place-items-center p-8 pointer-events-none">
        <div className="bg-white rounded-lg shadow-2xl w-full max-w-4xl border border-slate-200 pointer-events-auto" data-testid="modal-abtest-oppsetter">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <div>
              <div className="text-base font-semibold text-slate-900">Opprett A/B-test</div>
              <div className="text-[12px] text-slate-500 mt-0.5">Mål to varianter mot hverandre — vinn med data, ikke magefølelse.</div>
            </div>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-modal">Lukk</button>
          </div>

          <div className="p-6 space-y-5">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Testnavn</label>
                <input
                  type="text"
                  defaultValue="VELKOMST20 vs FORSTE10"
                  className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
                  data-testid="input-testnavn"
                />
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Beskrivelse</label>
                <input
                  type="text"
                  defaultValue="Sammenligne to velkomst-rabatter for nye kunder"
                  className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
                  data-testid="input-beskrivelse"
                />
              </div>
            </div>
            <div>
              <label className="text-[11px] tracking-wider text-slate-500 uppercase">Hypotese</label>
              <textarea
                rows={2}
                defaultValue="En tydelig produkt-fremhevet CTA med -20 % vil øke konverteringsraten med minst 15 % sammenlignet med generisk «Kjøp nå»."
                className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
                data-testid="input-hypotese"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="border border-slate-200 rounded-lg p-3" data-testid="card-variant-a">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] tracking-wider font-semibold text-slate-700 uppercase">Variant A — original</span>
                  <span className="text-[11px] font-semibold text-slate-700 tabular-nums">50 %</span>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-md p-3 text-center">
                  <div className="h-10 bg-white border border-slate-200 rounded mb-2" />
                  <div className="text-[10px] text-slate-400">Self-Tan Mousse Light</div>
                  <div className="text-sm font-semibold text-slate-800 mt-0.5 tabular-nums">kr 690</div>
                  <button className="mt-2 bg-slate-900 text-white text-[12px] rounded-md px-4 py-1.5 w-full" data-testid="btn-cta-variant-a">Kjøp nå</button>
                </div>
              </div>
              <div className="border-2 border-emerald-300 rounded-lg p-3 bg-emerald-50/30" data-testid="card-variant-b">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] tracking-wider font-semibold text-emerald-700 uppercase">Variant B — ny CTA</span>
                  <span className="text-[11px] font-semibold text-emerald-700 tabular-nums">50 %</span>
                </div>
                <div className="bg-white border border-slate-200 rounded-md p-3 text-center">
                  <div className="h-10 bg-amber-100 border border-amber-200 rounded mb-2" />
                  <div className="text-[10px] text-slate-400">Self-Tan Mousse Light</div>
                  <div className="text-sm font-semibold text-slate-800 mt-0.5 tabular-nums">kr 552 <span className="text-[10px] text-slate-400 line-through">kr 690</span></div>
                  <button className="mt-2 bg-emerald-600 text-white text-[12px] rounded-md px-4 py-1.5 w-full" data-testid="btn-cta-variant-b">Få første flaske → -20 %</button>
                </div>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Trafikkfordeling</label>
                <span className="text-[11px] text-slate-700 tabular-nums">A 50 % — B 50 %</span>
              </div>
              <input type="range" min={0} max={100} defaultValue={50} className="w-full accent-slate-900" data-testid="slider-trafikk" />
            </div>

            <div className="grid grid-cols-4 gap-3">
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Måling</label>
                <select className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white" data-testid="select-maling" defaultValue="Konverteringsrate">
                  <option>Konverteringsrate</option>
                  <option>Snittordre</option>
                  <option>Inntekt per besøk</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Min utvalg</label>
                <input type="text" defaultValue="1 200 sesjoner per variant" className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2" data-testid="input-utvalg" />
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Kjøretid</label>
                <input type="text" defaultValue="14 dager" className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2" data-testid="input-kjoretid" />
              </div>
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Signifikans</label>
                <input type="text" defaultValue="95 %" className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2" data-testid="input-signifikans" />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60 rounded-b-lg">
            <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-avbryt">Avbryt</button>
            <button className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5" data-testid="btn-start-test">Start test ●</button>
          </div>
        </div>
      </div>
    </div>
  );
}

const aktiveTester = [
  { id: "AB-2401", navn: "Velkomst-rabatt 10% vs 15%", side: "/velkomst", status: "Kjører", dager: 8, vinner: "B leder +12%", konv: "3.4% / 3.8%" },
  { id: "AB-2402", navn: "Hero-CTA tekst (Kjøp nå vs Få 20%)", side: "/produkter/self-tan-mousse-light", status: "Kjører", dager: 5, vinner: "Inkonklusivt", konv: "2.8% / 2.7%" },
  { id: "AB-2403", navn: "Produkt-bilde — modell vs flatlay", side: "/produkter/glow-serum", status: "Kjører", dager: 12, vinner: "A leder +8%", konv: "4.2% / 3.9%" },
  { id: "AB-2404", navn: "Pris-presentasjon (kr 690 vs kr 552 -20%)", side: "/produkter/bronze-bar", status: "Avsluttet", dager: 21, vinner: "B vant 95% sign.", konv: "2.1% / 2.6%" },
];

export default function AbTestOppsetter() {
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "innhold");
  const [showOverlay, setShowOverlay] = useState(false);
  return (
    <>
      <NerveShell
        activeHub="innhold"
        brand="Royal Tan"
        productName="MATRIX"
        pageCrumbs={["Innhold & SEO", "A/B-test-oppsetter"]}
        pageTitle="A/B-test-oppsetter"
        pageSubtitle="3 tester kjører · 1 avsluttet siste 30 dager"
        nav={innholdNav("abtest")}
        accent={accent}
        headerActions={
          <button onClick={() => setShowOverlay(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-abtest">+ Ny A/B-test</button>
        }
      >
        <div>
          <div className="text-[22px] font-semibold text-slate-900">Test varianter mot hverandre</div>
          <div className="text-sm text-slate-500 mt-0.5">Velg en test fra listen, eller start en ny — vinn med data, ikke magefølelse.</div>
        </div>

        <div className="grid grid-cols-4 gap-4">
          <KpiCard accent={accent} label="AKTIVE TESTER" value="3" sub="kjører nå" delta="+1 denne uken" deltaTone="up" icon="◐" />
          <KpiCard accent={accent} label="AVSLUTTET 30 DG" value="4" sub="3 vunnet · 1 ingen sign." delta="+18% løft snitt" deltaTone="up" icon="✓" />
          <KpiCard accent={accent} label="SNITT KJØRETID" value="14d" sub="til signifikans" delta="-2d vs forrige" deltaTone="up" icon="↻" />
          <KpiCard accent={accent} label="LØFT FRA VINNERE" value="+9.2%" sub="snitt konv-økning" delta="+1.4pp MoM" deltaTone="up" icon="◎" />
        </div>

        <AiInsightRow
          items={[
            { tone: "mulighet", label: "TEST FORESLÅTT", text: "Test 'Få 20%' vs 'Få første flaske' på produkt-CTA — basert på 3 vinnende tester med rabatt-fokus", sub: "Estimert minimum utvalg: 1 200 sesjoner per variant · 8-12 dager.", onClick: goto("lp"), testId: "ai-abtest-0" },
            { tone: "advarsel", label: "TEST UTEN SIGNIFIKANS", text: "Hero-CTA-test (AB-2402) har kjørt 5 d uten klar vinner", sub: "Vurder å forlenge til 14 d eller stoppe og prøve større variasjon.", onClick: goto("rapport"), testId: "ai-abtest-1" },
          ]}
        />

        <Card
          title="A/B-tester"
          subtitle="Aktive og nylig avsluttede"
          action={<button onClick={() => setShowOverlay(true)} className={`text-[11px] ${accent.text}`} data-testid="btn-new-abtest-from-list">+ Start ny test →</button>}
        >
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Test</th>
                <th className="text-left">Side</th>
                <th className="text-left">Status</th>
                <th className="text-right">Dager</th>
                <th className="text-left">Vinner</th>
                <th className="text-right">Konv. A / B</th>
              </tr>
            </thead>
            <tbody>
              {aktiveTester.map((t) => (
                <tr key={t.id} className="border-b border-slate-50 last:border-0 hover:bg-slate-50" data-testid={`row-abtest-${t.id}`}>
                  <td className="py-2.5 text-slate-800 font-medium" data-testid={`text-abtest-navn-${t.id}`}>{t.navn}</td>
                  <td className="text-slate-500 font-mono text-[11px]">{t.side}</td>
                  <td>
                    <span className={`text-[10px] px-2 py-0.5 rounded ${t.status === "Kjører" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`} data-testid={`text-abtest-status-${t.id}`}>{t.status}</span>
                  </td>
                  <td className="text-right tabular-nums text-slate-600" data-testid={`text-abtest-dager-${t.id}`}>{t.dager}</td>
                  <td className={`text-[12px] font-medium ${t.vinner.startsWith("Inkonklusivt") ? "text-slate-500" : accent.text}`} data-testid={`text-abtest-vinner-${t.id}`}>{t.vinner}</td>
                  <td className="text-right tabular-nums text-slate-700">{t.konv}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </NerveShell>
      {showOverlay && <AbTestOppsetterOverlay onClose={() => setShowOverlay(false)} />}
    </>
  );
}
