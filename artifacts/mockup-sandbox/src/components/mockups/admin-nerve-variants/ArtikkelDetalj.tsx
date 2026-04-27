import { useMemo, useState } from "react";
import { NerveShell, NavSection, KpiCard, Card, Donut, ACCENTS } from "./_shell";
import { loadJSON, parseTidToTs, formatTidShort } from "./_hubPersistence";

const accent = ACCENTS.violet;

const ARTIKKEL_ID = "0";

type AktivitetType = "endring" | "notat" | "kommentar";
type AktivitetEntry = {
  type: AktivitetType;
  ts: number;
  tid: string;
  av: string;
  tittel: string;
  detalj?: string;
};

type LagretHistorikk = { tid: string; ts: number; av: string; tittel: string; ord: number };

const typePillTone: Record<AktivitetType, string> = {
  notat:     "bg-amber-50 text-amber-700",
  kommentar: "bg-violet-50 text-violet-700",
  endring:   "bg-slate-100 text-slate-700",
};

const typeLabel: Record<AktivitetType, string> = {
  notat:     "Notat",
  kommentar: "Kommentar",
  endring:   "Endring",
};

const typeIkon: Record<AktivitetType, string> = {
  notat:     "✎",
  kommentar: "◈",
  endring:   "↻",
};

const seedAktivitet: AktivitetEntry[] = [
  { type: "endring", ts: parseTidToTs("18 apr 2026 10:12"), tid: "18 apr 2026 10:12", av: "Henrik Vatn",  tittel: "Publisert artikkel",                detalj: "Versjon 1.0 — godkjent for produksjon." },
  { type: "kommentar", ts: parseTidToTs("17 apr 2026 14:08"), tid: "17 apr 2026 14:08", av: "Marius Olsen", tittel: "Bra struktur — godkjent for publisering.", detalj: "Review-kommentar fra redaksjonsmøte." },
  { type: "notat",  ts: parseTidToTs("16 apr 2026 09:21"), tid: "16 apr 2026 09:21", av: "Solveig Eide", tittel: "Husk å oppdatere intern lenke til Bronze Glow Drops",   detalj: "Redaktør-notat under arbeid." },
  { type: "endring", ts: parseTidToTs("16 apr 2026 09:18"), tid: "16 apr 2026 09:18", av: "Solveig Eide", tittel: "Sendt til review",                  detalj: "Andre utkast — 612 ord." },
  { type: "endring", ts: parseTidToTs("12 apr 2026 13:42"), tid: "12 apr 2026 13:42", av: "Henrik Vatn",  tittel: "Opprettet utkast",                  detalj: "Første utkast — 380 ord." },
];

const nav: NavSection[] = [
  { label: "OVERSIKT", items: [
    { id: "studio", label: "Innholds-studio", icon: <span>◧</span>, dot: true },
    { id: "rapport", label: "Rapporter", icon: <span>≡</span> },
    { id: "ai", label: "AI-senter", icon: <span>◎</span> },
  ]},
  { label: "INNHOLD", items: [
    { id: "art", label: "Artikler", icon: <span>≡</span>, badge: 142, active: true },
    { id: "sider", label: "Sider", icon: <span>▤</span>, badge: 28 },
    { id: "lp", label: "Landingsside-bygger", icon: <span>▦</span> },
    { id: "media", label: "Mediebibliotek", icon: <span>◧</span> },
  ]},
  { label: "GENERERING", items: [
    { id: "ko", label: "Generering-kø", icon: <span>↻</span>, badge: 14 },
    { id: "review", label: "Til review", icon: <span>!</span>, badge: 12 },
  ]},
  { label: "SEO", items: [
    { id: "radar", label: "SEO-radar", icon: <span>◎</span> },
    { id: "kalender", label: "Publiseringsplan", icon: <span>▤</span> },
  ]},
];

const faner = ["Innhold", "Bilder", "SEO", "Kilder", "Lenker", "Ytelse", "Aktivitet", "AI-historie", "Varianter"];

const svakheter: { tekst: string }[] = [
  { tekst: "Mangler intern lenke til Bronze Glow Drops" },
  { tekst: "Bilde-alt for kort (snitt 18 tegn)" },
  { tekst: "Meta-beskrivelse for lang (172 tegn — anbefalt under 160)" },
];

export default function ArtikkelDetalj() {
  const [aktivFane, setAktivFane] = useState<string>("Innhold");
  const [typeFilter, setTypeFilter] = useState<"alle" | AktivitetType>("alle");
  const [avsenderFilter, setAvsenderFilter] = useState<string>("alle");

  const aktivitet = useMemo<AktivitetEntry[]>(() => {
    const lagret = loadJSON<LagretHistorikk[]>(`artikkel-historikk:${ARTIKKEL_ID}`, []);
    const fraEditor: AktivitetEntry[] = lagret.map((h) => ({
      type: "endring",
      ts: h.ts ?? parseTidToTs(h.tid),
      tid: h.tid,
      av: h.av,
      tittel: `Lagret utkast «${h.tittel}»`,
      detalj: `${h.ord} ord — versjon lagret automatisk fra editor.`,
    }));
    return [...fraEditor, ...seedAktivitet].sort((a, b) => b.ts - a.ts);
  }, []);

  const tellPerType = useMemo(() => {
    const t: Record<AktivitetType, number> = { notat: 0, kommentar: 0, endring: 0 };
    aktivitet.forEach((e) => { t[e.type] += 1; });
    return t;
  }, [aktivitet]);

  const avsendere = useMemo(() => {
    const set = new Set<string>();
    aktivitet.forEach((e) => set.add(e.av));
    return Array.from(set).sort();
  }, [aktivitet]);

  const filtrert = useMemo(() => aktivitet.filter((e) => {
    if (typeFilter !== "alle" && e.type !== typeFilter) return false;
    if (avsenderFilter !== "alle" && e.av !== avsenderFilter) return false;
    return true;
  }), [aktivitet, typeFilter, avsenderFilter]);

  return (
    <NerveShell
      activeHub="innhold"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Innhold & SEO", "Artikler", "Sjattering"]}
      pageTitle="Slik velger du riktig sjattering for nordisk hud"
      pageSubtitle="Henrik Vatn — Publisert 18. apr 2026 — 1 248 visninger"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-forhandsvis-artikkel">Forhåndsvis</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-rediger-artikkel">Rediger</button>
          <button className="text-sm border border-rose-200 text-rose-700 rounded-md px-3 py-1.5 hover:bg-rose-50" data-testid="btn-avpubliser-artikkel">Avpubliser</button>
        </>
      }
    >
      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="VISNINGER"     value="1 248" sub="siste 30 dager" icon="◉" />
        <KpiCard accent={accent} label="SNITT-LESETID" value="3:42"  sub="minutter" icon="◔" />
        <KpiCard accent={accent} label="KONVERTERING"  value="4.8 %" sub="til produkt-kjøp" icon="◐" />
        <KpiCard accent={accent} label="SEO-SCORE"     value="87"    sub="av 100" icon="◎" />
      </div>

      <div className="bg-white rounded-lg border border-slate-200 px-4">
        <div className="flex gap-1 flex-wrap">
          {faner.map((f) => {
            const aktiv = aktivFane === f;
            return (
              <button
                key={f}
                onClick={() => setAktivFane(f)}
                className={`text-[12px] px-3 py-3 border-b-2 transition ${aktiv ? `${accent.text} border-violet-600 font-semibold` : "border-transparent text-slate-500 hover:text-slate-800"}`}
                data-testid={`tab-artikkel-${f.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
              >
                {f}{aktiv ? " ●" : ""}{f === "Aktivitet" && aktivitet.length ? ` (${aktivitet.length})` : ""}
              </button>
            );
          })}
        </div>
      </div>

      {aktivFane === "Aktivitet" ? (
        <Card title="Aktivitets-tidslinje" subtitle="Utkast-versjoner, redaktør-notater og review-kommentarer">
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <span className="text-[11px] tracking-wider text-slate-500 uppercase mr-1">Filter</span>
            {([
              { id: "alle",      label: `Alle (${aktivitet.length})`,            tone: "bg-slate-900 text-white" },
              { id: "endring",   label: `Endringer (${tellPerType.endring})`,    tone: typePillTone.endring },
              { id: "notat",     label: `Notater (${tellPerType.notat})`,        tone: typePillTone.notat },
              { id: "kommentar", label: `Kommentarer (${tellPerType.kommentar})`, tone: typePillTone.kommentar },
            ] as const).map((f) => (
              <button
                key={f.id}
                onClick={() => setTypeFilter(f.id)}
                className={`text-[11px] px-2.5 py-1 rounded-full border transition ${typeFilter === f.id ? `${f.tone} border-transparent font-semibold` : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                data-testid={`filter-artikkel-type-${f.id}`}
              >
                {f.label}
              </button>
            ))}
            <select
              value={avsenderFilter}
              onChange={(e) => setAvsenderFilter(e.target.value)}
              className="ml-auto text-[11px] border border-slate-200 rounded-md px-2 py-1 bg-white text-slate-700"
              data-testid="filter-artikkel-avsender"
            >
              <option value="alle">Alle avsendere</option>
              {avsendere.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </div>

          {filtrert.length === 0 ? (
            <div className="rounded-md border border-dashed border-slate-200 p-4 text-[12px] text-slate-500" data-testid="text-aktivitet-artikkel-tom">
              Ingen hendelser matcher valgte filtre.
            </div>
          ) : (
            <ol className="relative border-l border-slate-200 ml-2 space-y-3 pl-4">
              {filtrert.map((e, i) => (
                <li key={i} className="relative" data-testid={`aktivitet-artikkel-${i}`}>
                  <span className={`absolute -left-[22px] top-0.5 w-4 h-4 rounded-full grid place-items-center text-[10px] ${typePillTone[e.type]}`}>{typeIkon[e.type]}</span>
                  <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                    <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${typePillTone[e.type]}`}>{typeLabel[e.type]}</span>
                    <span className="text-[11px] text-slate-500">Slik velger du riktig sjattering for nordisk hud</span>
                  </div>
                  <div className="text-sm text-slate-800 break-words">{e.tittel}</div>
                  {e.detalj && <div className="text-[11px] text-slate-500 mt-0.5">{e.detalj}</div>}
                  <div className="text-[11px] text-slate-500 mt-0.5">Sist redigert av {e.av} — {e.ts ? formatTidShort(e.ts) : e.tid}</div>
                </li>
              ))}
            </ol>
          )}
        </Card>
      ) : (
      <div className="grid grid-cols-12 gap-4">
        <Card title="Artikkel-utdrag" subtitle="Forhåndsvisning av første tre avsnitt" className="col-span-9">
          <div className="space-y-3 text-[13px] text-slate-700 leading-relaxed">
            <p>Nordisk hud har sine egne behov når det gjelder selvbruning. Lyst pigment betyr at feil sjattering raskt blir oransje eller flekkete — derfor er det viktig å starte med en lett tone og bygge gradvis.</p>
            <p>Vi anbefaler å begynne med Self-Tan Mousse Light hvis du har vintersbleik hud. Den gir en naturlig glød uten å overdøve dine egne undertoner. For en dypere bronse, kan du bygge med Bronze Glow Drops blandet i din vanlige fuktighetskrem.</p>
            <p>Husk at sjatteringen utvikler seg de første åtte timene etter påføring. Vurder resultatet dagen etter — ikke rett etter dusj. Test alltid en liten flekk på innsiden av armen først hvis du har sensitiv hud.</p>
          </div>
        </Card>

        <div className="col-span-3" style={{ width: 320 }}>
          <Card title="Kvalitets-AI" subtitle="Score basert på 12 SEO-signaler">
            <div className="flex justify-center mb-4">
              <Donut value={87} label="87" sub="SEO-SCORE" color={accent.hex} size={120} />
            </div>
            <div className="space-y-2">
              {svakheter.map((s, i) => (
                <div key={i} className="border border-slate-200 rounded-md p-2.5" data-testid={`svakhet-${i}`}>
                  <div className="text-[11px] text-slate-700 leading-snug mb-1.5">{s.tekst}</div>
                  <button className={`text-[10px] ${accent.bg} text-white px-2 py-1 rounded font-medium`} data-testid={`btn-fiks-ai-${i}`}>Fiks med AI ↻</button>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
      )}
    </NerveShell>
  );
}
