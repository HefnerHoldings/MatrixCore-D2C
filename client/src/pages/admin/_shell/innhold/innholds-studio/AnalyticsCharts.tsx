import { useMemo } from "react";
import { Link } from "wouter";
import { Card, LineChart, Donut, type NerveAccent } from "../../shared/_shell";
import { contentWindowLabel, type ContentWindowKey, type ContentVolumePoint, type ContentTypeRow } from "@/hooks/useAdminApi";
import { StateNote, ErrorNote, mndShort, donutPalette } from "./helpers";
import i18n from "@/i18n";

// Task #2088 — felles tom-tilstand for studio-charts. Viser et kort
// forklarings-avsnitt + CTA-link slik at brukeren har en neste-handling
// i stedet for bare en tørr «ingen data».
export function EmptyChartState({
  testId,
  message,
  ctaHref,
  ctaLabel,
  accent,
}: {
  testId: string;
  message: string;
  ctaHref: string;
  ctaLabel: string;
  accent: NerveAccent;
}) {
  return (
    <div
      className="text-[12px] text-slate-600 px-3 py-4 bg-slate-50 border border-slate-100 rounded text-center"
      data-testid={testId}
    >
      <div>{message}</div>
      <Link
        href={ctaHref}
        className={`inline-block mt-2 text-[12px] font-medium ${accent.text} underline`}
        data-testid={`${testId}-cta`}
      >
        {ctaLabel} →
      </Link>
    </div>
  );
}

export function ChartsWindowSelector({
  accent,
  value,
  onChange,
}: {
  accent: NerveAccent;
  value: ContentWindowKey;
  onChange: (v: ContentWindowKey) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-1" data-testid="bar-charts-window">
      <div className="text-[11px] tracking-wider uppercase text-slate-500 font-semibold">
        Analyse-vindu
      </div>
      <div className="inline-flex items-center gap-1 bg-slate-100 rounded-md p-0.5">
        {(["7d", "30d", "90d", "12mnd"] as const).map((opt) => {
          const active = value === opt;
          return (
            <button
              key={opt}
              type="button"
              onClick={() => onChange(opt)}
              className={`text-[11px] px-2.5 py-1 rounded transition-colors ${
                active ? `${accent.bg} text-white shadow-sm` : "text-slate-600 hover:bg-white"
              }`}
              aria-pressed={active}
              data-testid={`btn-charts-window-${opt}`}
            >
              {opt === "12mnd" ? "12 mnd" : opt}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function VolumeAndTypesRow({
  accent,
  chartsWindow,
  volumeQ,
  typesQ,
}: {
  accent: NerveAccent;
  chartsWindow: ContentWindowKey;
  volumeQ: {
    isLoading: boolean;
    isError: boolean;
    isSuccess: boolean;
    error: unknown;
    data: ContentVolumePoint[] | undefined;
  };
  typesQ: {
    isLoading: boolean;
    isError: boolean;
    isSuccess: boolean;
    error: unknown;
    data: ContentTypeRow[] | undefined;
  };
}) {
  const volumeChart = useMemo(() => {
    const rows = volumeQ.data ?? [];
    const generatedTotal = rows.reduce((acc, r) => acc + r.generated, 0);
    const publishedTotal = rows.reduce((acc, r) => acc + r.published, 0);
    return {
      generated: rows.map((r) => r.generated),
      published: rows.map((r) => r.published),
      labels: rows.map((r) => {
        if (r.month.length === 10) {
          return r.month.slice(8, 10).replace(/^0/, "");
        }
        const monthIdx = parseInt(r.month.slice(5, 7), 10) - 1;
        return mndShort[monthIdx] ?? r.month.slice(5, 7);
      }),
      generatedTotal,
      publishedTotal,
      total: generatedTotal + publishedTotal,
    };
  }, [volumeQ.data]);

  const volumeForecast = useMemo(() => {
    const rows = volumeQ.data ?? [];
    const recent = rows.slice(-6).map((r) => r.generated).filter((v) => v > 0);
    if (recent.length === 0) return null;
    return Math.round(recent.reduce((a, b) => a + b, 0) / recent.length);
  }, [volumeQ.data]);

  const typesData = useMemo(() => {
    const rows = typesQ.data ?? [];
    const total = rows.reduce((acc, r) => acc + r.count, 0);
    const top = rows.slice(0, 6);
    const restCount = rows.slice(6).reduce((acc, r) => acc + r.count, 0);
    const display = restCount > 0 ? [...top, { type: "_other", label: "Andre", count: restCount }] : top;
    const topShare = total > 0 && rows.length > 0 ? Math.round((rows[0].count / total) * 100) : 0;
    return { rows: display, total, topShare, topLabel: rows[0]?.label ?? "" };
  }, [typesQ.data]);

  return (
    <div className="grid grid-cols-3 gap-4">
      <Card
        title="Generering-volum"
        subtitle={
          volumeQ.isSuccess
            ? `${contentWindowLabel(chartsWindow).replace(/^siste /, "Siste ")} — ${volumeChart.generatedTotal} generert, ${volumeChart.publishedTotal} publisert`
            : contentWindowLabel(chartsWindow).replace(/^siste /, "Siste ")
        }
        className="col-span-2"
        action={
          <div className="flex gap-3 text-[11px] text-slate-500">
            <span className="flex items-center gap-1">
              <span className={`w-2 h-2 rounded-full ${accent.bg}`} />
              Generert
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-slate-300" />
              Publisert
            </span>
          </div>
        }
      >
        {volumeQ.isLoading && <StateNote testId="state-volume-loading">Henter volum-data…</StateNote>}
        {volumeQ.isError && (
          <ErrorNote
            testId="state-volume-error"
            message={`Kunne ikke hente volum-data: ${(volumeQ.error as Error).message}`}
          />
        )}
        {volumeQ.isSuccess && volumeChart.total === 0 && (
          <EmptyChartState
            testId="state-volume-empty"
            accent={accent}
            message={i18n.t("adminI18n.analyticsCharts.ingenHistorikk", "Ingen historikk ennå — anslår ~5 artikler/mnd basert på publiseringskadens. Start en pipeline for å fylle på data.")}
            ctaHref="/admin/innhold/auto"
            ctaLabel={i18n.t("adminI18n.analyticsCharts.ctaInnholdsAutomatikk", "Åpne Innholds-automatikk")}
          />
        )}
        {volumeQ.isSuccess && volumeChart.total > 0 && (
          <div data-testid="chart-volume">
            <LineChart
              series={volumeChart.generated}
              previousSeries={volumeChart.published}
              color={accent.hex}
              previousColor="#CBD5E1"
              labels={volumeChart.labels}
            />
            {volumeForecast !== null && (
              <div className="text-[11px] text-slate-500 mt-2" data-testid="text-volume-forecast">
                Anslag neste mnd: <span className="font-semibold text-slate-700">{volumeForecast}</span>{" "}
                artikler (snitt av siste perioder)
              </div>
            )}
          </div>
        )}
      </Card>
      <Card
        title="Innholds-typer"
        subtitle={
          typesQ.isSuccess
            ? `${typesData.total} artikler i ${(typesQ.data ?? []).length} kategorier`
            : "Henter…"
        }
      >
        {typesQ.isLoading && <StateNote testId="state-types-loading">Henter type-fordeling…</StateNote>}
        {typesQ.isError && (
          <ErrorNote
            testId="state-types-error"
            message={`Kunne ikke hente type-fordeling: ${(typesQ.error as Error).message}`}
          />
        )}
        {typesQ.isSuccess && typesData.total === 0 && (
          <EmptyChartState
            testId="state-types-empty"
            accent={accent}
            message={i18n.t("adminI18n.analyticsCharts.ingenKategoriData", "Ingen kategorisert data ennå — første kategori får 100 % andel. Opprett kategorier eller publiser en artikkel for å fylle fordelingen.")}
            ctaHref="/admin/innhold/art"
            ctaLabel={i18n.t("adminI18n.analyticsCharts.ctaArtikler", "Åpne Artikler")}
          />
        )}
        {typesQ.isSuccess && typesData.total > 0 && (
          <>
            <div className="flex justify-center" data-testid="chart-types">
              <Donut
                value={typesData.topShare}
                label={`${typesData.topShare}%`}
                sub={typesData.topLabel.toUpperCase()}
                color={accent.hex}
              />
            </div>
            <ul className="text-[12px] mt-3 space-y-1.5">
              {typesData.rows.map((s, i) => (
                <li
                  key={s.type}
                  className="flex items-center justify-between"
                  data-testid={`type-row-${s.type}`}
                >
                  <span className="flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full ${donutPalette[i % donutPalette.length]}`} />
                    {s.label}
                  </span>
                  <span className="text-slate-500 tabular-nums">{s.count}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
    </div>
  );
}
