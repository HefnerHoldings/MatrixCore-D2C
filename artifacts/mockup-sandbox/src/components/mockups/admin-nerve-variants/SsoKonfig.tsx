import { NerveShell, NavSection, Card, StatusPill, ACCENTS } from "./_shell";

const accent = ACCENTS.cyan;

const nav: NavSection[] = [
  { label: "MATRIXCORE", items: [
    { id: "start",   label: "Start",       icon: <span>⌂</span> },
    { id: "sok",     label: "Global søk",  icon: <span>⌕</span> },
    { id: "varsler", label: "Varsler",     icon: <span>◔</span>, badge: 7 },
  ]},
  { label: "HUBS", items: [
    { id: "hub-nett",    label: "Nettbutikk",      icon: <span>$</span>,  badge: "24" },
    { id: "hub-innhold", label: "Innhold & SEO",   icon: <span>✎</span>,  badge: "3" },
    { id: "hub-marked",  label: "Markedsføring",   icon: <span>◎</span> },
    { id: "hub-kobl",    label: "Koblinger",       icon: <span>⊕</span>,  badge: "8" },
  ]},
  { label: "ADMIN", items: [
    { id: "team",  label: "Team & roller",       icon: <span>◉</span> },
    { id: "sso",   label: "SSO og pålogging",    icon: <span>◇</span>, active: true, dot: true },
    { id: "audit", label: "Audit-logg",          icon: <span>≡</span> },
    { id: "innst", label: "Innstillinger",       icon: <span>⚙</span> },
  ]},
];

type IdP = { slug: string; navn: string; aktiv: boolean };
const idps: IdP[] = [
  { slug: "google",    navn: "Google Workspace",   aktiv: true  },
  { slug: "microsoft", navn: "Microsoft Entra ID", aktiv: false },
  { slug: "okta",      navn: "Okta",               aktiv: false },
];

const mappings = [
  { intern: "e-post", glyph: "→", ekstern: "email" },
  { intern: "navn",   glyph: "→", ekstern: "name" },
  { intern: "rolle",  glyph: "→", ekstern: "groups" },
];

export default function SsoKonfig() {
  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "SSO og pålogging"]}
      pageTitle="SSO og pålogging"
      pageSubtitle="Konfigurer Single Sign-On for ditt team"
      nav={nav}
      accent={accent}
      headerActions={
        <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-vis-dokumentasjon">▤ Dokumentasjon</button>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">SSO og pålogging</div>
        <div className="text-sm text-slate-500 mt-0.5">12 brukere logger inn via Google Workspace — auto-provisjonering aktiv.</div>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-8 space-y-4">
          <Card title="Identitetsleverandør (IdP)" subtitle="Velg én leverandør per organisasjon">
            <div className="grid grid-cols-3 gap-3">
              {idps.map((p) => (
                <button
                  key={p.slug}
                  className={`flex items-center gap-3 px-4 py-3 rounded-lg border text-left transition ${
                    p.aktiv ? "border-cyan-500 bg-cyan-50/60 ring-1 ring-cyan-500" : "border-slate-200 hover:bg-slate-50"
                  }`}
                  data-testid={`btn-idp-${p.slug}`}
                >
                  <span className={`w-8 h-8 rounded-md grid place-items-center text-base ${p.aktiv ? "bg-cyan-600 text-white" : "bg-slate-100 text-slate-500"}`} aria-hidden>◉</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold text-slate-800 truncate">{p.navn}</div>
                    <div className="text-[10px] tracking-wider uppercase text-slate-500 mt-0.5 flex items-center gap-1">
                      <span>{p.aktiv ? "●" : "◯"}</span>
                      <span>{p.aktiv ? "Valgt" : "Ikke valgt"}</span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </Card>

          <Card title="Konfigurasjon — Google Workspace" subtitle="Domene-bundet SAML 2.0">
            <div className="space-y-4">
              <div>
                <label className="text-[12px] font-medium text-slate-700">Domene</label>
                <input
                  type="text"
                  defaultValue="royal-tan.no"
                  className="mt-1.5 w-full text-sm border border-slate-200 rounded-md px-3 py-2 font-mono focus:outline-none focus:ring-1 focus:ring-cyan-500"
                  data-testid="input-domene"
                />
              </div>
              <div>
                <label className="text-[12px] font-medium text-slate-700">SSO URL</label>
                <input
                  type="text"
                  readOnly
                  value="https://accounts.google.com/o/saml2/idp?idpid=C03royaltan"
                  className="mt-1.5 w-full text-[12px] border border-slate-200 rounded-md px-3 py-2 font-mono bg-slate-50 text-slate-600"
                  data-testid="input-sso-url"
                />
              </div>
              <div>
                <label className="text-[12px] font-medium text-slate-700">Sertifikat (X.509 PEM)</label>
                <textarea
                  rows={5}
                  placeholder={"-----BEGIN CERTIFICATE-----\nMIIDdTCCAl2gAwIBAgI...\n-----END CERTIFICATE-----"}
                  className="mt-1.5 w-full text-[12px] border border-slate-200 rounded-md px-3 py-2 font-mono focus:outline-none focus:ring-1 focus:ring-cyan-500"
                  data-testid="textarea-sertifikat"
                />
              </div>

              <div>
                <div className="text-[12px] font-medium text-slate-700 mb-1.5">Attributt-mapping</div>
                <table className="w-full text-sm border border-slate-200 rounded-md overflow-hidden">
                  <thead className="text-[10px] tracking-wider text-slate-500 uppercase bg-slate-50">
                    <tr>
                      <th className="text-left px-3 py-2">MatrixCORE-felt</th>
                      <th className="text-center w-10"></th>
                      <th className="text-left px-3 py-2">SAML-attributt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mappings.map((m, i) => (
                      <tr key={m.intern} className="border-t border-slate-200" data-testid={`row-mapping-${i}`}>
                        <td className="px-3 py-2 font-medium text-slate-800">{m.intern}</td>
                        <td className="text-center text-slate-400">{m.glyph}</td>
                        <td className="px-3 py-2 font-mono text-[12px] text-slate-700">{m.ekstern}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button className="text-sm border border-slate-300 rounded-md px-3.5 py-2 hover:bg-slate-50" data-testid="btn-test-sso">Test SSO</button>
                <div className="flex items-center gap-2 text-[12px] text-emerald-700" data-testid="status-sist-test">
                  <span className="w-5 h-5 rounded-full bg-emerald-100 grid place-items-center text-[10px]">✓</span>
                  <span>Sist test <span className="font-mono tabular-nums">14:18</span> — 24 apr 2026</span>
                </div>
              </div>
            </div>
          </Card>
        </div>

        <aside className="col-span-4 space-y-4" style={{ width: 320, marginLeft: "auto" }}>
          <Card title="Tilstand">
            <ul className="text-[12px] space-y-2.5">
              <li className="flex items-center justify-between">
                <span className="text-slate-500">SSO</span>
                <StatusPill tone="ok">Aktiv</StatusPill>
              </li>
              <li className="flex items-center justify-between">
                <span className="text-slate-500">Brukere via SSO</span>
                <span className="font-semibold text-slate-800 tabular-nums" data-testid="text-brukere-sso">12</span>
              </li>
              <li className="flex items-center justify-between">
                <span className="text-slate-500">Provisjonering</span>
                <StatusPill tone="ok">Aktiv</StatusPill>
              </li>
              <li className="flex items-center justify-between">
                <span className="text-slate-500">Sist sync</span>
                <span className="text-slate-700 font-mono">for 4 min</span>
              </li>
            </ul>
          </Card>

          <Card title="Sikkerhetsinnstillinger">
            <ul className="text-[12px] space-y-3">
              <li className="flex items-center justify-between">
                <div>
                  <div className="font-medium text-slate-800">Tving 2FA</div>
                  <div className="text-[11px] text-slate-500">For alle SSO-brukere</div>
                </div>
                <button className="w-9 h-5 rounded-full bg-emerald-500 relative" data-testid="toggle-tving-2fa">
                  <span className="absolute right-0.5 top-0.5 w-4 h-4 rounded-full bg-white" />
                </button>
              </li>
              <li className="flex items-center justify-between">
                <div>
                  <div className="font-medium text-slate-800">Maks sesjonstid</div>
                  <div className="text-[11px] text-slate-500">Auto-utlogging etter inaktivitet</div>
                </div>
                <span className="font-mono tabular-nums text-slate-700">8 t</span>
              </li>
              <li className="flex items-center justify-between">
                <div>
                  <div className="font-medium text-slate-800">IP-allowlist</div>
                  <div className="text-[11px] text-slate-500">3 IP-er hvitelistet</div>
                </div>
                <button className={`text-[11px] ${accent.text} hover:underline`} data-testid="btn-rediger-ip">Rediger →</button>
              </li>
            </ul>
          </Card>

          <div className="space-y-2">
            <button className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 hover:bg-slate-50 text-slate-700" data-testid="btn-lagre-deaktiver">Lagre og deaktiver</button>
            <button className={`w-full text-sm ${accent.bg} text-white rounded-md px-3 py-2`} data-testid="btn-lagre-konfigurasjon">Lagre konfigurasjon</button>
          </div>
        </aside>
      </div>
    </NerveShell>
  );
}
