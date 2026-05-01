// Task #636 — Visuell flow-bygger med ekte runtime-engine bak.
// CRUD via /api/admin/automation/flows + "Kjør nå" via
// /api/admin/automation/flows/:id/run. Run-history vises fra
// /api/admin/automation/runs?kind=automation_flow&referenceId=<id>.
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  NerveShell, KpiCard, AiInsightRow, Card, StatusPill, ACCENTS, matrixcoreNav, runStatusPill,
} from "./_shell";
import {
  useAutomationFlows, useAutomationRuns, adminModulesApi,
  type AutomationFlowRow, type AutomationRunRow,
} from "@/hooks/useAdminApi";

const accent = ACCENTS.cyan;

const TRIGGERS = [
  { value: "manual", label: "Manuell — utløses fra «Kjør nå»" },
  { value: "order_created", label: "Ordre opprettet" },
  { value: "cart_abandoned", label: "Forlatt handlevogn" },
];

function StateNote({ children, testId, tone = "info" }: { children: React.ReactNode; testId: string; tone?: "info" | "warn" }) {
  const cls = tone === "warn" ? "bg-amber-50 border-amber-200 text-amber-800" : "bg-slate-50 border-slate-100 text-slate-500";
  return <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>{children}</div>;
}

function statusTone(s: AutomationRunRow["status"]): "ok" | "warn" | "crit" | "neutral" {
  if (s === "completed") return "ok";
  if (s === "failed") return "crit";
  if (s === "skipped") return "neutral";
  return "warn";
}

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" });
  } catch { return iso; }
}

function FlowDrawer({ open, onClose, onSaved, editing }: {
  open: boolean; onClose: () => void; onSaved: () => void; editing: AutomationFlowRow | null;
}) {
  const [name, setName] = useState(editing?.name ?? "");
  const [trigger, setTrigger] = useState(editing?.trigger ?? "manual");
  const [description, setDescription] = useState(editing?.description ?? "");
  const [isActive, setIsActive] = useState(editing?.isActive ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex" data-testid="overlay-autoflow-drawer">
      <div className="flex-1 bg-black/40" onClick={onClose} />
      <div className="w-[460px] bg-white shadow-2xl p-6 overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">{editing ? "Rediger automatisering" : "Ny automatisering"}</h2>
          <button onClick={onClose} className="text-slate-500" data-testid="btn-close-autoflow-drawer">✕</button>
        </div>
        <div className="space-y-4">
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">Navn</label>
            <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2" data-testid="input-autoflow-name" />
          </div>
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">Trigger</label>
            <select value={trigger} onChange={(e) => setTrigger(e.target.value)} className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white" data-testid="select-autoflow-trigger">
              {TRIGGERS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </div>
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">Beskrivelse</label>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 min-h-[80px]" data-testid="input-autoflow-desc" />
          </div>
          <label className="flex items-center gap-3 text-sm text-slate-700">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} data-testid="checkbox-autoflow-active" />
            Aktivér automatisering (kjøres av scheduler)
          </label>
          {error && <div className="text-[12px] text-rose-600" data-testid="text-autoflow-error">{error}</div>}
          <div className="flex justify-end gap-2 pt-4 border-t">
            <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5">Avbryt</button>
            <button
              disabled={!name.trim() || !trigger.trim() || saving}
              onClick={async () => {
                setSaving(true); setError(null);
                try {
                  const body = { name: name.trim(), trigger, description: description || null, isActive };
                  if (editing) await adminModulesApi.updateAutomationFlow(editing.id, body);
                  else await adminModulesApi.createAutomationFlow(body);
                  onSaved(); onClose();
                } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setSaving(false); }
              }}
              className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50`}
              data-testid="btn-save-autoflow"
            >{saving ? "Lagrer…" : editing ? "Lagre" : "Opprett automatisering"}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function AutomatiseringsBygger() {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const flowsQ = useAutomationFlows({ page, search });
  const runsQ = useAutomationRuns({ kind: "automation_flow", limit: 50 });
  const flows = flowsQ.data?.rows ?? [];
  const runs = runsQ.data?.rows ?? [];
  const total = flowsQ.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / 25));
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<AutomationFlowRow | null>(null);
  const [running, setRunning] = useState<string | null>(null);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["/api/admin/automation/flows"] });
    qc.invalidateQueries({ queryKey: ["/api/admin/automation/runs"] });
  };

  const onDelete = async (f: AutomationFlowRow) => {
    if (!confirm(`Slette automatisering «${f.name}»?`)) return;
    await adminModulesApi.deleteAutomationFlow(f.id);
    refresh();
  };

  const onRunNow = async (f: AutomationFlowRow) => {
    setRunning(f.id);
    try {
      await adminModulesApi.runAutomationFlow(f.id);
    } catch (e) {
      alert(`Kunne ikke kjøre: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setRunning(null);
      refresh();
    }
  };

  // Slå sammen sist-kjøring per flow for status-pillen.
  const lastRunByFlow = new Map<string, AutomationRunRow>();
  for (const r of runs) {
    if (!r.referenceId) continue;
    if (!lastRunByFlow.has(r.referenceId)) lastRunByFlow.set(r.referenceId, r);
  }

  const activeCount = flows.filter((f) => f.isActive).length;
  const failedCount = runs.filter((r) => r.status === "failed").length;

  return (
    <NerveShell
      activeHub="matrixcore" brand="Royal Tan" productName="MATRIX"
      pageCrumbs={["MatrixCore", "Automatiserings-bygger"]}
      pageTitle="Automatiserings-bygger" pageSubtitle="Bygg flows som faktisk kjøres av scheduleren — hver kjøring loggføres."
      nav={matrixcoreNav("auto")} accent={accent}
      headerActions={
        <button onClick={() => { setEditing(null); setDrawerOpen(true); }} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-autoflow">+ Ny automatisering</button>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Automatiseringer</div>
        <div className="text-sm text-slate-500 mt-0.5">{total} {total === 1 ? "flow" : "flows"} totalt · {activeCount} aktive</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="AKTIVE FLOWS"  value={flowsQ.isSuccess ? String(activeCount) : "—"} sub={`av ${total} totalt`} icon="↻" />
        <KpiCard accent={accent} label="KJØRINGER 50"  value={String(runs.length)} sub="siste registrert" icon="≡" />
        <KpiCard accent={accent} label="FEILEDE"       value={String(failedCount)} sub="krever undersøkelse" icon="!" />
        <KpiCard accent={accent} label="SIDE"          value={`${page}/${totalPages}`} sub="paginering" icon="$" />
      </div>

      <AiInsightRow
        items={[
          { tone: failedCount > 0 ? "advarsel" : "mulighet", label: "RUNTIME",
            text: failedCount > 0 ? `${failedCount} kjøringer har feilet` : "Ingen feilede kjøringer registrert",
            sub: failedCount > 0 ? "Sjekk feilmelding i kjørings-historikken." : "Engine kjører rent." },
          { tone: "mulighet", label: "OPPSETT",
            text: total === 0 ? "Ingen automatiseringer ennå" : `${total} flows opprettet`,
            sub: total === 0 ? "Start enkelt: en order_created-flow er ofte mest verdifull." : "Aktivér de mest verdifulle først." },
        ]}
      />

      <Card title="Flows" subtitle={`${total} ${total === 1 ? "flow" : "flows"}`}
        action={
          <input type="text" placeholder="Søk flow…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 w-44 focus:outline-none focus:ring-1 focus:ring-cyan-500" data-testid="input-search-autoflow" />
        }
      >
        {flowsQ.isLoading && <StateNote testId="state-autoflows-loading">Henter automatiseringer…</StateNote>}
        {flowsQ.isError && <StateNote testId="state-autoflows-error" tone="warn">Feil: {(flowsQ.error as Error).message}</StateNote>}
        {flowsQ.isSuccess && flows.length === 0 && (
          <div className="py-10 text-center" data-testid="empty-autoflows">
            <div className="text-sm text-slate-700 font-medium">Ingen automatiseringer ennå.</div>
            <div className="text-[12px] text-slate-500 mt-1 mb-3">Opprett din første flow — den blir plukket opp av scheduleren med en gang den aktiveres.</div>
            <button onClick={() => { setEditing(null); setDrawerOpen(true); }} className={`text-sm ${accent.bg} text-white rounded-md px-4 py-2`} data-testid="btn-empty-create-autoflow">Opprett din første automatisering</button>
          </div>
        )}
        {flows.length > 0 && (
          <ul className="divide-y divide-slate-100">
            {flows.map((f, i) => {
              const last = lastRunByFlow.get(f.id);
              return (
                <li key={f.id} className="py-3.5 flex items-center gap-4 hover:bg-slate-50 -mx-3 px-3 rounded transition" data-testid={`row-autoflow-${i}`}>
                  <div className="w-9 h-9 rounded-md bg-cyan-50 text-cyan-600 grid place-items-center text-sm shrink-0">↻</div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-slate-800" data-testid={`text-autoflow-name-${i}`}>{f.name}</span>
                      <StatusPill tone={f.isActive ? "ok" : "neutral"}>{f.isActive ? "Aktiv" : "Pauset"}</StatusPill>
                      {(() => {
                        // Task #636 — Felles ærlig sannhetstabell. automation_flows
                        // er event-trigget (ingen schedule-kadens), så foreldet-
                        // sjekken slår ikke inn — kun ingen-runs-yet (gul "Aldri
                        // kjørt") + last-status-mapping.
                        const pill = runStatusPill({
                          isActive: f.isActive,
                          lastStatus: last?.status ?? null,
                          lastFinishedAt: last?.finishedAt ?? last?.startedAt ?? null,
                        });
                        if (!pill) return null;
                        return <span data-testid={`pill-autoflow-last-${i}`}><StatusPill tone={pill.tone}>{pill.label}</StatusPill></span>;
                      })()}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1" data-testid={`text-autoflow-trigger-${i}`}>
                      Utløser: {f.trigger}{f.description ? ` · ${f.description}` : ""}
                      {f.lastRunAt && <> · Sist kjørt: {fmtDate(f.lastRunAt)}</>}
                    </div>
                  </div>
                  <button
                    onClick={() => onRunNow(f)} disabled={running === f.id}
                    className="text-[11px] border border-cyan-200 text-cyan-700 rounded-md px-2.5 py-1 hover:bg-cyan-50 disabled:opacity-50 shrink-0"
                    data-testid={`btn-run-autoflow-${i}`}
                  >{running === f.id ? "Kjører…" : "Kjør nå"}</button>
                  <button onClick={() => { setEditing(f); setDrawerOpen(true); }} className="text-[11px] border border-slate-200 rounded-md px-2.5 py-1 hover:bg-slate-50 text-slate-700 shrink-0" data-testid={`btn-edit-autoflow-${i}`}>Rediger</button>
                  <button onClick={() => onDelete(f)} className="text-[11px] text-rose-600 hover:underline" data-testid={`btn-delete-autoflow-${i}`}>Slett</button>
                </li>
              );
            })}
          </ul>
        )}
        {flows.length > 0 && (
          <div className="flex items-center justify-between mt-4 pt-3 border-t border-slate-100">
            <div className="text-[11px] text-slate-500" data-testid="text-pagination">Side {page} av {totalPages} · {total} totalt</div>
            <div className="flex gap-2">
              <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="text-[11px] border border-slate-200 rounded px-2 py-1 disabled:opacity-50" data-testid="btn-prev-page">← Forrige</button>
              <button disabled={page >= totalPages} onClick={() => setPage(page + 1)} className="text-[11px] border border-slate-200 rounded px-2 py-1 disabled:opacity-50" data-testid="btn-next-page">Neste →</button>
            </div>
          </div>
        )}
      </Card>

      <Card title="Kjøringer — siste 50" subtitle="Alle automation_runs på tvers av admin-modulene">
        {runsQ.isLoading && <StateNote testId="state-runs-loading">Henter kjørings-historikk…</StateNote>}
        {runsQ.isError && <StateNote testId="state-runs-error" tone="warn">Klarte ikke hente kjørings-historikk</StateNote>}
        {runsQ.isSuccess && runs.length === 0 && (
          <StateNote testId="state-runs-empty">Ingen kjøringer registrert ennå. Aktiver en flow eller vent på neste scheduler-tick.</StateNote>
        )}
        {runs.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="text-left py-1.5 pr-3">Tid</th>
                  <th className="text-left py-1.5 pr-3">Type</th>
                  <th className="text-left py-1.5 pr-3">Status</th>
                  <th className="text-right py-1.5 pr-3">Varighet</th>
                  <th className="text-left py-1.5">Detaljer / feil</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => {
                  // Beregn varighet på klientsiden — ingen `duration_ms`-kolonne i schema.
                  const dur = r.finishedAt ? new Date(r.finishedAt).getTime() - new Date(r.startedAt).getTime() : null;
                  return (
                  <tr key={r.id} className="border-t border-slate-100" data-testid={`row-autorun-${r.id}`}>
                    <td className="py-1.5 pr-3 whitespace-nowrap text-[12px] text-slate-700">{fmtDate(r.startedAt)}</td>
                    <td className="py-1.5 pr-3 font-mono text-[11px] text-slate-600">{r.kind}</td>
                    <td className="py-1.5 pr-3"><StatusPill tone={statusTone(r.status)}>{r.status}</StatusPill></td>
                    <td className="py-1.5 pr-3 text-right text-[12px] tabular-nums text-slate-600">{dur != null && dur >= 0 ? `${(dur / 1000).toFixed(2)}s` : "—"}</td>
                    <td className="py-1.5 text-[12px] text-slate-600 max-w-[420px] truncate">{r.errorMessage ?? (r.details ? JSON.stringify(r.details) : "—")}</td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <FlowDrawer key={editing?.id ?? "new"} open={drawerOpen} onClose={() => setDrawerOpen(false)} onSaved={refresh} editing={editing} />
    </NerveShell>
  );
}
