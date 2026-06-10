import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { NerveShell, AiInsightRow, Card, StatusPill, ACCENTS, innholdNav, useNerveNavSelect } from "../shared/_shell";
import { Sparkline } from "@/components/admin/dashboard-charts";
import {
  useAdminPages,
  useExperiments,
  usePageTemplates,
  formatRelative,
  type AdminPageRow,
  type MarketingExperiment,
} from "@/hooks/useAdminApi";

const accent = ACCENTS.violet;

type Tone = "ok" | "warn" | "crit" | "info" | "neutral";

const TYPE_LABELS: Record<string, string> = {
  conversion_lp: "Konverterings-LP",
  native_advertorial: "Native",
  editorial_review: "Redaksjonell",
};
const TYPE_CHIP_CLASS: Record<string, string> = {
  conversion_lp: "bg-pink-50 text-pink-700",
  native_advertorial: "bg-violet-50 text-violet-700",
  editorial_review: "bg-slate-100 text-slate-600",
};

const STATUS_LABELS: Record<string, string> = {
  draft: "Utkast",
  published: "Publisert",
  archived: "Arkivert",
  scheduled: "Planlagt",
};
function statusTone(status: string): Tone {
  if (status === "published") return "ok";
  if (status === "draft") return "warn";
  if (status === "archived") return "neutral";
  return "info";
}

type FilterKey = "alle" | "conversion_lp" | "native_advertorial" | "editorial_review" | "ab" | "drafts";
const FILTERS: { slug: FilterKey; label: string }[] = [
  { slug: "alle", label: "Alle" },
  { slug: "conversion_lp", label: "Konverterings-LP" },
  { slug: "native_advertorial", label: "Native" },
  { slug: "editorial_review", label: "Redaksjonell" },
  { slug: "ab", label: "A/B-varianter" },
  { slug: "drafts", label: "Utkast" },
];

const TEMPLATE_GRADIENTS = [
  "from-violet-200 to-fuchsia-300",
  "from-amber-200 to-orange-300",
  "from-pink-200 to-rose-300",
  "from-cyan-200 to-blue-300",
  "from-emerald-200 to-teal-300",
  "from-slate-200 to-slate-400",
];

function fmtNumber(n: number): string {
  return new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 0 }).format(n);
}
function fmtPct(rate: number | null): string {
  if (rate == null) return "—";
  return `${(rate * 100).toFixed(1).replace(".", ",")} %`;
}

function isAbRunning(e: MarketingExperiment): boolean {
  return e.status === "running" || e.status === "active";
}

function StateNote({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <div className="text-[12px] text-slate-500 px-3 py-3 bg-slate-50 border border-slate-100 rounded" data-testid={testId}>{children}</div>
  );
}

export default function Sider() {
  const onNavSelect = useNerveNavSelect();
  const navigate = (id: string) => onNavSelect?.(id, "innhold");
  const goto = (id: string) => () => navigate(id);
  const [, setLocation] = useLocation();
  const openLp = (params?: Record<string, string>) => {
    const qs = params ? `?${new URLSearchParams(params).toString()}` : "";
    setLocation(`/admin/innhold/lp${qs}`);
  };
  const openEditPage = (id: string) => () => openLp({ pageId: id });
  const openNewPage = () => openLp({ mode: "new" });
  const openImportPage = () => openLp({ mode: "import" });

  const pagesQ = useAdminPages();
  const expQ = useExperiments();
  const templatesQ = usePageTemplates();

  const [filter, setFilter] = useState<FilterKey>("alle");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "draft" | "published" | "archived">("all");

  const rows = useMemo<AdminPageRow[]>(() => pagesQ.data?.rows ?? [], [pagesQ.data]);
  const counts = pagesQ.data?.counts;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter === "ab" && r.abVariantOf === null) return false;
      if (filter === "drafts" && r.status !== "draft") return false;
      if ((filter === "conversion_lp" || filter === "native_advertorial" || filter === "editorial_review") && r.pageType !== filter) return false;
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (q && !r.title.toLowerCase().includes(q) && !r.slug.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [rows, filter, statusFilter, search]);

  const filterChips = useMemo(() => {
    return FILTERS.map((f) => {
      let count = 0;
      if (counts) {
        if (f.slug === "alle") count = counts.all;
        else if (f.slug === "ab") count = counts.ab_variants;
        else if (f.slug === "drafts") count = counts.drafts;
        else count = (counts as Record<string, number>)[f.slug] ?? 0;
      }
      return { ...f, count };
    });
  }, [counts]);

  const activeAbTests = useMemo(() => (expQ.data ?? []).filter(isAbRunning).slice(0, 4), [expQ.data]);

  const templates = useMemo(() => {
    const data = templatesQ.data ?? {};
    return Object.entries(data).map(([key, spec], i) => ({
      key,
      label: spec.label,
      description: spec.description,
      grad: TEMPLATE_GRADIENTS[i % TEMPLATE_GRADIENTS.length],
    }));
  }, [templatesQ.data]);

  const subtitle = pagesQ.isSuccess && counts
    ? `${counts.all} sider · ${counts.published} publisert · ${counts.drafts} utkast · ${counts.ab_variants} A/B-varianter`
    : pagesQ.isLoading
      ? "Henter sider…"
      : "—";

  return (
    <NerveShell
      activeHub="innhold"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Innhold & SEO", "Sider"]}
      pageTitle="Sider"
      pageSubtitle="Alle landingssider og kampanjesider — én oversikt"
      nav={innholdNav("sider")}
      accent={accent}
      headerActions={
        <>
          <button
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
            data-testid="btn-import-page"
            onClick={openImportPage}
          >⊕ Importer side</button>
          <button
            className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`}
            data-testid="btn-new-page"
            onClick={openNewPage}
          >+ Ny side</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-pages-heading">
          {pagesQ.isSuccess ? `Sider — ${counts?.all ?? 0}` : "Sider"}
        </div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-pages-subtitle">{subtitle}</div>
      </div>

      <div className="flex gap-2 flex-wrap">
        {filterChips.map((c) => (
          <button
            key={c.slug}
            data-testid={`chip-filter-${c.slug}`}
            onClick={() => setFilter(c.slug)}
            className={`rounded-full px-4 py-2 text-[13px] font-medium border transition ${
              filter === c.slug
                ? "bg-violet-500 text-white border-violet-500"
                : "border-slate-200 text-slate-700 bg-white hover:border-violet-300"
            }`}
          >
            {c.label} <span className={`ml-1 tabular-nums ${filter === c.slug ? "text-violet-100" : "text-slate-400"}`}>({c.count})</span>
          </button>
        ))}
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "MULIGHET · LP", text: "Bygg en ny landingsside for neste kampanje", sub: "Åpne LandingsBygger for å duplisere best-konverterende mønster og koble til en ny kampanje.", onClick: goto("lp"), testId: "ai-sider-0" },
          { tone: "advarsel", label: "TIPS · A/B", text: "Test to varianter mot hverandre før du publiserer for fullt", sub: "Sett opp et A/B-eksperiment fra A/B-test-oppsetteren — vinn med data, ikke magefølelse.", onClick: goto("abtest"), testId: "ai-sider-1" },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card
          title="Sider"
          subtitle="Sortert etter sist endret"
          className="col-span-12"
          action={
            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder="Søk i tittel eller slug…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 w-56 focus:outline-none focus:ring-1 focus:ring-violet-500"
                data-testid="input-search-pages"
              />
              <select
                className="text-[11px] border border-slate-200 rounded-md px-2 py-1.5 bg-white text-slate-600"
                data-testid="select-filter-status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              >
                <option value="all">Alle statuser</option>
                <option value="draft">Utkast</option>
                <option value="published">Publisert</option>
                <option value="archived">Arkivert</option>
              </select>
            </div>
          }
        >
          {pagesQ.isLoading && <StateNote testId="state-pages-loading">Henter sider…</StateNote>}
          {pagesQ.isError && <StateNote testId="state-pages-error">Kunne ikke hente sider: {(pagesQ.error as Error).message}</StateNote>}
          {pagesQ.isSuccess && rows.length === 0 && (
            <StateNote testId="state-pages-empty">
              Ingen sider ennå. Åpne <button onClick={openNewPage} className={`underline ${accent.text}`} data-testid="link-empty-open-lp">LandingsBygger</button> for å opprette din første side.
            </StateNote>
          )}
          {pagesQ.isSuccess && rows.length > 0 && filtered.length === 0 && (
            <StateNote testId="state-pages-no-match">Ingen sider matcher filteret.</StateNote>
          )}
          {pagesQ.isSuccess && filtered.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Tittel</th>
                  <th className="text-left">URL-slug</th>
                  <th className="text-left">Type</th>
                  <th className="text-left">Status</th>
                  <th className="text-right">Visninger 7 d</th>
                  <th className="text-right">Konvertering 7 d</th>
                  <th className="text-right">Sist endret</th>
                  <th className="text-right pr-2">Handling</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((s) => {
                  const typeLabel = TYPE_LABELS[s.pageType] ?? s.pageType;
                  const typeClass = TYPE_CHIP_CLASS[s.pageType] ?? "bg-slate-100 text-slate-600";
                  return (
                    <tr key={s.id} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/60" data-testid={`row-page-${s.id}`}>
                      <td className="py-2.5 font-medium text-slate-800">
                        <div className="flex items-center gap-2">
                          <span className="truncate max-w-[280px]" data-testid={`text-page-title-${s.id}`}>{s.title}</span>
                          {s.abVariantOf && <span className="text-[9px] font-mono tracking-wider px-1.5 py-0.5 rounded bg-amber-50 text-amber-700">A/B</span>}
                        </div>
                      </td>
                      <td className="font-mono text-[12px] text-slate-500" data-testid={`text-page-slug-${s.id}`}>/{s.slug}</td>
                      <td><span className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${typeClass}`} data-testid={`text-page-type-${s.id}`}>{typeLabel}</span></td>
                      <td><StatusPill tone={statusTone(s.status)}>{STATUS_LABELS[s.status] ?? s.status}</StatusPill></td>
                      <td className="text-right tabular-nums font-semibold text-slate-800 text-[12px]" data-testid={`text-page-views-${s.id}`}>
                        <div className="flex items-center justify-end gap-2">
                          <span data-testid={`sparkline-page-views-${s.id}`}>
                            <Sparkline data={s.viewsTrend7d ?? [0, 0, 0, 0, 0, 0, 0]} width={56} height={20} />
                          </span>
                          <span>{s.views7d > 0 ? fmtNumber(s.views7d) : "0"}</span>
                        </div>
                      </td>
                      <td className="text-right tabular-nums text-slate-600 text-[12px]" data-testid={`text-page-cvr-${s.id}`}>
                        {fmtPct(s.conversionRate7d)}
                      </td>
                      <td className="text-right text-[11px] text-slate-500">{formatRelative(s.updatedAt)}</td>
                      <td className="text-right pr-2">
                        <button
                          className={`text-[11px] ${accent.text} font-medium hover:underline`}
                          data-testid={`btn-edit-page-${s.id}`}
                          onClick={openEditPage(s.id)}
                        >Rediger →</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>

        <Card
          title="A/B-tester aktive"
          subtitle={expQ.isSuccess ? `${activeAbTests.length} pågående eksperimenter` : "Henter eksperimenter…"}
          className="col-span-7"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-all-ab-tests" onClick={goto("abtest")}>Se alle →</button>}
        >
          {expQ.isLoading && <StateNote testId="state-ab-loading">Henter eksperimenter…</StateNote>}
          {expQ.isError && <StateNote testId="state-ab-error">Kunne ikke hente eksperimenter</StateNote>}
          {expQ.isSuccess && activeAbTests.length === 0 && (
            <StateNote testId="state-ab-empty">
              Ingen aktive A/B-eksperimenter. <button onClick={goto("abtest")} className={`underline ${accent.text}`} data-testid="link-empty-open-abtest">Start ditt første</button>.
            </StateNote>
          )}
          {expQ.isSuccess && activeAbTests.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {activeAbTests.map((t) => (
                <li key={t.id} className="py-3 first:pt-0 last:pb-0" data-testid={`row-ab-test-${t.id}`}>
                  <div className="flex items-center justify-between mb-1">
                    <div className="text-sm font-medium text-slate-800" data-testid={`text-ab-name-${t.id}`}>{t.name}</div>
                    <StatusPill tone="info">Kjører</StatusPill>
                  </div>
                  <div className="text-[12px] text-slate-600">
                    {t.productSlug ? <span className="font-mono text-[11px] text-slate-500 mr-2">{t.productSlug}</span> : null}
                    {t.goalMetric ? <span>Mål: <span className="font-medium">{t.goalMetric}</span>{t.goalTarget !== null ? <span className="text-slate-500"> ({t.goalTarget})</span> : null}</span> : <span className="text-slate-500">Ingen måleparameter satt</span>}
                  </div>
                  {t.goalDescription && (
                    <div className="text-[11px] text-slate-500 mt-1 line-clamp-2">{t.goalDescription}</div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card
          title="Sidemal-bibliotek"
          subtitle={templatesQ.isSuccess ? `${templates.length} maler — start fra ferdig oppsett` : "Henter maler…"}
          className="col-span-5"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-browse-templates" onClick={goto("lp")}>Bla i alle →</button>}
        >
          {templatesQ.isLoading && <StateNote testId="state-templates-loading">Henter maler…</StateNote>}
          {templatesQ.isError && <StateNote testId="state-templates-error">Kunne ikke hente maler</StateNote>}
          {templatesQ.isSuccess && templates.length === 0 && (
            <StateNote testId="state-templates-empty">Ingen maler tilgjengelig.</StateNote>
          )}
          {templatesQ.isSuccess && templates.length > 0 && (
            <div className="grid grid-cols-2 gap-3">
              {templates.map((m, i) => (
                <button
                  key={m.key}
                  className="text-left rounded-md border border-slate-200 hover:border-violet-300 hover:shadow-sm transition overflow-hidden bg-white"
                  data-testid={`btn-template-${i}`}
                  onClick={goto("lp")}
                >
                  <div className={`h-16 bg-gradient-to-br ${m.grad}`} />
                  <div className="p-2.5">
                    <div className="text-[12px] font-semibold text-slate-800">{m.label}</div>
                    <div className="text-[10px] text-slate-500 mt-0.5 leading-snug line-clamp-2">{m.description}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </Card>
      </div>
    </NerveShell>
  );
}
