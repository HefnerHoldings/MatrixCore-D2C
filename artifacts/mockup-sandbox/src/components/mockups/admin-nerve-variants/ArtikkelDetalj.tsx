import { useMemo, useState } from "react";
import { NerveShell, KpiCard, Card, Donut, ACCENTS, innholdNav } from "./_shell";
import { loadJSON, parseTidToTs, formatTidShort } from "./_hubPersistence";
import { useArticles, useArticle, formatRelative } from "../../../hooks/useAdminApi";

const accent = ACCENTS.violet;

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

function StateNote({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid={testId}>{children}</div>
  );
}

const seedAktivitet: AktivitetEntry[] = [
  { type: "kommentar", ts: parseTidToTs("17 apr 2026 14:08"), tid: "17 apr 2026 14:08", av: "Marius Olsen", tittel: "Bra struktur — godkjent for publisering.", detalj: "Review-kommentar fra redaksjonsmøte." },
  { type: "notat",  ts: parseTidToTs("16 apr 2026 09:21"), tid: "16 apr 2026 09:21", av: "Solveig Eide", tittel: "Husk å oppdatere intern lenke", detalj: "Redaktør-notat under arbeid." },
];

const faner = ["Innhold", "Bilder", "SEO", "Kilder", "Lenker", "Ytelse", "Aktivitet", "AI-historie", "Varianter"];

function buildSvakheter(seoScore: number | null | undefined, aiScore: number | null | undefined, hasMetaDesc: boolean, hasFeaturedImage: boolean, featuredImageAlt: string | null | undefined): { tekst: string }[] {
  const out: { tekst: string }[] = [];
  if (!hasMetaDesc) out.push({ tekst: "Mangler meta-beskrivelse — skriv 140–160 tegn for bedre CTR i søk." });
  if (!hasFeaturedImage) out.push({ tekst: "Mangler hovedbilde — Open Graph-deling vil bruke standardbilde." });
  if (hasFeaturedImage && (!featuredImageAlt || featuredImageAlt.length < 10)) out.push({ tekst: "Hovedbilde-alt for kort — bør være 10–14 tegn for tilgjengelighet." });
  if (seoScore !== null && seoScore !== undefined && seoScore < 80) out.push({ tekst: `SEO-score ${seoScore}/100 — vurder å styrke H2-struktur og interne lenker.` });
  if (aiScore !== null && aiScore !== undefined && aiScore < 80) out.push({ tekst: `AI-kvalitet ${aiScore}/100 — vurder gjennomgang av tone og fakta.` });
  if (out.length === 0) out.push({ tekst: "Ingen svakheter funnet — artikkelen ser bra ut." });
  return out;
}

export default function ArtikkelDetalj() {
  const [aktivFane, setAktivFane] = useState<string>("Innhold");
  const [typeFilter, setTypeFilter] = useState<"alle" | AktivitetType>("alle");
  const [avsenderFilter, setAvsenderFilter] = useState<string>("alle");

  const publishedQ = useArticles({ status: "published", limit: 1 });
  const firstId = publishedQ.data && publishedQ.data.length > 0 ? publishedQ.data[0].id : null;
  const articleQ = useArticle(firstId);

  const article = articleQ.data;

  const aktivitet = useMemo<AktivitetEntry[]>(() => {
    if (!article) return [];
    const lagret = loadJSON<LagretHistorikk[]>(`artikkel-historikk:${article.id}`, []);
    const fraEditor: AktivitetEntry[] = (lagret ?? []).map((h) => ({
      type: "endring",
      ts: h.ts ?? parseTidToTs(h.tid),
      tid: h.tid,
      av: h.av,
      tittel: `Lagret utkast «${h.tittel}»`,
      detalj: `${h.ord} ord — versjon lagret automatisk fra editor.`,
    }));
    const baseline: AktivitetEntry[] = [];
    if (article.publishedAt) {
      baseline.push({
        type: "endring",
        ts: new Date(article.publishedAt).getTime(),
        tid: new Date(article.publishedAt).toISOString(),
        av: "System",
        tittel: "Publisert artikkel",
        detalj: `Versjon publisert på /${article.slug}.`,
      });
    }
    baseline.push({
      type: "endring",
      ts: new Date(article.createdAt).getTime(),
      tid: new Date(article.createdAt).toISOString(),
      av: "System",
      tittel: "Opprettet utkast",
      detalj: "Første utkast registrert i systemet.",
    });
    return [...fraEditor, ...baseline, ...seedAktivitet].sort((a, b) => b.ts - a.ts);
  }, [article]);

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

  const svakheter = useMemo(() => {
    if (!article) return [];
    return buildSvakheter(article.seoScore, article.aiQualityScore, !!article.metaDescription, !!article.featuredImageUrl, article.featuredImageAlt);
  }, [article]);

  const excerptParas = useMemo(() => {
    if (!article) return [];
    if (article.content) {
      return (article.content ?? "").split(/\n\n+/).map((p) => p.trim()).filter(Boolean).slice(0, 3);
    }
    if (article.excerpt) {
      return [article.excerpt];
    }
    return [];
  }, [article]);

  const isLoading = publishedQ.isLoading || (firstId && articleQ.isLoading);
  const isError = publishedQ.isError || articleQ.isError;
  const hasArticle = articleQ.isSuccess && !!article;

  return (
    <NerveShell
      activeHub="innhold"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Innhold & SEO", "Artikler", article ? article.title.slice(0, 40) : "Detalj"]}
      pageTitle={article?.title ?? (publishedQ.isSuccess && !firstId ? "Ingen publiserte artikler" : "Artikkel-detalj")}
      pageSubtitle={article ? `${article.publishedAt ? `Publisert ${formatRelative(article.publishedAt)}` : "Ikke publisert"} — ${article.views ?? 0} visninger` : "Henter artikkel…"}
      nav={innholdNav("art")}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-forhandsvis-artikkel">Forhåndsvis</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-rediger-artikkel">Rediger</button>
          <button className="text-sm border border-rose-200 text-rose-700 rounded-md px-3 py-1.5 hover:bg-rose-50" data-testid="btn-avpubliser-artikkel">Avpubliser</button>
        </>
      }
    >
      {isLoading && <StateNote testId="state-detail-loading">Henter artikkel-detaljer…</StateNote>}
      {isError && <StateNote testId="state-detail-error">Kunne ikke hente artikkel: {String(((publishedQ.error ?? articleQ.error) as Error).message)}</StateNote>}
      {publishedQ.isSuccess && !firstId && <StateNote testId="state-detail-empty">Ingen publiserte artikler i databasen ennå.</StateNote>}

      {hasArticle && (
        <>
          <div className="grid grid-cols-4 gap-4">
            <KpiCard accent={accent} label="VISNINGER"     value={article!.views !== null && article!.views !== undefined ? article!.views.toLocaleString("nb-NO") : "—"} sub="totalt" icon="◉" />
            <KpiCard accent={accent} label="STATUS"        value={article!.status} sub={article!.publishedAt ? `Publisert ${formatRelative(article!.publishedAt)}` : "Ikke publisert"} icon="◔" />
            <KpiCard accent={accent} label="AI-KVALITET"   value={article!.aiQualityScore !== null && article!.aiQualityScore !== undefined ? `${article!.aiQualityScore}/100` : "—"} sub="kvalitets-AI-score" icon="◐" />
            <KpiCard accent={accent} label="SEO-SCORE"     value={article!.seoScore !== null && article!.seoScore !== undefined ? `${article!.seoScore}/100` : "—"} sub="lesbarhet + struktur" icon="◎" />
          </div>

          <div className="bg-white rounded-lg border border-slate-200 px-4">
            <div className="flex gap-1 flex-wrap">
              {(faner ?? []).map((f) => {
                const aktiv = aktivFane === f;
                return (
                  <button
                    key={f}
                    onClick={() => setAktivFane(f)}
                    className={`text-[12px] px-3 py-3 border-b-2 transition ${aktiv ? `${accent.text} border-violet-600 font-semibold` : "border-transparent text-slate-500 hover:text-slate-800"}`}
                    data-testid={`tab-artikkel-${(f ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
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
                  {(avsendere ?? []).map((a) => (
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
                  {(filtrert ?? []).map((e, i) => (
                    <li key={i} className="relative" data-testid={`aktivitet-artikkel-${i}`}>
                      <span className={`absolute -left-[22px] top-0.5 w-4 h-4 rounded-full grid place-items-center text-[10px] ${typePillTone[e.type]}`}>{typeIkon[e.type]}</span>
                      <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                        <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${typePillTone[e.type]}`}>{typeLabel[e.type]}</span>
                        <span className="text-[11px] text-slate-500">{article!.title.slice(0, 60)}</span>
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
              {excerptParas.length === 0 ? (
                <div className="text-[12px] text-slate-500">Artikkelen har ingen lagret tekst ennå.</div>
              ) : (
                <div className="space-y-3 text-[13px] text-slate-700 leading-relaxed">
                  {(excerptParas ?? []).map((p, i) => (
                    <p key={i}>{p}</p>
                  ))}
                </div>
              )}
            </Card>

            <div className="col-span-3" style={{ width: 320 }}>
              <Card title="Kvalitets-AI" subtitle="Score basert på SEO-signaler">
                <div className="flex justify-center mb-4">
                  <Donut value={article!.seoScore ?? 0} label={article!.seoScore !== null && article!.seoScore !== undefined ? String(article!.seoScore) : "—"} sub="SEO-SCORE" color={accent.hex} size={120} />
                </div>
                <div className="space-y-2">
                  {(svakheter ?? []).map((s, i) => (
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
        </>
      )}
    </NerveShell>
  );
}
