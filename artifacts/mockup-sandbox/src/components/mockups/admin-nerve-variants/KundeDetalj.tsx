import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS } from "./_shell";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("kunder");

const faner = ["Profil", "Ordrehistorikk", "Sporings-tidslinje", "Kommunikasjon", "AI-anbefalinger"];

const tags = ["VIP", "Lojal", "Oslo", "Newsletter"];

export default function KundeDetalj() {
  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Kunder", "Anna Bergersen"]}
      pageTitle="Anna Bergersen"
      pageSubtitle="VIP-kunde — Oslo — Aktiv siden 12. mar 2024"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-vis-historikk">Vis historikk →</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-rediger-kunde">Rediger ✎</button>
        </>
      }
    >
      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="CLV"          value="kr 12 480" sub="livstidsverdi" icon="$" />
        <KpiCard accent={accent} label="RFM-SCORE"    value="5/5/4"     sub="topp 5 % av kunder" icon="◐" />
        <KpiCard accent={accent} label="ANTALL ORDRE" value="8"         sub="snitt kr 1 560" icon="▣" />
        <KpiCard accent={accent} label="SIST KJØP"    value="2t siden"  sub="ordre #RT-10847" icon="◔" />
      </div>

      <div className="bg-white rounded-lg border border-slate-200 px-4">
        <div className="flex gap-1">
          {faner.map((f, i) => (
            <button
              key={f}
              className={`text-[12px] px-3 py-3 border-b-2 transition ${i === 0 ? `${accent.text} border-blue-600 font-semibold` : "border-transparent text-slate-500 hover:text-slate-800"}`}
              data-testid={`tab-${f.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
            >
              {f}{i === 0 ? " ●" : ""}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-9 space-y-4">
          <Card title="Kontakt">
            <div className="grid grid-cols-3 gap-4 text-[12px]">
              <div>
                <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">E-post</div>
                <div className="text-slate-800 font-mono text-[12px]" data-testid="text-kunde-epost">anna.b@example.no</div>
              </div>
              <div>
                <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">Telefon</div>
                <div className="text-slate-800 tabular-nums" data-testid="text-kunde-telefon">+47 482 04 217</div>
              </div>
              <div>
                <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">Adresse</div>
                <div className="text-slate-800">Storgata 12, 0184 Oslo</div>
              </div>
            </div>
            <div className="flex gap-1.5 mt-4 pt-4 border-t border-slate-100">
              {tags.map((t) => (
                <span key={t} className={`text-[11px] px-2 py-0.5 rounded-full ${accent.soft} ${accent.text} font-medium`} data-testid={`tag-kunde-${t.toLowerCase()}`}>{t}</span>
              ))}
            </div>
          </Card>

          <div className="grid grid-cols-3 gap-4">
            <Card title="Foretrukne produkter">
              <ul className="text-[12px] space-y-2">
                <li className="flex justify-between"><span className="text-slate-700">Self-Tan Mousse Light</span><span className="text-slate-500 tabular-nums">5 stk</span></li>
                <li className="flex justify-between"><span className="text-slate-700">After-Sun Balm</span><span className="text-slate-500 tabular-nums">3 stk</span></li>
              </ul>
            </Card>
            <Card title="Foretrukne kanaler">
              <ul className="text-[12px] space-y-2">
                <li className="flex justify-between"><span className="text-slate-700">Vipps</span><span className="text-emerald-600">Aktiv</span></li>
                <li className="flex justify-between"><span className="text-slate-700">Nettstedet</span><span className="text-emerald-600">Aktiv</span></li>
              </ul>
            </Card>
            <Card title="Vipps og MobilePay">
              <ul className="text-[12px] space-y-2">
                <li className="flex justify-between"><span className="text-slate-500">Vipps</span><span className="text-emerald-600 font-medium">Koblet ✓</span></li>
                <li className="flex justify-between"><span className="text-slate-500">MobilePay</span><span className="text-slate-500">Ikke koblet</span></li>
              </ul>
            </Card>
          </div>
        </div>

        <div className="col-span-3" style={{ width: 320 }}>
          <Card title="Verktøy">
            <ul className="space-y-2 text-[12px]">
              <li><button className="w-full text-left flex items-center justify-between px-3 py-2 rounded hover:bg-slate-50 border border-slate-200" data-testid="btn-send-epost"><span>Send e-post</span><span className="text-slate-400">✉</span></button></li>
              <li><button className="w-full text-left flex items-center justify-between px-3 py-2 rounded hover:bg-slate-50 border border-slate-200" data-testid="btn-eksport-csv"><span>Eksport CSV</span><span className="text-slate-400">▤</span></button></li>
              <li><button className="w-full text-left flex items-center justify-between px-3 py-2 rounded hover:bg-slate-50 border border-slate-200" data-testid="btn-slaa-sammen-duplikater"><span>Slå sammen duplikater</span><span className="text-slate-400">◉</span></button></li>
              <li><button className="w-full text-left flex items-center justify-between px-3 py-2 rounded hover:bg-slate-50 border border-slate-200" data-testid="btn-manuell-rfm"><span>Manuell RFM-justering</span><span className="text-slate-400">◐</span></button></li>
              <li><button className="w-full text-left flex items-center justify-between px-3 py-2 rounded hover:bg-rose-50 border border-rose-200 text-rose-700" data-testid="btn-blokker-kunde"><span>Blokker</span><span>!</span></button></li>
            </ul>
          </Card>
        </div>
      </div>
    </NerveShell>
  );
}
