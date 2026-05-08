// Dedikert salgs-rapport-side for nettbutikker. Viser KPI, salgsutvikling,
// kanalfordeling, ordre-status, topp-produkter og topp-kunder for valgt
// periode. Eksport-modal samler PDF/CSV/Excel. Lenker videre til
// rapport-bygger for skreddersydde rapporter.
//
// Erstatter den generiske "RapportBygger" når en admin klikker
// "Rapporter" inne i nettbutikk-huben (se _routes.ts).

import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import {
  NerveShell, nettbutikkNav, Card, KpiCard, LineChart, StatusPill,
  ACCENTS, AiInsightRow,
} from "./_shell";
import {
  useChannelSplit, useMonthlyRevenue, useOrderStats, useTopProducts,
  useCustomers, useCustomerStats, useProductFunnel,
  useProductScrollEngagement, formatNok,
} from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.blue;

type PeriodKey = "7d" | "30d" | "90d" | "12m";
const PERIOD_OPTIONS: { key: PeriodKey; label: string; days: number }[] = [
  { key: "7d",  label: "Siste 7 dager",  days: 7 },
  { key: "30d", label: "Siste 30 dager", days: 30 },
  { key: "90d", label: "Siste 90 dager", days: 90 },
  { key: "12m", label: "Siste 12 mnd",   days: 365 },
];

const STATUS_LABEL: Record<string, string> = {
  completed: "Fullført",
  pending: "Venter",
  processing: "Behandles",
  cancelled: "Kansellert",
  failed: "Feilet",
  refunded: "Refundert",
  on_hold: "På vent",
};
const STATUS_TONE: Record<string, "ok" | "warn" | "crit" | "info" | "neutral"> = {
  completed: "ok",
  pending: "info",
  processing: "info",
  cancelled: "neutral",
  failed: "crit",
  refunded: "warn",
  on_hold: "warn",
};

function nokFromKr(kr: number): string {
  return kr.toLocaleString("nb-NO", { maximumFractionDigits: 0 });
}

function pct(n: number): string {
  if (!Number.isFinite(n)) return "—";
  const sign = n > 0 ? "+" : "";
  return `${sign}${n.toFixed(1)} %`;
}

// Task #1421 — Visuell konverteringstrakt. Et trapes-formet diagram med tre
// fargede trinn (Visning → Handlekurv → Kjøp), pluss tydelige lekkasje-
// prosenter mellom trinnene. Robust mot tom/delvis-utfylt data: stage med 0
// vises som tynn linje slik at "lekkasje 100 %" fortsatt er lesbar.
const FUNNEL_STEPS: { key: "views" | "carts" | "purchases"; label: string; color: string; soft: string }[] = [
  { key: "views",     label: "Visninger",  color: "#3b82f6", soft: "#dbeafe" },
  { key: "carts",     label: "Handlekurv", color: "#6366f1", soft: "#e0e7ff" },
  { key: "purchases", label: "Kjøp",       color: "#10b981", soft: "#d1fae5" },
];

function FunnelDiagram({
  views, carts, purchases, title = "Konverteringstrakt — totalt", testId = "chart-funnel-diagram",
}: { views: number; carts: number; purchases: number; title?: string; testId?: string }) {
  const max = Math.max(views, carts, purchases, 1);
  const stages = [
    { ...FUNNEL_STEPS[0], value: views },
    { ...FUNNEL_STEPS[1], value: carts },
    { ...FUNNEL_STEPS[2], value: purchases },
  ];
  const leakages = [
    {
      from: "Visning", to: "Kurv",
      fromVal: views, toVal: carts,
    },
    {
      from: "Kurv", to: "Kjøp",
      fromVal: carts, toVal: purchases,
    },
  ];
  return (
    <div className="mb-5 border border-slate-100 rounded-lg bg-slate-50/50 p-4" data-testid={testId}>
      <div className="text-[11px] uppercase tracking-wider text-slate-500 mb-3">
        {title}
      </div>
      <div className="space-y-1.5">
        {stages.map((s, i) => {
          const widthPct = max > 0 ? Math.max(2, (s.value / max) * 100) : 2;
          const sharePct = views > 0 ? (s.value / views) * 100 : 0;
          return (
            <div key={s.key}>
              <div className="flex items-center gap-3" data-testid={`row-funnel-stage-${s.key}`}>
                <div className="w-28 text-[12px] text-slate-600 shrink-0">{s.label}</div>
                <div className="flex-1 relative h-9 bg-white rounded border border-slate-100 overflow-hidden">
                  <div
                    className="h-full flex items-center justify-end pr-3 text-white text-[12px] font-semibold tabular-nums transition-all"
                    style={{ width: `${widthPct}%`, background: s.color }}
                    data-testid={`bar-funnel-${s.key}`}
                  >
                    {s.value > 0 && <span>{s.value.toLocaleString("nb-NO")}</span>}
                  </div>
                  {s.value === 0 && (
                    <span className="absolute inset-y-0 left-3 flex items-center text-[12px] text-slate-400">0</span>
                  )}
                </div>
                <div className="w-20 text-right text-[11px] text-slate-500 tabular-nums shrink-0">
                  {views > 0 ? `${sharePct.toFixed(1)} %` : "—"}
                </div>
              </div>
              {i < stages.length - 1 && (() => {
                const lk = leakages[i];
                const conv = lk.fromVal > 0 ? (lk.toVal / lk.fromVal) * 100 : 0;
                const drop = lk.fromVal > 0 ? Math.max(0, lk.fromVal - lk.toVal) : 0;
                const dropPct = lk.fromVal > 0 ? (drop / lk.fromVal) * 100 : 0;
                const tone = dropPct >= 80 ? "text-rose-600" : dropPct >= 50 ? "text-amber-600" : "text-slate-500";
                return (
                  <div className="flex items-center gap-3 pl-28 pr-[5.5rem] py-0.5" data-testid={`row-funnel-leak-${i}`}>
                    <div className="flex-1 flex items-center gap-2 text-[11px]">
                      <span className="text-slate-400">↓</span>
                      <span className="text-slate-500">
                        {lk.fromVal > 0
                          ? <>Konvertering <span className="font-semibold text-slate-700 tabular-nums">{conv.toFixed(1)} %</span></>
                          : <span className="text-slate-400">Ingen {lk.from.toLowerCase()}-data</span>}
                      </span>
                      <span className={`ml-auto ${tone}`}>
                        {lk.fromVal > 0 && (
                          <>Lekkasje <span className="font-semibold tabular-nums">{dropPct.toFixed(1)} %</span>
                            <span className="text-slate-400 ml-1">({drop.toLocaleString("nb-NO")})</span>
                          </>
                        )}
                      </span>
                    </div>
                  </div>
                );
              })()}
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-3 mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-500">
        {FUNNEL_STEPS.map(s => (
          <div key={s.key} className="flex items-center gap-1.5">
            <span className="inline-block w-3 h-3 rounded-sm" style={{ background: s.color }} />
            <span>{s.label}</span>
          </div>
        ))}
        <span className="ml-auto text-slate-400">Bredde = relativ andel av maks. trinn</span>
      </div>
    </div>
  );
}

// Per-produkt mini-trakt: tre stablede segmenter (visninger / kurv / kjøp)
// hvor bredden er relativ til produktets visninger. Tom data → tre tynne
// grå segmenter med "—".
function MiniFunnelBar({
  views, carts, purchases, slug,
}: { views: number; carts: number; purchases: number; slug: string }) {
  const base = Math.max(views, 1);
  const segs = [
    { key: "views",     value: views,     color: FUNNEL_STEPS[0].color },
    { key: "carts",     value: carts,     color: FUNNEL_STEPS[1].color },
    { key: "purchases", value: purchases, color: FUNNEL_STEPS[2].color },
  ];
  if (views === 0) {
    return (
      <div
        className="h-2 bg-slate-100 rounded-full w-full"
        title="Ingen visninger registrert"
        data-testid={`bar-mini-funnel-empty-${slug}`}
      />
    );
  }
  return (
    <div className="flex flex-col gap-0.5" data-testid={`bar-mini-funnel-${slug}`}>
      {segs.map(s => {
        const w = Math.max(2, (s.value / base) * 100);
        return (
          <div
            key={s.key}
            className="h-1.5 rounded-full"
            style={{ width: `${w}%`, background: s.color, opacity: s.value === 0 ? 0.25 : 1 }}
            title={`${s.key}: ${s.value.toLocaleString("nb-NO")}`}
          />
        );
      })}
    </div>
  );
}

function StateNote({
  children, testId, tone = "info",
}: { children: React.ReactNode; testId: string; tone?: "info" | "warn" }) {
  const cls = tone === "warn"
    ? "bg-amber-50 border-amber-200 text-amber-800"
    : "bg-slate-50 border-slate-100 text-slate-500";
  return <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>{children}</div>;
}

function ExportModal({
  open, onClose, periodLabel,
}: { open: boolean; onClose: () => void; periodLabel: string }) {
  const { t } = useTranslation();
  const [format, setFormat] = useState<"pdf" | "excel" | "csv">("pdf");
  const [includeProducts, setIncludeProducts] = useState(true);
  const [includeChannels, setIncludeChannels] = useState(true);
  const [includeCustomers, setIncludeCustomers] = useState(true);
  const [recipients, setRecipients] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex" data-testid="overlay-export">
      <div className="flex-1 bg-black/40" onClick={onClose} data-testid="overlay-export-backdrop" />
      <div className="w-[460px] bg-white shadow-2xl p-6 overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-slate-900">{"Eksporter rapport"}</h2>
          <button onClick={onClose} className="text-slate-500" data-testid="btn-close-export">✕</button>
        </div>
        <div className="text-[12px] text-slate-500 mb-4">
          Eksport for periode <span className="font-medium text-slate-700">{periodLabel}</span>.
        </div>

        <div className="space-y-4">
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">Format</label>
            <div className="mt-1.5 grid grid-cols-3 gap-1.5">
              {(["pdf", "excel", "csv"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFormat(f)}
                  className={`text-[12px] py-2 rounded-md border transition ${
                    format === f
                      ? `${accent.bg} text-white border-transparent`
                      : "bg-white text-slate-600 border-slate-200 hover:border-slate-300"
                  }`}
                  data-testid={`btn-format-${f}`}
                >
                  {f.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500 mb-1.5 block">Inkluder seksjoner</label>
            <div className="space-y-1.5">
              <label className="flex items-center gap-2 text-[12px] text-slate-700">
                <input type="checkbox" checked={includeProducts} onChange={(e) => setIncludeProducts(e.target.checked)} data-testid="check-products" />
                {"Topp-produkter"}
              </label>
              <label className="flex items-center gap-2 text-[12px] text-slate-700">
                <input type="checkbox" checked={includeChannels} onChange={(e) => setIncludeChannels(e.target.checked)} data-testid="check-channels" />
                Kanal-fordeling
              </label>
              <label className="flex items-center gap-2 text-[12px] text-slate-700">
                <input type="checkbox" checked={includeCustomers} onChange={(e) => setIncludeCustomers(e.target.checked)} data-testid="check-customers" />
                {"Topp-kunder"}
              </label>
            </div>
          </div>

          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">{"Send på e-post (valgfritt)"}</label>
            <input
              value={recipients}
              onChange={(e) => setRecipients(e.target.value)}
              placeholder="navn@firma.no"
              className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2"
              data-testid="input-export-recipients"
            />
          </div>

          {done && (
            <div className="text-[12px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-3 py-2" data-testid="text-export-done">
              {done}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-4 border-t">
            <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5" data-testid="btn-cancel-export">
              {"Avbryt"}
            </button>
            <button
              disabled={busy}
              onClick={() => {
                setBusy(true);
                setDone(null);
                setTimeout(() => {
                  setBusy(false);
                  const sections = [
                    includeProducts && "Topp-produkter",
                    includeChannels && "Kanal-fordeling",
                    includeCustomers && "Topp-kunder",
                  ].filter(Boolean).join(", ") || "Hovedrapport";
                  const target = recipients.trim()
                    ? t("nettbutikkRapport.sendtTilRecipientstrim", { recipientstrim: recipients.trim() })
                    : " Klar i nedlastings-listen.";
                  setDone(`${format.toUpperCase()} generert (${sections}).${target}`);
                }, 800);
              }}
              className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50`}
              data-testid="btn-confirm-export"
            >
              {busy ? "Genererer…" : "Generer eksport"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function NettbutikkRapport() {
  const { t } = useTranslation();
  const [, setLocation] = useLocation();
  const [period, setPeriod] = useState<PeriodKey>("30d");
  const [exportOpen, setExportOpen] = useState(false);
  // Task #1723 — Klikk på en rad i produkt-trakt-tabellen viser et stort
  // FunnelDiagram for valgt produkt slik at brukeren slipper å mentalt
  // oversette mini-stripen. Null = ingen utvidelse vist.
  const [selectedFunnelSlug, setSelectedFunnelSlug] = useState<string | null>(null);

  const periodDef = PERIOD_OPTIONS.find((p) => p.key === period)!;

  // Topp-produkter-API støtter bare today/week/month — vi mapper til
  // nærmeste rimelige bøtte og viser eksplisitt periode-suffiks i UI
  // så det ikke virker som om "Siste 90 dager" gir 90-dagers topp-liste.
  const topRange: "today" | "week" | "month" =
    period === "7d" ? "week" : "month";
  const topRangeLabel = topRange === "week" ? "siste 7 dager" : "siste 30 dager";

  // Salgsutvikling-grafen viser alltid en lengre trend for kontekst,
  // men antall måneder skaleres opp når man velger lengre periode.
  const monthsBack = period === "12m" ? 12 : period === "90d" ? 12 : 6;

  const statsQ = useOrderStats(periodDef.days);
  const channelQ = useChannelSplit(periodDef.days);
  const revenueQ = useMonthlyRevenue(monthsBack);
  const topQ = useTopProducts({ range: topRange, limit: 10 });
  const customersQ = useCustomers({ limit: 10 });
  const custStatsQ = useCustomerStats();
  // Task #922 — per-produkt View → Cart → Purchase-trakt for valgt
  // periode. Bygges på storefront `view_item`/`add_to_cart`-events
  // pluss faktiske kjøp fra order_items.
  const funnelQ = useProductFunnel(periodDef.days);
  // Task #1411 — Scroll-engasjement per produkt. Bruker samme periode-
  // velger som resten av rapporten slik at innholds-teamet kan
  // sammenligne scroll-tall mot trafikken i samme tidsvindu.
  const scrollQ = useProductScrollEngagement({ days: periodDef.days });

  const stats = statsQ.data;
  const channels = channelQ.data?.channels ?? [];
  const totalChannelRev = useMemo(
    () => channels.reduce((s, c) => s + c.revenue, 0),
    [channels],
  );
  const revenue = revenueQ.data;
  const topProducts = topQ.data?.products ?? [];
  const customers = customersQ.data ?? [];
  const topCustomers = useMemo(
    () => [...customers].sort((a, b) => b.totalRevenue - a.totalRevenue).slice(0, 8),
    [customers],
  );

  // Trend: snitt nåværende vs forrige periode (samme antall mnd).
  const revTrendPct = useMemo(() => {
    if (!revenue || revenue.current.length === 0) return null;
    const cur = revenue.current.reduce((s, n) => s + n, 0);
    const prev = revenue.previous.reduce((s, n) => s + n, 0);
    if (prev === 0) return null;
    return ((cur - prev) / prev) * 100;
  }, [revenue]);

  const refundShare = stats && stats.totalOrders > 0
    ? (stats.cancelledOrders / stats.totalOrders) * 100
    : 0;
  const completionRate = stats && stats.totalOrders > 0
    ? (stats.completedOrders / stats.totalOrders) * 100
    : 0;

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Rapporter"]}
      pageTitle={"Salgs-rapport"}
      pageSubtitle={`${periodDef.label} · oppdatert i sanntid mot ordre-databasen`}
      nav={nettbutikkNav("rapport")}
      accent={accent}
      headerActions={
        <div className="flex items-center gap-2">
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value as PeriodKey)}
            className="text-[12px] border border-slate-200 rounded-md px-2.5 py-1.5 bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
            data-testid="select-period"
          >
            {PERIOD_OPTIONS.map((p) => (
              <option key={p.key} value={p.key}>{p.label}</option>
            ))}
          </select>
          <button
            onClick={() => setLocation("/admin/matrixcore/rapport")}
            className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 text-slate-600 hover:bg-slate-50"
            data-testid="btn-open-builder"
          >
            {"Rapport-bygger"}
          </button>
          <button
            onClick={() => setExportOpen(true)}
            className={`text-[12px] ${accent.bg} text-white rounded-md px-3 py-1.5`}
            data-testid="btn-export"
          >
            ↓ Eksporter
          </button>
        </div>
      }
    >
      {/* KPI-rad */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3" data-testid="row-kpi">
        <KpiCard
          accent={accent}
          label="Omsetning"
          value={stats ? `${nokFromKr(stats.totalRevenue)} kr` : "—"}
          sub={revenue ? `Snitt mnd: ${nokFromKr(Math.round(revenue.current.reduce((s, n) => s + n, 0) / Math.max(1, revenue.current.length)))} kr` : "Henter…"}
          delta={revTrendPct != null ? pct(revTrendPct) : undefined}
          deltaTone={revTrendPct != null ? (revTrendPct >= 0 ? "up" : "down") : "neutral"}
          testId="kpi-revenue"
        />
        <KpiCard
          accent={accent}
          label="Antall ordre"
          value={stats ? stats.totalOrders.toLocaleString("nb-NO") : "—"}
          sub={stats ? t("nettbutikkRapport.statsCompletedordersFullfoertStatspendingordersVen", { statspendingOrders: stats.pendingOrders }) : "Henter…"}
          testId="kpi-orders"
        />
        <KpiCard
          accent={accent}
          label="Snitt ordre-verdi"
          value={stats ? `${nokFromKr(stats.averageOrderValue)} kr` : "—"}
          sub="AOV i perioden"
          testId="kpi-aov"
        />
        <KpiCard
          accent={accent}
          label={"Fullføringsgrad"}
          value={`${completionRate.toFixed(1)} %`}
          sub={stats ? `${stats.cancelledOrders} kansellert · ${stats.failedOrders} feilet` : "Henter…"}
          delta={refundShare > 5 ? `${refundShare.toFixed(1)} % kanselleringer` : undefined}
          deltaTone={refundShare > 5 ? "down" : "up"}
          testId="kpi-completion"
        />
      </div>

      {/* AI-innsikt for rapport */}
      <AiInsightRow
        title="AI-innsikt — Periodens funn"
        items={[
          {
            tone: revTrendPct != null && revTrendPct < 0 ? "advarsel" : "mulighet",
            label: revTrendPct != null && revTrendPct < 0 ? "ADVARSEL" : "MULIGHET",
            text: revTrendPct != null
              ? `Omsetning ${revTrendPct >= 0 ? "opp" : "ned"} ${Math.abs(revTrendPct).toFixed(1)} % mot forrige periode`
              : "Henter trend-data…",
            sub: "Sammenliknet med foregående periode på samme antall måneder.",
          },
          {
            tone: refundShare > 5 ? "kritisk" : "mulighet",
            label: refundShare > 5 ? "KRITISK" : "ROBUST",
            text: `${refundShare.toFixed(1)} % av ordrene ble kansellert i perioden`,
            sub: refundShare > 5 ? "Sjekk svindel-senter og refusjons-grunner." : "Innenfor normalen.",
          },
          {
            tone: "advarsel",
            label: "TIPS",
            text: channels.length > 0
              ? t("nettbutikkRapport.channelsLengthSalgskanalerAktiveChannels", { channels0revenueMath: ((channels[0].revenue / Math.max(1, totalChannelRev)) * 100).toFixed(1) })
              : "Ingen kanal-data tilgjengelig",
            sub: "Bredere kanal-miks reduserer risiko ved kanal-svikt.",
          },
        ]}
      />

      {/* Salgsutvikling */}
      <Card title="Salgsutvikling" subtitle={t("nettbutikkRapport.omsetningPerMaanedSisteMonthsback", { monthsBack: monthsBack })}>
        {revenueQ.isLoading && <StateNote testId="state-rev-loading">Henter omsetning…</StateNote>}
        {revenueQ.isError && <StateNote testId="state-rev-error" tone="warn">Feil: {(revenueQ.error as Error).message}</StateNote>}
        {revenue && revenue.current.length > 0 && (
          <div data-testid="chart-revenue">
            <LineChart
              series={revenue.current.map((v) => Math.round(v / 1000))}
              previousSeries={revenue.previous.map((v) => Math.round(v / 1000))}
              labels={revenue.labels.map((l) => l.slice(0, 3))}
              color={accent.hex}
              height={220}
            />
            <div className="flex items-center gap-4 mt-3 text-[11px] text-slate-500">
              <span className="flex items-center gap-1.5">
                <span className="inline-block w-3 h-0.5 rounded" style={{ background: accent.hex }} />
                {"I år"}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block w-3 h-0.5 rounded bg-slate-300" />
                I fjor
              </span>
            </div>
          </div>
        )}
        {revenueQ.isSuccess && revenue && revenue.current.length === 0 && (
          <StateNote testId="state-rev-empty">Ingen omsetnings-data for valgt periode.</StateNote>
        )}
      </Card>

      <div className="grid grid-cols-12 gap-4">
        {/* Kanal-fordeling */}
        <Card title="Kanal-fordeling" subtitle={`Ordre og omsetning per salgskanal · ${periodDef.label.toLowerCase()}`} className="col-span-12 lg:col-span-7">
          {channelQ.isLoading && <StateNote testId="state-ch-loading">Henter kanal-data…</StateNote>}
          {channelQ.isError && <StateNote testId="state-ch-error" tone="warn">Feil: {(channelQ.error as Error).message}</StateNote>}
          {channelQ.isSuccess && channels.length === 0 && (
            <StateNote testId="state-ch-empty">Ingen kanal-data tilgjengelig for valgt periode.</StateNote>
          )}
          {channels.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Kanal</th>
                  <th className="text-right">Ordre</th>
                  <th className="text-right">Omsetning</th>
                  <th className="text-right">AOV</th>
                  <th className="text-right">Andel</th>
                  <th className="text-right">Δ</th>
                </tr>
              </thead>
              <tbody>
                {channels.map((r, i) => {
                  const aov = r.orders > 0 ? r.revenue / r.orders : 0;
                  const share = totalChannelRev > 0 ? (r.revenue / totalChannelRev) * 100 : 0;
                  const deltaTone = r.deltaRevenue > 0 ? "text-emerald-600" : r.deltaRevenue < 0 ? "text-rose-600" : "text-slate-400";
                  const deltaArrow = r.deltaRevenue > 0 ? "↗" : r.deltaRevenue < 0 ? "↘" : "→";
                  return (
                    <tr key={r.channel} className="border-b border-slate-50 last:border-0" data-testid={`row-channel-${i}`}>
                      <td className="py-2.5 font-medium text-slate-800 capitalize">{r.channel}</td>
                      <td className="text-right tabular-nums">{r.orders}</td>
                      <td className="text-right tabular-nums font-semibold">{nokFromKr(r.revenue)} kr</td>
                      <td className="text-right tabular-nums text-slate-600">{nokFromKr(aov)} kr</td>
                      <td className="text-right">
                        <div className="inline-flex items-center gap-2 justify-end">
                          <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div className="h-full" style={{ width: `${Math.min(100, share)}%`, background: accent.hex }} />
                          </div>
                          <span className="tabular-nums text-slate-600 text-[12px] w-12 text-right">{share.toFixed(1)} %</span>
                        </div>
                      </td>
                      <td className={`text-right tabular-nums text-[11px] ${deltaTone}`}>
                        {deltaArrow} {nokFromKr(Math.abs(r.deltaRevenue))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>

        {/* Ordre-status */}
        <Card title="Ordre-status" subtitle={`Fordeling i perioden · ${stats ? stats.totalOrders : "—"} ordre totalt`} className="col-span-12 lg:col-span-5">
          {statsQ.isLoading && <StateNote testId="state-stat-loading">Henter ordre-stats…</StateNote>}
          {statsQ.isError && <StateNote testId="state-stat-error" tone="warn">Feil: {(statsQ.error as Error).message}</StateNote>}
          {stats && stats.ordersByStatus.length > 0 && (
            <div className="space-y-2.5">
              {[...stats.ordersByStatus].sort((a, b) => b.count - a.count).map((s, i) => {
                const share = stats.totalOrders > 0 ? (s.count / stats.totalOrders) * 100 : 0;
                return (
                  <div key={s.status} className="flex items-center gap-3" data-testid={`row-status-${i}`}>
                    <div className="w-24">
                      <StatusPill tone={STATUS_TONE[s.status] ?? "neutral"}>
                        {STATUS_LABEL[s.status] ?? s.status}
                      </StatusPill>
                    </div>
                    <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full"
                        style={{
                          width: `${Math.max(2, share)}%`,
                          background: STATUS_TONE[s.status] === "crit" ? "#ef4444"
                            : STATUS_TONE[s.status] === "warn" ? "#f59e0b"
                            : STATUS_TONE[s.status] === "ok" ? "#10b981"
                            : accent.hex,
                        }}
                      />
                    </div>
                    <div className="text-[12px] tabular-nums text-slate-700 w-16 text-right">
                      {s.count}
                      <span className="text-slate-400 ml-1.5 text-[11px]">{share.toFixed(1)}%</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {stats && stats.ordersByStatus.length === 0 && (
            <StateNote testId="state-stat-empty">Ingen ordrer i valgt periode.</StateNote>
          )}
        </Card>
      </div>

      {/* Konverteringstrakt per produkt — Task #922 */}
      <Card
        title="Konverteringstrakt per produkt"
        subtitle={t("nettbutikkRapport.visningerHandlekurvKjoepPerioddeflabeltolowe", { periodDeflabeltoLowe: periodDef.label.toLowerCase() })}
      >
        {funnelQ.isLoading && (
          <StateNote testId="state-funnel-loading">Henter produkt-trakt…</StateNote>
        )}
        {funnelQ.isError && (
          <StateNote testId="state-funnel-error" tone="warn">
            Feil: {(funnelQ.error as Error).message}
          </StateNote>
        )}
        {funnelQ.isSuccess && (funnelQ.data?.rows.length ?? 0) === 0 && (
          <StateNote testId="state-funnel-empty">
            {"Ingen produktvisninger registrert ennå i valgt periode. Tallene fylles"}
            {"når besøkende åpner produktsider på fronten (storefront `view_item`)."}
          </StateNote>
        )}
        {funnelQ.data && funnelQ.data.rows.length > 0 && (
          <>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-4" data-testid="row-funnel-totals">
              <KpiCard
                accent={accent}
                label="Totale visninger"
                value={funnelQ.data.totalViews.toLocaleString("nb-NO")}
                sub="Sum view_item"
                testId="kpi-funnel-views"
              />
              <KpiCard
                accent={accent}
                label="Lagt i handlekurv"
                value={funnelQ.data.totalAddToCarts.toLocaleString("nb-NO")}
                sub={
                  funnelQ.data.totalViews > 0
                    ? `${((funnelQ.data.totalAddToCarts / funnelQ.data.totalViews) * 100).toFixed(1)} % av visninger`
                    : "—"
                }
                testId="kpi-funnel-cart"
              />
              <KpiCard
                accent={accent}
                label={"Kjøp"}
                value={funnelQ.data.totalPurchases.toLocaleString("nb-NO")}
                sub={
                  funnelQ.data.totalAddToCarts > 0
                    ? `${((funnelQ.data.totalPurchases / funnelQ.data.totalAddToCarts) * 100).toFixed(1)} % av handlekurver`
                    : "—"
                }
                testId="kpi-funnel-purchases"
              />
            </div>
            <FunnelDiagram
              views={funnelQ.data.totalViews}
              carts={funnelQ.data.totalAddToCarts}
              purchases={funnelQ.data.totalPurchases}
            />
            {(() => {
              const selected = selectedFunnelSlug
                ? funnelQ.data.rows.find((r) => r.productSlug === selectedFunnelSlug) ?? null
                : null;
              if (!selected) return null;
              return (
                <div className="relative mb-2" data-testid={`panel-product-funnel-${selected.productSlug}`}>
                  <div className="flex items-center justify-between mb-2">
                    <div className="text-[12px] text-slate-600">
                      Produkt-trakt for{" "}
                      <span className="font-semibold text-slate-800" data-testid="text-selected-funnel-name">
                        {selected.productName}
                      </span>
                      <span className="text-slate-400 ml-2 font-mono text-[11px]">{selected.productSlug}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedFunnelSlug(null)}
                      className="text-[11px] text-slate-500 hover:text-slate-800 px-2 py-1 rounded border border-slate-200 hover:border-slate-300"
                      data-testid="btn-close-product-funnel"
                    >
                      Lukk ✕
                    </button>
                  </div>
                  <FunnelDiagram
                    views={selected.views}
                    carts={selected.addToCarts}
                    purchases={selected.purchases}
                    title={`Konverteringstrakt — ${selected.productName}`}
                    testId={`chart-funnel-product-${selected.productSlug}`}
                  />
                </div>
              );
            })()}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                  <tr>
                    <th className="text-left py-2">Produkt</th>
                    <th className="text-left pl-4 w-[220px]">Trakt</th>
                    <th className="text-right">Visninger</th>
                    <th className="text-right">Handlekurv</th>
                    <th className="text-right">{"Kjøp"}</th>
                    <th className="text-right">Visning → kurv</th>
                    <th className="text-right">{"Kurv → kjøp"}</th>
                    <th className="text-right">{"Visning → kjøp"}</th>
                  </tr>
                </thead>
                <tbody>
                  {funnelQ.data.rows.map((r, i) => {
                    const fmtPct = (n: number | null) =>
                      n == null ? "—" : `${(n * 100).toFixed(1)} %`;
                    const isSelected = selectedFunnelSlug === r.productSlug;
                    return (
                      <tr
                        key={r.productSlug}
                        className={`border-b border-slate-50 last:border-0 cursor-pointer transition-colors ${
                          isSelected ? "bg-slate-100" : "hover:bg-slate-50"
                        }`}
                        onClick={() =>
                          setSelectedFunnelSlug(isSelected ? null : r.productSlug)
                        }
                        aria-pressed={isSelected}
                        data-testid={`row-product-funnel-${r.productSlug}`}
                      >
                        <td className="py-2.5">
                          <div className="font-medium text-slate-800" data-testid={`text-funnel-name-${r.productSlug}`}>
                            {r.productName}
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono">{r.productSlug}</div>
                        </td>
                        <td className="pl-4 py-2.5">
                          <MiniFunnelBar
                            views={r.views}
                            carts={r.addToCarts}
                            purchases={r.purchases}
                            slug={r.productSlug}
                          />
                        </td>
                        <td className="text-right tabular-nums" data-testid={`text-funnel-views-${r.productSlug}`}>
                          {r.views.toLocaleString("nb-NO")}
                        </td>
                        <td className="text-right tabular-nums" data-testid={`text-funnel-cart-${r.productSlug}`}>
                          {r.addToCarts.toLocaleString("nb-NO")}
                        </td>
                        <td className="text-right tabular-nums font-semibold" data-testid={`text-funnel-purchases-${r.productSlug}`}>
                          {r.purchases.toLocaleString("nb-NO")}
                        </td>
                        <td className="text-right tabular-nums text-slate-600" data-testid={`text-funnel-v2c-${r.productSlug}`}>
                          {fmtPct(r.viewToCartRate)}
                        </td>
                        <td className="text-right tabular-nums text-slate-600" data-testid={`text-funnel-c2p-${r.productSlug}`}>
                          {fmtPct(r.cartToPurchaseRate)}
                        </td>
                        <td className="text-right tabular-nums text-slate-700 font-semibold" data-testid={`text-funnel-v2p-${r.productSlug}`}>
                          {fmtPct(r.viewToPurchaseRate)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="text-[11px] text-slate-400 mt-3">
              Klikk på en rad for å se et stort trakt-diagram for det
              valgte produktet. Visninger og handlekurv-events kommer fra
              storefront-tracking (<code>view_item</code>, <code>add_to_cart</code>).{" "}
              {"Kjøp aggregeres fra ordrelinjer og ekskluderer kansellerte/refunderte ordrer."}
            </p>
          </>
        )}
      </Card>

      {/* Scroll-engasjement per produkt — Task #1411 */}
      <Card
        title="Scroll-engasjement per produkt"
        subtitle={t("nettbutikkRapport.andelAvProduktBesoekSom", { periodDeflabeltoLowe: periodDef.label.toLowerCase() })}
      >
        {scrollQ.isLoading && (
          <StateNote testId="state-scroll-loading">Henter scroll-engasjement…</StateNote>
        )}
        {scrollQ.isError && (
          <StateNote testId="state-scroll-error" tone="warn">
            Feil: {(scrollQ.error as Error).message}
          </StateNote>
        )}
        {scrollQ.isSuccess && (scrollQ.data?.rows.length ?? 0) === 0 && (
          <StateNote testId="state-scroll-empty">
            {"Ingen scroll-events registrert ennå i valgt periode. Tallene fylles"}
            {"etter hvert som besøkende ruller forbi 50 % og 90 % av en"}
            produkt-side (storefront <code>view_item_scroll</code>).
          </StateNote>
        )}
        {scrollQ.data && scrollQ.data.rows.length > 0 && (
          <>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-4" data-testid="row-scroll-totals">
              <KpiCard
                accent={accent}
                label="Totale visninger"
                value={scrollQ.data.totalViews.toLocaleString("nb-NO")}
                sub="Sum view_item"
                testId="kpi-scroll-views"
              />
              <KpiCard
                accent={accent}
                label={"Nådde 50 %"}
                value={scrollQ.data.totalScroll50.toLocaleString("nb-NO")}
                sub={
                  scrollQ.data.totalViews > 0
                    ? `${((scrollQ.data.totalScroll50 / scrollQ.data.totalViews) * 100).toFixed(1)} % av visninger`
                    : "—"
                }
                testId="kpi-scroll-50"
              />
              <KpiCard
                accent={accent}
                label={"Nådde 90 %"}
                value={scrollQ.data.totalScroll90.toLocaleString("nb-NO")}
                sub={
                  scrollQ.data.totalViews > 0
                    ? `${((scrollQ.data.totalScroll90 / scrollQ.data.totalViews) * 100).toFixed(1)} % av visninger`
                    : "—"
                }
                testId="kpi-scroll-90"
              />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                  <tr>
                    <th className="text-left py-2">Produkt</th>
                    <th className="text-right">Visninger</th>
                    <th className="text-right">50 %</th>
                    <th className="text-right">90 %</th>
                    <th className="text-right">Andel 50 %</th>
                    <th className="text-right">Andel 90 %</th>
                  </tr>
                </thead>
                <tbody>
                  {scrollQ.data.rows.map((r) => {
                    const fmtPct = (n: number | null) =>
                      n == null ? "—" : `${(n * 100).toFixed(1)} %`;
                    // Tidlig "bounce" — under 30 % nådde 50 % av siden.
                    // Hjelper innholds-teamet identifisere produkter som
                    // bør forbedres over folden.
                    const bouncing =
                      r.scroll50Rate != null && r.views >= 20 && r.scroll50Rate < 0.3;
                    return (
                      <tr
                        key={r.productSlug}
                        className="border-b border-slate-50 last:border-0"
                        data-testid={`row-product-scroll-${r.productSlug}`}
                      >
                        <td className="py-2.5">
                          <div className="font-medium text-slate-800 flex items-center gap-2" data-testid={`text-scroll-name-${r.productSlug}`}>
                            {r.productName}
                            {bouncing && (
                              <StatusPill tone="warn">Bouncer tidlig</StatusPill>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono">{r.productSlug}</div>
                        </td>
                        <td className="text-right tabular-nums" data-testid={`text-scroll-views-${r.productSlug}`}>
                          {r.views.toLocaleString("nb-NO")}
                        </td>
                        <td className="text-right tabular-nums" data-testid={`text-scroll-50-${r.productSlug}`}>
                          {r.scroll50.toLocaleString("nb-NO")}
                        </td>
                        <td className="text-right tabular-nums" data-testid={`text-scroll-90-${r.productSlug}`}>
                          {r.scroll90.toLocaleString("nb-NO")}
                        </td>
                        <td className="text-right tabular-nums text-slate-600" data-testid={`text-scroll-50-rate-${r.productSlug}`}>
                          {fmtPct(r.scroll50Rate)}
                        </td>
                        <td className="text-right tabular-nums text-slate-700 font-semibold" data-testid={`text-scroll-90-rate-${r.productSlug}`}>
                          {fmtPct(r.scroll90Rate)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="text-[11px] text-slate-400 mt-3">
              Scroll-events kommer fra storefront (<code>view_item_scroll</code>) og
              {"fyres maksimalt én gang per terskel per produkt-besøk."}
              Tallene oppdateres automatisk hvert minutt.
            </p>
          </>
        )}
      </Card>

      <div className="grid grid-cols-12 gap-4">
        {/* Topp-produkter */}
        <Card
          title={"Topp-produkter"}
          subtitle={t("nettbutikkRapport.mestSolgteProdukterToprangelabel", { topRangeLabel: topRangeLabel })}
          className="col-span-12 lg:col-span-7"
          action={
            <button
              onClick={() => setLocation("/admin/nettbutikk/prod")}
              className="text-[11px] text-slate-500 hover:text-slate-800"
              data-testid="btn-all-products"
            >
              {"Alle produkter →"}
            </button>
          }
        >
          {topQ.isLoading && <StateNote testId="state-top-loading">{"Henter topp-produkter…"}</StateNote>}
          {topQ.isError && <StateNote testId="state-top-error" tone="warn">Feil: {(topQ.error as Error).message}</StateNote>}
          {topQ.isSuccess && topProducts.length === 0 && (
            <StateNote testId="state-top-empty">{"Ingen produkter solgt i valgt periode."}</StateNote>
          )}
          {topProducts.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">#</th>
                  <th className="text-left">Produkt</th>
                  <th className="text-left">Kategori</th>
                  <th className="text-right">Enheter</th>
                  <th className="text-right">Omsetning</th>
                  <th className="text-right">Lager</th>
                </tr>
              </thead>
              <tbody>
                {topProducts.map((p, i) => (
                  <tr key={p.id} className="border-b border-slate-50 last:border-0" data-testid={`row-top-product-${i}`}>
                    <td className="py-2.5 text-[11px] text-slate-400 font-mono w-6">{i + 1}</td>
                    <td>
                      <button
                        onClick={() => setLocation( t("nettbutikkRapport.adminNettbutikkProdFocusEncodeuricomponentps", { encodeURIComponentps: encodeURIComponent(p.slug), encodeURIComponentpn: encodeURIComponent(p.name) }))}
                        className="font-medium text-slate-800 hover:text-blue-700 text-left"
                        data-testid={`link-product-${i}`}
                      >
                        {p.name}
                      </button>
                    </td>
                    <td className="text-[12px] text-slate-500">{p.category || "—"}</td>
                    <td className="text-right tabular-nums">{p.units}</td>
                    <td className="text-right tabular-nums font-semibold">{nokFromKr(p.revenue)} kr</td>
                    <td className="text-right">
                      <StatusPill tone={p.stockStatus === "out" ? "crit" : p.stockStatus === "low" ? "warn" : p.stockStatus === "ok" ? "ok" : "neutral"}>
                        {p.stockStatus === "out" ? "Tomt" : p.stockStatus === "low" ? "Lavt" : p.stockStatus === "ok" ? "OK" : "?"}
                      </StatusPill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        {/* Topp-kunder */}
        <Card
          title={"Topp-kunder"}
          subtitle={custStatsQ.data ? `${custStatsQ.data.champions} kjernekunder · ${custStatsQ.data.atRisk} i risiko · totalt levetidsbidrag` : "Henter…"}
          className="col-span-12 lg:col-span-5"
          action={
            <button
              onClick={() => setLocation("/admin/nettbutikk/kunder")}
              className="text-[11px] text-slate-500 hover:text-slate-800"
              data-testid="btn-all-customers"
            >
              {"Alle kunder →"}
            </button>
          }
        >
          {customersQ.isLoading && <StateNote testId="state-cust-loading">{"Henter kunder…"}</StateNote>}
          {customersQ.isError && <StateNote testId="state-cust-error" tone="warn">Feil: {(customersQ.error as Error).message}</StateNote>}
          {customersQ.isSuccess && topCustomers.length === 0 && (
            <StateNote testId="state-cust-empty">Ingen kunde-data tilgjengelig.</StateNote>
          )}
          {topCustomers.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {topCustomers.map((c, i) => {
                const name = [c.firstName, c.lastName].filter(Boolean).join(" ") || c.email || c.phone || "—";
                const seg = c.rfmSegment ?? "ny";
                return (
                  <li key={c.id} className="py-2.5 flex items-center gap-3" data-testid={`row-top-customer-${i}`}>
                    <div className="w-7 h-7 rounded-full bg-blue-50 text-blue-700 grid place-items-center text-[11px] font-semibold">
                      {i + 1}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[13px] font-medium text-slate-800 truncate">{name}</div>
                      <div className="text-[11px] text-slate-500 capitalize">{seg.replace(/_/g, " ")} · {c.totalOrders} ordre</div>
                    </div>
                    <div className="text-right">
                      <div className="text-[13px] font-semibold tabular-nums text-slate-800">{nokFromKr(c.totalRevenue)} kr</div>
                      <div className="text-[10px] text-slate-400 font-mono">{c.lastOrderAt ? new Date(c.lastOrderAt).toLocaleDateString("nb-NO") : "—"}</div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <ExportModal open={exportOpen} onClose={() => setExportOpen(false)} periodLabel={periodDef.label} />
    </NerveShell>
  );
}
