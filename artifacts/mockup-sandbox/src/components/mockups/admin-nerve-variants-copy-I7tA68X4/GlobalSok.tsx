import { useState } from "react";
import { NerveShell, AiInsightRow, Card, ACCENTS, matrixcoreNav, type ReactNode } from "./_shell";
import { ErrorBanner, LoadingPanel, describeError } from "./_states";
import {
  customerName,
  formatNok,
  formatRelative,
  useGlobalSearch,
  type GlobalSearchArticle,
  type GlobalSearchCustomer,
  type GlobalSearchOrder,
} from "../../../hooks/useAdminApi";

const accent = ACCENTS.cyan;

type Source = "ORDRE" | "ARTIKLER" | "KUNDER";

const sourceCfg: Record<Source, { bg: string; mark: string; markBg: string }> = {
  ORDRE: { bg: "bg-blue-50 text-blue-700", mark: "$", markBg: "bg-blue-500" },
  ARTIKLER: { bg: "bg-violet-50 text-violet-700", mark: "✎", markBg: "bg-violet-500" },
  KUNDER: { bg: "bg-amber-50 text-amber-700", mark: "◉", markBg: "bg-amber-500" },
};

type ResultRow = { titleNode: ReactNode; ctxNode: ReactNode; meta: string };

function ResultGroup({ source, count, rows }: { source: Source; count: number; rows: ResultRow[] }) {
  const cfg = sourceCfg[source];
  const sourceTitle = source.charAt(0) + source.slice(1).toLowerCase();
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
        {(rows ?? []).map((r, i) => (
          <li key={i} className="flex items-start gap-3 py-2.5" data-testid={`result-${(source ?? "").toLowerCase()}-${i}`}>
            <span className={`inline-grid place-items-center w-7 h-7 rounded text-[11px] font-bold text-white ${cfg.markBg} shrink-0 mt-0.5`}>{cfg.mark}</span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-medium text-slate-800">{r.titleNode}</span>
                <span className={`text-[9px] font-mono tracking-wider px-1.5 py-0.5 rounded ${cfg.bg}`}>{source}</span>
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
  const idx = (text ?? "").toLowerCase().indexOf((q ?? "").toLowerCase());
  if (idx < 0) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-cyan-100 text-cyan-900 rounded px-0.5">{text.slice(idx, idx + q.length)}</mark>
      {text.slice(idx + q.length)}
    </>
  );
}

function orderRow(o: GlobalSearchOrder, q: string): ResultRow {
  const navn = `${o.firstName ?? ""} ${o.lastName ?? ""}`.trim() || o.email || o.phone;
  return {
    titleNode: <>Ordre #{o.wooOrderId ?? o.id.slice(0, 6)} — {highlight(navn, q)}</>,
    ctxNode: `Status ${o.status} · kr ${formatNok(o.orderValue)}`,
    meta: `${formatRelative(o.createdAt)} · ${o.email ?? o.phone}`,
  };
}

function articleRow(a: GlobalSearchArticle, q: string): ResultRow {
  return {
    titleNode: <>{highlight(a.title, q)}</>,
    ctxNode: `${a.category ?? "Uten kategori"} · status ${a.status}`,
    meta: a.publishedAt ? `Publisert ${formatRelative(a.publishedAt)} · /${a.slug}` : `Utkast · /${a.slug}`,
  };
}

function customerRow(c: GlobalSearchCustomer, q: string): ResultRow {
  const navn = customerName({ firstName: c.firstName, lastName: c.lastName, phone: c.phone });
  return {
    titleNode: <>{highlight(navn, q)}</>,
    ctxNode: `${c.totalOrders} ordre · kr ${formatNok(c.totalRevenue)} · ${c.rfmSegment ?? "ingen segm."}`,
    meta: c.email ?? c.phone,
  };
}

export default function GlobalSok() {
  const [query, setQuery] = useState("");
  const search = useGlobalSearch(query);
  const data = search.data;

  const ordreCount = data?.orders.length ?? 0;
  const artikkelCount = data?.articles.length ?? 0;
  const kundeCount = data?.customers.length ?? 0;
  const total = ordreCount + artikkelCount + kundeCount;

  const filterCounts = [
    { id: "ordre", label: "Ordre", count: ordreCount, accent: "text-blue-700" },
    { id: "artikler", label: "Artikler", count: artikkelCount, accent: "text-violet-700" },
    { id: "kunder", label: "Kunder", count: kundeCount, accent: "text-amber-700" },
  ];

  const enabled = query.trim().length >= 2;

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Ditt Produkt"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Global søk"]}
      pageTitle="Global søk"
      pageSubtitle="Søk på tvers av ordre, artikler og kunder"
      nav={matrixcoreNav("sok")}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-advanced-search">⌕ Avansert søk</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-save-search">✓ Lagre søk</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Søkeresultater</div>
        <div className="text-sm text-slate-500 mt-0.5">
          {enabled
            ? search.isLoading
              ? "Søker …"
              : `${total} treff i ordre, artikler og kunder`
            : "Skriv minst 2 tegn for å starte søk"}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="relative">
          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-2xl">⌕</span>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Søk på tvers av ordre, kunder og artikler — minst 2 tegn"
            className="w-full h-16 text-base bg-white border-2 border-slate-300 rounded-xl pl-12 pr-20 focus:outline-none focus:border-cyan-500"
            data-testid="input-global-search"
            aria-label="Globalt søk"
          />
          <span className="absolute right-4 top-1/2 -translate-y-1/2 text-[11px] font-mono text-slate-500 bg-slate-100 border border-slate-200 rounded px-2 py-1">Ctrl K</span>
        </div>

        {enabled && (
          <div className="flex items-center gap-1.5 mt-4 flex-wrap">
            <span className={`text-[12px] px-3 py-1.5 rounded-full ${accent.bg} text-white font-semibold`}>
              Alle <span className="tabular-nums font-mono opacity-80">{total}</span>
            </span>
            {(filterCounts ?? []).map((c) => (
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
              label: "AI-TOLKNING",
              text: `Søket «${query.trim()}» — ${total} treff fordelt på 3 kilder`,
              sub: total === 0 ? "Ingen treff. Prøv et annet søkeord eller del av navn/ordre-nummer." : "Resultater er rangert per kilde fra serveren.",
            },
          ]}
        />
      )}

      <div className="grid grid-cols-12 gap-4">
        <Card title="Filtre" subtitle="Begrens søket per kilde" className="col-span-3">
          <div className="space-y-4 text-sm">
            <div>
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Kilder</div>
              <div className="space-y-1.5">
                {(filterCounts ?? []).map((f) => (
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
          title="Resultater"
          subtitle={enabled ? `${total} treff · gruppert per kilde` : "Venter på søkeord"}
          className="col-span-9"
        >
          {!enabled && (
            <div className="text-[12px] text-slate-500 py-8 text-center" data-testid="state-needs-query">
              Skriv minst 2 tegn i søkefeltet for å se resultater.
            </div>
          )}
          {enabled && search.isLoading && <LoadingPanel label="Søker …" />}
          {enabled && search.error && (
            <ErrorBanner
              title="Søket feilet"
              detail={describeError(search.error)}
              onRetry={() => search.refetch()}
            />
          )}
          {enabled && data && total === 0 && !search.isLoading && (
            <div className="text-[12px] text-slate-500 py-8 text-center" data-testid="state-empty">
              Ingen treff for «{query.trim()}».
            </div>
          )}
          {enabled && data && total > 0 && (
            <>
              <ResultGroup source="ORDRE" count={ordreCount} rows={(data.orders ?? []).map((o) => orderRow(o, query.trim()))} />
              <ResultGroup source="ARTIKLER" count={artikkelCount} rows={(data.articles ?? []).map((a) => articleRow(a, query.trim()))} />
              <ResultGroup source="KUNDER" count={kundeCount} rows={(data.customers ?? []).map((c) => customerRow(c, query.trim()))} />
            </>
          )}
        </Card>
      </div>
    </NerveShell>
  );
}
