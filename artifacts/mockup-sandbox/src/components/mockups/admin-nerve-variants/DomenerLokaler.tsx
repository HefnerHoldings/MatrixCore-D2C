import { NerveShell, AiInsightRow, Card, Sparkline, StatusPill, ACCENTS, NavSection } from "./_shell";

const accent = ACCENTS.cyan;

const nav: NavSection[] = [
  { label: "MATRIXCORE", items: [
    { id: "start", label: "Start", icon: <span>⌂</span>, dot: true },
    { id: "sok", label: "Global søk", icon: <span>⌕</span> },
    { id: "varsler", label: "Varsler", icon: <span>◔</span>, badge: 7 },
  ]},
  { label: "HUBS", items: [
    { id: "hub-nett", label: "Nettbutikk", icon: <span>$</span>, badge: "24" },
    { id: "hub-innhold", label: "Innhold & SEO", icon: <span>✎</span>, badge: "3" },
    { id: "hub-marked", label: "Markedsføring", icon: <span>◎</span> },
    { id: "hub-kobl", label: "Koblinger", icon: <span>⊕</span>, badge: "8" },
  ]},
  { label: "VERKTØY", items: [
    { id: "ai", label: "AI-assistent", icon: <span>◇</span> },
    { id: "rapport", label: "Rapport-bygger", icon: <span>≡</span> },
    { id: "auto", label: "Automatiseringer", icon: <span>↻</span>, badge: "12" },
  ]},
  { label: "ADMIN", items: [
    { id: "team", label: "Team & roller", icon: <span>◉</span> },
    { id: "innst", label: "Innstillinger", icon: <span>⚙</span>, active: true },
  ]},
];

const tabs = ["Oversikt", "Org-profil", "Faktura & abo", "Domener & lokaler", "Audit-logg", "AI-policies", "Team & roller"];
const activeTab = "Domener & lokaler";

type DomeneRow = {
  domene: string;
  type: "Hoved" | "Lokale" | "Omdirigering";
  ssl: "ok" | "warn" | "crit";
  sslLabel: string;
  utloper: string;
  trafikk: number[];
  standard: boolean;
};

const domener: DomeneRow[] = [
  { domene: "royal-tan.no",  type: "Hoved",        ssl: "ok",   sslLabel: "Aktiv",     utloper: "12.08.2026", trafikk: [42,48,51,55,58,62,68,72,78,84,88,92], standard: true  },
  { domene: "royal-tan.se",  type: "Lokale",       ssl: "ok",   sslLabel: "Aktiv",     utloper: "12.08.2026", trafikk: [12,14,15,18,22,24,28,32,34,38,42,46], standard: false },
  { domene: "royal-tan.dk",  type: "Lokale",       ssl: "warn", sslLabel: "Snart ut",  utloper: "08.05.2026", trafikk: [8,9,10,12,14,16,18,20,22,24,26,28],   standard: false },
  { domene: "royal-tan.com", type: "Hoved",        ssl: "ok",   sslLabel: "Aktiv",     utloper: "22.11.2026", trafikk: [4,5,6,7,8,9,10,11,12,14,16,18],       standard: false },
  { domene: "royaltan.no",   type: "Omdirigering", ssl: "ok",   sslLabel: "Aktiv",     utloper: "08.06.2026", trafikk: [2,2,3,3,4,4,5,5,6,6,7,8],             standard: false },
  { domene: "royaltan.se",   type: "Omdirigering", ssl: "ok",   sslLabel: "Aktiv",     utloper: "08.06.2026", trafikk: [1,1,2,2,2,3,3,3,4,4,5,5],             standard: false },
];

type Lokale = {
  navn: string;
  flagg: string;
  sprak: string;
  valuta: string;
  betaling: string;
  mva: string;
  lagerSted: string;
  aktivert: boolean;
  inklMva: boolean;
};

const lokaler: Lokale[] = [
  { navn: "Norge",    flagg: "NO", sprak: "Bokmål",  valuta: "NOK", betaling: "Vipps · Klarna · Kort",  mva: "25%", lagerSted: "Oslo",      aktivert: true, inklMva: true  },
  { navn: "Sverige",  flagg: "SE", sprak: "Svenska", valuta: "SEK", betaling: "Klarna · Swish · Kort",  mva: "25%", lagerSted: "Stockholm", aktivert: true, inklMva: true  },
  { navn: "Danmark",  flagg: "DK", sprak: "Dansk",   valuta: "DKK", betaling: "MobilePay · Kort",        mva: "25%", lagerSted: "Aarhus",    aktivert: true, inklMva: false },
];

const sprakValg = [
  { kode: "nb-NO", label: "Norsk Bokmål",  aktivert: true },
  { kode: "sv-SE", label: "Svenska",       aktivert: true },
  { kode: "da-DK", label: "Dansk",         aktivert: true },
  { kode: "fi-FI", label: "Suomi (forslag)",     aktivert: false },
  { kode: "en-INT", label: "English (international, forslag)", aktivert: false },
];

function Toggle({ on, idx, label }: { on: boolean; idx: string; label: string }) {
  return (
    <button
      type="button"
      className={`relative w-8 h-4 rounded-full transition shrink-0 ${on ? accent.bg : "bg-slate-300"}`}
      data-testid={`toggle-${idx}`}
      aria-pressed={on}
      aria-label={label}
    >
      <span className={`absolute top-0.5 w-3 h-3 rounded-full bg-white shadow transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
    </button>
  );
}

export default function DomenerLokaler() {
  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Innstillinger", "Domener & lokaler"]}
      pageTitle="Domener & lokaler"
      pageSubtitle="Domener, SSL, språk, valuta og lokal-innstillinger på tvers av markeder"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-import-dns">⊕ Importer DNS-sone</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-add-domain">+ Legg til domene</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Domener & lokaler</div>
        <div className="text-sm text-slate-500 mt-0.5">4 domener · 3 aktive lokaler · 3 språk · 3 valutaer</div>
      </div>

      <div className="border-b border-slate-200">
        <div className="flex gap-6 -mb-px">
          {tabs.map((t) => {
            const active = t === activeTab;
            return (
              <button
                key={t}
                className={`text-[13px] py-3 border-b-2 transition ${active ? `${accent.text} border-cyan-500 font-semibold` : "text-slate-500 border-transparent hover:text-slate-700"}`}
                data-testid={`tab-${t.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
              >
                {t}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <div className="bg-white rounded-lg border border-slate-200 p-4" data-testid="card-locale-no">
          <div className="flex items-start justify-between mb-3">
            <div className="w-8 h-8 rounded-md bg-cyan-600 text-white grid place-items-center text-[11px] font-semibold tracking-wider">NO</div>
            <StatusPill tone="ok">Aktiv</StatusPill>
          </div>
          <div className="text-sm font-semibold text-slate-900">Norge</div>
          <div className="text-[12px] text-slate-700 font-mono mt-1">royal-tan.no</div>
          <div className="text-[11px] text-slate-500 mt-0.5">NOK · Bokmål</div>
          <div className="text-[11px] text-slate-500">Vipps + Klarna</div>
          <div className="text-[11px] text-slate-500 mt-3 pt-2 border-t border-slate-100">Neste: SEO-audit 2 mai</div>
        </div>

        <div className="bg-white rounded-lg border border-slate-200 p-4" data-testid="card-locale-se">
          <div className="flex items-start justify-between mb-3">
            <div className="w-8 h-8 rounded-md bg-cyan-600 text-white grid place-items-center text-[11px] font-semibold tracking-wider">SE</div>
            <StatusPill tone="ok">Aktiv</StatusPill>
          </div>
          <div className="text-sm font-semibold text-slate-900">Sverige</div>
          <div className="text-[12px] text-slate-700 font-mono mt-1">royal-tan.se</div>
          <div className="text-[11px] text-slate-500 mt-0.5">SEK · Svenska</div>
          <div className="text-[11px] text-slate-500">Klarna + Swish</div>
          <div className="text-[11px] text-slate-500 mt-3 pt-2 border-t border-slate-100">Neste: Lager-påfyll 28 apr</div>
        </div>

        <div className="bg-white rounded-lg border border-slate-200 p-4" data-testid="card-locale-dk">
          <div className="flex items-start justify-between mb-3">
            <div className="w-8 h-8 rounded-md bg-cyan-600 text-white grid place-items-center text-[11px] font-semibold tracking-wider">DK</div>
            <StatusPill tone="warn">SSL utløper 14d</StatusPill>
          </div>
          <div className="text-sm font-semibold text-slate-900">Danmark</div>
          <div className="text-[12px] text-slate-700 font-mono mt-1">royal-tan.dk</div>
          <div className="text-[11px] text-slate-500 mt-0.5">DKK · Dansk</div>
          <div className="text-[11px] text-slate-500">MobilePay + Kort</div>
          <div className="text-[11px] text-slate-500 mt-3 pt-2 border-t border-slate-100">Neste: Forny SSL</div>
        </div>

        <div className="bg-white rounded-lg border border-slate-200 p-4" data-testid="card-locale-fi">
          <div className="flex items-start justify-between mb-3">
            <div className="w-8 h-8 rounded-md bg-slate-400 text-white grid place-items-center text-[11px] font-semibold tracking-wider">FI</div>
            <StatusPill tone="neutral">Forslag</StatusPill>
          </div>
          <div className="text-sm font-semibold text-slate-900">Suomi (FI) — forslag</div>
          <div className="text-[12px] text-slate-700 font-mono mt-1">royal-tan.fi (ledig)</div>
          <div className="text-[11px] text-slate-500 mt-0.5">EUR · Suomi</div>
          <div className="text-[11px] text-slate-500">—</div>
          <div className="text-[11px] text-slate-500 mt-3 pt-2 border-t border-slate-100">Estimat: kr 142k/år</div>
        </div>
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "MULIGHET · NYTT MARKED", text: "Lansér finsk lokale (fi-FI) — 18% av sesjoner kommer fra Finland uten oversettelse",   sub: "AI estimerer +12% omsetning med finsk lokalisering. Sett opp royal-tan.fi som omdirigering først." },
          { tone: "advarsel", label: "ADVARSEL · SSL", text: "royal-tan.dk SSL-sertifikat utløper om 14 dager (08.05.2026)",                                  sub: "Auto-fornyelse er på, men trenger DNS-tilgang. Bekreft at TXT-record _acme-challenge.royal-tan.dk er korrekt." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Domener" subtitle="6 registrerte domener · 1 SSL utløper snart" className="col-span-12"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-domain-settings">Domene-innstillinger →</button>}
        >
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Domene</th>
                <th className="text-left">Type</th>
                <th className="text-left">SSL-status</th>
                <th className="text-left">Utløper</th>
                <th className="text-left">Trafikk 30d</th>
                <th className="text-center">Standard</th>
                <th className="text-right">Handling</th>
              </tr>
            </thead>
            <tbody>
              {domener.map((d, i) => (
                <tr key={i} className="border-b border-slate-50 last:border-0" data-testid={`row-domain-${i}`}>
                  <td className="py-2.5 font-mono text-[12px] text-slate-800 font-medium">{d.domene}</td>
                  <td>
                    <span className={`text-[11px] px-2 py-0.5 rounded ${d.type === "Hoved" ? "bg-cyan-50 text-cyan-700" : d.type === "Lokale" ? "bg-violet-50 text-violet-700" : "bg-slate-100 text-slate-600"}`}>{d.type}</span>
                  </td>
                  <td><StatusPill tone={d.ssl}>{d.sslLabel}</StatusPill></td>
                  <td className="text-[11px] text-slate-500 font-mono">{d.utloper}</td>
                  <td><Sparkline data={d.trafikk} color={accent.hex} height={24} /></td>
                  <td className="text-center">
                    {d.standard
                      ? <span className="text-[11px] text-emerald-600">✓ Ja</span>
                      : <button className="text-[11px] text-slate-400 hover:text-slate-700" data-testid={`btn-set-default-${i}`}>Sett</button>
                    }
                  </td>
                  <td className="text-right">
                    <button className={`text-[11px] ${accent.text} hover:underline`} data-testid={`btn-domain-config-${i}`}>Innstillinger →</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card title="Lokaler" subtitle="3 aktive lokaler i Skandinavia" className="col-span-7">
          <div className="space-y-3">
            {lokaler.map((l, i) => (
              <div key={i} className="border border-slate-200 rounded-md p-4" data-testid={`row-locale-${i}`}>
                <div className="flex items-start justify-between mb-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-md bg-slate-900 text-white grid place-items-center text-xs font-semibold tracking-wider">{l.flagg}</div>
                    <div>
                      <div className="text-sm font-semibold text-slate-900">{l.navn}</div>
                      <div className="text-[11px] text-slate-500">{l.sprak} · {l.valuta} · MVA {l.mva}</div>
                    </div>
                  </div>
                  <StatusPill tone="ok">Aktiv</StatusPill>
                </div>

                <div className="grid grid-cols-3 gap-3 text-[11px] mb-3">
                  <div>
                    <div className="text-slate-500 uppercase tracking-wider mb-0.5">Betaling</div>
                    <div className="text-slate-700">{l.betaling}</div>
                  </div>
                  <div>
                    <div className="text-slate-500 uppercase tracking-wider mb-0.5">Lager-sted</div>
                    <div className="text-slate-700">{l.lagerSted}</div>
                  </div>
                  <div>
                    <div className="text-slate-500 uppercase tracking-wider mb-0.5">MVA-sats</div>
                    <div className="text-slate-700">{l.mva}</div>
                  </div>
                </div>

                <div className="border-t border-slate-100 pt-3 flex items-center gap-6 text-[12px]">
                  <label className="flex items-center gap-2 text-slate-700">
                    <Toggle on={l.aktivert} idx={`locale-active-${i}`} label="Aktivert" />
                    <span>Aktivert</span>
                  </label>
                  <label className="flex items-center gap-2 text-slate-700">
                    <Toggle on={l.inklMva} idx={`locale-incl-mva-${i}`} label="Vis priser inkl. MVA" />
                    <span>Vis priser inkl. MVA</span>
                  </label>
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Lokal-spesifikke innstillinger" subtitle="Språk, valuta og tidssoner" className="col-span-5">
          <div className="mb-5">
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Språk</div>
            <ul className="space-y-1.5">
              {sprakValg.map((s, i) => (
                <li key={i} className="flex items-center justify-between text-[12px] py-1.5" data-testid={`sprak-row-${i}`}>
                  <div className="flex items-center gap-2">
                    <span className="text-slate-500 font-mono text-[10px] w-12">{s.kode}</span>
                    <span className="text-slate-700">{s.label}</span>
                  </div>
                  {s.aktivert
                    ? <Toggle on={true} idx={`sprak-${i}`} label="Aktivert" />
                    : <button className={`text-[11px] ${accent.text} hover:underline`} data-testid={`btn-add-sprak-${i}`}>+ Aktivér</button>
                  }
                </li>
              ))}
            </ul>
          </div>

          <div className="border-t border-slate-100 pt-4 mb-5">
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Valuta-konvertering</div>
            <div className="flex items-center justify-between text-[12px] py-1">
              <div>
                <div className="text-slate-700 font-medium">Live-rate (Norges Bank)</div>
                <div className="text-[11px] text-slate-500">Oppdateres hver 4. time</div>
              </div>
              <Toggle on={true} idx="currency-live" label="Live-rate" />
            </div>
            <div className="flex items-center justify-between text-[12px] py-1 mt-1">
              <div>
                <div className="text-slate-700 font-medium">Fast rate</div>
                <div className="text-[11px] text-slate-500">Manuell justering ved behov</div>
              </div>
              <Toggle on={false} idx="currency-fixed" label="Fast rate" />
            </div>
          </div>

          <div className="border-t border-slate-100 pt-4">
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Tidssone</div>
            <select
              defaultValue="Europe/Oslo"
              className="w-full text-sm text-slate-800 border border-slate-200 rounded-md px-3 py-1.5 bg-white focus:outline-none focus:ring-1 focus:ring-cyan-500"
              data-testid="select-timezone"
            >
              <option>Europe/Oslo (UTC+1) — standard</option>
              <option>Europe/Stockholm (UTC+1)</option>
              <option>Europe/Copenhagen (UTC+1)</option>
              <option>Europe/Helsinki (UTC+2)</option>
            </select>
            <div className="text-[10px] text-slate-500 mt-1.5">Standard for nye lokaler. Kan overstyres per lokale.</div>
          </div>
        </Card>
      </div>
    </NerveShell>
  );
}
