import { NerveShell, KpiCard, AiInsightRow, Card, StatusPill, ACCENTS, NavSection } from "./_shell";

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
const activeTab = "Org-profil";

const selskapsFelt = [
  { label: "Org-navn", value: "Royal Tan AS" },
  { label: "Org.nr", value: "923 456 789" },
  { label: "MVA-nr", value: "923 456 789 MVA" },
  { label: "Bransje", value: "Skjønnhet & helse" },
  { label: "Org-form", value: "Aksjeselskap (AS)" },
];

const merkevareFelt = [
  { label: "Merkevare-navn", value: "Royal Tan" },
  { label: "Slogan", value: "Premium tan, norsk håndverk" },
  { label: "Font-familie", value: "Inter / Playfair Display", isSelect: true },
];

type Sosial = { kanal: string; handle: string; folgere: string; koblet: boolean };

const sosiale: Sosial[] = [
  { kanal: "Instagram", handle: "@royaltanofficial",  folgere: "18 400 følgere", koblet: true  },
  { kanal: "TikTok",    handle: "@royaltan",           folgere: "12 800 følgere", koblet: true  },
  { kanal: "Facebook",  handle: "/RoyalTanNorge",      folgere: "8 240 følgere",  koblet: true  },
  { kanal: "YouTube",   handle: "@royaltan-channel",   folgere: "1 480 abonnenter", koblet: true },
  { kanal: "Pinterest", handle: "@royaltan",           folgere: "920 følgere",    koblet: false },
  { kanal: "LinkedIn",  handle: "/company/royal-tan",  folgere: "412 følgere",    koblet: true  },
];

const palett = ["#0E0E13", "#D4AF37", "#F8F4EB", "#7C3AED", "#0891B2"];

export default function OrgProfil() {
  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Innstillinger", "Org-profil"]}
      pageTitle="Org-profil"
      pageSubtitle="Selskap, merkevare og sosiale kanaler — sentrale identitets-data"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-cancel">Avbryt</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-save-org">Lagre endringer</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Org-profil</div>
        <div className="text-sm text-slate-500 mt-0.5">Royal Tan AS · Org.nr 923 456 789 · 3 lokaler i Skandinavia</div>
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
        <KpiCard accent={accent} label="ORG-NAVN" value="Royal Tan AS" sub="aksjeselskap" icon="◈" />
        <KpiCard accent={accent} label="ORG.NR"   value="923 456 789" sub="MVA-registrert" icon="≡" />
        <KpiCard accent={accent} label="LOKALER"  value="3" sub="Norge · Sverige · Danmark" delta="+0 denne mnd" deltaTone="neutral" icon="⌂" />
        <KpiCard accent={accent} label="ETABLERT" value="2019" sub="6 år i drift" delta="grunnlagt 14. mar 2019" deltaTone="neutral" icon="★" />
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "MULIGHET · BRAND-KIT", text: "Brand-kit kan oppdateres med ny logo-variant for sommerkampanjen 2026", sub: "AI har generert 3 forslag basert på eksisterende fargepalett. Forhåndsvis i Brand-kit-panelet." },
          { tone: "advarsel", label: "ADVARSEL · ORG-IKON", text: "2 lokaler mangler oppdatert org-ikon (Sverige · Danmark)",                               sub: "Last opp 512×512 PNG for korrekt visning i fakturaer og kvitteringer." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Selskap & merkevare" subtitle="Grunnleggende identitet og visuell profil" className="col-span-7">
          <div className="space-y-1">
            {selskapsFelt.map((f, i) => (
              <div key={i} className="grid grid-cols-12 gap-3 items-center py-2.5" data-testid={`field-selskap-${i}`}>
                <label className="col-span-4 text-[11px] tracking-wider text-slate-500 uppercase">{f.label}</label>
                <input
                  type="text"
                  defaultValue={f.value}
                  className="col-span-8 text-sm text-slate-800 border border-slate-200 rounded-md px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                  data-testid={`input-selskap-${i}`}
                />
              </div>
            ))}
          </div>

          <div className="border-t border-slate-100 my-4 pt-4">
            <div className="text-[10px] tracking-[0.15em] text-slate-500 uppercase mb-3">Merkevare</div>

            <div className="space-y-1">
              {merkevareFelt.map((f, i) => (
                <div key={i} className="grid grid-cols-12 gap-3 items-center py-2.5" data-testid={`field-merkevare-${i}`}>
                  <label className="col-span-4 text-[11px] tracking-wider text-slate-500 uppercase">{f.label}</label>
                  {f.isSelect ? (
                    <select
                      defaultValue={f.value}
                      className="col-span-8 text-sm text-slate-800 border border-slate-200 rounded-md px-3 py-1.5 bg-white focus:outline-none focus:ring-1 focus:ring-cyan-500"
                      data-testid={`select-merkevare-${i}`}
                    >
                      <option>Inter / Playfair Display</option>
                      <option>Inter / Inter</option>
                      <option>Söhne / Söhne Buch</option>
                      <option>Manrope / DM Serif</option>
                    </select>
                  ) : (
                    <input
                      type="text"
                      defaultValue={f.value}
                      className="col-span-8 text-sm text-slate-800 border border-slate-200 rounded-md px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                      data-testid={`input-merkevare-${i}`}
                    />
                  )}
                </div>
              ))}

              <div className="grid grid-cols-12 gap-3 items-center py-2.5" data-testid="field-logo">
                <label className="col-span-4 text-[11px] tracking-wider text-slate-500 uppercase">Logo</label>
                <div className="col-span-8 flex items-center gap-3">
                  <div className="w-16 h-16 rounded-md border border-slate-200 grid place-items-center bg-slate-900 text-white text-sm font-semibold tracking-wider">RT</div>
                  <button className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-upload-logo">↥ Last opp ny</button>
                  <span className="text-[11px] text-slate-500">PNG/SVG · maks 2 MB</span>
                </div>
              </div>

              <div className="grid grid-cols-12 gap-3 items-center py-2.5" data-testid="field-primary-color">
                <label className="col-span-4 text-[11px] tracking-wider text-slate-500 uppercase">Primær-farge</label>
                <div className="col-span-8 flex items-center gap-2">
                  <div className="w-8 h-8 rounded-md border border-slate-200" style={{ background: "#D4AF37" }} />
                  <input type="text" defaultValue="#D4AF37" className="text-sm font-mono border border-slate-200 rounded-md px-3 py-1.5 w-32 focus:outline-none focus:ring-1 focus:ring-cyan-500" data-testid="input-primary-color" />
                  <button className="text-[11px] text-slate-500 hover:text-slate-700" data-testid="btn-pick-primary">Velg ↗</button>
                </div>
              </div>

              <div className="grid grid-cols-12 gap-3 items-center py-2.5" data-testid="field-secondary-color">
                <label className="col-span-4 text-[11px] tracking-wider text-slate-500 uppercase">Sekundær-farge</label>
                <div className="col-span-8 flex items-center gap-2">
                  <div className="w-8 h-8 rounded-md border border-slate-200" style={{ background: "#0E0E13" }} />
                  <input type="text" defaultValue="#0E0E13" className="text-sm font-mono border border-slate-200 rounded-md px-3 py-1.5 w-32 focus:outline-none focus:ring-1 focus:ring-cyan-500" data-testid="input-secondary-color" />
                  <button className="text-[11px] text-slate-500 hover:text-slate-700" data-testid="btn-pick-secondary">Velg ↗</button>
                </div>
              </div>
            </div>
          </div>
        </Card>

        <Card title="Brand-kit" subtitle="Forhåndsvisning av merkevaren" className="col-span-5"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-download-brandkit">↧ Last ned PDF</button>}
        >
          <div className="space-y-5">
            <div className="bg-slate-50 rounded-md p-5 grid place-items-center">
              <div className="w-24 h-24 rounded-md grid place-items-center bg-slate-900 text-white text-lg font-semibold tracking-wider">RT</div>
            </div>

            <div>
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Fargepalett</div>
              <div className="flex gap-2">
                {palett.map((c, i) => (
                  <div key={i} className="flex-1" data-testid={`color-swatch-${i}`}>
                    <div className="aspect-square rounded-md border border-slate-200" style={{ background: c }} />
                    <div className="text-[9px] text-slate-500 mt-1 text-center font-mono">{c}</div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Skrifttype</div>
              <div className="border border-slate-200 rounded-md p-4">
                <div className="text-2xl font-semibold text-slate-900" style={{ fontFamily: "Playfair Display, serif" }}>Royal Tan</div>
                <div className="text-sm text-slate-600 mt-1">Premium tan, norsk håndverk</div>
                <div className="text-[10px] text-slate-400 mt-2 font-mono">Inter · Playfair Display</div>
              </div>
            </div>

            <button className="w-full text-sm border border-slate-200 rounded-md py-2 hover:bg-slate-50" data-testid="btn-download-brandkit-pdf">↧ Last ned brand-kit (PDF)</button>
          </div>
        </Card>

        <Card title="Sosiale kanaler" subtitle="6 kanaler · 5 koblet" className="col-span-12"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-add-social">+ Koble ny kanal</button>}
        >
          <ul className="divide-y divide-slate-100">
            {sosiale.map((s, i) => (
              <li key={i} className="py-3 grid grid-cols-12 gap-3 items-center" data-testid={`social-row-${i}`}>
                <div className="col-span-2 flex items-center gap-2">
                  <div className="w-7 h-7 rounded-md bg-slate-100 grid place-items-center text-[11px] font-semibold text-slate-600">{s.kanal[0]}</div>
                  <span className="text-sm font-medium text-slate-800">{s.kanal}</span>
                </div>
                <input
                  type="text"
                  defaultValue={s.handle}
                  className="col-span-4 text-sm text-slate-700 border border-slate-200 rounded-md px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                  data-testid={`input-social-handle-${i}`}
                />
                <div className="col-span-3 text-[12px] text-slate-500">{s.folgere}</div>
                <div className="col-span-2">
                  {s.koblet
                    ? <StatusPill tone="ok">✓ Koblet</StatusPill>
                    : <StatusPill tone="neutral">Ikke koblet</StatusPill>
                  }
                </div>
                <div className="col-span-1 text-right">
                  <button className={`text-[11px] ${accent.text} hover:underline`} data-testid={`btn-edit-social-${i}`}>Rediger →</button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </NerveShell>
  );
}
