import { useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { NerveShell, AiInsightRow, Card, ACCENTS, matrixcoreNav, type ReactNode } from "./_shell";
import { ErrorBanner, LoadingPanel, describeError } from "./_states";
import {
  customerName,
  formatNok,
  formatOreAsKr,
  formatRelative,
  useGlobalSearch,
  type GlobalSearchArticle,
  type GlobalSearchCustomer,
  type GlobalSearchOrder,
} from "@/hooks/useAdminApi";

const accent = ACCENTS.cyan;

type Source = "ORDRE" | "ARTIKLER" | "KUNDER";

const sourceCfg: Record<Source, { bg: string; mark: string; markBg: string; nameKey: string }> = {
  ORDRE: { bg: "bg-blue-50 text-blue-700", mark: "$", markBg: "bg-blue-500", nameKey: "ordre" },
  ARTIKLER: { bg: "bg-violet-50 text-violet-700", mark: "✎", markBg: "bg-violet-500", nameKey: "artikler" },
  KUNDER: { bg: "bg-amber-50 text-amber-700", mark: "◉", markBg: "bg-amber-500", nameKey: t("globalSok:kunder") },
};

type ResultRow = { titleNode: ReactNode; ctxNode: ReactNode; meta: string };

function ResultGroup({ source, count, rows }: { source: Source; count: number; rows: ResultRow[] }) {
  const { t } = useTranslation();
  const cfg = sourceCfg[source];
  const sourceTitle = t(`globalSearch.sourceNames.${cfg.nameKey}`);
  if (rows.length === 0) return null;
  return (
    <div className="mb-5 last:mb-0">
      <div className="flex items-center justify-between mb-2 pb-2 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <span className={`inline-grid place-items-center w-5 h-5 rounded text-[10px] font-bold text-white ${cfg.markBg}`}>{cfg.mark}</span>
          <span className="text-[12px] font-semibold text-slate-800">{sourceTitle} ({count})</span>
        </div>
      </div>
      <ul className="divide-y divide-slate-100">
        {rows.map((r, i) => (
          <li key={i} className="flex items-start gap-3 py-2.5" data-testid={`result-${source.toLowerCase()}-${i}`}>
            <span className={`inline-grid place-items-center w-7 h-7 rounded text-[11px] font-bold text-white ${cfg.markBg} shrink-0 mt-0.5`}>{cfg.mark}</span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-medium text-slate-800">{r.titleNode}</span>
                <span className={`text-[9px] font-mono tracking-wider px-1.5 py-0.5 rounded ${cfg.bg}`}>{t(`globalSearch.sourceNames.${cfg.nameKey}`).toUpperCase()}</span>
              </div>
              <div className="text-[12px] text-slate-500 mt-0.5">{r.ctxNode}</div>
              <div className="text-[11px] text-slate-400 mt-0.5 font-mono">{r.meta}</div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function highlight(text: string, q: string): ReactNode {
  if (!q) return text;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-cyan-100 text-cyan-900 rounded px-0.5">{text.slice(idx, idx + q.length)}</mark>
      {text.slice(idx + q.length)}
    </>
  );
}

function useRowBuilders() {
  const { t } = useTranslation();

  const orderRow = (o: GlobalSearchOrder, q: string): ResultRow => {
    const navn = `${o.firstName ?? ""} ${o.lastName ?? ""}`.trim() || o.email || o.phone;
    const ref = o.wooOrderId ?? o.id.slice(0, 6);
    return {
      titleNode: (
        <Trans
          i18nKey="globalSearch.row.orderTitle"
          values={{ ref, name: navn }}
          components={{ hl: <>{highlight(navn, q)}</> }}
        />
      ),
      ctxNode: t("globalSearch.row.orderCtx", { status: o.status, value: formatOreAsKr(o.orderValue) }),
      meta: `${formatRelative(o.createdAt)} · ${o.email ?? o.phone}`,
    };
  };

  const articleRow = (a: GlobalSearchArticle, q: string): ResultRow => ({
    titleNode: <>{highlight(a.title, q)}</>,
    ctxNode: t("globalSearch.row.articleCtx", {
      category: a.category ?? t("globalSearch.row.articleNoCategory"),
      status: a.status,
    }),
    meta: a.publishedAt
      ? t("globalSearch.row.articlePublished", { when: formatRelative(a.publishedAt), slug: a.slug })
      : t("globalSearch.row.articleDraft", { slug: a.slug }),
  });

  const customerRowFn = (c: GlobalSearchCustomer, q: string): ResultRow => {
    const navn = customerName({ firstName: c.firstName, lastName: c.lastName, phone: c.phone });
    return {
      titleNode: <>{highlight(navn, q)}</>,
      ctxNode: t("globalSearch.row.customerCtx", {
        orders: c.totalOrders,
        revenue: formatOreAsKr(c.totalRevenue),
        segment: c.rfmSegment ?? t("globalSearch.row.noSegment"),
      }),
      meta: c.email ?? c.phone,
    };
  };

  return { orderRow, articleRow, customerRow: customerRowFn };
}

export default function GlobalSok() {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const search = useGlobalSearch(query);
  const data = search.data;
  const { orderRow, articleRow, customerRow } = useRowBuilders();

  const ordreCount = data?.orders.length ?? 0;
  const artikkelCount = data?.articles.length ?? 0;
  const kundeCount = data?.customers.length ?? 0;
  const total = ordreCount + artikkelCount + kundeCount;

  const filterCounts = [
    { id: "ordre", label: t("globalSearch.sourceNames.ordre"), count: ordreCount, accent: "text-blue-700" },
    { id: "artikler", label: t("globalSearch.sourceNames.artikler"), count: artikkelCount, accent: "text-violet-700" },
    { id: t("globalSok:kunder"), label: t("globalSearch.sourceNames.kunder"), count: kundeCount, accent: "text-amber-700" },
  ];

  const enabled = query.trim().length >= 2;

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", t("globalSearch.crumb")]}
      pageTitle={t("globalSearch.pageTitle")}
      pageSubtitle={t("globalSearch.pageSubtitle")}
      nav={matrixcoreNav("sok")}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-advanced-search">{t("globalSearch.advanced")}</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-save-search">{t("globalSearch.saveSearch")}</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">{t("globalSearch.resultsHeading")}</div>
        <div className="text-sm text-slate-500 mt-0.5">
          {enabled
            ? search.isLoading
              ? t("globalSearch.searching")
              : t("globalSearch.summary", { count: total })
            : t("globalSearch.minChars")}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="relative">
          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-2xl">⌕</span>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("globalSearch.input.placeholder")}
            className="w-full h-16 text-base bg-white border-2 border-slate-300 rounded-xl pl-12 pr-20 focus:outline-none focus:border-cyan-500"
            data-testid="input-global-search"
            aria-label={t("globalSearch.input.ariaLabel")}
          />
          <span className="absolute right-4 top-1/2 -translate-y-1/2 text-[11px] font-mono text-slate-500 bg-slate-100 border border-slate-200 rounded px-2 py-1">Ctrl K</span>
        </div>

        {enabled && (
          <div className="flex items-center gap-1.5 mt-4 flex-wrap">
            <span className={`text-[12px] px-3 py-1.5 rounded-full ${accent.bg} text-white font-semibold`}>
              {t("globalSearch.all")} <span className="tabular-nums font-mono opacity-80">{total}</span>
            </span>
            {filterCounts.map((c) => (
              <span key={c.id} className="text-[12px] px-3 py-1.5 rounded-full border border-slate-200 text-slate-600 bg-white" data-testid={`chip-type-${c.id}`}>
                {c.label} <span className={`tabular-nums font-mono ${c.accent}`}>{c.count}</span>
              </span>
            ))}
          </div>
        )}
      </div>

      {enabled && (
        <AiInsightRow
          items={[
            {
              tone: "mulighet",
              label: t("globalSearch.ai.label"),
              text: t("globalSearch.ai.summary", { query: query.trim(), count: total }),
              sub: total === 0 ? t("globalSearch.ai.subEmpty") : t("globalSearch.ai.sub"),
            },
          ]}
        />
      )}

      <div className="grid grid-cols-12 gap-4">
        <Card title={t("globalSearch.filters")} subtitle={t("globalSearch.filtersSubtitle")} className="col-span-3">
          <div className="space-y-4 text-sm">
            <div>
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">{t("globalSearch.sources")}</div>
              <div className="space-y-1.5">
                {filterCounts.map((f) => (
                  <div key={f.id} className="flex items-center justify-between text-slate-700" data-testid={`filter-source-${f.id}`}>
                    <span>{f.label}</span>
                    <span className={`text-[11px] tabular-nums font-mono ${f.accent}`}>{f.count}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </Card>

        <Card
          title={t("globalSearch.results")}
          subtitle={enabled ? t("globalSearch.resultsSubtitle", { count: total }) : t("globalSearch.waitingForQuery")}
          className="col-span-9"
        >
          {!enabled && (
            <div className="text-[12px] text-slate-500 py-8 text-center" data-testid="state-needs-query">
              {t("globalSearch.promptMin")}
            </div>
          )}
          {enabled && search.isLoading && <LoadingPanel label={t("globalSearch.searching")} />}
          {enabled && search.error && (
            <ErrorBanner
              title={t("globalSearch.failed")}
              detail={describeError(search.error)}
              onRetry={() => search.refetch()}
            />
          )}
          {enabled && data && total === 0 && !search.isLoading && (
            <div className="text-[12px] text-slate-500 py-8 text-center" data-testid="state-empty">
              {t("globalSearch.noHits", { query: query.trim() })}
            </div>
          )}
          {enabled && data && total > 0 && (
            <>
              <ResultGroup source="ORDRE" count={ordreCount} rows={data.orders.map((o) => orderRow(o, query.trim()))} />
              <ResultGroup source="ARTIKLER" count={artikkelCount} rows={data.articles.map((a) => articleRow(a, query.trim()))} />
              <ResultGroup source="KUNDER" count={kundeCount} rows={data.customers.map((c) => customerRow(c, query.trim()))} />
            </>
          )}
        </Card>
      </div>
    </NerveShell>
  );
}
