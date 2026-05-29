// Task #3144 — Revenue-senter: Handlingskø + Kundehelse-oversikt.
//
// To faner:
//   (1) Handlingskø — åpne revenue actions sortert på MRR-risiko,
//       med godkjenn/avvis/fullfør-knapper og filter på type/status/priority.
//   (2) Kundehelse — tabell over alle kunder med health scores,
//       churn-sannsynlighet og LTV.

import { useState } from "react";
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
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
  useRevenueHistorikk,
  useAgentKpis,
  useAgentKpiTrend,
  useAgentRuns,
  usePatchAgentConfig,
  useTriggerAgentEval,
  useBackfillAgentOutcomes,
  useApproveAgentRun,
  useAdminTeam,
  useAgentNotifySettings,
  usePatchAgentNotifySettings,
  formatOreAsKr,
  type RevenueAction,
  type RevenueProfile,
  type AgentKpi,
  type AgentRun,
  type AgentKpiWeekPoint,
  type AdminTeamMember,
  type RevenueHistorikkAction,
  type RevenueHistorikkWeek,
} from "@/hooks/useAdminApi";
import { useAdminRole } from "@/hooks/useAdminRole";
import { useToast } from "@/hooks/use-toast";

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
  showSavedMrr = false,
  estimatedMrrOre = 0,
}: {
  onSubmit: (outcome: string, savedMrrOre?: number) => void;
  onCancel: () => void;
  showSavedMrr?: boolean;
  estimatedMrrOre?: number;
}) {
  const [val, setVal] = useState("");
  const [mrrKr, setMrrKr] = useState(
    estimatedMrrOre > 0 ? String((estimatedMrrOre / 100).toFixed(0)) : "",
  );

  const handleSubmit = () => {
    let savedMrrOre: number | undefined;
    if (showSavedMrr) {
      const parsed = parseFloat(mrrKr.replace(",", "."));
      if (!isNaN(parsed) && parsed >= 0) {
        savedMrrOre = Math.round(parsed * 100);
      }
    }
    onSubmit(val, savedMrrOre);
  };

  return (
    <div className="mt-2 flex flex-col gap-1.5" data-testid="outcome-input-area">
      <textarea
        className="w-full text-xs border border-slate-300 rounded p-1.5 resize-none h-16 focus:outline-none focus:ring-1 focus:ring-blue-400"
        placeholder="Beskriv utfallet (valgfritt)…"
        value={val}
        onChange={(e) => setVal(e.target.value)}
        data-testid="input-outcome"
      />
      {showSavedMrr && (
        <div className="flex items-center gap-2">
          <label className="text-[10px] text-slate-500 whitespace-nowrap" htmlFor="input-saved-mrr">
            Faktisk reddet MRR (kr):
          </label>
          <input
            id="input-saved-mrr"
            type="number"
            min="0"
            step="1"
            className="w-28 text-xs border border-slate-300 rounded px-1.5 py-1 focus:outline-none focus:ring-1 focus:ring-blue-400"
            placeholder={estimatedMrrOre > 0 ? String((estimatedMrrOre / 100).toFixed(0)) : "0"}
            value={mrrKr}
            onChange={(e) => setMrrKr(e.target.value)}
            data-testid="input-saved-mrr"
          />
          {estimatedMrrOre > 0 && (
            <span className="text-[10px] text-slate-400">
              (estimert: {formatOreAsKr(estimatedMrrOre)} kr)
            </span>
          )}
        </div>
      )}
      <div className="flex gap-1.5">
        <button
          className="px-2 py-1 text-xs rounded bg-blue-600 text-white hover:bg-blue-700"
          onClick={handleSubmit}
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
// Assignee avatar / initials helper
// -----------------------------------------------------------------------
function MemberAvatar({ member, size = "sm" }: { member: AdminTeamMember; size?: "sm" | "xs" }) {
  const sizeClass = size === "xs" ? "w-4 h-4 text-[8px]" : "w-5 h-5 text-[9px]";
  const initials = member.name
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  if (member.avatarUrl) {
    return (
      <img
        src={member.avatarUrl}
        alt={member.name}
        className={`${sizeClass} rounded-full object-cover shrink-0`}
      />
    );
  }
  return (
    <span
      className={`${sizeClass} rounded-full bg-blue-100 text-blue-700 font-semibold flex items-center justify-center shrink-0`}
    >
      {initials}
    </span>
  );
}

// -----------------------------------------------------------------------
// Inline assignee picker
// -----------------------------------------------------------------------
function AssigneePicker({
  actionId,
  currentAssignedTo,
  team,
}: {
  actionId: string;
  currentAssignedTo: string | null;
  team: AdminTeamMember[];
}) {
  const patch = usePatchRevenueAction();
  const [open, setOpen] = useState(false);

  const assigned = team.find((m) => m.id === currentAssignedTo) ?? null;

  const handleSelect = (memberId: string | null) => {
    setOpen(false);
    patch.mutate({ id: actionId, assignedTo: memberId });
  };

  return (
    <div className="relative" data-testid={`assignee-picker-${actionId}`}>
      <button
        className="flex items-center gap-1 text-[10px] text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded px-1.5 py-0.5 transition-colors"
        onClick={() => setOpen((x) => !x)}
        disabled={patch.isPending}
        data-testid={`btn-assignee-${actionId}`}
        title={assigned ? `Tildelt: ${assigned.name}` : "Tildel til…"}
      >
        {assigned ? (
          <>
            <MemberAvatar member={assigned} size="xs" />
            <span className="max-w-[80px] truncate">{assigned.name}</span>
          </>
        ) : (
          <span className="text-slate-400 italic">Tildel til…</span>
        )}
      </button>

      {open && (
        <div className="absolute z-20 top-full left-0 mt-1 bg-white border border-slate-200 rounded-lg shadow-lg py-1 min-w-[160px]">
          <button
            className="w-full text-left px-3 py-1.5 text-xs text-slate-500 hover:bg-slate-50 flex items-center gap-2"
            onClick={() => handleSelect(null)}
            data-testid={`assignee-option-none-${actionId}`}
          >
            <span className="w-5 h-5 rounded-full border-2 border-dashed border-slate-300 shrink-0" />
            Ikke tildelt
          </button>
          {team.map((m) => (
            <button
              key={m.id}
              className={`w-full text-left px-3 py-1.5 text-xs hover:bg-slate-50 flex items-center gap-2 ${
                m.id === currentAssignedTo ? "bg-blue-50 text-blue-700 font-medium" : "text-slate-700"
              }`}
              onClick={() => handleSelect(m.id)}
              data-testid={`assignee-option-${m.id}-${actionId}`}
            >
              <MemberAvatar member={m} size="xs" />
              <span className="truncate">{m.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// -----------------------------------------------------------------------
// Action row
// -----------------------------------------------------------------------
function ActionRow({ action, team }: { action: RevenueAction; team: AdminTeamMember[] }) {
  const patch = usePatchRevenueAction();
  const [expanded, setExpanded] = useState(false);
  const [closingWith, setClosingWith] = useState<"done" | "dismissed" | null>(null);

  const handleApprove = () => {
    patch.mutate({ id: action.id, status: "approved" });
  };
  const handleClose = (status: "done" | "dismissed", outcome: string, savedMrrOre?: number) => {
    patch.mutate({ id: action.id, status, outcome, ...(savedMrrOre !== undefined ? { savedMrrOre } : {}) });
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
            {action.status === "done" && action.confirmedSavedMrrOre !== null ? (
              <span>
                Faktisk reddet:{" "}
                <span className="font-semibold text-emerald-700" data-testid={`text-mrr-confirmed-${action.id}`}>
                  {formatOreAsKr(action.confirmedSavedMrrOre)} kr
                </span>
                {action.estimatedMrrAtRiskOre > 0 && action.confirmedSavedMrrOre !== action.estimatedMrrAtRiskOre && (
                  <span className="ml-1 text-slate-400" data-testid={`text-mrr-estimated-${action.id}`}>
                    (estimert: {formatOreAsKr(action.estimatedMrrAtRiskOre)} kr)
                  </span>
                )}
              </span>
            ) : action.estimatedMrrAtRiskOre > 0 && (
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
            <AssigneePicker
              actionId={action.id}
              currentAssignedTo={action.assignedTo}
              team={team}
            />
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
          onSubmit={(outcome, savedMrrOre) => handleClose(closingWith, outcome, savedMrrOre)}
          onCancel={() => { setExpanded(false); setClosingWith(null); }}
          showSavedMrr={closingWith === "done"}
          estimatedMrrOre={action.estimatedMrrAtRiskOre}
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

const RECOVERY_FILTER_OPTIONS = [
  { value: "all", label: "Alle utfall" },
  { value: "fully", label: "Fullt gjenvunnet" },
  { value: "partial", label: "Delvis gjenvunnet" },
  { value: "none", label: "Ikke gjenvunnet" },
];

function HandlingskøTab() {
  const [statusFilter, setStatusFilter] = useState("open");
  const [typeFilter, setTypeFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [assigneeFilter, setAssigneeFilter] = useState("");
  const [recoveryFilter, setRecoveryFilter] = useState("all");
  const trigger = useTriggerRevenueScoring();
  const { data: teamData } = useAdminTeam();
  const team = teamData ?? [];

  const { data, isLoading, isError } = useRevenueActions(
    statusFilter,
    typeFilter || undefined,
    priorityFilter || undefined,
    assigneeFilter || undefined,
    50,
    statusFilter === "done" ? recoveryFilter : undefined,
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

          <select
            className="text-xs border border-slate-200 rounded px-2 py-1.5 bg-white"
            value={assigneeFilter}
            onChange={(e) => setAssigneeFilter(e.target.value)}
            data-testid="select-assignee-filter"
          >
            <option value="">Alle ansvarlige</option>
            <option value="__unassigned__">Ikke tildelt</option>
            {team.map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </select>


          {statusFilter === "done" && (
            <select
              className="text-xs border border-slate-200 rounded px-2 py-1.5 bg-white"
              value={recoveryFilter}
              onChange={(e) => setRecoveryFilter(e.target.value)}
              data-testid="select-recovery-filter"
            >
              {RECOVERY_FILTER_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          )}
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
            <ActionRow key={action.id} action={action} team={team} />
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
// Tab 3: Agent Control Tower
// -----------------------------------------------------------------------
const AGENT_TYPE_LABELS: Record<string, string> = {
  dunning_intelligence: "Dunning Intelligence",
  cancellation_save: "Cancellation Save",
  trial_conversion: "Trial Conversion",
};

const AGENT_TYPE_DESCRIPTIONS: Record<string, string> = {
  dunning_intelligence: "Klassifiserer avviste betalinger og velger optimalt tiltak via Claude.",
  cancellation_save: "Svarer på kanselleringsundersøkelser med personalisert save-offer.",
  trial_conversion: "Overvåker trial-abonnenter og anbefaler konverteringstiltak.",
};

const OUTCOME_COLORS: Record<string, string> = {
  pending: "bg-slate-100 text-slate-600",
  success: "bg-green-100 text-green-700",
  rejected: "bg-red-100 text-red-700",
  no_action: "bg-slate-100 text-slate-500",
  error: "bg-red-200 text-red-800",
};

const OUTCOME_LABELS: Record<string, string> = {
  pending: "Venter",
  success: "Vellykket",
  rejected: "Avvist",
  no_action: "Ingen handling",
  error: "Feil",
};

const THRESHOLD_LABELS: Record<string, string> = {
  low: "Lav (auto-utfør)",
  medium: "Middels (krev godkjenning)",
  high: "Høy (alltid godkjenning)",
};

function formatWeekLabel(weekStart: string): string {
  const d = new Date(weekStart);
  return d.toLocaleDateString("nb-NO", { day: "numeric", month: "short" });
}

function AgentTrendChart({ points }: { points: AgentKpiWeekPoint[] }) {
  if (points.length === 0) {
    return (
      <div className="flex items-center justify-center h-24 text-[11px] text-slate-400">
        Ingen trend-data for valgt periode
      </div>
    );
  }

  const chartData = points.map((p) => ({
    week: formatWeekLabel(p.weekStart),
    successRate: p.successRate,
    savedKr: Math.round(p.savedMrrOre / 100),
    totalRuns: p.totalRuns,
  }));

  return (
    <ResponsiveContainer width="100%" height={110}>
      <ComposedChart data={chartData} margin={{ top: 4, right: 8, bottom: 0, left: -20 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
        <XAxis
          dataKey="week"
          tick={{ fontSize: 9, fill: "#94a3b8" }}
          tickLine={false}
          axisLine={false}
        />
        <YAxis
          yAxisId="rate"
          domain={[0, 100]}
          tick={{ fontSize: 9, fill: "#94a3b8" }}
          tickLine={false}
          axisLine={false}
          tickFormatter={(v) => `${v}%`}
          width={32}
        />
        <YAxis
          yAxisId="mrr"
          orientation="right"
          tick={{ fontSize: 9, fill: "#94a3b8" }}
          tickLine={false}
          axisLine={false}
          tickFormatter={(v) => v > 0 ? `${v}kr` : ""}
          width={36}
        />
        <Tooltip
          contentStyle={{ fontSize: 11, padding: "4px 8px", border: "1px solid #e2e8f0", borderRadius: 6 }}
          formatter={(value: number, name: string) => {
            if (name === "successRate") return [`${value}%`, "Suksessrate"];
            if (name === "savedKr") return [`${value} kr`, "Reddet MRR"];
            if (name === "totalRuns") return [value, "Kjøringer"];
            return [value, name];
          }}
        />
        <Bar yAxisId="mrr" dataKey="savedKr" fill="#d1fae5" stroke="#6ee7b7" strokeWidth={1} radius={[2, 2, 0, 0]} name="savedKr" />
        <Line yAxisId="rate" type="monotone" dataKey="successRate" stroke="#3b82f6" strokeWidth={1.5} dot={{ r: 2, fill: "#3b82f6" }} activeDot={{ r: 3 }} name="successRate" />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

function AgentKpiCard({ kpi, trend }: { kpi: AgentKpi; trend?: AgentKpiWeekPoint[] }) {
  const patch = usePatchAgentConfig();
  const [showTrend, setShowTrend] = useState(false);

  const handleToggle = () => {
    patch.mutate({ agentType: kpi.agentType, enabled: !kpi.enabled });
  };

  const handleThreshold = (threshold: string) => {
    patch.mutate({ agentType: kpi.agentType, approvalThreshold: threshold });
  };

  return (
    <div
      className={`rounded-lg border p-4 transition-colors ${kpi.enabled ? "border-slate-200 bg-white" : "border-slate-100 bg-slate-50 opacity-70"}`}
      data-testid={`agent-card-${kpi.agentType}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-sm text-slate-800" data-testid={`agent-name-${kpi.agentType}`}>
              {AGENT_TYPE_LABELS[kpi.agentType] ?? kpi.agentType}
            </span>
            <span
              className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${kpi.enabled ? "bg-green-100 text-green-700 border border-green-200" : "bg-slate-100 text-slate-500 border border-slate-200"}`}
              data-testid={`badge-enabled-${kpi.agentType}`}
            >
              {kpi.enabled ? "Aktiv" : "Inaktiv"}
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
            {AGENT_TYPE_DESCRIPTIONS[kpi.agentType] ?? ""}
          </p>
        </div>
        <button
          className={`shrink-0 px-2 py-1 text-xs rounded transition-colors ${kpi.enabled ? "bg-slate-100 text-slate-600 hover:bg-red-50 hover:text-red-600 border border-slate-200" : "bg-green-50 text-green-700 hover:bg-green-100 border border-green-200"}`}
          onClick={handleToggle}
          disabled={patch.isPending}
          data-testid={`btn-toggle-${kpi.agentType}`}
        >
          {kpi.enabled ? "Deaktiver" : "Aktiver"}
        </button>
      </div>

      <div className="grid grid-cols-3 gap-3 mt-3">
        <div className="text-center">
          <div className="text-lg font-bold text-slate-800" data-testid={`kpi-runs-${kpi.agentType}`}>{kpi.totalRuns}</div>
          <div className="text-[10px] text-slate-400">Kjøringer (30d)</div>
        </div>
        <div className="text-center">
          <div className={`text-lg font-bold ${kpi.successRate >= 70 ? "text-green-700" : kpi.successRate >= 40 ? "text-amber-600" : "text-red-600"}`} data-testid={`kpi-success-${kpi.agentType}`}>
            {kpi.totalRuns > 0 ? `${kpi.successRate}%` : "—"}
          </div>
          <div className="text-[10px] text-slate-400">Suksessrate</div>
        </div>
        <div className="text-center">
          <div className="text-lg font-bold text-emerald-700" data-testid={`kpi-saved-mrr-${kpi.agentType}`}>
            {kpi.savedMrrOre > 0 ? `${formatOreAsKr(kpi.savedMrrOre)} kr` : "—"}
          </div>
          <div
            className="text-[10px] text-slate-400 underline decoration-dotted cursor-help"
            title="Bruker bekreftet reddet MRR der det finnes, ellers estimert verdi fra handlingen"
            data-testid={`kpi-saved-mrr-label-${kpi.agentType}`}
          >
            Reddet MRR
          </div>
        </div>
      </div>

      <div className="flex items-center gap-3 mt-3 pt-3 border-t border-slate-100">
        <div className="flex-1 min-w-0">
          <div className="text-[10px] text-slate-400 mb-0.5">Godkjennings-policy</div>
          <select
            className="text-xs border border-slate-200 rounded px-2 py-1 bg-white w-full"
            value={
              kpi.totalRuns === 0 ? "medium" : "medium"
            }
            onChange={(e) => handleThreshold(e.target.value)}
            disabled={patch.isPending}
            data-testid={`select-threshold-${kpi.agentType}`}
          >
            {Object.entries(THRESHOLD_LABELS).map(([val, label]) => (
              <option key={val} value={val}>{label}</option>
            ))}
          </select>
        </div>
        <div className="text-right shrink-0">
          <div className="text-[10px] text-slate-400">Siste kjøring</div>
          <div className="text-[10px] text-slate-600 font-medium" data-testid={`kpi-last-run-${kpi.agentType}`}>
            {kpi.lastRunAt
              ? new Date(kpi.lastRunAt).toLocaleDateString("nb-NO")
              : "Aldri"}
          </div>
        </div>
      </div>

      {kpi.avgLatencyMs !== null && (
        <div className="flex items-center gap-4 mt-2 text-[10px] text-slate-400">
          <span>Snitt latens: <span className="text-slate-600">{kpi.avgLatencyMs}ms</span></span>
          {kpi.avgCostUsd !== null && (
            <span>Snitt kostnad: <span className="text-slate-600">${kpi.avgCostUsd?.toFixed(5)}</span></span>
          )}
          <span>Prompt: <span className="text-slate-600">{kpi.promptVersion}</span></span>
          {kpi.failedRuns > 0 && (
            <span className="text-red-500">{kpi.failedRuns} feil</span>
          )}
        </div>
      )}

      <div className="mt-3 pt-2 border-t border-slate-100">
        <button
          className="flex items-center gap-1 text-[10px] text-blue-600 hover:text-blue-800 font-medium transition-colors"
          onClick={() => setShowTrend((x) => !x)}
          data-testid={`btn-trend-${kpi.agentType}`}
        >
          <svg className={`w-3 h-3 transition-transform ${showTrend ? "rotate-90" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
          {showTrend ? "Skjul trend" : "Vis trend (8 uker)"}
        </button>

        {showTrend && (
          <div className="mt-2" data-testid={`trend-chart-${kpi.agentType}`}>
            <div className="flex items-center gap-4 mb-1">
              <div className="flex items-center gap-1 text-[10px] text-slate-500">
                <span className="inline-block w-3 h-0.5 bg-blue-500 rounded" />
                Suksessrate
              </div>
              <div className="flex items-center gap-1 text-[10px] text-slate-500">
                <span className="inline-block w-3 h-2 bg-green-200 rounded-sm border border-green-300" />
                Reddet MRR
              </div>
            </div>
            <AgentTrendChart points={trend ?? []} />
          </div>
        )}
      </div>
    </div>
  );
}

function AgentRunRow({ run }: { run: AgentRun }) {
  const [expanded, setExpanded] = useState(false);
  const [rejectNote, setRejectNote] = useState("");
  const [showRejectInput, setShowRejectInput] = useState(false);
  const output = run.output as Record<string, unknown>;
  const approveMutation = useApproveAgentRun();

  const isPendingApproval = run.outcome === "pending" && run.approvalRequired;

  function handleApprove(e: React.MouseEvent) {
    e.stopPropagation();
    approveMutation.mutate({ runId: run.id, action: "approve" });
  }

  function handleRejectClick(e: React.MouseEvent) {
    e.stopPropagation();
    if (showRejectInput) {
      approveMutation.mutate({ runId: run.id, action: "reject", outcomeNote: rejectNote || undefined });
      setShowRejectInput(false);
      setRejectNote("");
    } else {
      setShowRejectInput(true);
    }
  }

  function handleCancelReject(e: React.MouseEvent) {
    e.stopPropagation();
    setShowRejectInput(false);
    setRejectNote("");
  }

  return (
    <div
      className={`border rounded-lg p-3 transition-colors cursor-pointer ${expanded ? "border-blue-300 bg-blue-50/30" : isPendingApproval ? "border-amber-300 bg-amber-50/30 hover:border-amber-400" : "border-slate-200 bg-white hover:border-slate-300"}`}
      onClick={() => setExpanded((x) => !x)}
      data-testid={`agent-run-row-${run.id}`}
    >
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-medium text-slate-700">
              {AGENT_TYPE_LABELS[run.agentType] ?? run.agentType}
            </span>
            <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${OUTCOME_COLORS[run.outcome] ?? ""}`}>
              {OUTCOME_LABELS[run.outcome] ?? run.outcome}
            </span>
            {run.approvalRequired && run.outcome === "pending" && (
              <span className="text-[10px] px-1.5 py-0.5 rounded font-medium bg-amber-100 text-amber-700">
                Venter godkjenning
              </span>
            )}
            <span className="text-[10px] text-slate-400 font-mono">
              {new Date(run.createdAt).toLocaleString("nb-NO")}
            </span>
            {run.modelUsed && (
              <span className="text-[10px] text-slate-400">{run.modelUsed}</span>
            )}
            {run.savedMrrOre > 0 && (
              <span className="text-[10px] text-emerald-700 font-medium">
                +{formatOreAsKr(run.savedMrrOre)} kr reddet
              </span>
            )}
          </div>
          {output.recommendedAction && (
            <p className="text-xs text-slate-600 mt-1">{String(output.recommendedAction)}</p>
          )}
          {output.reasoning && (
            <p className="text-[11px] text-slate-400 mt-0.5 italic">{String(output.reasoning)}</p>
          )}
        </div>
        <span className="text-slate-400 text-xs shrink-0">{expanded ? "▲" : "▼"}</span>
      </div>

      {isPendingApproval && (
        <div className="mt-2 pt-2 border-t border-amber-100" onClick={(e) => e.stopPropagation()}>
          {showRejectInput ? (
            <div className="flex items-center gap-2">
              <input
                type="text"
                className="flex-1 text-xs border border-slate-200 rounded px-2 py-1 focus:outline-none focus:border-slate-400"
                placeholder="Begrunnelse for avvisning (valgfritt)"
                value={rejectNote}
                onChange={(e) => setRejectNote(e.target.value)}
                onClick={(e) => e.stopPropagation()}
                data-testid={`agent-run-reject-note-${run.id}`}
              />
              <button
                className="text-[11px] px-2.5 py-1 rounded bg-red-100 text-red-700 hover:bg-red-200 font-medium disabled:opacity-50"
                onClick={handleRejectClick}
                disabled={approveMutation.isPending}
                data-testid={`agent-run-confirm-reject-${run.id}`}
              >
                Bekreft avvis
              </button>
              <button
                className="text-[11px] px-2 py-1 rounded bg-slate-100 text-slate-600 hover:bg-slate-200"
                onClick={handleCancelReject}
                data-testid={`agent-run-cancel-reject-${run.id}`}
              >
                Avbryt
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                className="text-[11px] px-3 py-1 rounded bg-emerald-600 text-white hover:bg-emerald-700 font-medium disabled:opacity-50"
                onClick={handleApprove}
                disabled={approveMutation.isPending}
                data-testid={`agent-run-approve-${run.id}`}
              >
                {approveMutation.isPending ? "Lagrer..." : "Godkjenn"}
              </button>
              <button
                className="text-[11px] px-3 py-1 rounded bg-red-100 text-red-700 hover:bg-red-200 font-medium disabled:opacity-50"
                onClick={handleRejectClick}
                disabled={approveMutation.isPending}
                data-testid={`agent-run-reject-${run.id}`}
              >
                Avvis
              </button>
            </div>
          )}
        </div>
      )}

      {expanded && (
        <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-2 gap-2 text-[10px]">
          <div>
            <div className="text-slate-400 font-medium mb-1">Input</div>
            <pre className="bg-slate-50 rounded p-1.5 overflow-x-auto text-slate-600 text-[10px] leading-relaxed max-h-32">
              {JSON.stringify(run.input, null, 2)}
            </pre>
          </div>
          <div>
            <div className="text-slate-400 font-medium mb-1">Output</div>
            <pre className="bg-slate-50 rounded p-1.5 overflow-x-auto text-slate-600 text-[10px] leading-relaxed max-h-32">
              {JSON.stringify(run.output, null, 2)}
            </pre>
          </div>
          {run.latencyMs !== null && (
            <div className="col-span-2 text-slate-400">
              Latens: {run.latencyMs}ms
              {run.costUsd !== null && ` · Kostnad: $${run.costUsd?.toFixed(5)}`}
              {run.approvedBy && ` · Godkjent av: ${run.approvedBy}`}
            </div>
          )}
          {run.outcomeNote && (
            <div className="col-span-2 text-slate-400">
              Notat: {run.outcomeNote}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const AGENT_FILTER_OPTIONS = [
  { value: "", label: "Alle agenter" },
  { value: "dunning_intelligence", label: "Dunning Intelligence" },
  { value: "cancellation_save", label: "Cancellation Save" },
  { value: "trial_conversion", label: "Trial Conversion" },
];

const OUTCOME_FILTER_OPTIONS = [
  { value: "", label: "Alle utfall" },
  { value: "pending", label: "Venter" },
  { value: "success", label: "Vellykket" },
  { value: "no_action", label: "Ingen handling" },
  { value: "error", label: "Feil" },
];

const CHANNEL_OPTIONS = [
  { value: "email", label: "Kun e-post" },
  { value: "sms", label: "Kun SMS" },
  { value: "both", label: "E-post og SMS" },
];

function AgentNotifySettingsPanel() {
  const { data, isLoading } = useAgentNotifySettings();
  const patch = usePatchAgentNotifySettings();
  const { toast } = useToast();
  const [channels, setChannels] = useState<"email" | "sms" | "both">("email");
  const [adminPhone, setAdminPhone] = useState("");
  const [isDirty, setIsDirty] = useState(false);

  // Synk lokalt state med server-data første gang det lastes inn
  const [synced, setSynced] = useState(false);
  if (data && !synced && !isDirty) {
    if (data.channels === "email" || data.channels === "sms" || data.channels === "both") {
      setChannels(data.channels);
    }
    setAdminPhone(data.adminPhone ?? "");
    setSynced(true);
  }

  const needsPhone = channels === "sms" || channels === "both";

  const handleSave = () => {
    patch.mutate(
      { channels, adminPhone: adminPhone.trim() || undefined },
      {
        onSuccess: () => {
          setIsDirty(false);
          toast({ title: "Innstillinger lagret", description: "Varslings-kanal er oppdatert." });
        },
        onError: (err) => {
          toast({ title: "Lagring feilet", description: err.message || "Ukjent feil", variant: "destructive" });
        },
      },
    );
  };

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-4" data-testid="panel-notify-settings">
      <div className="text-xs font-semibold text-slate-700 mb-3">Godkjennings-varsler</div>
      {isLoading ? (
        <div className="h-8 bg-slate-200 rounded animate-pulse w-32" />
      ) : (
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[10px] text-slate-500 mb-1">Varslings-kanal</label>
            <select
              className="text-xs border border-slate-200 rounded px-2 py-1.5 bg-white"
              value={channels}
              onChange={(e) => {
                setChannels(e.target.value as "email" | "sms" | "both");
                setIsDirty(true);
              }}
              data-testid="select-notify-channels"
            >
              {CHANNEL_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
          {needsPhone && (
            <div>
              <label className="block text-[10px] text-slate-500 mb-1">Mobilnummer for SMS</label>
              <input
                className="text-xs border border-slate-200 rounded px-2 py-1.5 bg-white w-44"
                type="tel"
                placeholder="+4799999999"
                value={adminPhone}
                onChange={(e) => { setAdminPhone(e.target.value); setIsDirty(true); }}
                data-testid="input-notify-phone"
              />
            </div>
          )}
          <button
            className="px-3 py-1.5 text-xs rounded bg-blue-600 text-white hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            onClick={handleSave}
            disabled={patch.isPending || !isDirty}
            data-testid="btn-save-notify-settings"
          >
            {patch.isPending ? "Lagrer…" : "Lagre"}
          </button>
          {!isDirty && data && (
            <span className="text-[10px] text-slate-400">
              Aktiv: {CHANNEL_OPTIONS.find((o) => o.value === data.channels)?.label ?? data.channels}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function AgentControlTowerTab() {
  const [agentFilter, setAgentFilter] = useState("");
  const [outcomeFilter, setOutcomeFilter] = useState("");
  const triggerEval = useTriggerAgentEval();
  const backfill = useBackfillAgentOutcomes();
  const [evalSummary, setEvalSummary] = useState<string | null>(null);
  const [backfillDone, setBackfillDone] = useState(false);
  const { rolle } = useAdminRole();
  const isSuperAdmin = rolle === "superadmin";
  const { toast } = useToast();

  const { data: kpis, isLoading: kpisLoading, isError: kpisError } = useAgentKpis();
  const { data: trendData } = useAgentKpiTrend(8);
  const { data: runs, isLoading: runsLoading } = useAgentRuns({
    agentType: agentFilter || undefined,
    outcome: outcomeFilter || undefined,
    limit: 50,
  });

  const handleEval = () => {
    triggerEval.mutate(undefined, {
      onSuccess: (data: Record<string, unknown>) => {
        if (typeof data.summary === "string") setEvalSummary(data.summary);
      },
    });
  };

  const handleBackfill = () => {
    backfill.mutate(undefined, {
      onSuccess: (data) => {
        setBackfillDone(true);
        toast({
          title: "Backfill fullført",
          description: `${data.doneCount} kjøringer satt til vellykket, ${data.dismissedCount} satt til avvist.`,
        });
      },
      onError: (err) => {
        toast({
          title: "Backfill feilet",
          description: err.message || "Ukjent feil",
          variant: "destructive",
        });
      },
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-800">Revenue-agenter</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Autonome agenter som driver dunning, churn-reduksjon og trial-konvertering.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isSuperAdmin && (
            <button
              className="px-3 py-1.5 text-xs rounded bg-amber-50 text-amber-700 hover:bg-amber-100 transition-colors border border-amber-200 disabled:opacity-50 disabled:cursor-not-allowed"
              onClick={handleBackfill}
              disabled={backfill.isPending || backfillDone}
              data-testid="btn-backfill-outcomes"
              title="Oppdaterer agent_runs-rader med outcome='pending' basert på tilknyttede revenue_actions (done→success, dismissed→rejected)"
            >
              {backfill.isPending ? "Kjører backfill…" : backfillDone ? "Backfill kjørt" : "Back-fill historiske utfall"}
            </button>
          )}
          <button
            className="px-3 py-1.5 text-xs rounded bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors border border-slate-200"
            onClick={handleEval}
            disabled={triggerEval.isPending}
            data-testid="btn-run-eval"
          >
            {triggerEval.isPending ? "Kjører eval…" : "Kjør eval-rapport"}
          </button>
        </div>
      </div>

      {evalSummary && (
        <div className="p-3 rounded-lg border border-blue-200 bg-blue-50/50 text-xs text-slate-700 whitespace-pre-wrap" data-testid="eval-summary">
          <div className="text-[10px] text-blue-600 font-semibold mb-1">Eval-rapport</div>
          {evalSummary}
        </div>
      )}

      {isSuperAdmin && <AgentNotifySettingsPanel />}

      {kpisLoading && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-36 bg-slate-100 rounded-lg animate-pulse" />
          ))}
        </div>
      )}

      {kpisError && (
        <div className="text-sm text-red-600 p-4 border border-red-200 rounded-lg bg-red-50" data-testid="error-agent-kpis">
          Kunne ikke laste agent-KPIer.
        </div>
      )}

      {!kpisLoading && !kpisError && kpis && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3" data-testid="agent-kpi-grid">
          {kpis.map((kpi) => (
            <AgentKpiCard key={kpi.agentType} kpi={kpi} trend={trendData?.[kpi.agentType]} />
          ))}
        </div>
      )}

      <div>
        <div className="flex items-center gap-3 mb-3">
          <h4 className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Kjørings-logg</h4>
          <select
            className="text-xs border border-slate-200 rounded px-2 py-1.5 bg-white"
            value={agentFilter}
            onChange={(e) => setAgentFilter(e.target.value)}
            data-testid="select-agent-filter"
          >
            {AGENT_FILTER_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
          <select
            className="text-xs border border-slate-200 rounded px-2 py-1.5 bg-white"
            value={outcomeFilter}
            onChange={(e) => setOutcomeFilter(e.target.value)}
            data-testid="select-outcome-filter"
          >
            {OUTCOME_FILTER_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
          {runs && (
            <span className="text-xs text-slate-400">{runs.total} kjøringer totalt</span>
          )}
        </div>

        {runsLoading && (
          <div className="space-y-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-14 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        )}

        {!runsLoading && (runs?.runs ?? []).length === 0 && (
          <div className="text-sm text-slate-400 p-8 text-center border border-dashed border-slate-200 rounded-lg" data-testid="empty-agent-runs">
            Ingen agent-kjøringer ennå. Agentene kjøres daglig via scheduler.
          </div>
        )}

        {!runsLoading && (runs?.runs ?? []).length > 0 && (
          <div className="space-y-2" data-testid="agent-runs-list">
            {runs!.runs.map((run) => (
              <AgentRunRow key={run.id} run={run} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------
// Task #3160 — Historikk tab: lukkede handlinger + ROI-aggregater
// -----------------------------------------------------------------------

// Micro bar-chart for weekly trend (no external dep — pure SVG)
function TrendChart({ weeks }: { weeks: RevenueHistorikkWeek[] }) {
  if (weeks.length === 0) {
    return (
      <div className="text-xs text-slate-400 text-center py-4">
        Ingen data for de siste 12 ukene.
      </div>
    );
  }
  const maxTotal = Math.max(...weeks.map((w) => w.doneCount + w.dismissedCount), 1);
  const barW = 28;
  const gap = 6;
  const chartH = 60;
  const totalW = weeks.length * (barW + gap);

  return (
    <div className="overflow-x-auto" data-testid="trend-chart">
      <svg width={totalW} height={chartH + 20} aria-label="Ukentlig trend">
        {weeks.map((w, i) => {
          const x = i * (barW + gap);
          const doneH = Math.round((w.doneCount / maxTotal) * chartH);
          const dismissH = Math.round((w.dismissedCount / maxTotal) * chartH);
          const label = w.weekStart ? w.weekStart.slice(5) : "";
          return (
            <g key={w.weekStart} data-testid={`trend-bar-${w.weekStart}`}>
              <rect x={x} y={chartH - doneH - dismissH} width={barW} height={dismissH} fill="#e2e8f0" rx={2} />
              <rect x={x} y={chartH - doneH} width={barW} height={doneH} fill="#3b82f6" rx={2} />
              <text x={x + barW / 2} y={chartH + 14} textAnchor="middle" fontSize={8} fill="#94a3b8">{label}</text>
            </g>
          );
        })}
      </svg>
      <div className="flex gap-3 mt-1 text-[10px] text-slate-500">
        <span className="flex items-center gap-1">
          <span className="inline-block w-2.5 h-2.5 rounded-sm bg-blue-500" />
          Fullført
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block w-2.5 h-2.5 rounded-sm bg-slate-200" />
          Avvist
        </span>
      </div>
    </div>
  );
}

function HistorikkRow({ action }: { action: RevenueHistorikkAction }) {
  const isDone = action.status === "done";
  const customerName = [action.customer.firstName, action.customer.lastName]
    .filter(Boolean).join(" ").trim() || action.customer.email || "Ukjent";

  return (
    <div
      className="border border-slate-200 bg-white rounded-lg p-3 flex items-start gap-3"
      data-testid={`historikk-row-${action.id}`}
    >
      <div className="mt-0.5 shrink-0">
        {isDone ? (
          <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-100 text-emerald-600 text-[10px] font-bold">✓</span>
        ) : (
          <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-slate-100 text-slate-400 text-[10px] font-bold">×</span>
        )}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-medium text-slate-800 text-xs">{customerName}</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
            {ACTION_TYPE_LABELS[action.actionType] ?? action.actionType}
          </span>
          <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${PRIORITY_COLORS[action.priority] ?? ""}`}>
            {PRIORITY_LABELS[action.priority] ?? action.priority}
          </span>
          <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${isDone ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
            {isDone ? "Fullført" : "Avvist"}
          </span>
        </div>
        <div className="flex items-center gap-3 mt-1 text-[10px] text-slate-400 flex-wrap">
          {action.estimatedMrrAtRiskOre > 0 && (
            <span>
              Estimert MRR i risiko:{" "}
              <span className="font-semibold text-red-500" data-testid={`historikk-est-mrr-${action.id}`}>
                {formatOreAsKr(action.estimatedMrrAtRiskOre)} kr
              </span>
            </span>
          )}
          {isDone && action.confirmedSavedMrrOre !== null && (
            <span>
              Faktisk reddet:{" "}
              <span className="font-semibold text-emerald-600" data-testid={`historikk-saved-mrr-${action.id}`}>
                {formatOreAsKr(action.confirmedSavedMrrOre)} kr
              </span>
            </span>
          )}
          {action.closedAt && (
            <span>Lukket: {new Date(action.closedAt).toLocaleDateString("nb-NO")}</span>
          )}
        </div>
        {action.outcome && (
          <p className="text-[10px] text-slate-500 mt-1 italic" data-testid={`historikk-outcome-${action.id}`}>
            "{action.outcome}"
          </p>
        )}
      </div>
    </div>
  );
}

function HistorikkTab() {
  const [typeFilter, setTypeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const { data, isLoading, isError } = useRevenueHistorikk(
    typeFilter || undefined,
    statusFilter || undefined,
  );

  const summary = data?.summary;

  return (
    <div className="space-y-5" data-testid="historikk-tab">
      {/* Aggregerte ROI-kort */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" data-testid="historikk-summary">
        <div className="border border-slate-200 rounded-lg p-3 bg-white">
          <div className="text-[10px] text-slate-500 mb-1">Handlinger fullført</div>
          <div className="text-2xl font-bold text-emerald-600" data-testid="summary-done-count">
            {isLoading ? "—" : (summary?.doneCount ?? 0)}
          </div>
        </div>
        <div className="border border-slate-200 rounded-lg p-3 bg-white">
          <div className="text-[10px] text-slate-500 mb-1">Avviste handlinger</div>
          <div className="text-2xl font-bold text-slate-500" data-testid="summary-dismissed-count">
            {isLoading ? "—" : (summary?.dismissedCount ?? 0)}
          </div>
        </div>
        <div className="border border-slate-200 rounded-lg p-3 bg-white">
          <div className="text-[10px] text-slate-500 mb-1">MRR-risiko håndtert</div>
          <div className="text-xl font-bold text-blue-700" data-testid="summary-mrr-haandtert">
            {isLoading ? "—" : `${formatOreAsKr(summary?.mrrRisikoHaandtertOre ?? 0)} kr`}
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">fullførte tiltak</div>
        </div>
        <div className="border border-slate-200 rounded-lg p-3 bg-white">
          <div className="text-[10px] text-slate-500 mb-1">MRR-risiko avvist</div>
          <div className="text-xl font-bold text-amber-600" data-testid="summary-mrr-avvist">
            {isLoading ? "—" : `${formatOreAsKr(summary?.mrrRisikoAvvistOre ?? 0)} kr`}
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">avviste tiltak</div>
        </div>
        <div className="border border-slate-200 rounded-lg p-3 bg-white">
          <div className="text-[10px] text-slate-500 mb-1">Bekreftet MRR reddet</div>
          <div className="text-xl font-bold text-emerald-700" data-testid="summary-mrr-confirmed">
            {isLoading ? "—" : `${formatOreAsKr(summary?.confirmedSavedMrrOre ?? 0)} kr`}
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">faktisk innrapportert</div>
        </div>
      </div>

      {/* Ukentlig trend */}
      <div className="border border-slate-200 rounded-lg p-4 bg-white">
        <div className="text-xs font-medium text-slate-600 mb-3">Handlinger avsluttet per uke (siste 12 uker)</div>
        {isLoading ? (
          <div className="h-16 bg-slate-100 rounded animate-pulse" />
        ) : (
          <TrendChart weeks={data?.weeklyTrend ?? []} />
        )}
      </div>

      {/* Filtre + liste */}
      <div className="space-y-3">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex rounded-md border border-slate-200 overflow-hidden text-xs" data-testid="historikk-status-filter">
            {[
              { value: "", label: "Alle" },
              { value: "done", label: "Fullførte" },
              { value: "dismissed", label: "Avviste" },
            ].map((opt) => (
              <button
                key={opt.value}
                onClick={() => setStatusFilter(opt.value)}
                data-testid={`btn-historikk-status-${opt.value || "alle"}`}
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
            data-testid="historikk-type-filter"
          >
            {ACTION_TYPE_FILTER_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>

          {data && (
            <span className="text-xs text-slate-400">{data.total} handlinger totalt</span>
          )}
        </div>

        {isLoading && (
          <div className="space-y-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-16 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        )}

        {isError && (
          <div className="text-sm text-red-600 p-4 border border-red-200 rounded-lg bg-red-50" data-testid="error-historikk">
            Kunne ikke laste historikk.
          </div>
        )}

        {!isLoading && !isError && (data?.actions ?? []).length === 0 && (
          <div className="text-sm text-slate-400 p-8 text-center border border-dashed border-slate-200 rounded-lg" data-testid="empty-historikk">
            Ingen lukkede handlinger ennå.
          </div>
        )}

        {!isLoading && !isError && (data?.actions ?? []).length > 0 && (
          <div className="space-y-2" data-testid="historikk-list">
            {data!.actions.map((action) => (
              <HistorikkRow key={action.id} action={action} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------
// Main page
// -----------------------------------------------------------------------
const REVENUE_TABS = [
  { id: "handlingsko", label: "Handlingskø" },
  { id: "kundehelse", label: "Kundehelse" },
  { id: "agenter", label: "Agenter" },
  { id: "historikk", label: "Historikk" },
];

export default function RevenueSenter() {
  const initialTab = (() => {
    const q = new URLSearchParams(window.location.search).get("tab");
    if (q === "kundehelse" || q === "agenter" || q === "handlingsko" || q === "historikk") return q;
    return "handlingsko";
  })();
  const [activeTab, setActiveTab] = useState<"handlingsko" | "kundehelse" | "agenter" | "historikk">(initialTab);

  const { data: pendingRunsData } = useAgentRuns({ outcome: "pending", limit: 100 });
  const pendingApprovalCount = (pendingRunsData?.runs ?? []).filter(
    (r) => r.approvalRequired && r.outcome === "pending"
  ).length;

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
              <span className="flex items-center gap-1.5">
                {t.label}
                {t.id === "agenter" && pendingApprovalCount > 0 && (
                  <span
                    className="inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full text-[10px] font-semibold bg-amber-500 text-white leading-none"
                    data-testid="badge-pending-approval-count"
                  >
                    {pendingApprovalCount}
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>

        {activeTab === "handlingsko" && <HandlingskøTab />}
        {activeTab === "kundehelse" && <KundehelseTab />}
        {activeTab === "agenter" && <AgentControlTowerTab />}
        {activeTab === "historikk" && <HistorikkTab />}
      </div>
    </NerveShell>
  );
}
