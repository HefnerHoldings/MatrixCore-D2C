import { NerveShell, AiInsightRow, Card, StatusPill, ACCENTS, NavSection } from "./_shell";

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

const quickNav = [
  { slug: "org-profil",    icon: "⌂", label: "Org-profil",        status: "Royal Tan AS · 3 lokaler" },
  { slug: "faktura-abo",   icon: "$", label: "Faktura & abo",     status: "Enterprise · neste 1 mai" },
  { slug: "domener",       icon: "◎", label: "Domener & lokaler", status: "4 domener · DK SSL utløper" },
  { slug: "audit-logg",    icon: "≡", label: "Audit-logg",        status: "1 248 hendelser siste 7d" },
  { slug: "ai-policies",   icon: "◔", label: "AI-policies",       status: "12 aktive · kr 4 280/mnd" },
  { slug: "team-roller",   icon: "◉", label: "Team & roller",     status: "12 brukere · 4 admin" },
  { slug: "sikkerhet",     icon: "⚙", label: "Sikkerhet",         status: "MFA aktiv · 2 nye enheter" },
  { slug: "personvern",    icon: "▤", label: "Datapersonvern",    status: "GDPR-OK · 3 forespørsler" },
];

const orgFields = [
  { label: "Navn", value: "Royal Tan AS" },
  { label: "Org-nummer", value: "923 456 789" },
  { label: "Hovedland", value: "Norge" },
  { label: "Standard-valuta", value: "NOK — Norske kroner" },
  { label: "Standard-tidsone", value: "Europe/Oslo (UTC+1)" },
  { label: "Hovedkontakt", value: "Silje Larsen — silje@royal-tan.no" },
];

type Member = { name: string; email: string; role: "Admin" | "Redaktør" | "Analytiker" | "Lese"; last: string; color: string };

const members: Member[] = [
  { name: "Silje Larsen",     email: "silje@royal-tan.no",    role: "Admin",      last: "for 4 min",    color: "#0891B2" },
  { name: "Marius Olsen",     email: "marius@royal-tan.no",   role: "Admin",      last: "for 28 min",   color: "#7C3AED" },
  { name: "Anna Bergersen",   email: "anna@royal-tan.no",     role: "Redaktør",   last: "for 1 t",      color: "#DB2777" },
  { name: "Henrik Vatn",      email: "henrik@royal-tan.no",   role: "Analytiker", last: "for 3 t",      color: "#059669" },
  { name: "Solveig Eide",     email: "solveig@royal-tan.no",  role: "Redaktør",   last: "i går 16:42",  color: "#F59E0B" },
  { name: "Ingrid Halvorsen", email: "ingrid@royal-tan.no",   role: "Lese",       last: "i går 09:18",  color: "#3B82F6" },
];

const initials = (name: string) =>
  name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();

const roleTone: Record<Member["role"], "info" | "warn" | "ok" | "neutral"> = {
  Admin: "warn",
  Redaktør: "info",
  Analytiker: "ok",
  Lese: "neutral",
};

const aiKeys = [
  { name: "OpenAI GPT-5",        scope: "Tekst-generering · embeddings", added: "12 mar 2025", masked: "sk-proj-•••• •••• •••• 4f8c" },
  { name: "Anthropic Claude 4",  scope: "Lange artikler · merkevare-stemme", added: "04 apr 2025", masked: "sk-ant-•••• •••• •••• 9a21" },
  { name: "Resend",              scope: "Transaksjons-e-post", added: "18 jan 2025", masked: "re_•••• •••• •••• 7c2d" },
  { name: "Twilio",              scope: "SMS · OTP", added: "22 feb 2025", masked: "AC•••• •••• •••• b41e" },
];

export default function Innstillinger() {
  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Innstillinger"]}
      pageTitle="Innstillinger"
      pageSubtitle="Konfigurer organisasjon, team, modeller og sikkerhet"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-cancel">Avbryt</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-save-settings">Lagre endringer</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Organisasjons-innstillinger</div>
        <div className="text-sm text-slate-500 mt-0.5">Sentrale verdier som gjelder for alle 4 hubs og alle eiendommer</div>
      </div>

      <div className="grid grid-cols-4 gap-3">
        {quickNav.map((q) => (
          <button
            key={q.slug}
            className="text-left rounded-lg border border-slate-200 hover:border-cyan-300 cursor-pointer p-4 bg-white transition"
            data-testid={`card-quicknav-${q.slug}`}
          >
            <div className={`w-8 h-8 rounded-full ${accent.soft} ${accent.text} grid place-items-center text-base mb-2`}>{q.icon}</div>
            <div className="text-sm font-semibold text-slate-800">{q.label}</div>
            <div className="text-xs text-slate-500 mt-0.5">{q.status}</div>
          </button>
        ))}
      </div>

      <AiInsightRow
        items={[
          { tone: "kritisk", label: "MFA-GAP", text: "1 av 12 brukere mangler MFA — Solveig Eide (Redaktør)", sub: "Send påminnelse om aktivering — eller blokker innlogging fra ukjente nettverk." },
          { tone: "advarsel", label: "NØKKEL-ROTASJON", text: "Twilio API-nøkkel er 218 dager gammel — anbefalt rotasjon ≤ 180 dg", sub: "Generer ny nøkkel i Twilio-konsollen og oppdater her uten nedetid." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Organisasjon" subtitle="Grunnleggende informasjon" className="col-span-6"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-edit-org">Rediger →</button>}
        >
          <div className="divide-y divide-slate-100">
            {orgFields.map((f, i) => (
              <div key={i} className="py-3 grid grid-cols-12 gap-3 items-center" data-testid={`field-${i}`}>
                <div className="col-span-4 text-[11px] tracking-wider text-slate-500 uppercase">{f.label}</div>
                <div className="col-span-8 text-sm text-slate-800">{f.value}</div>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Team-medlemmer" subtitle="12 brukere · 6 vist" className="col-span-6"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-invite-member">+ Inviter →</button>}
        >
          <ul className="divide-y divide-slate-100">
            {members.map((m, i) => (
              <li key={i} className="py-3 flex items-center gap-3" data-testid={`member-row-${i}`}>
                <div
                  className="w-9 h-9 rounded-full grid place-items-center text-white text-[12px] font-semibold shrink-0"
                  style={{ background: m.color }}
                >
                  {initials(m.name)}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-slate-800 truncate">{m.name}</div>
                  <div className="text-[11px] text-slate-500 truncate">{m.email}</div>
                </div>
                <StatusPill tone={roleTone[m.role]}>{m.role}</StatusPill>
                <div className="text-[11px] text-slate-400 font-mono whitespace-nowrap w-24 text-right">{m.last}</div>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Tilkoblede AI-nøkler" subtitle="Modeller og tjenester med aktiv API-tilgang" className="col-span-12"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-add-ai-key">+ Legg til nøkkel →</button>}
        >
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Tjeneste</th>
                <th className="text-left">Nøkkel</th>
                <th className="text-left">Bruksområde</th>
                <th className="text-left">Lagt til</th>
                <th className="text-left">Status</th>
                <th className="text-right">Handling</th>
              </tr>
            </thead>
            <tbody>
              {aiKeys.map((k, i) => (
                <tr key={i} className="border-b border-slate-50 last:border-0" data-testid={`ai-key-row-${i}`}>
                  <td className="py-3 font-medium text-slate-800">{k.name}</td>
                  <td className="font-mono text-[11px] text-slate-500">{k.masked}</td>
                  <td className="text-[12px] text-slate-600">{k.scope}</td>
                  <td className="text-[11px] text-slate-500">{k.added}</td>
                  <td><StatusPill tone="ok">Aktiv</StatusPill></td>
                  <td className="text-right">
                    <button className="text-[11px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50" data-testid={`btn-rotate-key-${i}`}>↻ Roter nøkkel</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </NerveShell>
  );
}
