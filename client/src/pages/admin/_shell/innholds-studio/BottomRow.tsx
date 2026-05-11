import { useMemo } from "react";
import { useLocation } from "wouter";
import { Card, Bars, type NerveAccent } from "../_shell";
import { contentWindowLabel, type ContentWindowKey, type ContentPublishedThisWeekRow, type ContentTopPerformer, type ContentStats } from "@/hooks/useAdminApi";
import { StateNote, ErrorNote, dayLabels, formatNumber } from "./helpers";

export function BottomRow({
  accent,
  chartsWindow,
  publishedWeekQ,
  topPerformersQ,
  stats,
  goto,
}: {
  accent: NerveAccent;
  chartsWindow: ContentWindowKey;
  publishedWeekQ: {
    isLoading: boolean;
    isError: boolean;
    isSuccess: boolean;
    error: unknown;
    data: ContentPublishedThisWeekRow[] | undefined;
  };
  topPerformersQ: {
    isLoading: boolean;
    isError: boolean;
    isSuccess: boolean;
    error: unknown;
    data: ContentTopPerformer[] | undefined;
  };
  stats: ContentStats | undefined;
  goto: (id: string) => () => void;
}) {
  const [, navigate] = useLocation();
  const publishedWeekData = useMemo(() => {
    const rows = publishedWeekQ.data ?? [];
    return {
      counts: rows.map((r) => r.count),
      labels: rows.map((r) => dayLabels[r.day] ?? r.day),
      total: rows.reduce((acc, r) => acc + r.count, 0),
      highlight: rows.reduce(
        (bestIdx, r, i, arr) => (r.count > (arr[bestIdx]?.count ?? -1) ? i : bestIdx),
        0,
      ),
    };
  }, [publishedWeekQ.data]);

  return (
    <div className="grid grid-cols-3 gap-4">
      <Card
        title="Publisert i valgt vindu"
        subtitle={`Ekte data — ${contentWindowLabel(chartsWindow)}`}
        className="col-span-1"
      >
        {publishedWeekQ.isLoading && (
          <StateNote testId="state-week-loading">Henter ukens publiseringer…</StateNote>
        )}
        {publishedWeekQ.isError && (
          <ErrorNote
            testId="state-week-error"
            message={`Kunne ikke hente ukens publiseringer: ${(publishedWeekQ.error as Error).message}`}
          />
        )}
        {publishedWeekQ.isSuccess && publishedWeekData.total === 0 && (
          <div data-testid="state-week-empty" className="text-[12px] text-slate-500 px-3 py-3 bg-slate-50 border border-slate-100 rounded">
            {"Ingen publiseringer denne uka. Basert på siste 4 uker forventes ca."}{" "}
            <span className="font-semibold text-slate-700">
              {Math.max(1, Math.round((stats?.published ?? 0) / 52))}–{Math.max(2, Math.round((stats?.published ?? 0) / 26))} artikler
            </span>{" "}
            denne uka.
            <button
              type="button"
              onClick={goto("kalender")}
              className={`ml-2 text-[11px] ${accent.text} underline`}
              data-testid="btn-week-empty-cta"
            >
              {"Åpne kalender →"}
            </button>
          </div>
        )}
        {publishedWeekQ.isSuccess && publishedWeekData.total > 0 && (
          <>
            <div data-testid="chart-published-week">
              <Bars
                data={publishedWeekData.counts}
                color={accent.hex}
                labels={publishedWeekData.labels}
                height={140}
                highlight={publishedWeekData.highlight}
              />
            </div>
            <div className="text-[11px] text-slate-500 text-center mt-2">
              Total: <span className="font-semibold text-slate-800">{publishedWeekData.total} artikler</span>
            </div>
          </>
        )}
      </Card>
      <Card
        title="Topp-presterende innhold"
        subtitle={`${contentWindowLabel(chartsWindow).replace(/^siste /, "Siste ")} — etter visninger`}
        className="col-span-2"
        action={
          <button className={`text-[11px] ${accent.text}`} onClick={goto("art")}>
            {"Full rapport →"}
          </button>
        }
      >
        {topPerformersQ.isLoading && (
          <StateNote testId="state-top-loading">Henter topp-presterende…</StateNote>
        )}
        {topPerformersQ.isError && (
          <ErrorNote
            testId="state-top-error"
            message={`Kunne ikke hente topp-presterende: ${(topPerformersQ.error as Error).message}`}
          />
        )}
        {topPerformersQ.isSuccess && (topPerformersQ.data ?? []).length === 0 && (
          <StateNote testId="state-top-empty">
            {"For tidlig å rangere — første publiserte artikkel vil dukke opp her etter ~24 timer trafikk."}
          </StateNote>
        )}
        {topPerformersQ.isSuccess && (topPerformersQ.data ?? []).length > 0 && (
          <ul className="space-y-2.5">
            {(topPerformersQ.data ?? []).map((r, i) => (
              <li
                key={r.articleId}
                className="flex items-center gap-3 py-1 cursor-pointer hover:bg-slate-50 rounded px-1 -mx-1"
                onClick={() => navigate(`/admin/artikkel/${r.articleId}`)}
                data-testid={`row-top-performer-${r.articleId}`}
              >
                <div
                  className={`w-7 h-7 rounded ${accent.soft} ${accent.text} grid place-items-center text-[10px] font-bold shrink-0`}
                >
                  {i + 1}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-slate-800 truncate">{r.title}</div>
                  <div className="text-[10px] text-slate-500">/blogg/{r.slug}</div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] tabular-nums font-semibold" data-testid={`text-views-${r.articleId}`}>
                    {formatNumber(r.views7d)}
                  </div>
                  <div className={`text-[10px] ${accent.text}`} data-testid={`text-ctr-${r.articleId}`}>
                    {r.conversions7d > 0 ? `${r.conversions7d} konv. — ${r.ctr7d}%` : "0 konv."}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
