// Task #784 — Smart inbox-AI dedikert side. Lister alle aktive signaler
// med filter på alvorsgrad og type. Bygger på samme `SmartInboxSection`-
// API som widgeten på EcomKommandoSentral, men viser hele listen og
// med utvidede filtre.

import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, Card } from "./_shell";
import { InboxSignalInfoButton } from "./InboxSignalInfo";
import { useDefaultFront } from "@/hooks/useAdminApi";

const accent = { dot: "bg-blue-500", text: "text-blue-700" };

type InboxSeverity = "info" | "warn" | "action_needed" | "crit";

interface InboxSignalDto {
  id: string;
  type: string;
  severity: InboxSeverity;
  title: string;
  body: string;
  suggestionId: string | null;
  context: Record<string, unknown>;
  generatedBy?: string;
  createdAt: string;
  dismissedAt: string | null;
  snoozedUntil: string | null;
}

const SEVERITIES: { key: InboxSeverity | "all"; label: string }[] = [
  { key: "all", label: "Alle" },
  { key: "crit", label: "Kritisk" },
  { key: "action_needed", label: "Handling" },
  { key: "warn", label: "Advarsel" },
  { key: "info", label: "Info" },
];

function severityCls(s: InboxSeverity): string {
  if (s === "crit") return "text-rose-700 bg-rose-50 border-rose-200";
  if (s === "action_needed") return "text-amber-700 bg-amber-50 border-amber-200";
  if (s === "warn") return "text-amber-600 bg-amber-50 border-amber-200";
  return "text-slate-600 bg-slate-50 border-slate-200";
}

export default function InboxAlt() {
  const [sev, setSev] = useState<InboxSeverity | "all">("all");
  const [typeFilter, setTypeFilter] = useState<string>("");
  const [confirmSignal, setConfirmSignal] = useState<InboxSignalDto | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const defaultFront = useDefaultFront();
  const frontId = defaultFront.data?.id ?? null;
  const qc = useQueryClient();
  const queryKey = ["/api/admin/inbox/signals", frontId ?? "all", sev, typeFilter];

  const q = useQuery<{ signals: InboxSignalDto[] }>({
    queryKey,
    queryFn: () => {
      const p = new URLSearchParams({ limit: "100" });
      if (frontId) p.set("frontId", frontId);
      if (sev !== "all") p.set("severity", sev);
      if (typeFilter) p.set("type", typeFilter);
      return fetch(`/api/admin/inbox/signals?${p.toString()}`, { credentials: "include" })
        .then((r) => (r.ok ? r.json() : { signals: [] }));
    },
    refetchInterval: 60_000,
  });

  const invalidate = () => qc.invalidateQueries({ queryKey });
  const post = (path: string, body?: unknown) =>
    fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => {
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? "Feilet");
      return r.json();
    });
  const clearSelection = () => setSelected(new Set());
  const execMut = useMutation({ mutationFn: (id: string) => post(`/api/admin/inbox/signals/${id}/execute`, {}), onSuccess: invalidate });
  const dismissMut = useMutation({ mutationFn: (id: string) => post(`/api/admin/inbox/signals/${id}/dismiss`), onSuccess: invalidate });
  const snoozeMut = useMutation({ mutationFn: (vars: { id: string; hours: number }) => post(`/api/admin/inbox/signals/${vars.id}/snooze`, { hours: vars.hours }), onSuccess: invalidate });
  const bulkDismissMut = useMutation({
    mutationFn: (ids: string[]) => post(`/api/admin/inbox/signals/bulk-dismiss`, { ids }),
    onSuccess: () => { clearSelection(); invalidate(); },
  });
  const bulkSnoozeMut = useMutation({
    mutationFn: (vars: { ids: string[]; hours: number }) => post(`/api/admin/inbox/signals/bulk-snooze`, vars),
    onSuccess: () => { clearSelection(); invalidate(); },
  });

  const signals = q.data?.signals ?? [];
  const types = useMemo(() => Array.from(new Set(signals.map((s) => s.type))).sort(), [signals]);
  const visibleIds = useMemo(() => signals.map((s) => s.id), [signals]);
  const selectedIds = useMemo(() => visibleIds.filter((id) => selected.has(id)), [visibleIds, selected]);
  const allVisibleSelected = visibleIds.length > 0 && selectedIds.length === visibleIds.length;
  const someVisibleSelected = selectedIds.length > 0 && !allVisibleSelected;
  const toggleOne = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const toggleAll = () => {
    setSelected((prev) => {
      if (visibleIds.every((id) => prev.has(id))) {
        const next = new Set(prev);
        visibleIds.forEach((id) => next.delete(id));
        return next;
      }
      const next = new Set(prev);
      visibleIds.forEach((id) => next.add(id));
      return next;
    });
  };
  const bulkBusy = bulkDismissMut.isPending || bulkSnoozeMut.isPending;

  return (
    <NerveShell
      pageTitle="Smart inbox"
      pageSubtitle="AI-genererte handlings-signaler på tvers av abonnement, lager, ads og anmeldelser."
      nav={nettbutikkNav("inboks")}
      accent={accent}
    >
      <Card title="Filtre">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1" data-testid="filter-severity">
            {SEVERITIES.map((s) => (
              <button
                key={s.key}
                type="button"
                onClick={() => setSev(s.key)}
                className={`text-[11px] font-mono px-2.5 py-1 rounded border ${sev === s.key ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"}`}
                data-testid={`button-filter-severity-${s.key}`}
              >
                {s.label}
              </button>
            ))}
          </div>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="text-[12px] border border-slate-200 rounded px-2 py-1"
            data-testid="select-filter-type"
          >
            <option value="">Alle typer</option>
            {types.map((t) => (<option key={t} value={t}>{t}</option>))}
          </select>
          <span className="text-[11px] text-slate-500 font-mono ml-auto" data-testid="text-signal-count">
            {signals.length} signal{signals.length === 1 ? "" : "er"}
          </span>
        </div>
      </Card>

      <Card title="Signaler">
        {q.isLoading ? (
          <div className="text-[12px] text-slate-500 px-3 py-2" data-testid="state-inboxalt-loading">Henter…</div>
        ) : signals.length === 0 ? (
          <div className="text-[12px] text-slate-500 px-3 py-2" data-testid="state-inboxalt-empty">
            Ingen signaler matcher filtrene.
          </div>
        ) : (
          <>
            <div className="flex items-center gap-3 mb-2 px-1" data-testid="bar-inboxalt-bulk">
              <label className="flex items-center gap-2 text-[11px] font-mono text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  ref={(el) => { if (el) el.indeterminate = someVisibleSelected; }}
                  onChange={toggleAll}
                  className="h-3.5 w-3.5"
                  data-testid="checkbox-inboxalt-select-all"
                />
                Velg alle ({selectedIds.length}/{visibleIds.length})
              </label>
              {selectedIds.length > 0 ? (
                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    className="text-[11px] font-mono px-2.5 py-1 rounded border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    disabled={bulkBusy}
                    onClick={() => bulkSnoozeMut.mutate({ ids: selectedIds, hours: 24 })}
                    data-testid="button-inboxalt-bulk-snooze"
                  >
                    {bulkSnoozeMut.isPending ? "Utsetter…" : `Utsett valgte 24t (${selectedIds.length})`}
                  </button>
                  <button
                    type="button"
                    className="text-[11px] font-mono px-2.5 py-1 rounded bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
                    disabled={bulkBusy}
                    onClick={() => bulkDismissMut.mutate(selectedIds)}
                    data-testid="button-inboxalt-bulk-dismiss"
                  >
                    {bulkDismissMut.isPending ? "Skjuler…" : `Skjul valgte (${selectedIds.length})`}
                  </button>
                  <button
                    type="button"
                    className="text-[11px] font-mono px-2 py-1 rounded text-slate-500 hover:text-slate-700"
                    onClick={clearSelection}
                    data-testid="button-inboxalt-bulk-clear"
                  >
                    Nullstill
                  </button>
                </div>
              ) : null}
            </div>
            <ul className="divide-y divide-slate-100" data-testid="list-inboxalt-signals">
            {signals.map((s) => (
              <li key={s.id} className="py-3" data-testid={`row-inboxalt-${s.id}`}>
                <div className="flex items-start justify-between gap-3">
                  <input
                    type="checkbox"
                    checked={selected.has(s.id)}
                    onChange={() => toggleOne(s.id)}
                    className="mt-1 h-3.5 w-3.5"
                    data-testid={`checkbox-inboxalt-${s.id}`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className={`text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded border ${severityCls(s.severity)}`}>
                        {s.severity}
                      </span>
                      <span className="text-[10px] text-slate-400 font-mono">{s.type}</span>
                      <span className="text-[10px] text-slate-400 font-mono ml-auto">{new Date(s.createdAt).toLocaleString("nb-NO")}</span>
                    </div>
                    <div className="text-[13px] font-semibold text-slate-800">{s.title}</div>
                    <div className="text-[12px] text-slate-600 mt-0.5">{s.body}</div>
                  </div>
                  <InboxSignalInfoButton signal={s} />
                </div>
                <div className="flex items-center gap-2 mt-2">
                  {s.suggestionId ? (
                    <button
                      type="button"
                      className="text-[11px] font-mono px-2.5 py-1 rounded bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
                      disabled={execMut.isPending}
                      onClick={() => setConfirmSignal(s)}
                      data-testid={`button-inboxalt-execute-${s.id}`}
                    >
                      Utfør
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="text-[11px] font-mono px-2.5 py-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-50"
                    onClick={() => snoozeMut.mutate({ id: s.id, hours: 24 })}
                    data-testid={`button-inboxalt-snooze-${s.id}`}
                  >
                    Utsett 24t
                  </button>
                  <button
                    type="button"
                    className="text-[11px] font-mono px-2.5 py-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-50"
                    onClick={() => dismissMut.mutate(s.id)}
                    data-testid={`button-inboxalt-dismiss-${s.id}`}
                  >
                    Skjul
                  </button>
                </div>
              </li>
            ))}
            </ul>
          </>
        )}
      </Card>
      {confirmSignal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" data-testid="modal-inboxalt-confirm">
          <div className="bg-white rounded-lg shadow-xl max-w-md w-full mx-4 p-5">
            <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500 mb-1">Bekreft handling</div>
            <div className="text-[15px] font-semibold text-slate-900 mb-2" data-testid="text-inboxalt-confirm-title">{confirmSignal.title}</div>
            <div className="text-[13px] text-slate-700 mb-3" data-testid="text-inboxalt-confirm-body">{confirmSignal.body}</div>
            <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1.5 mb-4">
              Reverserbart i 24 timer fra utførelse.
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                className="text-[12px] font-mono px-3 py-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-50"
                onClick={() => setConfirmSignal(null)}
                data-testid="button-inboxalt-confirm-cancel"
              >
                Avbryt
              </button>
              <button
                type="button"
                className="text-[12px] font-mono px-3 py-1.5 rounded bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
                disabled={execMut.isPending}
                onClick={() => {
                  const id = confirmSignal.id;
                  setConfirmSignal(null);
                  execMut.mutate(id);
                }}
                data-testid="button-inboxalt-confirm-execute"
              >
                {execMut.isPending ? "Utfører…" : "Bekreft og utfør"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </NerveShell>
  );
}
