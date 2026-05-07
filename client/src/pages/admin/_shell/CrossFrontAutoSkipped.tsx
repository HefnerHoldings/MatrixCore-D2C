// Task #1498 — Liste over kopier som auto-sync har hoppet over (typisk
// fordi kopien er manuelt redigert siden forrige push, jf. Task #1231).
// Endepunktet `/api/admin/cross-front/auto-skipped` returnerer rader med
// kilde-, kopi-, front- og tidsinfo. Filtrerbart på siste N dager + per
// front. Klikk på en rad åpner Article Hub / Kampanje-Hub med
// `#repush-audit-log`-anker så editor kan re-pushe manuelt.
import { Link } from "wouter";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, koblingerNav } from "./_shell";
import { fetchJson } from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.amber;

interface SkippedRow {
  id: string;
  createdAt: string | null;
  entityType: "article" | "ad_campaign";
  cloneId: string | null;
  cloneTitle: string | null;
  cloneSlug: string | null;
  frontId: string | null;
  frontName: string | null;
  sourceId: string | null;
  sourceTitle: string | null;
  reason: string | null;
  cloneUpdatedAt: string | null;
  lastAutoRepushedAt: string | null;
  deepLink: string | null;
}

interface FrontFacet {
  id: string;
  name: string;
  count: number;
}

interface SkippedResponse {
  rows: SkippedRow[];
  total: number;
  days: number;
  sinceDate: string;
  fronts: FrontFacet[];
}

const DAY_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 7, label: "Siste 7 dager" },
  { value: 30, label: "Siste 30 dager" },
  { value: 90, label: "Siste 90 dager" },
];

function formatWhen(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("nb-NO", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function describeReason(reason: string | null): string {
  if (reason === "local_edits_since_last_push") return "Manuelt redigert siden forrige push";
  if (reason === "source_paused") return "Kilden var pauset";
  if (!reason) return t("crossFrontAutoSkipped:ukjentAarsak");
  return reason;
}

function entityLabel(t: "article" | "ad_campaign"): string {
  return t === "article" ? "Artikkel" : "Kampanje";
}

export default function CrossFrontAutoSkipped() {
  const [days, setDays] = useState<number>(30);
  const [frontId, setFrontId] = useState<string | "">("");

  const params = new URLSearchParams();
  params.set("days", String(days));
  if (frontId) params.set("frontId", frontId);
  const url = `/api/admin/cross-front/auto-skipped?${params.toString()}`;

  const { data, isLoading, isError } = useQuery<SkippedResponse>({
    queryKey: [url],
    queryFn: () => fetchJson<SkippedResponse>(url),
    refetchInterval: 60_000,
  });

  const rows = data?.rows ?? [];
  const fronts = data?.fronts ?? [];

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Koblinger"
      pageCrumbs={["Koblinger", "Synk & feil", "Auto-sync hoppet over"]}
      pageTitle="Auto-sync hoppet over"
      pageSubtitle={t("crossFrontAutoSkipped:kopierSomHarDrevetBort")}
      nav={koblingerNav("auto-sync-hoppet-over")}
      accent={accent}
      activeHub="koblinger"
    >
      <Card
        title="Filter"
        subtitle={t("crossFrontAutoSkipped:velgTidsromOgFrontFor")}
      >
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1" data-testid="filter-days">
            {DAY_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setDays(opt.value)}
                className={`text-[12px] px-3 py-1.5 rounded border ${
                  days === opt.value
                    ? "border-amber-400 bg-amber-50 text-amber-900"
                    : "border-slate-200 text-slate-600 hover:border-slate-400"
                }`}
                data-testid={`button-days-${opt.value}`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <label className="text-[11px] text-slate-500" htmlFor="front-filter">Front</label>
            <select
              id="front-filter"
              value={frontId}
              onChange={(e) => setFrontId(e.target.value)}
              className="border border-slate-300 rounded px-2 py-1 text-[12px]"
              data-testid="select-front-filter"
            >
              <option value="">Alle fronter</option>
              {fronts.map((f) => (
                <option key={f.id} value={f.id} data-testid={`option-front-${f.id}`}>
                  {f.name} ({f.count})
                </option>
              ))}
            </select>
            {frontId && (
              <button
                type="button"
                onClick={() => setFrontId("")}
                className="text-[11px] text-slate-500 hover:text-slate-800 underline"
                data-testid="button-clear-front-filter"
              >
                Nullstill
              </button>
            )}
          </div>
        </div>
      </Card>

      <div className="mt-4">
        <Card
          title="Historikk"
          subtitle={
            data
              ? `${rows.length} hendelser i valgt periode (siden ${formatWhen(data.sinceDate)}).`
              : "Henter historikk…"
          }
        >
          {isLoading ? (
            <div className="text-[12px] text-slate-500" data-testid="text-skipped-loading">
              Laster historikk…
            </div>
          ) : isError ? (
            <div
              className="text-[12px] text-rose-700 bg-rose-50 border border-rose-100 rounded px-2 py-1"
              data-testid="text-skipped-error"
            >
              {t("crossFrontAutoSkipped:klarteIkkeAaHenteHistorikk")}
            </div>
          ) : rows.length === 0 ? (
            <div
              className="text-[12px] text-slate-500 bg-slate-50 border border-slate-100 rounded px-3 py-4 text-center"
              data-testid="text-skipped-empty"
            >
              Ingen kopier har blitt hoppet over i valgt periode. Auto-sync har holdt alle kopier i takt med kildene.
            </div>
          ) : (
            <div className="border border-slate-200 rounded overflow-hidden">
              <table className="w-full text-[12px]" data-testid="table-auto-skipped">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">Tidspunkt</th>
                    <th className="px-3 py-2 text-left font-medium">Type</th>
                    <th className="px-3 py-2 text-left font-medium">Kopi</th>
                    <th className="px-3 py-2 text-left font-medium">Kilde</th>
                    <th className="px-3 py-2 text-left font-medium">Front</th>
                    <th className="px-3 py-2 text-left font-medium">{t("crossFrontAutoSkipped:aarsak")}</th>
                    <th className="px-3 py-2 text-right font-medium">{t("crossFrontAutoSkipped:aapne")}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr
                      key={r.id}
                      className="border-t border-slate-100 hover:bg-amber-50/40"
                      data-testid={`row-skipped-${r.id}`}
                    >
                      <td className="px-3 py-2 text-slate-700 tabular-nums whitespace-nowrap">
                        <span data-testid={`text-skipped-when-${r.id}`}>{formatWhen(r.createdAt)}</span>
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        <span
                          className="inline-block text-[10px] uppercase tracking-wider px-1.5 py-0.5 border border-slate-200 rounded text-slate-600"
                          data-testid={`text-skipped-type-${r.id}`}
                        >
                          {entityLabel(r.entityType)}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-slate-800">
                        <div className="font-medium" data-testid={`text-skipped-clone-${r.id}`}>
                          {r.cloneTitle ?? <span className="text-slate-400 italic">Slettet kopi</span>}
                        </div>
                        {r.cloneSlug && (
                          <div className="text-[11px] text-slate-500 font-mono">{r.cloneSlug}</div>
                        )}
                      </td>
                      <td className="px-3 py-2 text-slate-700">
                        <span data-testid={`text-skipped-source-${r.id}`}>
                          {r.sourceTitle ?? <span className="text-slate-400 italic">Ukjent</span>}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-slate-700">
                        <span data-testid={`text-skipped-front-${r.id}`}>
                          {r.frontName ?? <span className="text-slate-400 italic">Global</span>}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        <span data-testid={`text-skipped-reason-${r.id}`}>{describeReason(r.reason)}</span>
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        {r.deepLink && r.cloneId ? (
                          <Link
                            href={r.deepLink}
                            className="text-[12px] text-amber-700 hover:text-amber-900 underline"
                            data-testid={`link-skipped-open-${r.id}`}
                          >
                            {t("crossFrontAutoSkipped:aapneKopi")}
                          </Link>
                        ) : (
                          <span className="text-slate-400 text-[11px]">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </NerveShell>
  );
}
