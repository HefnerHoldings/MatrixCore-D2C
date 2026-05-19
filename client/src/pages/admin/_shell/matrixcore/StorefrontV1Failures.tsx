// Task #590 — MatrixCore → Drift: siste storefront-v1 skrivefeil.
//
// Lister de siste skrivefeilene fra `/api/storefront/v1/checkout/submit`,
// `/consent` og `/reviews`. Driftet av `recordStorefrontV1WriteFailure`
// som handlerne i `server/routes/storefront-v1.ts` kaller når en skriving
// feiler. On-call bruker dette til å spotte en kolonne-rename eller
// fraud-engine-regresjon uten å re-kjøre integrasjons-testen mot
// ekte Postgres.
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ACCENTS, NerveShell, Card, matrixcoreNav } from "../shared/_shell";
import { fetchJson } from "@/hooks/useAdminApi";

const accent = ACCENTS.amber;

interface FailureRow {
  id: string;
  occurredAt: string;
  route: string;
  frontSlug: string | null;
  sqlState: string | null;
  httpStatus: string | null;
  reason: string;
}

interface FailuresResponse {
  failures: FailureRow[];
  fetchedAt: string;
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("nb-NO");
}

function shortRoute(route: string): string {
  return route.replace("/api/storefront/v1", "");
}

export default function StorefrontV1Failures() {
  const { t } = useTranslation();
  const failuresQ = useQuery({
    queryKey: ["/api/admin/storefront-v1/failures"],
    queryFn: () => fetchJson<FailuresResponse>("/api/admin/storefront-v1/failures?limit=100"),
    refetchInterval: 15_000,
  });

  const data = failuresQ.data;

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Drift-konsoll"
      pageCrumbs={["matrixCORE", "Drift-konsoll", "Storefront-v1 skrivefeil"]}
      pageTitle="Storefront-v1 skrivefeil"
      pageSubtitle="Siste 100 skrivefeil fra checkout/submit, consent og reviews. Polles automatisk hvert 15. sekund."
      nav={matrixcoreNav("storefront-v1-failures")}
      accent={accent}
      activeHub="matrixcore"
    >
      <Card
        title="Siste skrivefeil"
        subtitle={t("storefrontV1Failures.subtitle")}
      >
        {failuresQ.isLoading && !data ? (
          <div
            className="text-[12px] text-slate-500"
            data-testid="text-failures-loading"
          >
            Laster feil-loggen…
          </div>
        ) : failuresQ.isError ? (
          <div
            className="text-[12px] text-rose-700 bg-rose-50 border border-rose-100 rounded px-2 py-1"
            data-testid="text-failures-error"
          >
            {t("storefrontV1Failures.errorLoading")}
          </div>
        ) : data && data.failures.length === 0 ? (
          <div
            className="text-[12px] text-emerald-700 bg-emerald-50 border border-emerald-100 rounded px-2 py-1"
            data-testid="text-failures-empty"
          >
            Ingen registrerte skrivefeil. Storefront-v1 skriver gjennom uten problemer.
          </div>
        ) : data ? (
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]" data-testid="table-failures">
              <thead className="text-left text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-2 pr-3 font-medium">Tidspunkt</th>
                  <th className="py-2 pr-3 font-medium">Rute</th>
                  <th className="py-2 pr-3 font-medium">Front</th>
                  <th className="py-2 pr-3 font-medium">HTTP</th>
                  <th className="py-2 pr-3 font-medium">SQLSTATE</th>
                  <th className="py-2 font-medium">{t("storefrontV1Failures.reason")}</th>
                </tr>
              </thead>
              <tbody>
                {data.failures.map((row) => (
                  <tr
                    key={row.id}
                    className="border-b border-slate-100 align-top"
                    data-testid={`row-failure-${row.id}`}
                  >
                    <td className="py-2 pr-3 tabular-nums whitespace-nowrap text-slate-700">
                      {formatTime(row.occurredAt)}
                    </td>
                    <td className="py-2 pr-3 font-mono text-slate-800">
                      {shortRoute(row.route)}
                    </td>
                    <td className="py-2 pr-3 text-slate-700">{row.frontSlug ?? "—"}</td>
                    <td className="py-2 pr-3 tabular-nums text-slate-700">
                      {row.httpStatus ?? "—"}
                    </td>
                    <td className="py-2 pr-3 font-mono text-slate-700">
                      {row.sqlState ?? "—"}
                    </td>
                    <td className="py-2 text-slate-800 break-all">{row.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {data ? (
          <div className="mt-3 flex items-center justify-between text-[11px] text-slate-500">
            <span data-testid="text-failures-fetched-at">
              Hentet: {formatTime(data.fetchedAt)}
            </span>
            <button
              type="button"
              onClick={() => failuresQ.refetch()}
              disabled={failuresQ.isFetching}
              className="text-[12px] px-3 py-1.5 border border-slate-300 text-slate-700 hover:bg-slate-50 rounded disabled:opacity-50"
              data-testid="button-refresh-failures"
            >
              {failuresQ.isFetching ? t("storefrontV1Failures.refreshing") : t("storefrontV1Failures.refreshNow")}
            </button>
          </div>
        ) : null}
      </Card>
    </NerveShell>
  );
}
