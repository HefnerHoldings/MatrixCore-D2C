// Task #1160 — SEO & LLM Trafikk-til-Konvertering-rapport.
//
// En samlet flate som svarer på: "Hvilken organisk SEO-trafikk og hvilke
// AI-plattform-henvisninger driver faktisk salg?". Bygd på sessions +
// orders + gsc_metrics-aggregatet i `traffic-conversion-service.ts`.
//
// Layout: 1) topp-stripe med SEO/LLM-KPIer, 2) kanal-tabell med konv-rate
// og AOV, 3) topp landingssider med GSC-keywords (kun for SEO-rader),
// 4) LLM deep-dive per plattform.

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { NerveShell, KpiCard, Card, Sparkline, ACCENTS, markedNav, useNerveNavSelect, useNerveAdminUser } from "./_shell";
import { fetchJson, formatNok, formatOreAsKr, useTrafficConversion, type TrafficConversionPage, type TrafficConversionDailyPoint } from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.violet;

type PeriodDays = 7 | 30 | 90;
const PERIOD_OPTIONS: { value: PeriodDays; label: string }[] = [
  { value: 7,  label: "7 dager" },
  { value: 30, label: "30 dager" },
  { value: 90, label: "90 dager" },
];

function formatPct(v: number): string {
  if (!Number.isFinite(v)) return "—";
  return `${v.toFixed(1).replace(".", ",")} %`;
}
function formatDelta(v: number | null): { text: string; tone: "up" | "down" | "neutral" } {
  if (v === null || !Number.isFinite(v)) return { text: "—", tone: "neutral" };
  if (v === 0) return { text: "0 %", tone: "neutral" };
  const sign = v > 0 ? "+" : "";
  return { text: `${sign}${v} %`, tone: v > 0 ? "up" : "down" };
}
function shortenUrl(url: string): string {
  try {
    const u = new URL(url, "https://example.org");
    const path = u.pathname || "/";
    return path.length > 56 ? path.slice(0, 53) + "…" : path;
  } catch {
    return url.length > 56 ? url.slice(0, 53) + "…" : url;
  }
}
function groupBadge(group: "seo" | "llm" | "annet"): { label: string; cls: string } {
  if (group === "seo") return { label: "SEO", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" };
  if (group === "llm") return { label: "LLM", cls: "bg-violet-50 text-violet-700 border-violet-200" };
  return { label: "Annet", cls: "bg-slate-50 text-slate-600 border-slate-200" };
}

function shortDay(iso: string): string {
  // "YYYY-MM-DD" → "DD.MM"
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}.${parts[1]}`;
}

/**
 * Liten innebygd stacked area-graf som tegner SEO, LLM og «annet»-sesjoner
 * per dag. Bruker rene SVG-poly­goner — ingen ekstra avhengigheter, samme
 * visuell stil som `LineChart` i `_shell.tsx`. Y-aksen normaliserer på
 * høyeste daglige total.
 */
function StackedAreaChart({
  points,
  colors,
  height = 200,
  testId,
}: {
  points: TrafficConversionDailyPoint[];
  colors: { seo: string; llm: string; other: string };
  height?: number;
  testId?: string;
}) {
  const w = 600;
  const padTop = 10;
  const padBottom = 22;
  const innerH = height - padTop - padBottom;
  const totals = points.map((p) => p.seoSessions + p.llmSessions + p.otherSessions);
  const max = Math.max(1, ...totals);
  const denom = Math.max(points.length - 1, 1);

  const xy = (i: number, v: number): [number, number] => [
    (i / denom) * w,
    padTop + innerH - (v / max) * innerH,
  ];

  // Lag stables: bunn = SEO, midt = +LLM, topp = +annet
  const seoTop = points.map((p, i) => xy(i, p.seoSessions));
  const llmTop = points.map((p, i) => xy(i, p.seoSessions + p.llmSessions));
  const allTop = points.map((p, i) => xy(i, p.seoSessions + p.llmSessions + p.otherSessions));
  const baseline = points.map((_, i) => xy(i, 0));

  const polyFromBands = (top: [number, number][], bot: [number, number][]) => {
    const pts: string[] = [];
    for (const [x, y] of top) pts.push(`${x},${y}`);
    for (let i = bot.length - 1; i >= 0; i--) pts.push(`${bot[i][0]},${bot[i][1]}`);
    return pts.join(" ");
  };

  const seoArea = polyFromBands(seoTop, baseline);
  const llmArea = polyFromBands(llmTop, seoTop);
  const otherArea = polyFromBands(allTop, llmTop);

  // Vis maks ~8 x-akse-etiketter selv om vi har 90 bøtter, ellers blir det
  // umulig å lese.
  const labelEvery = Math.max(1, Math.ceil(points.length / 8));

  return (
    <div data-testid={testId}>
      <svg viewBox={`0 0 ${w} ${height}`} className="w-full">
        {/* y-akse rutenett */}
        {[0.25, 0.5, 0.75, 1].map((f, i) => (
          <line
            key={i}
            x1={0}
            x2={w}
            y1={padTop + innerH - f * innerH}
            y2={padTop + innerH - f * innerH}
            stroke="#E2E8F0"
            strokeDasharray="2 3"
            strokeWidth={1}
          />
        ))}
        <polygon points={seoArea} fill={colors.seo} fillOpacity={0.85} />
        <polygon points={llmArea} fill={colors.llm} fillOpacity={0.85} />
        <polygon points={otherArea} fill={colors.other} fillOpacity={0.6} />
        {/* Tooltip-treffområder per dag, viser <title> ved hover */}
        {points.map((p, i) => {
          const [x] = xy(i, 0);
          const bandW = w / Math.max(points.length, 1);
          return (
            <rect
              key={p.date}
              x={x - bandW / 2}
              y={padTop}
              width={bandW}
              height={innerH}
              fill="transparent"
              data-testid={`bar-day-${p.date}`}
            >
              <title>
                {`${p.date}\nSEO: ${p.seoSessions}\nLLM: ${p.llmSessions}\nAnnet: ${p.otherSessions}\nTotalt: ${totals[i]}`}
              </title>
            </rect>
          );
        })}
        {/* x-akse-etiketter */}
        <g className="text-[9px] fill-slate-400">
          {points.map((p, i) => (
            i % labelEvery === 0 || i === points.length - 1 ? (
              <text
                key={p.date}
                x={(i / denom) * w}
                y={height - 6}
                textAnchor="middle"
              >{shortDay(p.date)}</text>
            ) : null
          ))}
        </g>
      </svg>
    </div>
  );
}

// Task #1163 — admin/me/fronts svaret. `activeFrontId === null` for
// super-admin uten valgt aktiv front (= "Alle fronter").
type ApiFront = { id: string; slug: string; name: string };
type ApiFrontsResponse = { activeFrontId: string | null; fronts: ApiFront[] };

// "all" = vis alle fronter (kun mulig for super-admin), ellers konkret id.
type FrontSelection = "all" | string;

export default function TrafikkKonvertering() {
  const [days, setDays] = useState<PeriodDays>(30);
  const navSelect = useNerveNavSelect();
  const user = useNerveAdminUser();
  const isSuperAdmin = user?.role === "superadmin";

  const frontsQuery = useQuery<ApiFrontsResponse>({
    queryKey: ["/api/admin/me/fronts"],
    queryFn: () => fetchJson<ApiFrontsResponse>("/api/admin/me/fronts"),
  });
  const fronts = frontsQuery.data?.fronts ?? [];
  const sessionActiveFrontId = frontsQuery.data?.activeFrontId ?? null;

  // Super-admin har en lokal velger (default = sesjonens aktive front
  // hvis satt, ellers "alle fronter"). Vanlig admin har ikke valg —
  // backend bruker alltid sesjonens egen frontId.
  //
  // NB: `useState` initialiseres bare én gang, og /api/admin/me/fronts
  // er ikke ferdig på første render. Vi seeder derfor defaulten via
  // en `useEffect` så snart svaret kommer — men kun før brukeren har
  // gjort et eget valg, slik at vi ikke overstyrer manuell interaksjon.
  const [superSelection, setSuperSelection] = useState<FrontSelection>("all");
  const userTouchedRef = useRef(false);
  useEffect(() => {
    if (userTouchedRef.current) return;
    if (frontsQuery.data) {
      setSuperSelection(frontsQuery.data.activeFrontId ?? "all");
    }
  }, [frontsQuery.data]);
  const handleSuperSelectionChange = (value: FrontSelection) => {
    userTouchedRef.current = true;
    setSuperSelection(value);
  };
  const effectiveSelection: FrontSelection = isSuperAdmin
    ? superSelection
    : (sessionActiveFrontId ?? "all");

  // Send som null til hooken når valget er "alle fronter" (super-admin),
  // ellers konkret id. Vanlig admin sender undefined så backend bruker
  // sesjonens frontId (forhindrer cross-tenant lekkasje uansett).
  const frontIdParam: string | null | undefined = isSuperAdmin
    ? (effectiveSelection === "all" ? null : effectiveSelection)
    : undefined;

  const query = useTrafficConversion(days, frontIdParam);
  const data = query.data;

  const activeFrontName = effectiveSelection === "all"
    ? "Alle fronter"
    : (fronts.find((f) => f.id === effectiveSelection)?.name ?? "Aktiv front");

  const stripe = data?.topStripe;
  const seoCr = stripe && stripe.seoSessions > 0
    ? (stripe.seoConversions / stripe.seoSessions) * 100
    : 0;
  const llmCr = stripe && stripe.llmSessions > 0
    ? (stripe.llmConversions / stripe.llmSessions) * 100
    : 0;

  const seoSessionsDelta   = formatDelta(stripe?.deltas.seoSessions ?? null);
  const llmSessionsDelta   = formatDelta(stripe?.deltas.llmSessions ?? null);
  const seoRevenueDelta    = formatDelta(stripe?.deltas.seoRevenue ?? null);
  const llmRevenueDelta    = formatDelta(stripe?.deltas.llmRevenue ?? null);

  const trend = data?.dailyTrend ?? [];
  const trendSeries = useMemo(() => ({
    seoSessions: trend.map((d) => d.seoSessions),
    llmSessions: trend.map((d) => d.llmSessions),
    seoRevenue:  trend.map((d) => d.seoRevenue),
    llmRevenue:  trend.map((d) => d.llmRevenue),
  }), [trend]);

  return (
    <NerveShell
      activeHub="marked"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={[t("trafikkKonvertering:markedsfoering"), "SEO & LLM-konvertering"]}
      pageTitle="SEO & LLM trafikk-til-konvertering"
      pageSubtitle="Hvilke AI-plattformer og SEO-artikler driver faktisk salg"
      nav={markedNav("trafikk-konvertering")}
      accent={accent}
      headerActions={
        <div className="flex items-center gap-2">
          {/* Task #1163 — multi-tenant front-velger. Super-admin får
              dropdown med "Alle fronter" + hver front; vanlig admin ser
              kun et statisk merke for sin aktive front. */}
          {isSuperAdmin ? (
            <select
              value={superSelection}
              onChange={(e) => handleSuperSelectionChange(e.target.value as FrontSelection)}
              className="text-sm border border-slate-200 rounded-md px-2 py-1.5 bg-white hover:bg-slate-50"
              data-testid="select-front"
              aria-label={t("trafikkKonvertering:filtrerRapportenPaaFront")}
            >
              <option value="all" data-testid="option-front-all">Alle fronter</option>
              {fronts.map((f) => (
                <option key={f.id} value={f.id} data-testid={`option-front-${f.slug}`}>
                  {f.name}
                </option>
              ))}
            </select>
          ) : (
            <span
              className="text-xs uppercase tracking-wider border border-slate-200 rounded-md px-2 py-1.5 text-slate-600 bg-slate-50"
              data-testid="text-active-front"
              title="Rapporten er begrenset til din aktive front"
            >
              Front: {activeFrontName}
            </span>
          )}
          <div className="flex items-center gap-2" data-testid="period-switcher">
            {PERIOD_OPTIONS.map((p) => (
              <button
                key={p.value}
                onClick={() => setDays(p.value)}
                className={`text-sm border rounded-md px-3 py-1.5 ${
                  days === p.value
                    ? "border-violet-300 bg-violet-50 text-violet-700"
                    : "border-slate-200 hover:bg-slate-50"
                }`}
                data-testid={`button-period-${p.value}`}
              >
                {p.label}
              </button>
            ))}
          </div>
          {/* Task #1161 — eksporter rapporten til CSV. Vi sender samme
              periode + front-filter som JSON-spørringen så CSV-en matcher
              det brukeren ser på skjermen. */}
          <button
            type="button"
            onClick={() => {
              const params = new URLSearchParams();
              params.set("days", String(days));
              if (frontIdParam === null) params.set("frontId", "all");
              else if (typeof frontIdParam === "string") params.set("frontId", frontIdParam);
              window.location.href = `/api/analytics/traffic-conversion.csv?${params.toString()}`;
            }}
            disabled={!data}
            className="text-sm border border-violet-300 bg-violet-600 text-white rounded-md px-3 py-1.5 hover:bg-violet-700 disabled:opacity-50 disabled:cursor-not-allowed"
            data-testid="button-export-csv"
            title="Last ned kanal-tabell og topp landingssider som CSV"
          >
            {t("trafikkKonvertering:eksporterRapport")}
          </button>
        </div>
      }
    >
      {query.isLoading && (
        <div className="text-sm text-slate-500 py-8 text-center" data-testid="state-loading">
          Laster trafikk-konverterings-data …
        </div>
      )}
      {query.error && (
        <div className="text-sm text-rose-600 py-8 text-center" data-testid="state-error">
          {t("trafikkKonvertering:klarteIkkeAaHente")}: {String((query.error as Error)?.message ?? query.error)}
        </div>
      )}

      {data && (
        <>
          {/* Topp-stripe — KPI-er for SEO og LLM */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6" data-testid="top-stripe">
            <KpiCard
              label="SEO-sesjoner"
              value={stripe!.seoSessions.toLocaleString("nb-NO")}
              sub={`${stripe!.seoConversions} ordrer · ${formatPct(seoCr)} konv-rate`}
              delta={seoSessionsDelta.text}
              deltaTone={seoSessionsDelta.tone}
              accent={ACCENTS.emerald}
              testId="kpi-seo-sessions"
              sparkline={<Sparkline data={trendSeries.seoSessions} color={ACCENTS.emerald.hex} height={28} />}
            />
            <KpiCard
              label="SEO-omsetning"
              value={formatOreAsKr(stripe!.seoRevenue)}
              sub={`Snitt-ordre ${stripe!.seoConversions > 0 ? formatOreAsKr(Math.round(stripe!.seoRevenue / stripe!.seoConversions)) : "—"}`}
              delta={seoRevenueDelta.text}
              deltaTone={seoRevenueDelta.tone}
              accent={ACCENTS.emerald}
              testId="kpi-seo-revenue"
              sparkline={<Sparkline data={trendSeries.seoRevenue} color={ACCENTS.emerald.hex} height={28} />}
            />
            <KpiCard
              label="LLM-sesjoner"
              value={stripe!.llmSessions.toLocaleString("nb-NO")}
              sub={`${stripe!.llmConversions} ordrer · ${formatPct(llmCr)} konv-rate`}
              delta={llmSessionsDelta.text}
              deltaTone={llmSessionsDelta.tone}
              accent={ACCENTS.violet}
              testId="kpi-llm-sessions"
              sparkline={<Sparkline data={trendSeries.llmSessions} color={ACCENTS.violet.hex} height={28} />}
            />
            <KpiCard
              label="LLM-omsetning"
              value={formatOreAsKr(stripe!.llmRevenue)}
              sub={`Snitt-ordre ${stripe!.llmConversions > 0 ? formatOreAsKr(Math.round(stripe!.llmRevenue / stripe!.llmConversions)) : "—"}`}
              delta={llmRevenueDelta.text}
              deltaTone={llmRevenueDelta.tone}
              accent={ACCENTS.violet}
              testId="kpi-llm-revenue"
              sparkline={<Sparkline data={trendSeries.llmRevenue} color={ACCENTS.violet.hex} height={28} />}
            />
          </div>

          {/* Daglig trend — stacked area for SEO/LLM/annet sesjoner */}
          <Card className="mb-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <div className="text-sm font-semibold text-slate-900">Daglig trafikk-trend</div>
                <div className="text-xs text-slate-500">{t("trafikkKonvertering:sesjonerPerDagFordeltPaa")}</div>
              </div>
              <div className="flex items-center gap-3 text-[11px] text-slate-600" data-testid="legend-daily-trend">
                <span className="flex items-center gap-1"><span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: ACCENTS.emerald.hex }} /> SEO</span>
                <span className="flex items-center gap-1"><span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: ACCENTS.violet.hex }} /> LLM</span>
                <span className="flex items-center gap-1"><span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: "#94A3B8" }} /> Annet</span>
              </div>
            </div>
            {trend.length === 0 ? (
              <div className="text-sm text-slate-500 py-6 text-center" data-testid="state-trend-empty">
                {t("trafikkKonvertering:ingenDagligeBoetterForValgt")}
              </div>
            ) : (
              <StackedAreaChart
                points={trend}
                colors={{ seo: ACCENTS.emerald.hex, llm: ACCENTS.violet.hex, other: "#94A3B8" }}
                testId="chart-daily-trend"
              />
            )}
          </Card>

          {/* Kanal-split */}
          <Card className="mb-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <div className="text-sm font-semibold text-slate-900">Kanal-fordeling</div>
                <div className="text-xs text-slate-500">Sesjoner, konvertering og omsetning per SEO- og LLM-kanal</div>
              </div>
              <button
                onClick={() => navSelect?.("attr", "marked")}
                className="text-xs text-violet-700 hover:underline"
                data-testid="link-til-attribusjon"
              >
                {t("trafikkKonvertering:filtrerPaaUtmKildeI")}
              </button>
            </div>
            {data.channelSplit.length === 0 ? (
              <div className="text-sm text-slate-500 py-6 text-center" data-testid="state-channels-empty">
                Ingen sesjoner registrert i perioden.
              </div>
            ) : (
              <table className="w-full text-sm" data-testid="table-channels">
                <thead className="text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="text-left py-2 font-medium">Kanal</th>
                    <th className="text-right py-2 font-medium">Sesjoner</th>
                    <th className="text-right py-2 font-medium">Ordrer</th>
                    <th className="text-right py-2 font-medium">Konv-rate</th>
                    <th className="text-right py-2 font-medium">Omsetning</th>
                    <th className="text-right py-2 font-medium">AOV</th>
                  </tr>
                </thead>
                <tbody>
                  {data.channelSplit.map((row, idx) => {
                    const badge = groupBadge(row.group);
                    return (
                      <tr key={`${row.group}-${row.channel}-${idx}`} className="border-b border-slate-100 last:border-0" data-testid={`row-channel-${row.channel}`}>
                        <td className="py-2.5">
                          <div className="flex items-center gap-2">
                            <span className={`text-[10px] uppercase tracking-wider border rounded px-1.5 py-0.5 ${badge.cls}`}>{badge.label}</span>
                            <span className="font-medium text-slate-900" data-testid={`text-channel-${row.channel}`}>{row.channel}</span>
                          </div>
                        </td>
                        <td className="py-2.5 text-right tabular-nums" data-testid={`text-channel-sessions-${row.channel}`}>{row.sessions.toLocaleString("nb-NO")}</td>
                        <td className="py-2.5 text-right tabular-nums">{row.conversions.toLocaleString("nb-NO")}</td>
                        <td className="py-2.5 text-right tabular-nums">{formatPct(row.conversionRate)}</td>
                        <td className="py-2.5 text-right tabular-nums">{formatOreAsKr(row.revenue)}</td>
                        <td className="py-2.5 text-right tabular-nums text-slate-500">{row.aov > 0 ? formatOreAsKr(row.aov) : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Card>

          {/* Topp-sider */}
          <Card className="mb-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <div className="text-sm font-semibold text-slate-900">Topp landingssider</div>
                <div className="text-xs text-slate-500">{t("trafikkKonvertering:sortertPaaOmsetningSeoSider")}</div>
              </div>
            </div>
            {data.topPages.length === 0 ? (
              <div className="text-sm text-slate-500 py-6 text-center" data-testid="state-pages-empty">
                Ingen landingssider med trafikk i perioden.
              </div>
            ) : (
              <div className="space-y-2" data-testid="list-top-pages">
                {data.topPages.map((p: TrafficConversionPage, idx) => {
                  const badge = groupBadge(p.primarySource);
                  return (
                    <div
                      key={`${p.pageUrl}-${idx}`}
                      className="border border-slate-200 rounded-md px-3 py-2.5 grid grid-cols-12 gap-2 items-center"
                      data-testid={`row-page-${idx}`}
                    >
                      <div className="col-span-6 min-w-0">
                        <div className="flex items-center gap-2 mb-0.5">
                          <span className={`text-[10px] uppercase tracking-wider border rounded px-1.5 py-0.5 ${badge.cls}`}>{badge.label}</span>
                          <span className="text-[11px] text-slate-500">{p.primaryChannel}</span>
                        </div>
                        <a
                          href={p.pageUrl.startsWith("http") ? p.pageUrl : p.pageUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sm text-slate-900 truncate font-medium hover:text-violet-700 hover:underline block"
                          data-testid={`link-page-${idx}`}
                          title={p.pageUrl}
                        >
                          {shortenUrl(p.pageUrl)}
                        </a>
                        {p.keywords.length > 0 && (
                          <div className="text-[11px] text-slate-500 mt-1 truncate" data-testid={`text-page-keywords-${idx}`}>
                            {p.keywords.map((k) => `"${k.query}"`).join(" · ")}
                          </div>
                        )}
                      </div>
                      <div className="col-span-2 text-right text-xs text-slate-500">
                        <div className="text-sm text-slate-900 tabular-nums">{p.sessions.toLocaleString("nb-NO")}</div>
                        <div>sesjoner</div>
                      </div>
                      <div className="col-span-2 text-right text-xs text-slate-500">
                        <div className="text-sm text-slate-900 tabular-nums">{p.conversions.toLocaleString("nb-NO")}</div>
                        <div>ordrer</div>
                      </div>
                      <div className="col-span-2 text-right text-xs text-slate-500">
                        <div className="text-sm text-slate-900 tabular-nums">{formatOreAsKr(p.revenue)}</div>
                        <div>omsetning</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* LLM deep-dive */}
          <Card>
            <div className="flex items-center justify-between mb-4">
              <div>
                <div className="text-sm font-semibold text-slate-900">LLM-plattformer — dypdykk</div>
                <div className="text-xs text-slate-500">Per AI-plattform: konv-rate vs Google Organic, topp-sider og referrer-fragmenter</div>
              </div>
            </div>
            {data.llmDeepDive.length === 0 ? (
              <div className="text-sm text-slate-500 py-6 text-center" data-testid="state-llm-empty">
                {t("trafikkKonvertering:ingenLlmTrafikkRegistrertI")}
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4" data-testid="list-llm-platforms">
                {data.llmDeepDive.map((p, idx) => (
                  <div key={`${p.platform}-${idx}`} className="border border-slate-200 rounded-md p-4" data-testid={`card-llm-${p.platform}`}>
                    <div className="flex items-baseline justify-between mb-3">
                      <div className="text-sm font-semibold text-slate-900" data-testid={`text-llm-platform-${p.platform}`}>{p.platform}</div>
                      <div className="text-xs text-slate-500">
                        {p.sessions.toLocaleString("nb-NO")} sesjoner
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 mb-3">
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-slate-500">Ordrer</div>
                        <div className="text-base font-semibold text-slate-900 tabular-nums">{p.conversions}</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-slate-500">Konv-rate</div>
                        <div className="text-base font-semibold text-slate-900 tabular-nums">{formatPct(p.conversionRate)}</div>
                        {p.vsOrganicConversionRate !== null && (
                          <div className={`text-[10px] tabular-nums ${p.vsOrganicConversionRate >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                            {p.vsOrganicConversionRate >= 0 ? "+" : ""}{p.vsOrganicConversionRate.toFixed(1).replace(".", ",")} pp vs organic
                          </div>
                        )}
                      </div>
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-slate-500">Omsetning</div>
                        <div className="text-base font-semibold text-slate-900 tabular-nums">{formatOreAsKr(p.revenue)}</div>
                      </div>
                    </div>
                    {p.topPages.length > 0 && (
                      <div className="border-t border-slate-100 pt-2 mt-2">
                        <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">Topp-sider</div>
                        <ul className="space-y-1" data-testid={`list-llm-pages-${p.platform}`}>
                          {p.topPages.map((tp, i) => (
                            <li key={`${tp.pageUrl}-${i}`} className="flex items-center justify-between text-xs gap-2">
                              <a
                                href={tp.pageUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-slate-700 truncate hover:text-violet-700 hover:underline"
                                title={tp.pageUrl}
                                data-testid={`link-llm-page-${p.platform}-${i}`}
                              >
                                {shortenUrl(tp.pageUrl)}
                              </a>
                              <span className="text-slate-500 tabular-nums whitespace-nowrap">
                                {tp.sessions} ses · {tp.conversions} ord · {formatOreAsKr(tp.revenue)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {p.topReferrerFragments.length > 0 && (
                      <div className="border-t border-slate-100 pt-2 mt-2">
                        <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">{t("trafikkKonvertering:spoersmaalsMoenster")} {p.platform}</div>
                        <ul className="space-y-1" data-testid={`list-llm-fragments-${p.platform}`}>
                          {p.topReferrerFragments.map((rf, i) => (
                            <li key={`${rf.fragment}-${i}`} className="flex items-center justify-between text-xs gap-2">
                              <span className="text-slate-700 truncate font-mono" title={rf.fragment}>{rf.fragment}</span>
                              <span className="text-slate-500 tabular-nums whitespace-nowrap">{rf.sessions} ses</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      )}
    </NerveShell>
  );
}
