import { ACCENTS, AiInsightRow, Card, NavSection, NerveShell, StatusPill } from "./_shell";

const accent = ACCENTS.violet;

const nav: NavSection[] = [
  { label: "OVERSIKT", items: [
    { id: "studio", label: "Innholds-studio", icon: <span>◧</span>, dot: true },
    { id: "rapport", label: "Rapporter", icon: <span>≡</span> },
    { id: "ai", label: "AI-senter", icon: <span>◎</span> },
  ]},
  { label: "INNHOLD", items: [
    { id: "art", label: "Artikler", icon: <span>≡</span>, badge: 142 },
    { id: "sider", label: "Sider", icon: <span>▤</span>, badge: 28 },
    { id: "lp", label: "Landingsside-bygger", icon: <span>▦</span>, active: true },
    { id: "prod", label: "Produkt-tekster", icon: <span>▣</span> },
    { id: "media", label: "Mediebibliotek", icon: <span>◧</span> },
  ]},
  { label: "GENERERING", items: [
    { id: "ko", label: "Generering-kø", icon: <span>↻</span>, badge: 14 },
    { id: "review", label: "Til review", icon: <span>!</span>, badge: 12 },
    { id: "auto", label: "Innholds-automatikk", icon: <span>↻</span>, badge: 8 },
  ]},
  { label: "SEO", items: [
    { id: "radar", label: "SEO-radar", icon: <span>◎</span> },
    { id: "kalender", label: "Publiseringsplan", icon: <span>▤</span> },
  ]},
];

type Block = { id: string; navn: string; ikon: string; beskrivelse: string };

const bibliotek: Block[] = [
  { id: "hero",   navn: "Topp-banner",   ikon: "◧", beskrivelse: "Stor tittel + bilde + CTA" },
  { id: "split",  navn: "Bilde + tekst", ikon: "▤", beskrivelse: "To-kolonne med media" },
  { id: "carou",  navn: "Karusell",      ikon: "▦", beskrivelse: "Bilde-galleri" },
  { id: "quiz",   navn: "Quiz",          ikon: "◇", beskrivelse: "Spørsmål → produktforslag" },
  { id: "test",   navn: "Vitnesbyrd",    ikon: "★", beskrivelse: "Sitater fra kunder" },
  { id: "faq",    navn: "Vanlige spørsmål", ikon: "≡", beskrivelse: "Spørsmål og svar i accordion" },
  { id: "pris",   navn: "Pris",          ikon: "$", beskrivelse: "Pakker og pris-bokser" },
  { id: "cta",    navn: "CTA",           ikon: "→", beskrivelse: "Avsluttende handling" },
];

type CanvasBlock = { id: string; navn: string; ikon: string; preview: string; aktiv?: boolean };

const kanvas: CanvasBlock[] = [
  { id: "1", navn: "Topp-banner", ikon: "◧", preview: "«Sommer 2026 — bygg din bronse uten sol»",    aktiv: true },
  { id: "2", navn: "Vitnesbyrd",  ikon: "★", preview: "3 kunde-sitater · Anna B., Marius O., Solveig E." },
  { id: "3", navn: "Bilde + tekst", ikon: "▤", preview: "«Slik virker Bronze Glow Drops» — produkt-shot" },
  { id: "4", navn: "Quiz",        ikon: "◇", preview: "4 spørsmål → produkt-anbefaling" },
  { id: "5", navn: "CTA",         ikon: "→", preview: "«Kom i gang — fri frakt over 599 kr»" },
];

export default function LandingsBygger() {
  return (
    <NerveShell
      activeHub="innhold"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Innhold & SEO", "Landingsside-bygger"]}
      pageTitle="Landingsside-bygger"
      pageSubtitle="Dra-og-slipp-bygger for kampanje-sider — med AI-utfylling og A/B-tester"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-300 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-preview-lp">◎ Forhåndsvis</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-publish-lp">→ Publiser</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Sommer 2026 — Bronze Glow LP</div>
        <div className="text-sm text-slate-500 mt-0.5">Utkast · 5 av 18 blokker · sist endret av Solveig E. for 14 min siden.</div>
      </div>

      <div className="grid grid-cols-5 gap-3">
        {[
          { slug: "blank",       label: "Start fra blank",    bg: "bg-white border-2 border-dashed border-violet-300",          icon: "⊕", text: "Tom side",              textColor: "text-violet-600" },
          { slug: "produkt",     label: "Produkt-lansering",  bg: "bg-gradient-to-br from-amber-200 to-orange-400",             icon: "★", text: "Self-Tan Mousse Light", textColor: "text-white" },
          { slug: "sesong",      label: "Sesong-kampanje",    bg: "bg-gradient-to-br from-cyan-300 to-blue-500",                icon: "◎", text: "Sommer 2026",           textColor: "text-white" },
          { slug: "webinar",     label: "Webinar-påmelding",  bg: "bg-gradient-to-br from-emerald-300 to-emerald-600",          icon: "▤", text: "Live event",            textColor: "text-white" },
          { slug: "blackfriday", label: "Black Friday",       bg: "bg-gradient-to-br from-slate-800 to-slate-950",              icon: "%", text: "BF Edition",            textColor: "text-amber-300" },
        ].map((m) => (
          <button
            key={m.slug}
            className="rounded-lg overflow-hidden border border-slate-200 bg-white text-left hover:border-violet-400 transition"
            data-testid={`card-mal-${m.slug}`}
          >
            <div className={`h-24 ${m.bg} grid place-items-center`}>
              <div className="text-center px-2">
                <div className={`text-2xl ${m.textColor}`}>{m.icon}</div>
                <div className={`text-[11px] font-semibold ${m.textColor} mt-0.5 leading-tight`}>{m.text}</div>
              </div>
            </div>
            <div className="px-3 py-2 text-[12px] font-semibold text-slate-800">{m.label}</div>
          </button>
        ))}
      </div>

      <Card
        title="Pågående utkast"
        subtitle="6 sider under arbeid"
        action={
          <button className={`text-[11px] ${accent.text} font-mono tracking-wider`} data-testid="btn-new-draft">+ NY SIDE</button>
        }
      >
        <table className="w-full text-sm">
          <thead className="text-[10px] text-slate-400 uppercase tracking-wider font-mono border-b border-slate-100">
            <tr>
              <th className="text-left py-2 font-medium">Side-navn</th>
              <th className="text-left py-2 font-medium">Sist redigert</th>
              <th className="text-left py-2 font-medium">Status</th>
              <th className="text-left py-2 font-medium">A/B-test</th>
              <th className="text-right py-2 font-medium"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {[
              { navn: "Sommer 2026 — Bronze Glow",            redaktor: "Solveig Eide",    init: "SE", tid: "for 14 min",  status: "Utkast",   tone: "neutral" as const, ab: "Ja",  abNote: "+12 % løft B" },
              { navn: "VIP-klubb innmelding",                 redaktor: "Marius Olsen",    init: "MO", tid: "for 2 t",     status: "Live",     tone: "ok" as const,      ab: "Ja",  abNote: "+18 % løft B" },
              { navn: "Self-Tan Mousse Light — lansering",    redaktor: "Anna Bergersen",  init: "AB", tid: "i går",       status: "Review",   tone: "info" as const,    ab: "Nei", abNote: "—" },
              { navn: "Bronze Glow Drops — produkt-LP",       redaktor: "Henrik Vatn",     init: "HV", tid: "for 3 d",     status: "Godkjent", tone: "ok" as const,      ab: "Nei", abNote: "—" },
              { navn: "Express Bronze Tan — sommer-tilbud",   redaktor: "Ingrid Halvorsen",init: "IH", tid: "for 5 d",     status: "Utkast",   tone: "neutral" as const, ab: "Ja",  abNote: "−2 % løft B" },
              { navn: "Black Friday 2026",                    redaktor: "Lars Pedersen",   init: "LP", tid: "for 1 uke",   status: "Utkast",   tone: "neutral" as const, ab: "Nei", abNote: "—" },
            ].map((r, i) => (
              <tr key={i} className="hover:bg-slate-50 transition" data-testid={`row-draft-${i}`}>
                <td className="py-2.5 font-medium text-slate-800">{r.navn}</td>
                <td className="py-2.5">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-full bg-violet-100 text-violet-700 grid place-items-center text-[10px] font-semibold">{r.init}</span>
                    <span className="text-[12px] text-slate-700">{r.redaktor}</span>
                    <span className="text-[11px] text-slate-400">{r.tid}</span>
                  </div>
                </td>
                <td className="py-2.5">
                  <StatusPill tone={r.tone}>{r.status}</StatusPill>
                </td>
                <td className="py-2.5 text-[12px] text-slate-600">
                  <span className={r.ab === "Ja" ? "text-violet-700 font-semibold" : "text-slate-400"}>{r.ab}</span>
                  <span className="text-slate-400 ml-2">{r.abNote}</span>
                </td>
                <td className="py-2.5 text-right">
                  <button className={`text-[11px] ${accent.text} font-mono tracking-wider`} data-testid={`btn-open-draft-${i}`}>ÅPNE →</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "AI-FORSLAG",   text: "Quiz-blokken konverterer 3,2x bedre enn statisk-tekst på sammenliknbare LP", sub: "Vurder å erstatte «Bilde + tekst» med en quiz-modul — estimert +1,4 pp konvertering." },
          { tone: "advarsel", label: "MOBIL-SJEKK", text: "Topp-banner-blokken er 1 240 px høy på mobil — over 100 % viewport-høyde", sub: "Reduser bildehøyde eller flytt CTA over folden for å unngå at brukere bouncer." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Blokk-bibliotek" subtitle="Dra inn på kanvas" className="col-span-3">
          <ul className="space-y-1.5">
            {bibliotek.map((b) => (
              <li
                key={b.id}
                className="flex items-start gap-2 px-2 py-2 rounded border border-slate-200 hover:border-slate-300 hover:bg-slate-50 cursor-grab transition"
                data-testid={`block-library-${b.id}`}
              >
                <span className="text-slate-400 text-[12px] font-mono pt-0.5 select-none" aria-hidden="true">≡</span>
                <div className="w-7 h-7 rounded bg-slate-100 grid place-items-center text-slate-600 text-[14px] shrink-0">{b.ikon}</div>
                <div className="flex-1 min-w-0">
                  <div className="text-[12px] font-semibold text-slate-800 leading-tight">{b.navn}</div>
                  <div className="text-[10px] text-slate-500 leading-tight mt-0.5">{b.beskrivelse}</div>
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <Card
          title="Sidekanvas — Sommer 2026 LP"
          subtitle="5 blokker valgt · klikk for å redigere"
          className="col-span-6"
          action={<button className={`text-[11px] ${accent.text} font-mono tracking-wider`} data-testid="btn-add-block">+ LEGG TIL BLOKK</button>}
        >
          <ul className="space-y-2">
            {kanvas.map((b, i) => (
              <li
                key={b.id}
                className={`relative rounded-md border-2 p-3 transition ${
                  b.aktiv
                    ? "border-violet-500 bg-violet-50/40 shadow-sm"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
                data-testid={`canvas-block-${i}`}
              >
                <div className="flex items-center gap-3">
                  <div className={`w-8 h-8 rounded grid place-items-center text-[14px] shrink-0 ${b.aktiv ? "bg-violet-500 text-white" : "bg-slate-100 text-slate-600"}`}>
                    {b.ikon}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-800">{b.navn}</span>
                      <span className="text-[10px] font-mono tracking-wider text-slate-400 uppercase">Blokk {i + 1} av {kanvas.length}</span>
                      {b.aktiv && <span className={`text-[10px] font-mono tracking-wider ${accent.text} uppercase`}>● Aktiv</span>}
                    </div>
                    <div className="text-[12px] text-slate-500 truncate mt-0.5">{b.preview}</div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      className="w-7 h-7 rounded border border-slate-200 grid place-items-center text-slate-500 hover:bg-slate-50 disabled:opacity-30"
                      disabled={i === 0}
                      data-testid={`btn-block-up-${i}`}
                      aria-label="Flytt opp"
                    >
                      <span className="text-[10px] font-mono">Opp</span>
                    </button>
                    <button
                      className="w-9 h-7 rounded border border-slate-200 grid place-items-center text-slate-500 hover:bg-slate-50 disabled:opacity-30"
                      disabled={i === kanvas.length - 1}
                      data-testid={`btn-block-down-${i}`}
                      aria-label="Flytt ned"
                    >
                      <span className="text-[10px] font-mono">Ned</span>
                    </button>
                    <button
                      className="w-7 h-7 rounded border border-rose-200 grid place-items-center text-rose-500 hover:bg-rose-50"
                      data-testid={`btn-block-delete-${i}`}
                      aria-label="Slett blokk"
                    >
                      !
                    </button>
                  </div>
                </div>

                {b.aktiv && (
                  <div className="mt-3 pt-3 border-t border-violet-200 grid grid-cols-3 gap-3 text-[11px]">
                    <div>
                      <div className="text-[9px] tracking-[0.15em] uppercase font-mono text-slate-500">Bakgrunn</div>
                      <div className="font-medium text-slate-800 mt-0.5">Bilde + gradient</div>
                    </div>
                    <div>
                      <div className="text-[9px] tracking-[0.15em] uppercase font-mono text-slate-500">CTA</div>
                      <div className="font-medium text-slate-800 mt-0.5">«Bestill nå»</div>
                    </div>
                    <div>
                      <div className="text-[9px] tracking-[0.15em] uppercase font-mono text-slate-500">Link</div>
                      <div className="font-mono text-slate-600 mt-0.5 truncate">/sommer-2026/bestill</div>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Innstillinger" subtitle="Side + valgt blokk" className="col-span-3">
          <div className="space-y-5 text-sm">
            <div>
              <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500 mb-2">Side-innstillinger</div>
              <div className="space-y-2.5">
                <label className="block" data-testid="field-slug">
                  <span className="text-[11px] text-slate-600 block mb-1">URL-slug</span>
                  <input
                    type="text"
                    defaultValue="/sommer-2026"
                    className="w-full text-[12px] font-mono border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
                    data-testid="input-slug"
                  />
                </label>
                <label className="block" data-testid="field-title-tag">
                  <span className="text-[11px] text-slate-600 block mb-1">Tittel-tag</span>
                  <input
                    type="text"
                    defaultValue="Sommer 2026 — Bronze Glow"
                    className="w-full text-[12px] border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
                    data-testid="input-title-tag"
                  />
                </label>
                <label className="block" data-testid="field-meta">
                  <span className="text-[11px] text-slate-600 block mb-1">Meta-beskrivelse</span>
                  <textarea
                    rows={2}
                    defaultValue="Bygg en jevn, naturlig brunfarge i sommer — med Bronze Glow Drops og Self-Tan Mousse Light."
                    className="w-full text-[11px] border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
                    data-testid="input-meta"
                  />
                </label>
                <label className="block" data-testid="field-og">
                  <span className="text-[11px] text-slate-600 block mb-1">OG-bilde</span>
                  <div className="flex items-center gap-2">
                    <div className="w-12 h-8 rounded bg-gradient-to-br from-amber-200 to-orange-400 shrink-0" aria-hidden="true" />
                    <button className="text-[11px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50" data-testid="btn-upload-og">Bytt</button>
                  </div>
                </label>
                <label className="flex items-center justify-between text-[11px] text-slate-700 pt-1" data-testid="field-ab">
                  <span>A/B-test aktiv</span>
                  <input type="checkbox" defaultChecked className="rounded border-slate-300" data-testid="toggle-ab" />
                </label>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-4">
              <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500 mb-2">Topp-banner-blokk · egenskaper</div>
              <div className="space-y-2.5">
                <label className="block" data-testid="field-hero-title">
                  <span className="text-[11px] text-slate-600 block mb-1">Tittel</span>
                  <input
                    type="text"
                    defaultValue="Sommer 2026 — bygg din bronse uten sol"
                    className="w-full text-[12px] border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
                    data-testid="input-hero-title"
                  />
                </label>
                <label className="block" data-testid="field-hero-sub">
                  <span className="text-[11px] text-slate-600 block mb-1">Undertittel</span>
                  <input
                    type="text"
                    defaultValue="Bronze Glow Drops + Self-Tan Mousse — testet av Solveig E."
                    className="w-full text-[12px] border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
                    data-testid="input-hero-sub"
                  />
                </label>
                <label className="block" data-testid="field-hero-image">
                  <span className="text-[11px] text-slate-600 block mb-1">Bilde-URL</span>
                  <input
                    type="text"
                    defaultValue="https://cdn.royal-tan.no/lp/sommer26/hero.jpg"
                    className="w-full text-[11px] font-mono border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
                    data-testid="input-hero-image"
                  />
                </label>
                <label className="block" data-testid="field-hero-cta">
                  <span className="text-[11px] text-slate-600 block mb-1">CTA-tekst</span>
                  <input
                    type="text"
                    defaultValue="Bestill nå — fri frakt"
                    className="w-full text-[12px] border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
                    data-testid="input-hero-cta"
                  />
                </label>
                <label className="block" data-testid="field-hero-link">
                  <span className="text-[11px] text-slate-600 block mb-1">CTA-link</span>
                  <input
                    type="text"
                    defaultValue="/sommer-2026/bestill"
                    className="w-full text-[11px] font-mono border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
                    data-testid="input-hero-link"
                  />
                </label>
                <label className="block" data-testid="field-hero-bg">
                  <span className="text-[11px] text-slate-600 block mb-1">Bakgrunns-farge</span>
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded border border-slate-300 shrink-0" style={{ background: "#F5E6C8" }} aria-hidden="true" />
                    <input
                      type="text"
                      defaultValue="#F5E6C8"
                      className="flex-1 text-[11px] font-mono border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
                      data-testid="input-hero-bg"
                    />
                  </div>
                </label>
              </div>
            </div>
          </div>
        </Card>
      </div>
    </NerveShell>
  );
}
