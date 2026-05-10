import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { Donut, useEscClose } from "./_shell";
import {
  useCustomerStats,
  formatNok,
  formatOreAsKr,
  useEvaluateSegment,
  useCreateSegment,
  type SegmentRuleCluster,
  type SegmentRulesPayload,
} from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
// Norsk label → backend feltnøkkel (matcher FIELD_MAP i segment-service.ts).
type FeltDef = {
  label: string;
  field: string;
  // Hvilke operatorer er meningsfulle for feltet — styrer både UI og validering.
  ops: OpKey[];
  placeholder?: string;
  hint?: string;
};

type OpKey =
  | "less_than"
  | "greater_than"
  | "equals"
  | "not_equals"
  | "in_list"
  | "not_in_list"
  | "in_last_days"
  | "contains"
  | "is_not_null";

const OP_LABEL: Record<OpKey, string> = {
  less_than: "mindre enn",
  greater_than: "større enn",
  equals: "lik",
  not_equals: "ulik",
  in_list: "i",
  not_in_list: "ikke i",
  in_last_days: "siste N dager",
  contains: "inneholder",
  is_not_null: "har verdi",
};

const FELTER: FeltDef[] = [
  {
    label: "Sist ordre",
    field: "created_at",
    ops: ["in_last_days"],
    placeholder: "30",
    hint: "Antall dager — fanges opp som «siste N dager»",
  },
  {
    label: "Total kjøp",
    field: "total_revenue",
    ops: ["greater_than", "less_than", "equals"],
    placeholder: "2000",
    hint: "Beløp i kr (uten mellomrom)",
  },
  {
    label: "RFM-segment",
    field: "rfm_segment",
    ops: ["equals", "not_equals", "in_list", "not_in_list"],
    placeholder: "champions",
    hint: "champions, loyal, at_risk, lost, new",
  },
  {
    label: "Antall ordre",
    field: "total_orders",
    ops: ["greater_than", "less_than", "equals"],
    placeholder: "3",
  },
  {
    label: "By",
    field: "city",
    ops: ["equals", "not_equals", "contains", "in_list"],
    placeholder: "Oslo",
  },
  {
    label: "Abonnement",
    field: "subscription_status",
    ops: ["equals", "not_equals", "in_list"],
    placeholder: "active",
    hint: "active, cancelled, on-hold, expired",
  },
  {
    label: "CLV",
    field: "clv",
    ops: ["greater_than", "less_than"],
    placeholder: "5000",
  },
  {
    label: "UTM-kilde (først)",
    field: "first_utm_source",
    ops: ["equals", "in_list", "is_not_null"],
    placeholder: "facebook",
  },
];

const FELT_BY_FIELD = new Map(FELTER.map((f) => [f.field, f]));

function emptyClause(): SegmentRuleCluster["conditions"][number] {
  return { field: "total_revenue", operator: "greater_than", value: "" };
}

function emptyCluster(): SegmentRuleCluster {
  return { mode: "AND", conditions: [emptyClause()] };
}

const DEFAULT_CLUSTERS: SegmentRuleCluster[] = [
  {
    mode: "AND",
    conditions: [
      { field: "created_at", operator: "in_last_days", value: "30" },
      { field: "total_revenue", operator: "greater_than", value: "2000" },
    ],
  },
  {
    mode: "AND",
    conditions: [{ field: "rfm_segment", operator: "equals", value: "champions" }],
  },
];

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-4">
          <div className="h-6 w-64 bg-slate-200 rounded" />
          <div className="grid grid-cols-4 gap-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-20 bg-white rounded border border-slate-200" />
            ))}
          </div>
          <div className="h-72 bg-white rounded border border-slate-200" />
        </div>
      </div>
    </div>
  );
}

function StateNote({
  children,
  testId,
  tone = "info",
}: {
  children: React.ReactNode;
  testId: string;
  tone?: "info" | "warn" | "ok";
}) {
  const cls =
    tone === "warn"
      ? "bg-amber-50 border-amber-200 text-amber-800"
      : tone === "ok"
      ? "bg-emerald-50 border-emerald-200 text-emerald-800"
      : "bg-slate-50 border-slate-100 text-slate-500";
  return (
    <div className={`text-[11px] px-2.5 py-2 border rounded ${cls}`} data-testid={testId}>
      {children}
    </div>
  );
}

// Enkel debounce på et serialisert objekt — hindrer at vi sender én POST per tastetrykk.
function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

// Validering: en regel må ha verdi for alle operatorer unntatt is_not_null.
function isClauseComplete(c: { field: string; operator: string; value: string }): boolean {
  if (c.operator === "is_not_null") return true;
  return c.value.trim().length > 0;
}

function rulesAreEvaluable(clusters: SegmentRuleCluster[]): boolean {
  return clusters.some((cl) => cl.conditions.some(isClauseComplete));
}

export function SegmentByggerOverlay({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  useEscClose(onClose);

  const [name, setName] = useState("Champions — RFM");
  // Task #1997 (S-1) — modus + recompute-frekvens for nytt segment.
  const [computationMode, setComputationMode] = useState<"live" | "cached" | "materialized" | "frozen">("live");
  const [refreshSchedule, setRefreshSchedule] = useState<"manual" | "hourly" | "daily" | "realtime">("manual");
  const [outerMode, setOuterMode] = useState<"AND" | "OR">("OR");
  const [clusters, setClusters] = useState<SegmentRuleCluster[]>(DEFAULT_CLUSTERS);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);

  const statsQ = useCustomerStats();
  const stats = statsQ.data;
  const totalActive = stats ? Math.max(0, stats.total - stats.blocked) : 0;

  // Bare send komplette regler til backend — ufullstendige rader filtreres bort
  // så live-resultatet ikke blinker «0» mens brukeren skriver.
  const rulesPayload: SegmentRulesPayload = useMemo(() => {
    const cleaned = clusters
      .map((cl) => ({
        mode: cl.mode,
        conditions: cl.conditions.filter(isClauseComplete),
      }))
      .filter((cl) => cl.conditions.length > 0);
    return { clusters: cleaned, outerMode };
  }, [clusters, outerMode]);

  const debouncedRules = useDebounced(rulesPayload, 350);
  const evalEnabled = debouncedRules.clusters.length > 0;
  const evalQ = useEvaluateSegment(debouncedRules, { enabled: evalEnabled, previewLimit: 5 });
  const evalData = evalQ.data;

  const matchCount = evalData?.count ?? 0;
  const matchPct = totalActive > 0 ? Math.round((matchCount / totalActive) * 100) : 0;
  const aov = evalData?.aggregate.aov ?? 0;
  const avgOrders = evalData?.aggregate.avgOrders ?? 0;
  const previewKunder = evalData?.preview ?? [];

  const createMut = useCreateSegment();

  // CRUD-handlere ----------------------------------------------------------
  const updateClause = useCallback(
    (ki: number, ri: number, patch: Partial<SegmentRuleCluster["conditions"][number]>) => {
      setClusters((prev) =>
        prev.map((cl, i) => {
          if (i !== ki) return cl;
          return {
            ...cl,
            conditions: cl.conditions.map((c, j) => (j === ri ? { ...c, ...patch } : c)),
          };
        }),
      );
    },
    [],
  );

  const setFieldFor = useCallback(
    (ki: number, ri: number, field: string) => {
      const def = FELT_BY_FIELD.get(field);
      const allowedOps = def?.ops ?? ["equals"];
      setClusters((prev) =>
        prev.map((cl, i) => {
          if (i !== ki) return cl;
          return {
            ...cl,
            conditions: cl.conditions.map((c, j) => {
              if (j !== ri) return c;
              const nextOp = allowedOps.includes(c.operator as OpKey) ? c.operator : allowedOps[0];
              return { ...c, field, operator: nextOp, value: c.field !== field ? "" : c.value };
            }),
          };
        }),
      );
    },
    [],
  );

  const addClause = useCallback(
    (ki: number) => {
      setClusters((prev) =>
        prev.map((cl, i) => (i === ki ? { ...cl, conditions: [...cl.conditions, emptyClause()] } : cl)),
      );
    },
    [],
  );

  const removeClause = useCallback((ki: number, ri: number) => {
    setClusters((prev) =>
      prev
        .map((cl, i) => {
          if (i !== ki) return cl;
          const next = cl.conditions.filter((_, j) => j !== ri);
          return { ...cl, conditions: next };
        })
        // Tom klynge fjernes automatisk så listen aldri inneholder døde rader.
        .filter((cl) => cl.conditions.length > 0),
    );
  }, []);

  const toggleClusterMode = useCallback((ki: number) => {
    setClusters((prev) =>
      prev.map((cl, i) => (i === ki ? { ...cl, mode: cl.mode === "AND" ? "OR" : "AND" } : cl)),
    );
  }, []);

  const addCluster = useCallback(() => {
    setClusters((prev) => [...prev, emptyCluster()]);
  }, []);

  const removeCluster = useCallback((ki: number) => {
    setClusters((prev) => prev.filter((_, i) => i !== ki));
  }, []);

  const handleSave = useCallback(async () => {
    setSaveError(null);
    setSavedId(null);
    if (!name.trim()) {
      setSaveError("Segmentet trenger et navn.");
      return;
    }
    if (rulesPayload.clusters.length === 0) {
      setSaveError("Minst én regel må fylles ut.");
      return;
    }
    try {
      const res = await createMut.mutateAsync({ name: name.trim(), rules: rulesPayload, computationMode, refreshSchedule });
      setSavedId(res.id);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "Lagring feilet.");
    }
  }, [name, rulesPayload, createMut, computationMode, refreshSchedule]);

  // -----------------------------------------------------------------------

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-segmentbygger">
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
        onClick={onClose}
        data-testid="backdrop-segmentbygger"
      />
      <div className="relative z-10 min-h-screen grid place-items-center p-8 pointer-events-none">
        <div
          className="bg-white rounded-lg shadow-2xl w-full max-w-5xl border border-slate-200 pointer-events-auto"
          data-testid="modal-segmentbygger"
        >
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <div>
              <div className="text-base font-semibold text-slate-900">Bygg segment</div>
              <div className="text-[12px] text-slate-500 mt-0.5">
                {"Definer regler — se live hvor mange kunder som matcher"}
              </div>
            </div>
            <button
              onClick={onClose}
              className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100"
              data-testid="btn-lukk-modal"
            >
              Lukk
            </button>
          </div>

          <div className="grid grid-cols-12 gap-0">
            <div className="col-span-8 p-6 border-r border-slate-200 space-y-4">
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Segmentnavn</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
                  data-testid="input-segment-navn"
                />
              </div>

              {/* Task #1997 (S-1) — modus + recompute-frekvens. */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] tracking-wider text-slate-500 uppercase">Modus</label>
                  <select
                    value={computationMode}
                    onChange={(e) => setComputationMode(e.target.value as typeof computationMode)}
                    className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white"
                    data-testid="select-computation-mode"
                  >
                    <option value="live">Live (alltid fersk)</option>
                    <option value="cached">Cached (rask, oppdateres periodisk)</option>
                    <option value="materialized">Materialisert (medlemskap lagres + entry/exit-events)</option>
                    <option value="frozen">Frosset (ingen endringer)</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] tracking-wider text-slate-500 uppercase">Oppdatering</label>
                  <select
                    value={refreshSchedule}
                    onChange={(e) => setRefreshSchedule(e.target.value as typeof refreshSchedule)}
                    className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white"
                    data-testid="select-refresh-schedule"
                    disabled={computationMode === "live" || computationMode === "frozen"}
                  >
                    <option value="manual">Manuell</option>
                    <option value="hourly">Hver time</option>
                    <option value="daily">Daglig</option>
                    <option value="realtime">Sanntid (≈5 min)</option>
                  </select>
                </div>
              </div>

              {clusters.length > 1 && (
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="text-slate-500">Mellom klynger:</span>
                  <div className="inline-flex border border-slate-200 rounded-md overflow-hidden">
                    {(["AND", "OR"] as const).map((m) => (
                      <button
                        key={m}
                        onClick={() => setOuterMode(m)}
                        className={`px-2.5 py-1 ${
                          outerMode === m
                            ? "bg-slate-900 text-white"
                            : "bg-white text-slate-600 hover:bg-slate-50"
                        }`}
                        data-testid={`btn-outer-${m.toLowerCase()}`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-3">
                {clusters.map((k, ki) => (
                  <div key={ki}>
                    <div
                      className="border border-slate-200 rounded-lg p-3 bg-slate-50/40"
                      data-testid={`klynge-${ki}`}
                    >
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] tracking-wider font-semibold text-slate-600 uppercase">
                            Klynge {ki + 1}
                          </span>
                          <button
                            onClick={() => toggleClusterMode(ki)}
                            className="text-[10px] tracking-wider font-semibold text-slate-700 bg-white border border-slate-200 rounded px-2 py-0.5 hover:bg-slate-50"
                            data-testid={`btn-mode-${ki}`}
                            title={"Klikk for å bytte mellom AND og OR"}
                          >
                            {k.mode}
                          </button>
                        </div>
                        <button
                          onClick={() => removeCluster(ki)}
                          className="text-[11px] text-slate-400 hover:text-rose-600"
                          data-testid={`btn-slett-klynge-${ki}`}
                        >
                          {"Slett klynge"}
                        </button>
                      </div>
                      <div className="space-y-2">
                        {k.conditions.map((r, ri) => {
                          const def = FELT_BY_FIELD.get(r.field);
                          const ops = def?.ops ?? (Object.keys(OP_LABEL) as OpKey[]);
                          const valueDisabled = r.operator === "is_not_null";
                          return (
                            <div
                              key={ri}
                              className="flex items-center gap-2"
                              data-testid={`row-regel-${ki}-${ri}`}
                            >
                              <select
                                className="text-[12px] border border-slate-200 rounded-md px-2 py-1.5 bg-white"
                                value={r.field}
                                onChange={(e) => setFieldFor(ki, ri, e.target.value)}
                                data-testid={`select-felt-${ki}-${ri}`}
                              >
                                {FELTER.map((f) => (
                                  <option key={f.field} value={f.field}>
                                    {f.label}
                                  </option>
                                ))}
                              </select>
                              <select
                                className="text-[12px] border border-slate-200 rounded-md px-2 py-1.5 bg-white"
                                value={r.operator}
                                onChange={(e) => updateClause(ki, ri, { operator: e.target.value })}
                                data-testid={`select-op-${ki}-${ri}`}
                              >
                                {ops.map((o) => (
                                  <option key={o} value={o}>
                                    {OP_LABEL[o]}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="text"
                                value={r.value}
                                onChange={(e) => updateClause(ki, ri, { value: e.target.value })}
                                placeholder={def?.placeholder ?? ""}
                                disabled={valueDisabled}
                                className="text-[12px] border border-slate-200 rounded-md px-2 py-1.5 flex-1 disabled:bg-slate-100 disabled:text-slate-400"
                                data-testid={`input-verdi-${ki}-${ri}`}
                              />
                              <button
                                onClick={() => removeClause(ki, ri)}
                                className="text-[11px] text-slate-400 hover:text-rose-600 px-2"
                                data-testid={`btn-slett-regel-${ki}-${ri}`}
                                aria-label={"Slett regel"}
                              >
                                {"Slett"}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                      {(() => {
                        const lastDef = FELT_BY_FIELD.get(k.conditions[k.conditions.length - 1]?.field ?? "");
                        return lastDef?.hint ? (
                          <div className="mt-1 text-[10px] text-slate-400" data-testid={`hint-${ki}`}>
                            {lastDef.hint}
                          </div>
                        ) : null;
                      })()}
                      <button
                        onClick={() => addClause(ki)}
                        className="mt-2 text-[11px] text-slate-600 hover:text-slate-900"
                        data-testid={`btn-legg-regel-${ki}`}
                      >
                        + Legg til regel
                      </button>
                    </div>
                    {ki < clusters.length - 1 && (
                      <div className="text-center my-2">
                        <span className="text-[10px] tracking-wider font-semibold text-slate-500 bg-slate-100 px-3 py-1 rounded-full">
                          {outerMode}
                        </span>
                      </div>
                    )}
                  </div>
                ))}
                <button
                  onClick={addCluster}
                  className="w-full text-[12px] text-slate-700 border border-dashed border-slate-300 rounded-lg py-2 hover:bg-slate-50"
                  data-testid="btn-legg-klynge"
                >
                  + Legg til klynge
                </button>
              </div>
            </div>

            <div className="col-span-4 p-6 bg-slate-50/40 space-y-4">
              <div className="text-[10px] tracking-wider font-semibold text-slate-500 uppercase">
                Live-resultat
              </div>

              {!evalEnabled && (
                <StateNote testId="state-eval-empty">
                  {"Fyll inn minst én regel for å se hvor mange kunder som matcher."}
                </StateNote>
              )}
              {evalEnabled && evalQ.isLoading && !evalData && (
                <StateNote testId="state-eval-loading">Beregner …</StateNote>
              )}
              {evalEnabled && evalQ.isError && (
                <StateNote testId="state-eval-error" tone="warn">
                  Feil: {(evalQ.error as Error).message}
                </StateNote>
              )}

              {evalEnabled && evalData && (
                <>
                  <div className="flex items-center gap-3" data-testid="block-live-stats">
                    <Donut value={matchPct} label={String(matchCount)} sub="MATCHER" color="#0F172A" />
                    <div className="text-[11px] text-slate-500">av {totalActive} aktive kunder</div>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div
                      className="bg-white border border-slate-200 rounded-md p-2 text-center"
                      data-testid="kpi-clv"
                    >
                      <div className="text-[9px] tracking-wider text-slate-500 uppercase">CLV-snitt</div>
                      <div className="text-sm font-semibold text-slate-800 mt-0.5 tabular-nums">
                        kr {formatOreAsKr(aov)}
                      </div>
                    </div>
                    <div
                      className="bg-white border border-slate-200 rounded-md p-2 text-center"
                      data-testid="kpi-ordre"
                    >
                      <div className="text-[9px] tracking-wider text-slate-500 uppercase">Ordre-snitt</div>
                      <div className="text-sm font-semibold text-slate-800 mt-0.5 tabular-nums">
                        {avgOrders.toFixed(1)}
                      </div>
                    </div>
                    <div
                      className="bg-white border border-slate-200 rounded-md p-2 text-center"
                      data-testid="kpi-aktive"
                    >
                      <div className="text-[9px] tracking-wider text-slate-500 uppercase">Andel</div>
                      <div className="text-sm font-semibold text-emerald-600 mt-0.5 tabular-nums">
                        {matchPct} %
                      </div>
                    </div>
                  </div>
                </>
              )}

              <div>
                <div className="text-[10px] tracking-wider font-semibold text-slate-500 uppercase mb-2">
                  {"Forhåndsvisning"}
                </div>
                {evalEnabled && evalData && previewKunder.length === 0 && (
                  <StateNote testId="state-preview-empty">
                    {"Ingen kunder matcher reglene. Juster terskler eller bytt operator."}
                  </StateNote>
                )}
                {previewKunder.length > 0 && (
                  <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
                    <table className="w-full text-[11px]">
                      <thead className="text-[9px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                        <tr>
                          <th className="text-left px-2 py-1.5">Kunde</th>
                          <th className="text-right">Ordre</th>
                          <th className="text-right pr-2">CLV</th>
                        </tr>
                      </thead>
                      <tbody>
                        {previewKunder.map((k, i) => {
                          const navn =
                            [k.firstName, k.lastName].filter(Boolean).join(" ").trim() ||
                            k.emailMasked ||
                            "—";
                          return (
                            <tr
                              key={`${navn}-${i}`}
                              className="border-b border-slate-50 last:border-0"
                              data-testid={`row-forhandskunde-${i}`}
                            >
                              <td className="px-2 py-1.5 text-slate-800">{navn}</td>
                              <td className="text-right tabular-nums text-slate-600">{k.orderCount}</td>
                              <td className="text-right pr-2 tabular-nums font-semibold text-slate-800">
                                kr {formatOreAsKr(k.totalRevenue || k.clv)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60 rounded-b-lg">
            <div className="text-[11px] flex-1 min-w-0">
              {saveError && (
                <span className="text-rose-600" data-testid="text-save-error">
                  {saveError}
                </span>
              )}
              {savedId && !saveError && (
                <span className="text-emerald-700" data-testid="text-save-success">
                  ✓ Segmentet «{name}» er lagret.
                </span>
              )}
            </div>
            <button
              onClick={onClose}
              className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
              data-testid="btn-avbryt"
            >
              {"Avbryt"}
            </button>
            <button
              onClick={handleSave}
              disabled={createMut.isPending || !rulesAreEvaluable(clusters)}
              className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
              data-testid="btn-lagre-segment"
            >
              {createMut.isPending ? "Lagrer …" : "Lagre segment"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function SegmentBygger() {
  // Task #607 — overlay-en kalles nå med en ekte close-handler så Esc og
  // "Lukk"-knappen faktisk navigerer tilbake til Kunder-siden i stedet for
  // å være en no-op (siden Segmenter-lenken nå er en egen rute).
  const [, setLocation] = useLocation();
  const handleClose = useCallback(() => {
    setLocation("/admin/nettbutikk/kunder");
  }, [setLocation]);
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <SegmentByggerOverlay onClose={handleClose} />
    </div>
  );
}
