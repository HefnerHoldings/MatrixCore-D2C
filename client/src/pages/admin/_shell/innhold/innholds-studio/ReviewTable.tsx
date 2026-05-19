import { Card, StatusPill, type NerveAccent } from "../../shared/_shell";
import type { ArticleSummary, ContentAutoFillRecentDto } from "@/hooks/useAdminApi";
import { formatRelative } from "@/hooks/useAdminApi";
import { StateNote, ErrorNote, reviewStatus } from "./helpers";
import i18n from "@/i18n";

export function ReviewTable({
  accent,
  articles,
  isLoading,
  isError,
  isSuccess,
  error,
  autoFillRecent,
  goto,
}: {
  accent: NerveAccent;
  articles: ArticleSummary[];
  isLoading: boolean;
  isError: boolean;
  isSuccess: boolean;
  error: unknown;
  autoFillRecent: ContentAutoFillRecentDto | undefined;
  goto: (id: string) => () => void;
}) {
  return (
    <Card
      title="Til review"
      subtitle={isSuccess ? `${articles.length} utkast (status: draft)` : "Henter…"}
      action={
        <button className={`text-[11px] ${accent.text}`} onClick={goto("review")}>
          Tildel alle →
        </button>
      }
    >
      {isLoading && <StateNote testId="state-review-loading">Henter utkast…</StateNote>}
      {isError && (
        <ErrorNote
          testId="state-review-error"
          message={`Kunne ikke hente utkast: ${(error as Error).message}`}
        />
      )}
      {isSuccess && articles.length === 0 && (
        <StateNote testId="state-review-empty">
          {i18n.t("adminI18n.reviewTable.koenTom", "Køen er tom — auto-tildelingen har sannsynligvis fordelt alt. Generer nytt innhold for å fylle på.")}
        </StateNote>
      )}
      {isSuccess && articles.length > 0 && (
        <table className="w-full text-sm">
          <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
            <tr>
              <th className="text-left py-2">Tittel</th>
              <th className="text-left">Status</th>
              <th className="text-right">AI-kvalitet</th>
              <th className="text-right">SEO-score</th>
              <th className="text-right">Sist endret</th>
              <th className="text-right">Handling</th>
            </tr>
          </thead>
          <tbody>
            {articles.map((r) => {
              const status = reviewStatus(r);
              const ai = r.aiQualityScore;
              const seo = r.seoScore;
              const autoEntry = autoFillRecent?.byArticleId?.[r.id];
              const isAutoFilled = !!autoEntry;
              const autoLabel =
                autoEntry?.source === "cluster_gap"
                  ? "Auto · Cluster-gap"
                  : autoEntry?.source === "seasonal"
                    ? "Auto · Sesong"
                    : "Auto · SEO-gap";
              return (
                <tr
                  key={r.id}
                  className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50/60"
                  onClick={goto("review")}
                  data-testid={`row-review-${r.id}`}
                >
                  <td className="py-2.5 font-medium text-slate-800 max-w-md truncate">
                    <span>{r.title}</span>
                    {isAutoFilled && (
                      <span
                        className="ml-2 align-middle text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200"
                        data-testid={`badge-autosuggested-review-${r.id}`}
                        title={autoEntry?.reason || i18n.t("adminI18n.reviewTable.autoForeslatt", "Auto-foreslått fra SEO-radar / cluster-gap")}
                      >
                        {autoLabel}
                      </span>
                    )}
                  </td>
                  <td>
                    <StatusPill tone={status.tone}>{status.label}</StatusPill>
                  </td>
                  <td className="text-right">
                    {ai === null || ai === undefined ? (
                      <span className="text-slate-400 text-[11px]">—</span>
                    ) : (
                      <span
                        className={`tabular-nums font-semibold ${ai >= 90 ? "text-emerald-600" : ai >= 80 ? "text-amber-600" : "text-rose-600"}`}
                      >
                        {ai}%
                      </span>
                    )}
                  </td>
                  <td className="text-right tabular-nums text-slate-600">
                    {seo === null || seo === undefined ? "—" : `${seo}/100`}
                  </td>
                  <td className="text-right text-[11px] text-slate-500">{formatRelative(r.updatedAt)}</td>
                  <td className="text-right">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                      }}
                      className={`text-[10px] ${accent.bg} text-white px-2 py-1 rounded`}
                      data-testid={`btn-tildel-${r.id}`}
                    >
                      Tildel
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Card>
  );
}
