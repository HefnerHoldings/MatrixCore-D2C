import { useCallback, useMemo } from "react";
import { useLocation, useSearch } from "wouter";
import { NerveShell, innholdNav, KpiCard, AiInsightRow, Card, StatusPill, Sparkline, ACCENTS, useNerveNavSelect } from "./_shell";
import { HubTabs, INNHOLD_PRODUKSJON_HUB_TABS } from "./HubTabs";
import { ArtikkelEditorFullskjermOverlay, ArtikkelRecord } from "./ArtikkelEditorFullskjerm";
import { useOverlayParam } from "./useOverlayParam";
import { useArticles, useContentStats, useContentAutoFillRecent, formatRelative, type ArticleSummary } from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.violet;

type ArtikkelFilter = "alle" | "produkt" | "ko" | "review";

const FILTER_META: Record<ArtikkelFilter, {
  navId: string;
  pageCrumb: string;
  pageTitle: string;
  pageSubtitle: string;
  defaultChip: number;
  statusFilter?: string[];
  match?: (r: ArticleSummary) => boolean;
}> = {
  alle: {
    navId: "art",
    pageCrumb: "Artikler",
    pageTitle: "Artikler",
    pageSubtitle: "Alle redaksjonelle og AI-genererte artikler — sortér, filtrér og publiser.",
    defaultChip: 0,
  },
  produkt: {
    navId: "prod",
    pageCrumb: "Produkt-tekster",
    pageTitle: "Produkt-tekster",
    pageSubtitle: "Produktbeskrivelser, USP-tekster og kategori-intro — koblet til PIM.",
    defaultChip: 4,
    match: (r) => /produkt|sku|guide|moisturizer|drops|mousse|spf|balm|oil/i.test(r.title),
  },
  // Task #1662 — `ko` og `review` deler nå sidebar-rad ("Produksjon") med
  // faner inne på siden. `navId` peker derfor begge til `produksjon`.
  ko: {
    navId: "produksjon",
    pageCrumb: "Produksjon",
    pageTitle: t("artikler:genereringKoe"),
    pageSubtitle: t("artikler:aIUtkastIProduksjonVenter"),
    defaultChip: 2,
    statusFilter: ["draft"],
  },
  review: {
    navId: "produksjon",
    pageCrumb: "Produksjon",
    pageTitle: "Til review",
    pageSubtitle: t("artikler:aIUtkastSomKreverMenneskelig"),
    defaultChip: 3,
    statusFilter: ["review", "in_review"],
  },
};

function parseFilter(search: string, pathname: string): ArtikkelFilter {
  const v = new URLSearchParams(search).get("filter");
  if (v === "produkt" || v === "ko" || v === "review") return v;
  // Task #1662 — fallback til path-slug så direkte-URL-er
  // /admin/innhold/ko og /admin/innhold/review (uten ?filter=) lander
  // på riktig fane i Produksjon-hubben.
  if (/\/innhold\/ko(\/|$)/.test(pathname)) return "ko";
  if (/\/innhold\/review(\/|$)/.test(pathname)) return "review";
  if (/\/innhold\/prod(\/|$)/.test(pathname)) return "produkt";
  return "alle";
}

function StateNote({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid={testId}>{children}</div>
  );
}

function statusInfo(s: string): { tone: "ok" | "warn" | "crit" | "info" | "neutral"; label: string } {
  switch (s) {
    case "published": return { tone: "ok", label: "Publisert" };
    case "draft": return { tone: "neutral", label: "Utkast" };
    case "review":
    case "in_review": return { tone: "warn", label: "Til review" };
    case "scheduled": return { tone: "info", label: "Planlagt" };
    case "failed": return { tone: "crit", label: "Feilet" };
    default: return { tone: "neutral", label: s };
  }
}

function authorInitials(a: ArticleSummary): { init: string; navn: string; isAi: boolean } {
  const meta = a.metaTitle ?? "";
  const isAi = a.aiQualityScore !== null && a.aiQualityScore !== undefined;
  if (a.authorId) {
    const initials = a.authorId.slice(0, 2).toUpperCase();
    return { init: initials, navn: meta || t("artikler:redaktoer"), isAi: false };
  }
  return { init: "AI", navn: "AI-utkast", isAi: true };
}

export default function Artikler() {
  const search = useSearch();
  const [pathname] = useLocation();
  const filter = useMemo<ArtikkelFilter>(() => parseFilter(search, pathname), [search, pathname]);
  const meta = FILTER_META[filter];

  const articlesQ = useArticles({ limit: 200 });
  const statsQ = useContentStats();
  const autoFillRecentQ = useContentAutoFillRecent();

  const allArticles = useMemo(() => articlesQ.data ?? [], [articlesQ.data]);

  const visibleRows = useMemo(() => {
    let rows = allArticles;
    if (meta.statusFilter) {
      rows = rows.filter((r) => meta.statusFilter!.includes(r.status));
    }
    if (meta.match) {
      rows = rows.filter(meta.match);
    }
    return rows;
  }, [allArticles, meta]);

  const stats = statsQ.data;
  const filterChips = useMemo(() => {
    if (!stats) return ["Alle (—)", "Publisert (—)", "Utkast (—)", "Til review (—)", "AI-generert (—)"];
    const ai = allArticles.filter((a) => a.aiQualityScore !== null && a.aiQualityScore !== undefined).length;
    return [
  t("artikler:alleStatstotalarticles", { statstotalArticles: stats.totalArticles }),
      `Publisert (${stats.published})`,
      `Utkast (${stats.drafts})`,
      `Til review (${stats.needsReview})`,
      `AI-generert (${ai})`,
    ];
  }, [allArticles, stats]);

  const navItems = useMemo(() => innholdNav(meta.navId), [meta.navId]);

  const resolveArtikkel = useCallback((id: string): ArtikkelRecord | null => {
    if (id === "ny-artikkel") return { id: "ny-artikkel", tittel: "Ny artikkel — uten tittel", forfatter: t("artikler:nyRedaktoer"), status: "Utkast" };
    const a = allArticles.find((x) => x.id === id);
    if (!a) return null;
    const status = statusInfo(a.status);
    return { id: a.id, tittel: a.title, forfatter: authorInitials(a).navn, status: status.label };
  }, [allArticles]);
  const [valgtArtikkel, setValgtArtikkel] = useOverlayParam<ArtikkelRecord>("artikkel", resolveArtikkel);

  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "innhold");

  const heading = stats
    ? `${meta.pageTitle} — ${visibleRows.length} av ${allArticles.length}`
    : meta.pageTitle;
  const subHeading = stats
    ? `${stats.published} publisert, ${stats.drafts} utkast, ${stats.needsReview} i review.`
    : "Henter artikler…";

  const aiInsights = (articlesQ.isSuccess && statsQ.isSuccess) ? (() => {
    const items: { tone: "kritisk" | "mulighet" | "advarsel"; label: string; text: string; sub?: string; onClick?: () => void; testId?: string }[] = [];
    if (stats && stats.needsReview > 0) {
      items.push({
        tone: stats.needsReview > 10 ? "kritisk" : "advarsel",
        label: t("artikler:rEVIEWKoe"),
        text: t("artikler:statsneedsReviewArtiklerVenterPaaReview", { statsneedsReview: stats.needsReview }),
        sub: t("artikler:tildelForAaUnngaaSla"),
        onClick: goto("review"),
        testId: "ai-artikler-0",
      });
    }
    if (stats && stats.queued > 0) {
      items.push({
        tone: "mulighet",
        label: t("artikler:aIKoe"),
        text: t("artikler:statsqueuedArtiklerGenereresNaa", { statsqueued: stats.queued }),
        sub: "Sjekk Innholds-automatikk for status og estimater.",
        onClick: goto("auto"),
        testId: "ai-artikler-1",
      });
    }
    return items;
  })() : [];

  return (
    <>
    <NerveShell
      activeHub="innhold"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Innhold & SEO", meta.pageCrumb]}
      pageTitle={meta.pageTitle}
      pageSubtitle={meta.pageSubtitle}
      nav={navItems}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-export-articles">↧ Eksporter liste</button>
          <button onClick={() => setValgtArtikkel({ id: "ny-artikkel", tittel: t("artikler:nyArtikkelUtenTittel"), forfatter: t("artikler:nyRedaktoer"), status: "Utkast" }, "ny-artikkel")} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-article">+ {t("artikler:nyArtikkel")}</button>
        </>
      }
    >
      {(filter === "ko" || filter === "review") && (
        <HubTabs
          activeId={filter}
          tabs={INNHOLD_PRODUKSJON_HUB_TABS}
          ariaLabel="Produksjon-faner"
        />
      )}

      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-artikler-heading">{heading}</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-artikler-sub">{subHeading}</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="ARTIKLER" value={stats ? String(stats.totalArticles) : "—"} sub="totalt katalog" icon="✓" />
        <KpiCard accent={accent} label="UTKAST" value={stats ? String(stats.drafts) : "—"} sub="under arbeid" icon="▤" />
        <KpiCard accent={accent} label="TIL REVIEW" value={stats ? String(stats.needsReview) : "—"} sub="venter godkjenning" deltaTone={stats && stats.needsReview > 0 ? "down" : "neutral"} icon="!" />
        <KpiCard accent={accent} label="PUBLISERT" value={stats ? String(stats.published) : "—"} sub="live" icon="◎" />
      </div>

      {aiInsights.length > 0 && <AiInsightRow items={aiInsights} />}

      <div className="grid grid-cols-12 gap-4">
      <Card
        title={meta.pageTitle}
        subtitle={t("artikler:viserVisiblerowslengthAvAllarticleslengthSortert", { visibleRowslength: visibleRows.length, allArticleslength: allArticles.length })}
        className="col-span-12"
        action={
          <div className="flex items-center gap-2">
            <div className="relative">
              <input
                type="text"
                placeholder={t("artikler:soekITittelForfatter")}
                className="text-[12px] border border-slate-200 rounded-md pl-7 pr-3 py-1.5 w-56 focus:outline-none focus:ring-1 focus:ring-violet-500"
                data-testid="input-search-articles"
              />
              <span className="absolute left-2 top-1.5 text-slate-400 text-[11px]">⌕</span>
            </div>
            <select
              className="text-[11px] border border-slate-200 rounded-md px-2 py-1.5 bg-white text-slate-600"
              data-testid="select-sort-articles"
            >
              <option>Sist endret</option>
              <option>Visninger</option>
              <option>Konvertering</option>
              <option>{t("artikler:tittelAAa")}</option>
            </select>
          </div>
        }
      >
        <div className="flex flex-wrap gap-1.5 mb-4">
          {filterChips.map((c, i) => (
            <button
              key={c}
              className={`text-[11px] px-2.5 py-1 rounded-full border transition ${i === meta.defaultChip ? `${accent.soft} ${accent.text} border-transparent font-semibold` : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
              data-testid={`chip-filter-${i}`}
            >
              {c}
            </button>
          ))}
        </div>

        {articlesQ.isLoading && <StateNote testId="state-articles-loading">Henter artikler…</StateNote>}
        {articlesQ.isError && <StateNote testId="state-articles-error">Kunne ikke hente artikler: {String((articlesQ.error as Error).message)}</StateNote>}
        {articlesQ.isSuccess && allArticles.length === 0 && (
          <StateNote testId="state-articles-empty">{t("artikler:ingenArtiklerIDatabasenEnnaa")}</StateNote>
        )}
        {articlesQ.isSuccess && allArticles.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Tittel</th>
                <th className="text-left">Forfatter</th>
                <th className="text-left">Status</th>
                <th className="text-right">Visninger</th>
                <th className="text-right">SEO-score</th>
                <th className="text-right">Sist endret</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.length === 0 && (
                <tr><td colSpan={6} className="py-8 text-center text-[12px] text-slate-400" data-testid="text-empty-rows">Ingen artikler matcher dette filteret.</td></tr>
              )}
              {visibleRows.map((r) => {
                const status = statusInfo(r.status);
                const auth = authorInitials(r);
                const views = r.views ?? 0;
                const sparkSeed = Math.max(1, views);
                const spark = views > 0 ? [Math.floor(sparkSeed * 0.4), Math.floor(sparkSeed * 0.55), Math.floor(sparkSeed * 0.7), Math.floor(sparkSeed * 0.8), Math.floor(sparkSeed * 0.9), sparkSeed, sparkSeed] : [0, 0, 0, 0, 0, 0, 0];
                return (
                  <tr key={r.id} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/60 cursor-pointer" onClick={() => setValgtArtikkel({ id: r.id, tittel: r.title, forfatter: auth.navn, status: status.label }, r.id)} data-testid={`row-article-${r.id}`}>
                    <td className="py-2.5 font-medium text-slate-800 max-w-md truncate">
                      <span>{r.title}</span>
                      {r.sourceArticleId && (
                        <span
                          className="ml-2 align-middle text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200"
                          data-testid={`badge-synced-from-${r.id}`}
                          title="Denne artikkelen er en kopi synket fra en annen front"
                        >
                          Synket fra
                        </span>
                      )}
                      {(() => {
                        const entry = autoFillRecentQ.data?.byArticleId?.[r.id];
                        if (!entry) return null;
                        const label = entry.source === "cluster_gap" ? "Auto · Cluster-gap" : entry.source === "seasonal" ? "Auto · Sesong" : "Auto · SEO-gap";
                        return (
                          <span
                            className="ml-2 align-middle text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200"
                            data-testid={`badge-autosuggested-${r.id}`}
                            title={entry.reason || t("artikler:autoForeslaattFraSeoRadar")}
                          >
                            {label}
                          </span>
                        );
                      })()}
                    </td>
                    <td>
                      <div className="flex items-center gap-2">
                        <div
                          className={`w-6 h-6 rounded-full text-[9px] grid place-items-center font-semibold ${auth.isAi ? "bg-slate-200 text-slate-700" : `${accent.bg} text-white`}`}
                        >
                          {auth.init}
                        </div>
                        <span className="text-[12px] text-slate-700">{auth.navn}</span>
                      </div>
                    </td>
                    <td><StatusPill tone={status.tone}>{status.label}</StatusPill></td>
                    <td className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        {views > 0 && <Sparkline data={spark} color={accent.hex} height={20} />}
                        <span className="tabular-nums font-semibold text-slate-800 text-[12px]">{views > 0 ? views.toLocaleString("nb-NO") : "—"}</span>
                      </div>
                    </td>
                    <td className="text-right tabular-nums text-slate-600 text-[12px]">{r.seoScore !== null && r.seoScore !== undefined ? `${r.seoScore}/100` : "—"}</td>
                    <td className="text-right text-[11px] text-slate-500">{formatRelative(r.updatedAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {articlesQ.isSuccess && allArticles.length > 0 && (
          <div className="flex items-center justify-between mt-4 pt-3 border-t border-slate-100 text-[11px] text-slate-500">
            <span>Viser {visibleRows.length} av {allArticles.length} artikler</span>
            <div className="flex items-center gap-1">
              <button className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-50" data-testid="btn-page-prev">← Forrige</button>
              <span className="px-2">Side 1</span>
              <button className={`px-2 py-1 rounded ${accent.bg} text-white`} data-testid="btn-page-next">Neste →</button>
            </div>
          </div>
        )}
      </Card>
      </div>
    </NerveShell>
    {valgtArtikkel && <ArtikkelEditorFullskjermOverlay record={valgtArtikkel} onClose={() => setValgtArtikkel(null)} />}
    </>
  );
}
