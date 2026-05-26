// Task #3144 — Revenue-senter: Handlingskø + Kundehelse-oversikt.
//
// To faner:
//   (1) Handlingskø — åpne revenue actions sortert på MRR-risiko,
//       med godkjenn/avvis/fullfør-knapper og filter på type/status/priority.
//   (2) Kundehelse — tabell over alle kunder med health scores,
//       churn-sannsynlighet og LTV.

import { useState } from "react";
import {
  NerveShell,
  nettbutikkNav,
  ACCENTS,
} from "../shared/_shell";
import { HubTabs, ABO_HUB_TABS } from "../shared/HubTabs";
import {
  useRevenueActions,
  useRevenueProfiles,
  usePatchRevenueAction,
  useTriggerRevenueScoring,
  formatOreAsKr,
  type RevenueAction,
  type RevenueProfile,
} from "@/hooks/useAdminApi";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("abo");

// -----------------------------------------------------------------------
// Type labels
// -----------------------------------------------------------------------
const ACTION_TYPE_LABELS: Record<string, string> = {
  dunning_follow_up: "Dunning",
  save_offer: "Lagre kunde",
  trial_nudge: "Trial-konvertering",
  expansion_prompt: "Ekspansjon",
  payment_link: "Betalingslenke",
};

const PRIORITY_COLORS: Record<string, string> = {
  high: "bg-red-100 text-red-700 border border-red-200",
  medium: "bg-amber-100 text-amber-700 border border-amber-200",
  low: "bg-slate-100 text-slate-600 border border-slate-200",
};

const PRIORITY_LABELS: Record<string, string> = {
  high: "Høy",
  medium: "Middels",
  low: "Lav",
};

function ScoreBar({ value, max = 100, color }: { value: number; max?: number; color: string }) {
  const pct = Math.min(100, Math.max(0, (value / max) * 100));
  return (
    <div className="flex items-center gap-2 min-w-0">
      <div className="flex-1 h-1.5 bg-slate-200 rounded-full overflow-hidden">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs font-mono w-6 text-right text-slate-500">{value}</span>
    </div>
  );
}

function CustomerName({ action }: { action: RevenueAction | RevenueProfile }) {
  const c = action.customer;
  const name = [c.firstName, c.lastName].filter(Boolean).join(" ").trim() || c.email || c.phone || "Ukjent";
  return <span className="font-medium text-slate-800">{name}</span>;
}

// -----------------------------------------------------------------------
// Outcome modal (inline expand)
// -----------------------------------------------------------------------
function OutcomeInput({
  onSubmit,
  onCancel,
}: {
  onSubmit: (outcome: string) => void;
  onCancel: () => void;
}) {
  const [val, setVal] = useState("");
  return (
    <div className="mt-2 flex flex-col gap-1.5" data-testid="outcome-input-area">
      <textarea
        className="w-full text-xs border border-slate-300 rounded p-1.5 resize-none h-16 focus:outline-none focus:ring-1 focus:ring-blue-400"
        placeholder="Beskriv utfallet (valgfritt)…"
        value={val}
        onChange={(e) => setVal(e.target.value)}
        data-testid="input-outcome"
      />
      <div className="flex gap-1.5">
        <button
          className="px-2 py-1 text-xs rounded bg-blue-600 text-white hover:bg-blue-700"
          onClick={() => onSubmit(val)}
          data-testid="btn-submit-outcome"
        >
          Bekreft
        </button>
        <button
          className="px-2 py-1 text-xs rounded bg-slate-100 text-slate-600 hover:bg-slate-200"
          onClick={onCancel}
          data-testid="btn-cancel-outcome"
        >
          Avbryt
        </button>
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------
// Action row
// -----------------------------------------------------------------------
function ActionRow({ action }: { action: RevenueAction }) {
  const patch = usePatchRevenueAction();
  const [expanded, setExpanded] = useState(false);
  const [closingWith, setClosingWith] = useState<"done" | "dismissed" | null>(null);

  const handleApprove = () => {
    patch.mutate({ id: action.id, status: "approved" });
  };
  const handleClose = (status: "done" | "dismissed", outcome: string) => {
    patch.mutate({ id: action.id, status, outcome });
    setClosingWith(null);
    setExpanded(false);
  };

  // An action that requires approval can only be marked done once it reaches
  // status="approved". Direct open → done is blocked by the API (422).
  const needsApprovalFirst = action.requiresApproval && action.status === "open";
  const canComplete = action.status === "approved" || (!action.requiresApproval && action.status === "open");
  const canDismiss = action.status === "open" || action.status === "approved";

  return (
    <div
      className={`border rounded-lg p-3 transition-colors ${expanded ? "border-blue-300 bg-blue-50/30" : "border-slate-200 bg-white hover:border-slate-300"}`}
      data-testid={`action-row-${action.id}`}
    >
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <CustomerName action={action} />
            <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${PRIORITY_COLORS[action.priority] ?? ""}`} data-testid={`badge-priority-${action.id}`}>
              {PRIORITY_LABELS[action.priority] ?? action.priority}
            </span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200" data-testid={`badge-type-${action.id}`}>
              {ACTION_TYPE_LABELS[action.actionType] ?? action.actionType}
            </span>
            {needsApprovalFirst && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 border border-purple-200">
                Venter godkjenning
              </span>
            )}
            {action.status === "approved" && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-green-100 text-green-700 border border-green-200">
                Godkjent
              </span>
            )}
          </div>
          {action.suggestedAction && (
            <p className="text-xs text-slate-600 mt-1 leading-relaxed" data-testid={`text-suggested-${action.id}`}>
              {action.suggestedAction}
            </p>
          )}
          <div className="flex items-center gap-3 mt-1.5 text-[10px] text-slate-400 flex-wrap">
            {action.estimatedMrrAtRiskOre > 0 && (
              <span>
                MRR i risiko:{" "}
                <span className="font-semibold text-red-600" data-testid={`text-mrr-risk-${action.id}`}>
                  {formatOreAsKr(action.estimatedMrrAtRiskOre)} kr
                </span>
              </span>
            )}
            {action.dueAt && (
              <span>Frist: {new Date(action.dueAt).toLocaleDateString("nb-NO")}</span>
            )}
            {action.churnProbability !== null && (
              <span>Churn-risiko: <span className="text-orange-600 font-semibold">{action.churnProbability}%</span></span>
            )}
          </div>
        </div>

        {(needsApprovalFirst || canComplete || canDismiss) && (
          <div className="flex items-center gap-1.5 shrink-0">
            {needsApprovalFirst && (
              <button
                className="px-2 py-1 text-xs rounded bg-green-600 text-white hover:bg-green-700 transition-colors"
                onClick={handleApprove}
                disabled={patch.isPending}
                data-testid={`btn-approve-${action.id}`}
              >
                Godkjenn
              </button>
            )}
            {canComplete && (
              <button
                className="px-2 py-1 text-xs rounded bg-blue-600 text-white hover:bg-blue-700 transition-colors"
                onClick={() => { setExpanded((x) => !x); setClosingWith("done"); }}
                disabled={patch.isPending}
                data-testid={`btn-done-${action.id}`}
              >
                Fullfør
              </button>
            )}
            {canDismiss && (
              <button
                className="px-2 py-1 text-xs rounded bg-slate-100 text-slate-600 hover:bg-slate-200 transition-colors"
                onClick={() => { setExpanded((x) => !x); setClosingWith("dismissed"); }}
                disabled={patch.isPending}
                data-testid={`btn-dismiss-${action.id}`}
              >
                Avvis
              </button>
            )}
          </div>
        )}
      </div>

      {expanded && closingWith && (
        <OutcomeInput
          onSubmit={(outcome) => handleClose(closingWith, outcome)}
          onCancel={() => { setExpanded(false); setClosingWith(null); }}
        />
      )}
    </div>
  );
}

// -----------------------------------------------------------------------
// Tab 1: Handlingskø
// -----------------------------------------------------------------------
const ACTION_TYPE_FILTER_OPTIONS = [
  { value: "", label: "Alle typer" },
  { value: "dunning_follow_up", label: "Dunning" },
  { value: "save_offer", label: "Lagre kunde" },
  { value: "trial_nudge", label: "Trial-konvertering" },
  { value: "expansion_prompt", label: "Ekspansjon" },
  { value: "payment_link", label: "Betalingslenke" },
];

const STATUS_FILTER_OPTIONS = [
  { value: "open", label: "Åpne" },
  { value: "approved", label: "Godkjente" },
  { value: "done", label: "Fullførte" },
  { value: "dismissed", label: "Avviste" },
];

const PRIORITY_FILTER_OPTIONS = [
  { value: "", label: "Alle prioriteter" },
  { value: "high", label: "Høy" },
  { value: "medium", label: "Middels" },
  { value: "low", label: "Lav" },
];

function HandlingskøTab() {
  const [statusFilter, setStatusFilter] = useState("open");
  const [typeFilter, setTypeFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const trigger = useTriggerRevenueScoring();

  const { data, isLoading, isError } = useRevenueActions(
    statusFilter,
    typeFilter || undefined,
    priorityFilter || undefined,
  );

  const totalMrrAtRisk = (data?.actions ?? []).reduce(
    (sum, a) => sum + (a.estimatedMrrAtRiskOre ?? 0),
    0,
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex rounded-md border border-slate-200 overflow-hidden text-xs" data-testid="filter-status">
            {STATUS_FILTER_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                onClick={() => setStatusFilter(opt.value)}
                data-testid={`btn-status-filter-${opt.value}`}
                className={`px-3 py-1.5 font-medium transition-colors ${
                  statusFilter === opt.value ? "bg-blue-600 text-white" : "bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            className="text-xs border border-slate-200 rounded px-2 py-1.5 bg-white"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            data-testid="select-type-filter"
          >
            {ACTION_TYPE_FILTER_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>

          <select
            className="text-xs border border-slate-200 rounded px-2 py-1.5 bg-white"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            data-testid="select-priority-filter"
          >
            {PRIORITY_FILTER_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-3">
          {totalMrrAtRisk > 0 && (
            <span className="text-xs text-slate-500">
              Total MRR i risiko:{" "}
              <span className="font-semibold text-red-600" data-testid="text-total-mrr-risk">
                {formatOreAsKr(totalMrrAtRisk)} kr
              </span>
            </span>
          )}
          <button
            className="px-3 py-1.5 text-xs rounded bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors border border-slate-200"
            onClick={() => trigger.mutate()}
            disabled={trigger.isPending}
            data-testid="btn-trigger-scoring"
          >
            {trigger.isPending ? "Kjører…" : "Oppdater scores"}
          </button>
        </div>
      </div>

      {isLoading && (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-16 bg-slate-100 rounded-lg animate-pulse" />
          ))}
        </div>
      )}

      {isError && (
        <div className="text-sm text-red-600 p-4 border border-red-200 rounded-lg bg-red-50" data-testid="error-actions">
          Kunne ikke laste handlingskøen.
        </div>
      )}

      {!isLoading && !isError && (data?.actions ?? []).length === 0 && (
        <div className="text-sm text-slate-500 p-8 text-center border border-dashed border-slate-200 rounded-lg" data-testid="empty-actions">
          Ingen {statusFilter === "open" ? "åpne" : ""} handlinger å vise.
          {statusFilter === "open" && " Trykk «Oppdater scores» for å kjøre analyse."}
        </div>
      )}

      {!isLoading && !isError && (data?.actions ?? []).length > 0 && (
        <div className="space-y-2" data-testid="action-list">
          {data!.actions.map((action) => (
            <ActionRow key={action.id} action={action} />
          ))}
        </div>
      )}
    </div>
  );
}

// -----------------------------------------------------------------------
// Tab 2: Kundehelse-oversikt
// -----------------------------------------------------------------------
const SORT_OPTIONS = [
  { value: "churn_probability", label: "Churn-risiko" },
  { value: "payment_health_score", label: "Betalingshelse" },
  { value: "total_mrr_ore", label: "MRR" },
  { value: "ltv_ore", label: "LTV" },
];

function KundehelseTab() {
  const [sortBy, setSortBy] = useState("churn_probability");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [search, setSearch] = useState("");

  const { data, isLoading, isError } = useRevenueProfiles(
    sortBy,
    sortDir,
    search || undefined,
  );

  const toggleSort = (col: string) => {
    if (sortBy === col) {
      setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setSortBy(col);
      setSortDir("desc");
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 flex-wrap">
        <input
          type="text"
          className="text-xs border border-slate-200 rounded px-3 py-1.5 w-56 focus:outline-none focus:ring-1 focus:ring-blue-400"
          placeholder="Søk på navn eller e-post…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          data-testid="input-search-profiles"
        />
        <span className="text-xs text-slate-500">
          {data ? `${data.total} kunder` : ""}
        </span>
      </div>

      {isLoading && (
        <div className="space-y-1.5">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
          ))}
        </div>
      )}

      {isError && (
        <div className="text-sm text-red-600 p-4 border border-red-200 rounded-lg bg-red-50" data-testid="error-profiles">
          Kunne ikke laste kundehelse-oversikt.
        </div>
      )}

      {!isLoading && !isError && (
        <div className="overflow-x-auto rounded-lg border border-slate-200" data-testid="profiles-table">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200">
                <th className="text-left px-3 py-2 font-medium text-slate-500">Kunde</th>
                <th
                  className={`text-left px-3 py-2 font-medium cursor-pointer select-none ${sortBy === "churn_probability" ? "text-blue-600" : "text-slate-500"} hover:text-slate-800`}
                  onClick={() => toggleSort("churn_probability")}
                  data-testid="th-churn"
                >
                  Churn-risiko {sortBy === "churn_probability" ? (sortDir === "desc" ? "↓" : "↑") : ""}
                </th>
                <th
                  className={`text-left px-3 py-2 font-medium cursor-pointer select-none ${sortBy === "payment_health_score" ? "text-blue-600" : "text-slate-500"} hover:text-slate-800`}
                  onClick={() => toggleSort("payment_health_score")}
                  data-testid="th-payment-health"
                >
                  Betalingshelse {sortBy === "payment_health_score" ? (sortDir === "desc" ? "↓" : "↑") : ""}
                </th>
                <th
                  className={`text-left px-3 py-2 font-medium cursor-pointer select-none ${sortBy === "total_mrr_ore" ? "text-blue-600" : "text-slate-500"} hover:text-slate-800`}
                  onClick={() => toggleSort("total_mrr_ore")}
                  data-testid="th-mrr"
                >
                  MRR {sortBy === "total_mrr_ore" ? (sortDir === "desc" ? "↓" : "↑") : ""}
                </th>
                <th
                  className={`text-left px-3 py-2 font-medium cursor-pointer select-none ${sortBy === "ltv_ore" ? "text-blue-600" : "text-slate-500"} hover:text-slate-800`}
                  onClick={() => toggleSort("ltv_ore")}
                  data-testid="th-ltv"
                >
                  Estimert LTV {sortBy === "ltv_ore" ? (sortDir === "desc" ? "↓" : "↑") : ""}
                </th>
                <th className="text-left px-3 py-2 font-medium text-slate-500">Dunning</th>
                <th className="text-left px-3 py-2 font-medium text-slate-500">Åpne tiltak</th>
              </tr>
            </thead>
            <tbody>
              {(data?.profiles ?? []).length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-slate-400" data-testid="empty-profiles">
                    Ingen profiler ennå. Kjør «Oppdater scores» for å beregne.
                  </td>
                </tr>
              )}
              {(data?.profiles ?? []).map((p) => {
                const name = [p.customer.firstName, p.customer.lastName].filter(Boolean).join(" ").trim()
                  || p.customer.email
                  || p.customerId.slice(0, 8) + "…";
                return (
                  <tr
                    key={p.customerId}
                    className="border-b border-slate-100 hover:bg-slate-50 transition-colors"
                    data-testid={`profile-row-${p.customerId}`}
                  >
                    <td className="px-3 py-2">
                      <div className="font-medium text-slate-800">{name}</div>
                      {p.customer.email && (
                        <div className="text-[10px] text-slate-400">{p.customer.email}</div>
                      )}
                    </td>
                    <td className="px-3 py-2 w-36">
                      <ScoreBar
                        value={p.churnProbability}
                        color={p.churnProbability >= 70 ? "bg-red-500" : p.churnProbability >= 40 ? "bg-amber-400" : "bg-green-400"}
                      />
                    </td>
                    <td className="px-3 py-2 w-36">
                      <ScoreBar
                        value={p.paymentHealthScore}
                        color={p.paymentHealthScore >= 70 ? "bg-green-500" : p.paymentHealthScore >= 40 ? "bg-amber-400" : "bg-red-400"}
                      />
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-700" data-testid={`text-mrr-${p.customerId}`}>
                      {p.totalMrrOre > 0 ? `${formatOreAsKr(p.totalMrrOre)} kr` : "—"}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-700" data-testid={`text-ltv-${p.customerId}`}>
                      {p.ltvOre > 0 ? `${formatOreAsKr(p.ltvOre)} kr` : "—"}
                    </td>
                    <td className="px-3 py-2">
                      {p.openDunningStage ? (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-100 text-red-700 border border-red-200">
                          {p.openDunningStage}
                        </span>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-center">
                      {p.openActionsCount > 0 ? (
                        <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-blue-100 text-blue-700 text-[10px] font-semibold" data-testid={`badge-open-actions-${p.customerId}`}>
                          {p.openActionsCount}
                        </span>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// -----------------------------------------------------------------------
// Main page
// -----------------------------------------------------------------------
const REVENUE_TABS = [
  { id: "handlingsko", label: "Handlingskø" },
  { id: "kundehelse", label: "Kundehelse" },
];

export default function RevenueSenter() {
  const [activeTab, setActiveTab] = useState<"handlingsko" | "kundehelse">("handlingsko");

  return (
    <NerveShell
      brand="MatrixCORE"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Abonnementer", "Revenue-senter"]}
      pageTitle="Revenue-senter"
      pageSubtitle="Operativ handlingskø og kundehelse-scoring for MRR-risiko og ekspansjon"
      nav={nav}
      accent={accent}
      activeHub="nettbutikk"
    >
      <div className="p-6 max-w-6xl mx-auto">
        <HubTabs activeId="revenue-senter" tabs={ABO_HUB_TABS} />

        <div className="flex gap-1 mb-4 border-b border-slate-200" data-testid="revenue-tab-bar">
          {REVENUE_TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id as typeof activeTab)}
              data-testid={`btn-revenue-tab-${t.id}`}
              className={`px-4 py-2 text-xs font-medium border-b-2 -mb-px transition-colors ${
                activeTab === t.id
                  ? "border-blue-600 text-blue-700"
                  : "border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {activeTab === "handlingsko" && <HandlingskøTab />}
        {activeTab === "kundehelse" && <KundehelseTab />}
      </div>
    </NerveShell>
  );
}
