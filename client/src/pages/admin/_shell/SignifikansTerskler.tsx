// Task #1554 — Samlet superadmin-flate for "for lite data"-terskelen i
// LandingsBygger-signifikansen. Task #1547 lar superadmin justere
// terskelen pr front, men kun for fronten man har valgt i sesjonen.
// Denne siden viser global-terskel + alle per-front-overstyringer i
// én tabell, slik at superadmin kan se alle verdier side om side og
// endre/slette dem uten å bytte sesjons-front.
//
// Bruker eksisterende endepunkter:
//   GET   /api/admin/landing-page-significance
//   PATCH /api/admin/landing-page-significance
// (skriving er server-side begrenset til superadmin).

import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, innholdNav } from "./_shell";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAdminMe } from "@/hooks/useAdminMe";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.violet;

const MIN_VIEWS_LO = 10;
const MIN_VIEWS_HI = 100_000;
const MIN_VIEWS_DEFAULT = 100;

// Task #1564 — Tidsvindu superadmin kan velge for visningsstatistikken.
// Server validerer mot samme liste; ugyldige verdier faller tilbake til 30.
const STATS_DAYS_OPTIONS = [7, 30, 90] as const;
type StatsDays = (typeof STATS_DAYS_OPTIONS)[number];
const STATS_DAYS_DEFAULT: StatsDays = 30;

type FrontSegmentStats = {
  p50: number;
  p90: number;
  pages: number;
  totalViews: number;
};
type FrontStatsEntry = {
  perSegment: {
    anonymous: FrontSegmentStats;
    returning: FrontSegmentStats;
    subscriber: FrontSegmentStats;
  };
  totalPages: number;
  totalViews: number;
};
type FrontStats = { days: number; perFront: Record<string, FrontStatsEntry> } | null;

type LandingPageSignificanceConfig = {
  globalMinViews: number;
  perFront: Record<string, number>;
  resolved: number;
  sessionFrontId: string | null;
  updatedAt?: string;
  updatedBy?: string | null;
  frontStats?: FrontStats;
};

const SEGMENT_LABEL: Record<"anonymous" | "returning" | "subscriber", string> = {
  anonymous: "Anon",
  returning: "Ret",
  subscriber: "Sub",
};

function fmtNum(n: number): string {
  return n.toLocaleString("nb-NO");
}

interface FrontLite {
  id: string;
  slug: string;
  name: string;
  isActive?: boolean | null;
}

type SignificancePatch =
  | { globalMinViews: number }
  | { setFront: { frontId: string; minViews: number } }
  | { clearFrontId: string };

export default function SignifikansTerskler() {
  return (
    <NerveShell
      brand="matrixCORE"
      productName="Innhold"
      pageCrumbs={["Innhold", "Innstillinger", "Signifikans-terskler"]}
      pageTitle="Signifikans-terskler"
      pageSubtitle={"Administrer global og per-front terskel for når LandingsBygger rapporterer signifikans i stedet for «for lite data»."}
      nav={innholdNav("signifikans-terskler")}
      accent={accent}
      activeHub="innhold"
    >
      <ThresholdsCard />
    </NerveShell>
  );
}

function StatsDaysSelector({
  value,
  onChange,
  disabled,
}: {
  value: StatsDays;
  onChange: (next: StatsDays) => void;
  disabled?: boolean;
}) {
  return (
    <div
      className="flex items-center gap-2 text-[12px]"
      data-testid="group-stats-days"
    >
      <span className="text-slate-600">Tidsvindu for visningsstatistikk:</span>
      <div className="inline-flex rounded border border-slate-200 overflow-hidden">
        {STATS_DAYS_OPTIONS.map((opt) => {
          const active = opt === value;
          return (
            <button
              key={opt}
              type="button"
              onClick={() => onChange(opt)}
              disabled={disabled || active}
              className={[
                "px-3 py-1 text-[12px] font-mono uppercase tracking-wider transition-colors",
                active
                  ? "bg-violet-600 text-white"
                  : "bg-white text-slate-700 hover:bg-slate-50",
                "disabled:cursor-default",
              ].join(" ")}
              data-testid={`btn-stats-days-${opt}`}
              aria-pressed={active}
            >
              {opt} dager
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ThresholdsCard() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { toast } = useToast();
  const adminMe = useAdminMe();
  const isSuperadmin = adminMe.user?.frontId === null;

  // Task #1564 — superadmin velger 7/30/90 dager. Vinduet inngår i
  // queryKey slik at React Query cacher per periode, og sendes som
  // `?statsDays=` til både GET og PATCH slik at PATCH-svaret matcher.
  const [statsDays, setStatsDays] = useState<StatsDays>(STATS_DAYS_DEFAULT);

  const cfgQ = useQuery<LandingPageSignificanceConfig>({
    queryKey: ["admin", "landing-page-significance", statsDays] as const,
    queryFn: () =>
      fetchJson<LandingPageSignificanceConfig>(
        `/api/admin/landing-page-significance?statsDays=${statsDays}`,
      ),
  });

  const frontsQ = useQuery<FrontLite[]>({
    queryKey: ["admin", "fronts", "lite"] as const,
    queryFn: () => fetchJson<FrontLite[]>("/api/admin/fronts"),
  });

  const mutation = useMutation<LandingPageSignificanceConfig, Error, SignificancePatch>({
    mutationFn: async (patch) => {
      const res = await apiRequest(
        "PATCH",
        `/api/admin/landing-page-significance?statsDays=${statsDays}`,
        patch,
      );
      return (await res.json()) as LandingPageSignificanceConfig;
    },
    onSuccess: (next) => {
      qc.setQueryData(["admin", "landing-page-significance", statsDays], next);
      qc.invalidateQueries({ queryKey: ["admin", "landing-page-significance"] });
    },
    onError: (err) => {
      toast({
        title: "Kunne ikke lagre",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    },
  });

  const cfg = cfgQ.data ?? null;
  const fronts = frontsQ.data ?? [];
  const frontStats = cfg?.frontStats ?? null;

  const overrideRows = useMemo(() => {
    if (!cfg) return [] as { frontId: string; minViews: number; front: FrontLite | null; stats: FrontStatsEntry | null }[];
    return Object.entries(cfg.perFront)
      .map(([frontId, minViews]) => ({
        frontId,
        minViews,
        front: fronts.find((f) => f.id === frontId) ?? null,
        stats: frontStats?.perFront?.[frontId] ?? null,
      }))
      .sort((a, b) => {
        const an = a.front?.name ?? a.frontId;
        const bn = b.front?.name ?? b.frontId;
        return an.localeCompare(bn, "nb");
      });
  }, [cfg, fronts, frontStats]);

  const frontsWithoutOverride = useMemo(() => {
    if (!cfg) return [] as FrontLite[];
    return fronts
      .filter((f) => f.isActive !== false)
      .filter((f) => !Object.prototype.hasOwnProperty.call(cfg.perFront, f.id))
      .sort((a, b) => a.name.localeCompare(b.name, "nb"));
  }, [cfg, fronts]);

  const isLoading = cfgQ.isLoading || frontsQ.isLoading;
  const isError = cfgQ.isError || frontsQ.isError;

  const updatedAtLabel = cfg?.updatedAt
    ? new Date(cfg.updatedAt).toLocaleString("nb-NO")
    : "Aldri (bruker default)";

  const effectiveDays = frontStats?.days ?? statsDays;

  return (
    <>
      {!isSuperadmin && (
        <div
          className="mb-3 text-[12px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2"
          data-testid="banner-readonly"
        >
          {"Bare superadmin kan endre terskler. Du ser nåværende verdier i lese-modus."}
        </div>
      )}

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <StatsDaysSelector
          value={statsDays}
          onChange={setStatsDays}
          disabled={cfgQ.isFetching || mutation.isPending}
        />
        {cfgQ.isFetching && (
          <span className="text-[11px] text-slate-400" data-testid="text-stats-loading">
            Laster statistikk…
          </span>
        )}
      </div>

      <Card
        title="Global terskel"
        subtitle={"Brukes for fronter uten egen overstyring. Verdien gjelder også når en admin er på «alle fronter»-konteksten."}
      >
        {isLoading ? (
          <div className="text-[12px] text-slate-500" data-testid="text-loading-global">
            Laster…
          </div>
        ) : isError || !cfg ? (
          <div
            className="text-[12px] text-rose-700 bg-rose-50 border border-rose-100 rounded px-2 py-1"
            data-testid="text-error-global"
          >
            {"Klarte ikke å hente konfig."}
          </div>
        ) : (
          <ThresholdEditor
            label={"Min visninger pr segment før vi rapporterer signifikans"}
            value={cfg.globalMinViews}
            isSuperadmin={isSuperadmin}
            isSaving={mutation.isPending}
            onSave={(minViews) => mutation.mutate({ globalMinViews: minViews })}
            testIdPrefix="global"
          />
        )}
        <div
          className="mt-3 text-[11px] text-slate-500"
          data-testid="text-global-meta"
        >
          Sist endret: {updatedAtLabel}
          {cfg?.updatedBy ? ` av ${cfg.updatedBy}` : ""}
        </div>
      </Card>

      <div className="mt-4">
        <Card
          title="Per-front overstyringer"
          subtitle={t("signifikansTerskler.fronterSomHarEgenTerskel", { frontStatsdays30: effectiveDays })}
        >
          {isLoading ? (
            <div className="text-[12px] text-slate-500" data-testid="text-loading-overrides">
              Laster…
            </div>
          ) : (
            <div className="border border-slate-200 rounded overflow-hidden">
              <table className="w-full text-[12px]" data-testid="table-overrides">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">Front</th>
                    <th className="px-3 py-2 text-left font-medium">Slug / id</th>
                    <th className="px-3 py-2 text-left font-medium">Min N</th>
                    <th
                      className="px-3 py-2 text-left font-medium"
                      title={`Median (p50) og p90 av visninger pr segment de siste ${effectiveDays} dagene, beregnet pr landings-side på denne fronten.`}
                    >
                      Visn p50 / p90 pr segment ({effectiveDays}d)
                    </th>
                    <th className="px-3 py-2 text-right font-medium">Handlinger</th>
                  </tr>
                </thead>
                <tbody>
                  {overrideRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-3 py-4 text-center text-slate-500"
                        data-testid="text-no-overrides"
                      >
                        Ingen per-front-overstyringer satt. Alle fronter bruker
                        global-terskelen ({cfg?.globalMinViews ?? MIN_VIEWS_DEFAULT}).
                      </td>
                    </tr>
                  ) : (
                    overrideRows.map((row) => (
                      <tr
                        key={row.frontId}
                        className="border-t border-slate-100"
                        data-testid={`row-override-${row.frontId}`}
                      >
                        <td className="px-3 py-2 text-slate-700">
                          {row.front?.name ?? <span className="italic text-slate-500">(ukjent front)</span>}
                        </td>
                        <td className="px-3 py-2 text-slate-500 font-mono text-[11px]">
                          {row.front?.slug ?? row.frontId}
                        </td>
                        <td className="px-3 py-2">
                          <ThresholdEditor
                            label=""
                            value={row.minViews}
                            isSuperadmin={isSuperadmin}
                            isSaving={mutation.isPending}
                            onSave={(minViews) =>
                              mutation.mutate({ setFront: { frontId: row.frontId, minViews } })
                            }
                            testIdPrefix={`override-${row.frontId}`}
                            inline
                          />
                        </td>
                        <td className="px-3 py-2">
                          <SegmentStatsCells
                            stats={row.stats}
                            minViews={row.minViews}
                            testIdPrefix={`override-${row.frontId}`}
                            days={effectiveDays}
                          />
                        </td>
                        <td className="px-3 py-2 text-right">
                          {isSuperadmin ? (
                            <button
                              type="button"
                              onClick={() => mutation.mutate({ clearFrontId: row.frontId })}
                              disabled={mutation.isPending}
                              className="text-[11px] font-mono uppercase tracking-wider px-2 py-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                              title={t("signifikansTerskler.fallTilbakeTilGlobaltCfgglobalminviewsmin", { cfgglobalMinViewsMIN: cfg?.globalMinViews ?? MIN_VIEWS_DEFAULT })}
                              data-testid={`btn-clear-${row.frontId}`}
                            >
                              Bruk globalt
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <div className="mt-4">
        <Card
          title="Fronter uten overstyring (bruker global-terskel)"
          subtitle={t("signifikansTerskler.aktiveFronterSomFallerTilbake", { cfgglobalMinViewsMIN: cfg?.globalMinViews ?? MIN_VIEWS_DEFAULT, frontStatsdays30: effectiveDays })}
        >
          {isLoading ? (
            <div className="text-[12px] text-slate-500" data-testid="text-loading-without-overrides">
              Laster…
            </div>
          ) : frontsWithoutOverride.length === 0 ? (
            <div className="text-[12px] text-slate-500" data-testid="text-all-fronts-have-override">
              Alle aktive fronter har egen overstyring.
            </div>
          ) : (
            <div className="border border-slate-200 rounded overflow-hidden">
              <table className="w-full text-[12px]" data-testid="table-without-overrides">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">Front</th>
                    <th className="px-3 py-2 text-left font-medium">Slug / id</th>
                    <th className="px-3 py-2 text-left font-medium">Visn p50 / p90 pr segment ({effectiveDays}d)</th>
                    {isSuperadmin && (
                      <th className="px-3 py-2 text-right font-medium">Handlinger</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {frontsWithoutOverride.map((f) => {
                    const stats = frontStats?.perFront?.[f.id] ?? null;
                    return (
                      <tr
                        key={f.id}
                        className="border-t border-slate-100"
                        data-testid={`row-no-override-${f.id}`}
                      >
                        <td className="px-3 py-2 text-slate-700">{f.name}</td>
                        <td className="px-3 py-2 text-slate-500 font-mono text-[11px]">{f.slug}</td>
                        <td className="px-3 py-2">
                          <SegmentStatsCells
                            stats={stats}
                            minViews={cfg?.globalMinViews ?? MIN_VIEWS_DEFAULT}
                            testIdPrefix={`no-override-${f.id}`}
                            days={effectiveDays}
                          />
                        </td>
                        {isSuperadmin && (
                          <td className="px-3 py-2 text-right">
                            <SuggestThresholdButton
                              stats={stats}
                              currentGlobal={cfg?.globalMinViews ?? MIN_VIEWS_DEFAULT}
                              isSaving={mutation.isPending}
                              onApply={(minViews) =>
                                mutation.mutate({ setFront: { frontId: f.id, minViews } })
                              }
                              testIdPrefix={`no-override-${f.id}`}
                            />
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {isSuperadmin && (
        <div className="mt-4">
          <Card
            title="Legg til ny per-front-overstyring"
            subtitle={"Velg en front og sett en egen terskel. Lagres umiddelbart."}
          >
            {frontsWithoutOverride.length === 0 ? (
              <div className="text-[12px] text-slate-500" data-testid="text-no-front-candidates">
                Alle aktive fronter har allerede en overstyring.
              </div>
            ) : (
              <AddOverrideForm
                fronts={frontsWithoutOverride}
                globalDefault={cfg?.globalMinViews ?? MIN_VIEWS_DEFAULT}
                isSaving={mutation.isPending}
                onAdd={(frontId, minViews) =>
                  mutation.mutate({ setFront: { frontId, minViews } })
                }
              />
            )}
          </Card>
        </div>
      )}
    </>
  );
}

function ThresholdEditor({
  label,
  value,
  isSuperadmin,
  isSaving,
  onSave,
  testIdPrefix,
  inline = false,
}: {
  label: string;
  value: number;
  isSuperadmin: boolean;
  isSaving: boolean;
  onSave: (minViews: number) => void;
  testIdPrefix: string;
  inline?: boolean;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string>(String(value));
  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const parsed = Number(draft);
  const validNumber =
    Number.isFinite(parsed) &&
    Number.isInteger(parsed) &&
    parsed >= MIN_VIEWS_LO &&
    parsed <= MIN_VIEWS_HI;
  const isDirty = validNumber && parsed !== value;

  return (
    <div className={inline ? "flex items-center gap-2" : "flex flex-col gap-2 max-w-md"}>
      {label && !inline && (
        <span className="text-[11px] font-medium text-slate-700">{label}</span>
      )}
      <div className="flex items-center gap-2">
        <input
          type="number"
          inputMode="numeric"
          min={MIN_VIEWS_LO}
          max={MIN_VIEWS_HI}
          step={10}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={!isSuperadmin || isSaving}
          className="w-24 text-[13px] border border-slate-300 rounded px-2 py-1 bg-white focus:outline-none focus:ring-1 focus:ring-violet-500 tabular-nums disabled:bg-slate-50 disabled:text-slate-500"
          data-testid={`input-${testIdPrefix}`}
        />
        {isSuperadmin && (
          <button
            type="button"
            onClick={() => validNumber && onSave(parsed)}
            disabled={!isDirty || isSaving}
            className="text-[11px] font-mono uppercase tracking-wider px-2 py-1 rounded border border-violet-300 text-violet-700 hover:bg-violet-50 disabled:opacity-40 disabled:cursor-not-allowed"
            data-testid={`btn-save-${testIdPrefix}`}
          >
            {"Lagre"}
          </button>
        )}
      </div>
      {!validNumber && (
        <span
          className="text-[11px] text-rose-600"
          data-testid={`text-invalid-${testIdPrefix}`}
        >
          {t("signifikansTerskler.maaVaereHeltall", { lo: MIN_VIEWS_LO, hi: MIN_VIEWS_HI.toLocaleString("nb-NO") })}
        </span>
      )}
    </div>
  );
}

function SegmentStatsCells({
  stats,
  minViews,
  testIdPrefix,
  days,
}: {
  stats: FrontStatsEntry | null;
  minViews: number;
  testIdPrefix: string;
  days: number;
}) {
  if (!stats || stats.totalPages === 0) {
    return (
      <span
        className="text-[11px] text-slate-400"
        data-testid={`stats-empty-${testIdPrefix}`}
      >
        Ingen visninger siste {days}d
      </span>
    );
  }
  const segs: ("anonymous" | "returning" | "subscriber")[] = ["anonymous", "returning", "subscriber"];
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] tabular-nums">
      {segs.map((s) => {
        const seg = stats.perSegment[s];
        if (seg.pages === 0) {
          return (
            <span
              key={s}
              className="text-slate-400"
              data-testid={`stats-${s}-${testIdPrefix}`}
            >
              {SEGMENT_LABEL[s]}: —
            </span>
          );
        }
        const p50Below = seg.p50 < minViews;
        const p90Below = seg.p90 < minViews;
        return (
          <span
            key={s}
            className="text-slate-700"
            data-testid={`stats-${s}-${testIdPrefix}`}
            title={`${seg.pages} side(r), ${fmtNum(seg.totalViews)} visn. totalt`}
          >
            <span className="text-slate-500">{SEGMENT_LABEL[s]}:</span>{" "}
            <span className={p50Below ? "text-amber-700" : ""}>{fmtNum(seg.p50)}</span>
            <span className="text-slate-400"> / </span>
            <span className={p90Below ? "text-amber-700" : ""}>{fmtNum(seg.p90)}</span>
          </span>
        );
      })}
    </div>
  );
}

// Foreslå en faktabasert terskel: median p50 av segmentene som faktisk
// har trafikk. Lar superadmin sette overstyring med ett klikk i stedet
// for å gjette tall manuelt.
function suggestThreshold(stats: FrontStatsEntry | null): number | null {
  if (!stats) return null;
  const vals = (["anonymous", "returning", "subscriber"] as const)
    .map((s) => stats.perSegment[s])
    .filter((seg) => seg.pages > 0)
    .map((seg) => seg.p50);
  if (vals.length === 0) return null;
  vals.sort((a, b) => a - b);
  const mid = Math.floor(vals.length / 2);
  const median = vals.length % 2 === 0 ? (vals[mid - 1] + vals[mid]) / 2 : vals[mid];
  const rounded = Math.max(MIN_VIEWS_LO, Math.min(MIN_VIEWS_HI, Math.round(median)));
  return rounded;
}

function SuggestThresholdButton({
  stats,
  currentGlobal,
  isSaving,
  onApply,
  testIdPrefix,
}: {
  stats: FrontStatsEntry | null;
  currentGlobal: number;
  isSaving: boolean;
  onApply: (minViews: number) => void;
  testIdPrefix: string;
}) {
  const { t } = useTranslation();
  const suggested = suggestThreshold(stats);
  if (suggested === null || suggested === currentGlobal) {
    return <span className="text-[11px] text-slate-400">—</span>;
  }
  return (
    <button
      type="button"
      onClick={() => onApply(suggested)}
      disabled={isSaving}
      className="text-[11px] font-mono uppercase tracking-wider px-2 py-1 rounded border border-violet-300 text-violet-700 hover:bg-violet-50 disabled:opacity-40"
      title={t("signifikansTerskler.settOverstyringTilFmtnumsuggestedMedian", { fmtNumsuggested: fmtNum(suggested) })}
      data-testid={`btn-suggest-${testIdPrefix}`}
    >
      Sett {fmtNum(suggested)}
    </button>
  );
}

function AddOverrideForm({
  fronts,
  globalDefault,
  isSaving,
  onAdd,
}: {
  fronts: FrontLite[];
  globalDefault: number;
  isSaving: boolean;
  onAdd: (frontId: string, minViews: number) => void;
}) {
  const { t } = useTranslation();
  const [frontId, setFrontId] = useState<string>(fronts[0]?.id ?? "");
  const [draft, setDraft] = useState<string>(String(globalDefault));

  useEffect(() => {
    if (!frontId && fronts.length > 0) setFrontId(fronts[0].id);
  }, [fronts, frontId]);

  const parsed = Number(draft);
  const validNumber =
    Number.isFinite(parsed) &&
    Number.isInteger(parsed) &&
    parsed >= MIN_VIEWS_LO &&
    parsed <= MIN_VIEWS_HI;
  const canSubmit = !!frontId && validNumber && !isSaving;

  return (
    <div className="flex flex-wrap items-end gap-3" data-testid="form-add-override">
      <label className="flex flex-col gap-1">
        <span className="text-[11px] font-medium text-slate-700">Front</span>
        <select
          value={frontId}
          onChange={(e) => setFrontId(e.target.value)}
          className="border border-slate-300 rounded px-2 py-1 text-[13px] bg-white min-w-[200px]"
          data-testid="select-add-front"
        >
          {fronts.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name} ({f.slug})
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-[11px] font-medium text-slate-700">Min N</span>
        <input
          type="number"
          inputMode="numeric"
          min={MIN_VIEWS_LO}
          max={MIN_VIEWS_HI}
          step={10}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="w-24 border border-slate-300 rounded px-2 py-1 text-[13px] tabular-nums"
          data-testid="input-add-min-views"
        />
      </label>
      <button
        type="button"
        onClick={() => canSubmit && onAdd(frontId, parsed)}
        disabled={!canSubmit}
        className="text-[12px] px-3 py-1.5 bg-violet-600 text-white rounded hover:bg-violet-700 disabled:opacity-40 disabled:cursor-not-allowed"
        data-testid="btn-add-override"
      >
        {isSaving ? "Lagrer…" : "Legg til overstyring"}
      </button>
      {!validNumber && (
        <span
          className="text-[11px] text-rose-600 self-center"
          data-testid="text-add-invalid"
        >
          {t("signifikansTerskler.minNMaaVaere", { lo: MIN_VIEWS_LO, hi: MIN_VIEWS_HI.toLocaleString("nb-NO") })}
        </span>
      )}
    </div>
  );
}
