// Task #483 — Onboarding-sjekkliste for fronter som ikke er ferdig provisjonert.
//
// Vises på MatrixCorePanel kun når MINST én front har gjenstående steg.
// Når alle fronter er 100 % provisjonert skjules hele kortet (parent
// returnerer null) — ikke bare radene.

import { useQueries, useQuery } from "@tanstack/react-query";
import { fetchJson } from "@/hooks/useAdminApi";
import { Card } from "../shared/_shell";

interface FrontRow {
  id: string;
  slug: string;
  name: string;
  isActive: boolean | null;
  isDefault: boolean | null;
}
interface ProvisioningStatus {
  frontId: string;
  steps: Array<{ id: string; label: string; required: boolean; done: boolean; skipped: boolean }>;
  completedCount: number;
  totalCount: number;
  isComplete: boolean;
}

function ChecklistRow({ front, status }: { front: FrontRow; status: ProvisioningStatus }) {
  if (status.isComplete) return null;
  const pct = Math.round((status.completedCount / status.totalCount) * 100);
  return (
    <div className="border border-slate-200 rounded-md p-3 mb-2 last:mb-0" data-testid={`checklist-front-${front.id}`}>
      <div className="flex items-center justify-between mb-2">
        <div>
          <div className="text-sm font-medium text-slate-800">{front.name}</div>
          <div className="text-[11px] font-mono text-slate-500">{status.completedCount} / {status.totalCount} steg</div>
        </div>
        <button
          type="button"
          onClick={() => {
            if (typeof window !== "undefined") {
              window.dispatchEvent(new CustomEvent("matrixcore:open-front-wizard", { detail: { frontId: front.id } }));
            }
          }}
          className="text-[11px] bg-cyan-600 text-white rounded px-2.5 py-1 hover:bg-cyan-700"
          data-testid={`btn-resume-wizard-${front.id}`}
        >
          Fortsett oppsett
        </button>
      </div>
      <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden mb-2">
        <div className="h-full bg-cyan-500 transition-all" style={{ width: `${pct}%` }} />
      </div>
      <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
        {status.steps.map((s) => (
          <li key={s.id} className="flex items-center gap-1.5" data-testid={`checklist-step-${front.id}-${s.id}`}>
            <span
              className={`inline-grid place-items-center w-4 h-4 rounded-full text-[9px] ${
                s.done ? "bg-emerald-100 text-emerald-700" :
                s.skipped ? "bg-slate-100 text-slate-400" :
                "bg-amber-50 text-amber-600 border border-amber-200"
              }`}
              aria-hidden="true"
            >
              {s.done ? "✓" : s.skipped ? "↷" : "·"}
            </span>
            <span className={s.done || s.skipped ? "text-slate-500" : "text-slate-800"}>{s.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function FrontOnboardingChecklist() {
  const fronts = useQuery<FrontRow[]>({
    queryKey: ["/api/admin/fronts"],
    queryFn: () => fetchJson<FrontRow[]>("/api/admin/fronts"),
    staleTime: 60_000,
  });
  const frontList = fronts.data ?? [];

  // Hent provisjonerings-status for ALLE fronter parallelt slik at vi kan
  // skjule hele kortet når 100 % er ferdig.
  const statusQueries = useQueries({
    queries: frontList.map((f) => ({
      queryKey: ["/api/admin/fronts", f.id, "provisioning"],
      queryFn: () => fetchJson<ProvisioningStatus>(`/api/admin/fronts/${f.id}/provisioning`),
      staleTime: 30_000,
    })),
  });

  if (frontList.length === 0) return null;

  const pairs = frontList
    .map((front, i) => ({ front, status: statusQueries[i]?.data }))
    .filter((p): p is { front: FrontRow; status: ProvisioningStatus } => !!p.status);

  // Vent til alle statuser er lastet (unngå "blink" mens ting laster).
  const stillLoading = statusQueries.some((q) => q.isLoading);
  if (stillLoading && pairs.length === 0) return null;

  const incomplete = pairs.filter((p) => !p.status.isComplete);
  if (incomplete.length === 0) return null;

  return (
    <Card title="Onboarding" subtitle="Fortsett oppsettet av nye fronter">
      <div data-testid="checklist-onboarding-list">
        {incomplete.map(({ front, status }) => (
          <ChecklistRow key={front.id} front={front} status={status} />
        ))}
      </div>
    </Card>
  );
}
