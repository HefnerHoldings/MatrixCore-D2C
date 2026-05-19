import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { Donut, useEscClose } from "../shared/_shell";
import {
  useCustomerStats,
  formatNok,
  formatOreAsKr,
  useEvaluateSegment,
  useCreateSegment,
  useEstimateSegment,
  useTestSegmentCustomer,
  useSegments,
  useFronts,
  useCustomers,
  SEGMENT_TEMPLATES,
  useAiSuggestSegmentName,
  type SegmentRuleCluster,
  type SegmentRulesPayload,
  type SegmentTemplate,
} from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";

// Norsk label → backend feltnøkkel (matcher FIELD_MAP i segment-service.ts).
type FeltDef = {
  label: string;
  field: string;
  ops: OpKey[];
  placeholder?: string;
  hint?: string;
  group?: string;
};

type OpKey =
  | "less_than"
  | "greater_than"
  | "greater_than_or_equal"
  | "less_than_or_equal"
  | "equals"
  | "not_equals"
  | "in_list"
  | "not_in_list"
  | "in_last_days"
  | "in_next_days"
  | "between"
  | "contains"
  | "is_not_null"
  | "is_null"
  | "greater_than_or_equal"
  | "less_than_or_equal"
  | "array_contains_any"
  | "array_contains_none"
  | "array_includes"
  | "array_excludes";

const OP_LABEL: Record<OpKey, string> = {
  less_than: "mindre enn",
  greater_than: "større enn",
  greater_than_or_equal: "større eller lik",
  less_than_or_equal: "mindre eller lik",
  equals: "lik",
  not_equals: "ulik",
  in_list: "i",
  not_in_list: "ikke i",
  in_last_days: "siste N dager",
  in_next_days: "neste N dager",
  between: "mellom (a;b)",
  contains: "inneholder",
  is_not_null: "har verdi",
  is_null: "mangler verdi",
  greater_than_or_equal: "større enn eller lik",
  less_than_or_equal: "mindre enn eller lik",
  array_contains_any: "har noen av",
  array_contains_none: "har ingen av",
  array_includes: "inneholder tag",
  array_excludes: "ikke har tag",
};

// Task #1998 (S-2) — utvidet feltliste med K-1-feltene + purchase-source.
const FELTER: FeltDef[] = [
  // RFM / økonomi
  { label: "Sist ordre", field: "created_at", ops: ["in_last_days"], placeholder: "30", hint: "Antall dager", group: "RFM" },
  { label: "Total kjøp (kr)", field: "total_revenue", ops: ["greater_than", "less_than", "equals", "between"], placeholder: "2000", group: "RFM" },
  { label: "RFM-segment", field: "rfm_segment", ops: ["equals", "not_equals", "in_list", "not_in_list"], placeholder: "champions", hint: "champions, loyal, at_risk, lost, new", group: "RFM" },
  { label: "Antall ordre", field: "total_orders", ops: ["greater_than", "less_than", "equals", "between"], placeholder: "3", group: "RFM" },
  { label: "CLV", field: "clv", ops: ["greater_than", "less_than", "between"], placeholder: "5000", group: "RFM" },
  // Kunde
  { label: "By", field: "city", ops: ["equals", "not_equals", "contains", "in_list"], placeholder: "Oslo", group: "Kunde" },
  { label: "Tags", field: "tags", ops: ["array_contains_any", "array_contains_none"], placeholder: "vip, beta", hint: "Komma-separert", group: "Kunde" },
  { label: "Helse-score", field: "health_score", ops: ["greater_than", "less_than", "between"], placeholder: "70", group: "Kunde" },
  { label: "NPS-score", field: "nps_score", ops: ["greater_than", "less_than", "equals", "between"], placeholder: "9", hint: "0-10", group: "Kunde" },
  { label: "Lojalitets-tier", field: "lifetime_loyalty_tier", ops: ["equals", "in_list", "not_in_list"], placeholder: "gold", hint: "bronze, silver, gold, platinum", group: "Kunde" },
  { label: "Cohort (måned)", field: "cohort_registration_month", ops: ["equals", "in_list"], placeholder: "2025-01", hint: "YYYY-MM", group: "Kunde" },
  // B2B
  { label: "Org-nummer", field: "org_number", ops: ["equals", "is_not_null"], placeholder: "999888777", group: "B2B" },
  { label: "Bedriftsnavn", field: "company_name", ops: ["equals", "contains", "is_not_null"], placeholder: "Acme AS", group: "B2B" },
  { label: "Kundetype", field: "customer_type", ops: ["equals", "not_equals"], placeholder: "b2b", hint: "b2c, b2b", group: "B2B" },
  // Abo
  { label: "Abonnement", field: "subscription_status", ops: ["equals", "not_equals", "in_list"], placeholder: "active", hint: "active, cancelled, on-hold, expired", group: "Abo" },
  // Atferd
  { label: "UTM-kilde (først)", field: "first_utm_source", ops: ["equals", "in_list", "is_not_null"], placeholder: "facebook", group: "Atferd" },
  { label: "Predikert kjøp innen", field: "predicted_next_order_within_days", ops: ["in_next_days"], placeholder: "7", hint: "ML-prediksjon", group: "Atferd" },
  // Kjøp
  { label: "Kjøpt produkt (slug)", field: "purchased_product", ops: ["equals", "in_list"], placeholder: "royal-tan-30", group: "Kjøp" },
  { label: "Kjøpt kategori", field: "purchased_category", ops: ["equals", "in_list"], placeholder: "supplement", group: "Kjøp" },
  // Task #1985 (K-3) — geo + ML-prediksjon (eksakt timestamp).
  { label: "Land", field: "country_code", ops: ["equals", "not_equals", "in_list", "not_in_list"], placeholder: "NO", hint: "ISO 3166-1 alpha-2 (NO, SE, DK, …)", group: "Kunde" },
  { label: "Forventet neste ordre", field: "predicted_next_order_at", ops: ["in_next_days", "in_last_days", "is_null", "is_not_null"], placeholder: "14", hint: "Antall dager — ML-prediksjon", group: "Atferd" },
];

const FELT_BY_FIELD = new Map(FELTER.map((f) => [f.field, f]));
const FELT_GROUPS = Array.from(new Set(FELTER.map((f) => f.group ?? "Annet")));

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
        </div>
      </div>
    </div>
  );
}

function StateNote({
  children, testId, tone = "info",
}: { children: React.ReactNode; testId: string; tone?: "info" | "warn" | "ok" }) {
  const cls = tone === "warn"
    ? "bg-amber-50 border-amber-200 text-amber-800"
    : tone === "ok"
    ? "bg-emerald-50 border-emerald-200 text-emerald-800"
    : "bg-slate-50 border-slate-100 text-slate-500";
  return <div className={`text-[11px] px-2.5 py-2 border rounded ${cls}`} data-testid={testId}>{children}</div>;
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

// Validering: en regel må ha verdi for alle operatorer unntatt is_not_null/is_null.
function isClauseComplete(c: { field: string; operator: string; value: string }): boolean {
  if (c.operator === "is_not_null" || c.operator === "is_null") return true;
  return c.value.trim().length > 0;
}

function rulesAreEvaluable(clusters: SegmentRuleCluster[]): boolean {
  return clusters.some((cl) => cl.conditions.some(isClauseComplete));
}

// Test-mot-kunde drawer — modal-i-modal som lar admin velge en faktisk
// kunde og se hvilke regler som passer/feiler. Bruker /api/admin/customers
// for å finne kandidater (de første 50 som matcher fritekst).
function TestKundeDrawer({
  rules, onClose,
}: { rules: SegmentRulesPayload; onClose: () => void }) {
  const [search, setSearch] = useState("");
  const debounced = useDebounced(search, 250);
  const customers = useCustomers({ limit: 25, search: debounced || undefined });
  const testMut = useTestSegmentCustomer();
  return (
    <div className="fixed inset-0 z-[60]" data-testid="overlay-test-kunde">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="absolute right-0 top-0 h-full w-[480px] bg-white shadow-2xl border-l border-slate-200 flex flex-col">
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
          <div className="text-sm font-semibold text-slate-900">Test mot kunde</div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800" data-testid="btn-test-lukk">Lukk</button>
        </div>
        <div className="p-4 border-b border-slate-100">
          <input
            type="text"
            placeholder="Søk navn / e-post / telefon …"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full text-sm border border-slate-200 rounded-md px-3 py-2"
            data-testid="input-test-sok"
          />
        </div>
        <div className="flex-1 overflow-y-auto">
          <div className="text-[10px] tracking-wider text-slate-500 uppercase px-4 pt-3">Kandidater</div>
          {(customers.data ?? []).slice(0, 25).map((c: any) => (
            <button
              key={c.id}
              onClick={() => testMut.mutate({ customerId: c.id, rules })}
              className="w-full text-left px-4 py-2 hover:bg-slate-50 text-[12px] flex justify-between border-b border-slate-50"
              data-testid={`btn-test-kunde-${c.id}`}
            >
              <span className="text-slate-800 font-medium">{[c.firstName, c.lastName].filter(Boolean).join(" ") || c.email || c.phone || "—"}</span>
              <span className="text-slate-400">{c.totalOrders ?? 0} ordre</span>
            </button>
          ))}
          {testMut.data && (
            <div className="p-4 border-t border-slate-200 bg-slate-50/40">
              <div className={`text-sm font-semibold mb-2 ${testMut.data.matches ? "text-emerald-700" : "text-rose-700"}`} data-testid="text-test-result">
                {testMut.data.matches ? "✓ Kunden matcher segmentet" : "✗ Kunden matcher ikke"}
              </div>
              {testMut.data.clusters.map((cl) => (
                <div key={cl.index} className="mb-3" data-testid={`test-klynge-${cl.index}`}>
                  <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">
                    Klynge {cl.index + 1} ({cl.negate ? "NOT " : ""}{cl.mode}) · {cl.matched ? "✓" : "✗"}
                  </div>
                  <ul className="text-[11px] space-y-1">
                    {cl.conditions.map((cnd, i) => (
                      <li key={i} className={`flex justify-between px-2 py-1 rounded ${cnd.matched ? "bg-emerald-50" : "bg-rose-50"}`}>
                        <span>{FELT_BY_FIELD.get(cnd.field)?.label ?? cnd.field} {OP_LABEL[cnd.operator as OpKey] ?? cnd.operator} {cnd.value}</span>
                        <span>{cnd.matched ? "✓" : "✗"}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// Mal-bibliotek drawer — kategoriliste med klikkbare maler.
function MalBibliotek({
  onPick, onClose,
}: { onPick: (tpl: SegmentTemplate) => void; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[60]" data-testid="overlay-mal-bibliotek">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] bg-white rounded-lg shadow-2xl border border-slate-200">
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
          <div className="text-sm font-semibold text-slate-900">Mal-bibliotek</div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800">Lukk</button>
        </div>
        <div className="max-h-[60vh] overflow-y-auto p-4 grid grid-cols-2 gap-3">
          {SEGMENT_TEMPLATES.map((t) => (
            <button
              key={t.id}
              onClick={() => { onPick(t); onClose(); }}
              className="text-left border border-slate-200 rounded-md p-3 hover:bg-slate-50 hover:border-slate-300"
              data-testid={`btn-mal-${t.id}`}
            >
              <div className="text-[10px] tracking-wider text-slate-500 uppercase">{t.kategori}</div>
              <div className="text-sm font-semibold text-slate-900 mt-1">{t.navn}</div>
              <div className="text-[11px] text-slate-500 mt-1">{t.beskrivelse}</div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function SegmentByggerOverlay({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  useEscClose(onClose);

  const [name, setName] = useState("Champions — RFM");
  const [computationMode, setComputationMode] = useState<"live" | "cached" | "materialized" | "frozen">("live");
  const [refreshSchedule, setRefreshSchedule] = useState<"manual" | "hourly" | "daily" | "realtime">("manual");
  const [outerMode, setOuterMode] = useState<"AND" | "OR">("OR");
  const [clusters, setClusters] = useState<SegmentRuleCluster[]>(DEFAULT_CLUSTERS);
  const [excludeIds, setExcludeIds] = useState<string[]>([]);
  const [frontId, setFrontId] = useState<string | null>(null);
  const [estMode, setEstMode] = useState<"exact" | "sample">("exact");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [showTestDrawer, setShowTestDrawer] = useState(false);
  const [showMaler, setShowMaler] = useState(false);

  const statsQ = useCustomerStats();
  const stats = statsQ.data;
  const totalActive = stats ? Math.max(0, stats.total - stats.blocked) : 0;
  const frontsQ = useFronts();
  const segmentsQ = useSegments();

  const rulesPayload: SegmentRulesPayload = useMemo(() => {
    const cleaned = clusters
      .map((cl) => ({
        mode: cl.mode,
        negate: cl.negate,
        conditions: cl.conditions.filter(isClauseComplete),
      }))
      .filter((cl) => cl.conditions.length > 0);
    return {
      clusters: cleaned,
      outerMode,
      excludeSegmentIds: excludeIds.length > 0 ? excludeIds : undefined,
    };
  }, [clusters, outerMode, excludeIds]);

  const debouncedRules = useDebounced(rulesPayload, 350);
  const evalEnabled = debouncedRules.clusters.length > 0 && estMode === "exact";
  const evalQ = useEvaluateSegment(debouncedRules, { enabled: evalEnabled, previewLimit: 5 });
  const evalData = evalQ.data;

  const estimateMut = useEstimateSegment();
  const triggerEstimate = useCallback(() => {
    if (debouncedRules.clusters.length === 0) return;
    estimateMut.mutate({ rules: debouncedRules, mode: estMode });
  }, [debouncedRules, estMode, estimateMut]);

  // Vis sample-tall fra estimat-mutation, ellers eksakt fra evalQ.
  const showEstimate = estMode === "sample" && estimateMut.data;
  const matchCount = showEstimate ? estimateMut.data!.count : (evalData?.count ?? 0);
  const matchPct = totalActive > 0 ? Math.round((matchCount / totalActive) * 100) : 0;
  const aov = evalData?.aggregate.aov ?? 0;
  const avgOrders = evalData?.aggregate.avgOrders ?? 0;
  const previewKunder = evalData?.preview ?? [];

  const createMut = useCreateSegment();
  // Task #2000 (S-4) — AI-foreslå navn + beskrivelse fra reglene.
  const aiNameMut = useAiSuggestSegmentName();
  const handleAiName = useCallback(async () => {
    if (rulesPayload.clusters.length === 0) return;
    try {
      const res = await aiNameMut.mutateAsync({ rules: rulesPayload, memberCount: matchCount });
      if (res?.name) setName(res.name);
    } catch {
      /* ignoreres — feilen vises via mutation-state */
    }
  }, [aiNameMut, rulesPayload, matchCount]);

  // Task #1986 (K-4) — Look-alike: bruker `previewKunder` som seed-sett
  // (eller hele evaluerte segmentet hvis lagret) og kaller
  // /api/admin/customers/lookalike for å finne de mest like ulagrede kundene.
  const [lookalikeOpen, setLookalikeOpen] = useState(false);
  const [lookalikeLaster, setLookalikeLaster] = useState(false);
  const [lookalikeFeil, setLookalikeFeil] = useState<string | null>(null);
  const [lookalikeMatches, setLookalikeMatches] = useState<Array<{
    id: string; firstName: string | null; lastName: string | null; email: string | null;
    healthScore: number | null; predictedClv12mOre: number | null; similarity: number;
  }> | null>(null);
  const finnLookalikes = useCallback(async () => {
    setLookalikeOpen(true);
    setLookalikeLaster(true);
    setLookalikeFeil(null);
    setLookalikeMatches(null);
    try {
      // Hent flere seed-IDer ved å re-evaluere segmentet med høy preview-grense.
      const seedRes = await fetch("/api/admin/segments/evaluate?limit=200", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(rulesPayload),
      });
      const seedJson: { preview?: Array<{ id: string }> } = seedRes.ok ? await seedRes.json() : { preview: [] };
      const seedIds = (seedJson.preview ?? []).map((p) => p.id).filter(Boolean);
      if (seedIds.length === 0) {
        setLookalikeMatches([]);
        return;
      }
      const res = await fetch("/api/admin/customers/lookalike", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seedCustomerIds: seedIds, topN: 50 }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = await res.json();
      setLookalikeMatches(j.matches ?? []);
    } catch (e) {
      setLookalikeFeil(e instanceof Error ? e.message : "Ukjent feil");
    } finally {
      setLookalikeLaster(false);
    }
  }, [rulesPayload]);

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

  const setFieldFor = useCallback((ki: number, ri: number, field: string) => {
    const def = FELT_BY_FIELD.get(field);
    const allowedOps = def?.ops ?? ["equals"];
    setClusters((prev) => prev.map((cl, i) => i !== ki ? cl : {
      ...cl, conditions: cl.conditions.map((c, j) => {
        if (j !== ri) return c;
        const nextOp = allowedOps.includes(c.operator as OpKey) ? c.operator : allowedOps[0];
        return { ...c, field, operator: nextOp, value: c.field !== field ? "" : c.value };
      }),
    }));
  }, []);

  const addClause = useCallback((ki: number) => setClusters((prev) =>
    prev.map((cl, i) => i === ki ? { ...cl, conditions: [...cl.conditions, emptyClause()] } : cl)), []);

  const removeClause = useCallback((ki: number, ri: number) => {
    setClusters((prev) => prev.map((cl, i) => {
      if (i !== ki) return cl;
      return { ...cl, conditions: cl.conditions.filter((_, j) => j !== ri) };
    }).filter((cl) => cl.conditions.length > 0));
  }, []);

  const toggleClusterMode = useCallback((ki: number) => setClusters((prev) =>
    prev.map((cl, i) => i === ki ? { ...cl, mode: cl.mode === "AND" ? "OR" : "AND" } : cl)), []);

  const toggleClusterNegate = useCallback((ki: number) => setClusters((prev) =>
    prev.map((cl, i) => i === ki ? { ...cl, negate: !cl.negate } : cl)), []);

  const addCluster = useCallback(() => setClusters((prev) => [...prev, emptyCluster()]), []);
  const removeCluster = useCallback((ki: number) => setClusters((prev) => prev.filter((_, i) => i !== ki)), []);

  const applyTemplate = useCallback((tpl: SegmentTemplate) => {
    setName(tpl.navn);
    setClusters(tpl.rules.clusters);
    setOuterMode(tpl.rules.outerMode);
    setExcludeIds(tpl.rules.excludeSegmentIds ?? []);
  }, []);

  const handleSave = useCallback(async () => {
    setSaveError(null); setSavedId(null);
    if (!name.trim()) { setSaveError("Segmentet trenger et navn."); return; }
    if (rulesPayload.clusters.length === 0) { setSaveError("Minst én regel må fylles ut."); return; }
    try {
      const res = await createMut.mutateAsync({
        name: name.trim(),
        rules: rulesPayload,
        computationMode,
        refreshSchedule,
        frontId,
      });
      setSavedId(res.id);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "Lagring feilet.");
    }
  }, [name, rulesPayload, createMut, computationMode, refreshSchedule, frontId]);

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-segmentbygger">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-segmentbygger" />
      <div className="relative z-10 min-h-screen grid place-items-center p-8 pointer-events-none">
        <div className="bg-white rounded-lg shadow-2xl w-full max-w-5xl border border-slate-200 pointer-events-auto" data-testid="modal-segmentbygger">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <div>
              <div className="text-base font-semibold text-slate-900">Bygg segment</div>
              <div className="text-[12px] text-slate-500 mt-0.5">Definer regler — se live hvor mange kunder som matcher</div>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => setShowMaler(true)} className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-aapen-maler">Mal-bibliotek</button>
              <button onClick={() => setShowTestDrawer(true)} disabled={rulesPayload.clusters.length === 0} className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 disabled:opacity-50" data-testid="btn-test-kunde">Test mot kunde</button>
              <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-modal">Lukk</button>
            </div>
          </div>

          <div className="grid grid-cols-12 gap-0">
            <div className="col-span-8 p-6 border-r border-slate-200 space-y-4 max-h-[70vh] overflow-y-auto">
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Segmentnavn</label>
                <div className="mt-1 flex gap-2">
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="flex-1 text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
                    data-testid="input-segment-navn"
                  />
                  <button
                    type="button"
                    onClick={handleAiName}
                    disabled={aiNameMut.isPending || rulesPayload.clusters.length === 0}
                    className="text-[12px] border border-violet-300 bg-violet-50 hover:bg-violet-100 text-violet-800 rounded-md px-3 py-2 whitespace-nowrap disabled:opacity-50"
                    title="La Orb foreslå et navn basert på reglene"
                    data-testid="btn-ai-suggest-name"
                  >
                    {aiNameMut.isPending ? "Tenker …" : "✨ Orb foreslå"}
                  </button>
                </div>
                {aiNameMut.isError && (
                  <div className="text-[11px] text-rose-600 mt-1" data-testid="text-ai-name-error">
                    Kunne ikke generere navn — prøv igjen.
                  </div>
                )}
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-[11px] tracking-wider text-slate-500 uppercase">Front-scope</label>
                  <select value={frontId ?? ""} onChange={(e) => setFrontId(e.target.value || null)}
                    className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white"
                    data-testid="select-front-scope">
                    <option value="">Alle fronter (global)</option>
                    {(frontsQ.data ?? []).map((f: any) => <option key={f.id} value={f.id}>{f.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] tracking-wider text-slate-500 uppercase">Modus</label>
                  <select value={computationMode} onChange={(e) => setComputationMode(e.target.value as any)}
                    className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white"
                    data-testid="select-computation-mode">
                    <option value="live">Live</option>
                    <option value="cached">Cached</option>
                    <option value="materialized">Materialisert</option>
                    <option value="frozen">Frosset</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] tracking-wider text-slate-500 uppercase">Oppdatering</label>
                  <select value={refreshSchedule} onChange={(e) => setRefreshSchedule(e.target.value as any)}
                    className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white"
                    data-testid="select-refresh-schedule"
                    disabled={computationMode === "live" || computationMode === "frozen"}>
                    <option value="manual">Manuell</option>
                    <option value="hourly">Hver time</option>
                    <option value="daily">Daglig</option>
                    <option value="realtime">Sanntid</option>
                  </select>
                </div>
              </div>

              {/* Segment-eksklusjon */}
              <div>
                <label className="text-[11px] tracking-wider text-slate-500 uppercase">Ekskluder kunder fra segmenter</label>
                <select multiple value={excludeIds}
                  onChange={(e) => setExcludeIds(Array.from(e.target.selectedOptions).map((o) => o.value))}
                  className="mt-1 w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5 bg-white min-h-[60px]"
                  data-testid="select-exclude-segments">
                  {(segmentsQ.data ?? []).map((s) => (
                    <option key={s.id} value={s.id}>{s.name} ({s.memberCount})</option>
                  ))}
                </select>
                {excludeIds.length > 0 && (
                  <div className="text-[10px] text-slate-500 mt-1">Ekskluderer {excludeIds.length} segment(er) — kun kunder som ikke er medlem materialiseres.</div>
                )}
              </div>

              {clusters.length > 1 && (
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="text-slate-500">Mellom klynger:</span>
                  <div className="inline-flex border border-slate-200 rounded-md overflow-hidden">
                    {(["AND", "OR"] as const).map((m) => (
                      <button key={m} onClick={() => setOuterMode(m)}
                        className={`px-2.5 py-1 ${outerMode === m ? "bg-slate-900 text-white" : "bg-white text-slate-600 hover:bg-slate-50"}`}
                        data-testid={`btn-outer-${m.toLowerCase()}`}>{m}</button>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-3">
                {clusters.map((k, ki) => (
                  <div key={ki}>
                    <div className={`border rounded-lg p-3 ${k.negate ? "border-rose-300 bg-rose-50/40" : "border-slate-200 bg-slate-50/40"}`} data-testid={`klynge-${ki}`}>
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] tracking-wider font-semibold text-slate-600 uppercase">Klynge {ki + 1}</span>
                          <button onClick={() => toggleClusterMode(ki)}
                            className="text-[10px] tracking-wider font-semibold text-slate-700 bg-white border border-slate-200 rounded px-2 py-0.5 hover:bg-slate-50"
                            data-testid={`btn-mode-${ki}`}>{k.mode}</button>
                          <button onClick={() => toggleClusterNegate(ki)}
                            className={`text-[10px] tracking-wider font-semibold rounded px-2 py-0.5 border ${k.negate ? "bg-rose-600 text-white border-rose-600" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"}`}
                            data-testid={`btn-negate-${ki}`}
                            title="NOT: inverter hele klyngen">{k.negate ? "NOT på" : "NOT av"}</button>
                        </div>
                        <button onClick={() => removeCluster(ki)} className="text-[11px] text-slate-400 hover:text-rose-600" data-testid={`btn-slett-klynge-${ki}`}>Slett klynge</button>
                      </div>
                      <div className="space-y-2">
                        {k.conditions.map((r, ri) => {
                          const def = FELT_BY_FIELD.get(r.field);
                          const ops = def?.ops ?? (Object.keys(OP_LABEL) as OpKey[]);
                          const valueDisabled = r.operator === "is_not_null";
                          return (
                            <div key={ri} className="flex items-center gap-2" data-testid={`row-regel-${ki}-${ri}`}>
                              <select className="text-[12px] border border-slate-200 rounded-md px-2 py-1.5 bg-white max-w-[180px]"
                                value={r.field} onChange={(e) => setFieldFor(ki, ri, e.target.value)}
                                data-testid={`select-felt-${ki}-${ri}`}>
                                {FELT_GROUPS.map((g) => (
                                  <optgroup key={g} label={g}>
                                    {FELTER.filter((f) => (f.group ?? "Annet") === g).map((f) => (
                                      <option key={f.field} value={f.field}>{f.label}</option>
                                    ))}
                                  </optgroup>
                                ))}
                              </select>
                              <select className="text-[12px] border border-slate-200 rounded-md px-2 py-1.5 bg-white"
                                value={r.operator} onChange={(e) => updateClause(ki, ri, { operator: e.target.value })}
                                data-testid={`select-op-${ki}-${ri}`}>
                                {ops.map((o) => <option key={o} value={o}>{OP_LABEL[o]}</option>)}
                              </select>
                              <input type="text" value={r.value} onChange={(e) => updateClause(ki, ri, { value: e.target.value })}
                                placeholder={def?.placeholder ?? ""} disabled={valueDisabled}
                                className="text-[12px] border border-slate-200 rounded-md px-2 py-1.5 flex-1 disabled:bg-slate-100 disabled:text-slate-400"
                                data-testid={`input-verdi-${ki}-${ri}`} />
                              <button onClick={() => removeClause(ki, ri)}
                                className="text-[11px] text-slate-400 hover:text-rose-600 px-2"
                                data-testid={`btn-slett-regel-${ki}-${ri}`}>Slett</button>
                            </div>
                          );
                        })}
                      </div>
                      {(() => {
                        const lastDef = FELT_BY_FIELD.get(k.conditions[k.conditions.length - 1]?.field ?? "");
                        return lastDef?.hint ? <div className="mt-1 text-[10px] text-slate-400" data-testid={`hint-${ki}`}>{lastDef.hint}</div> : null;
                      })()}
                      <button onClick={() => addClause(ki)} className="mt-2 text-[11px] text-slate-600 hover:text-slate-900" data-testid={`btn-legg-regel-${ki}`}>+ Legg til regel</button>
                    </div>
                    {ki < clusters.length - 1 && (
                      <div className="text-center my-2">
                        <span className="text-[10px] tracking-wider font-semibold text-slate-500 bg-slate-100 px-3 py-1 rounded-full">{outerMode}</span>
                      </div>
                    )}
                  </div>
                ))}
                <button onClick={addCluster}
                  className="w-full text-[12px] text-slate-700 border border-dashed border-slate-300 rounded-lg py-2 hover:bg-slate-50"
                  data-testid="btn-legg-klynge">+ Legg til klynge</button>
              </div>
            </div>

            <div className="col-span-4 p-6 bg-slate-50/40 space-y-4 max-h-[70vh] overflow-y-auto">
              <div className="flex items-center justify-between">
                <div className="text-[10px] tracking-wider font-semibold text-slate-500 uppercase">Live-resultat</div>
                <div className="inline-flex border border-slate-200 rounded-md overflow-hidden text-[10px]" data-testid="toggle-est-mode">
                  {(["exact", "sample"] as const).map((m) => (
                    <button key={m} onClick={() => setEstMode(m)}
                      className={`px-2 py-1 ${estMode === m ? "bg-slate-900 text-white" : "bg-white text-slate-600 hover:bg-slate-50"}`}
                      data-testid={`btn-est-${m}`}>{m === "exact" ? "Eksakt" : "Sample"}</button>
                  ))}
                </div>
              </div>

              {estMode === "sample" && (
                <button onClick={triggerEstimate} className="w-full text-[12px] border border-slate-300 rounded-md py-1.5 hover:bg-slate-100" data-testid="btn-kjor-estimat">
                  {estimateMut.isPending ? "Beregner …" : "Beregn estimat"}
                </button>
              )}

              {!evalEnabled && estMode === "exact" && <StateNote testId="state-eval-empty">Fyll inn minst én regel.</StateNote>}
              {evalEnabled && evalQ.isLoading && !evalData && <StateNote testId="state-eval-loading">Beregner …</StateNote>}
              {evalEnabled && evalQ.isError && <StateNote testId="state-eval-error" tone="warn">Feil: {(evalQ.error as Error).message}</StateNote>}

              {(evalData || showEstimate) && (
                <>
                  <div className="flex items-center gap-3" data-testid="block-live-stats">
                    <Donut value={matchPct} label={String(matchCount)} sub={showEstimate ? `≈ EST` : "MATCHER"} color="#0F172A" />
                    <div className="text-[11px] text-slate-500">
                      av {totalActive} aktive kunder
                      {showEstimate && estimateMut.data?.sampled && (
                        <div className="text-[10px] text-amber-700 mt-1" data-testid="text-sample-info">Estimert fra {estimateMut.data.samplePercent}% sample</div>
                      )}
                    </div>
                  </div>
                  {evalData && (
                    <div className="grid grid-cols-3 gap-2">
                      <div className="bg-white border border-slate-200 rounded-md p-2 text-center" data-testid="kpi-clv">
                        <div className="text-[9px] tracking-wider text-slate-500 uppercase">CLV-snitt</div>
                        <div className="text-sm font-semibold text-slate-800 mt-0.5 tabular-nums">kr {formatOreAsKr(aov)}</div>
                      </div>
                      <div className="bg-white border border-slate-200 rounded-md p-2 text-center" data-testid="kpi-ordre">
                        <div className="text-[9px] tracking-wider text-slate-500 uppercase">Ordre-snitt</div>
                        <div className="text-sm font-semibold text-slate-800 mt-0.5 tabular-nums">{avgOrders.toFixed(1)}</div>
                      </div>
                      <div className="bg-white border border-slate-200 rounded-md p-2 text-center" data-testid="kpi-aktive">
                        <div className="text-[9px] tracking-wider text-slate-500 uppercase">Andel</div>
                        <div className="text-sm font-semibold text-emerald-600 mt-0.5 tabular-nums">{matchPct} %</div>
                      </div>
                    </div>
                  )}
                </>
              )}

              <div>
                <div className="text-[10px] tracking-wider font-semibold text-slate-500 uppercase mb-2">Forhåndsvisning</div>
                {evalEnabled && evalData && previewKunder.length === 0 && (
                  <StateNote testId="state-preview-empty">Ingen kunder matcher reglene.</StateNote>
                )}
                {previewKunder.length > 0 && (
                  <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
                    <table className="w-full text-[11px]">
                      <thead className="text-[9px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                        <tr><th className="text-left px-2 py-1.5">Kunde</th><th className="text-right">Ordre</th><th className="text-right pr-2">CLV</th></tr>
                      </thead>
                      <tbody>
                        {previewKunder.map((k, i) => {
                          const navn = [k.firstName, k.lastName].filter(Boolean).join(" ").trim() || k.emailMasked || "—";
                          return (
                            <tr key={`${navn}-${i}`} className="border-b border-slate-50 last:border-0" data-testid={`row-forhandskunde-${i}`}>
                              <td className="px-2 py-1.5 text-slate-800">{navn}</td>
                              <td className="text-right tabular-nums text-slate-600">{k.orderCount}</td>
                              <td className="text-right pr-2 tabular-nums font-semibold text-slate-800">kr {formatOreAsKr(k.totalRevenue || k.clv)}</td>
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
              {saveError && <span className="text-rose-600" data-testid="text-save-error">{saveError}</span>}
              {savedId && !saveError && <span className="text-emerald-700" data-testid="text-save-success">✓ Segmentet «{name}» er lagret.</span>}
            </div>
            <button
              onClick={finnLookalikes}
              disabled={!evalEnabled || matchCount === 0}
              className="text-sm border border-amber-300 bg-amber-50 text-amber-800 rounded-md px-3 py-1.5 hover:bg-amber-100 disabled:opacity-50 disabled:cursor-not-allowed"
              data-testid="btn-finn-lookalike"
              title="Finn kunder som ligner mest på dette segmentet"
            >
              Finn lignende
            </button>
            <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-avbryt">Avbryt</button>
            <button onClick={handleSave} disabled={createMut.isPending || !rulesAreEvaluable(clusters)}
              className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
              data-testid="btn-lagre-segment">
              {createMut.isPending ? "Lagrer …" : "Lagre segment"}
            </button>
          </div>
        </div>
      </div>

      {showTestDrawer && <TestKundeDrawer rules={rulesPayload} onClose={() => setShowTestDrawer(false)} />}
      {showMaler && <MalBibliotek onPick={applyTemplate} onClose={() => setShowMaler(false)} />}
      {lookalikeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" data-testid="modal-lookalike">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-2xl max-h-[80vh] flex flex-col">
            <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
              <div>
                <div className="text-sm font-semibold text-slate-900">Lignende kunder</div>
                <div className="text-[11px] text-slate-500">Topp 50 mest like — basert på kjøpsfrekvens, helse og verdi.</div>
              </div>
              <button
                onClick={() => setLookalikeOpen(false)}
                className="text-sm text-slate-500 hover:text-slate-800"
                data-testid="btn-lookalike-lukk"
              >
                Lukk
              </button>
            </div>
            <div className="flex-1 overflow-auto px-5 py-3">
              {lookalikeFeil && (
                <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700" data-testid="text-lookalike-feil">
                  {lookalikeFeil}
                </div>
              )}
              {lookalikeLaster && (
                <div className="text-[12px] text-slate-500" data-testid="state-lookalike-laster">Beregner likheter …</div>
              )}
              {!lookalikeLaster && lookalikeMatches !== null && lookalikeMatches.length === 0 && (
                <div className="rounded-md border border-dashed border-slate-200 p-4 text-[13px] text-slate-500" data-testid="text-lookalike-tom">
                  Fant ingen lignende kunder — segmentet kan være for smalt eller mangle kjøpshistorikk.
                </div>
              )}
              {!lookalikeLaster && lookalikeMatches && lookalikeMatches.length > 0 && (
                <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                  {lookalikeMatches.map((m) => (
                    <li key={m.id} className="px-3 py-2 flex items-center justify-between" data-testid={`row-lookalike-${m.id}`}>
                      <div className="min-w-0">
                        <div className="text-sm text-slate-800 truncate">
                          {[m.firstName, m.lastName].filter(Boolean).join(" ") || m.email || m.id.slice(0, 8)}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {m.email ?? "—"}
                          {m.healthScore !== null && <> · helse {m.healthScore}</>}
                          {m.predictedClv12mOre !== null && <> · CLV {formatOreAsKr(m.predictedClv12mOre)}</>}
                        </div>
                      </div>
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-mono shrink-0">
                        {(m.similarity * 100).toFixed(1)}%
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function SegmentBygger() {
  const [, setLocation] = useLocation();
  const handleClose = useCallback(() => { setLocation("/admin/nettbutikk/kunder"); }, [setLocation]);
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <SegmentByggerOverlay onClose={handleClose} />
    </div>
  );
}
