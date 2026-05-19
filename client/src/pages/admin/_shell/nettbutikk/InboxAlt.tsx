// Task #784 — Smart inbox-AI dedikert side. Lister alle aktive signaler
// med filter på alvorsgrad og type. Bygger på samme `SmartInboxSection`-
// API som widgeten på EcomKommandoSentral, men viser hele listen og
// med utvidede filtre.

import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, Card } from "../shared/_shell";
import { InboxSignalInfoButton } from "../shared/InboxSignalInfo";
import { PacingSignalCard } from "../shared/PacingSignalCard";
import { useDefaultFront } from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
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
  dismissedBy: string | null;
  dismissedByName: string | null;
  snoozedUntil: string | null;
}

interface InboxAuditEntry {
  id: string;
  adminUser: string | null;
  adminUsername: string | null;
  adminDisplayName: string | null;
  action: string;
  details: unknown;
  ipAddress: string | null;
  createdAt: string;
}

function relativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diffMs)) return "";
  const min = Math.round(diffMs / 60_000);
  if (min < 1) return "nå nettopp";
  if (min < 60) return `for ${min} min siden`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `for ${hr} t siden`;
  const d = Math.round(hr / 24);
  return `for ${d} d siden`;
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
  return (
    <NerveShell
      pageTitle="Smart inbox"
      pageSubtitle={"AI-genererte handlings-signaler på tvers av abonnement, lager, ads og anmeldelser."}
      nav={nettbutikkNav("inboks")}
      accent={accent}
    >
      <InboxAltContent />
    </NerveShell>
  );
}

// Task #1894 — Eksportert inner-content slik at KundeserviceInnboks
// kan re-bruke samme signal-liste i en "Smart innsikt"-tab uten å
// duplisere logikk eller wrappe en ny NerveShell. Default-eksporten
// over beholder den gamle full-side-varianten for direkte navigering
// (slug-alias `smart-inboks` er beholdt for bakoverkompat).
export function InboxAltContent() {
  const [sev, setSev] = useState<InboxSeverity | "all">("all");
  const [typeFilter, setTypeFilter] = useState<string>("");
  const [showDismissed, setShowDismissed] = useState<boolean>(false);
  const [confirmSignal, setConfirmSignal] = useState<InboxSignalDto | null>(null);
  const [auditSignal, setAuditSignal] = useState<InboxSignalDto | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const defaultFront = useDefaultFront();
  const frontId = defaultFront.data?.id ?? null;
  const qc = useQueryClient();
  const queryKey = ["/api/admin/inbox/signals", frontId ?? "all", sev, typeFilter, showDismissed];

  const q = useQuery<{ signals: InboxSignalDto[] }>({
    queryKey,
    queryFn: () => {
      const p = new URLSearchParams({ limit: "100" });
      if (frontId) p.set("frontId", frontId);
      if (sev !== "all") p.set("severity", sev);
      if (typeFilter) p.set("type", typeFilter);
      if (showDismissed) p.set("includeDismissed", "1");
      return fetch(`/api/admin/inbox/signals?${p.toString()}`, { credentials: "include" })
        .then((r) => (r.ok ? r.json() : { signals: [] }));
    },
    refetchInterval: 60_000,
  });

  const auditQuery = useQuery<{ entries: InboxAuditEntry[] }>({
    queryKey: ["/api/admin/inbox/signals", auditSignal?.id, "audit"],
    queryFn: () =>
      fetch(`/api/admin/inbox/signals/${auditSignal!.id}/audit`, { credentials: "include" })
        .then((r) => (r.ok ? r.json() : { entries: [] })),
    enabled: !!auditSignal,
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

  const allSignals = q.data?.signals ?? [];
  // Når "Vis skjulte" er på, behold aktive + skjulte siste 24t.
  const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
  const signals = showDismissed
    ? allSignals.filter((s) => !s.dismissedAt || new Date(s.dismissedAt).getTime() >= dayAgo)
    : allSignals;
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
      pageSubtitle={"AI-genererte handlings-signaler på tvers av abonnement, lager, ads og anmeldelser."}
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
          <label className="flex items-center gap-1.5 text-[11px] font-mono text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={showDismissed}
              onChange={(e) => setShowDismissed(e.target.checked)}
              className="h-3.5 w-3.5"
              data-testid="checkbox-show-dismissed"
            />
            Vis skjulte (siste 24t)
          </label>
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
                    {s.dismissedAt ? (
                      <div
                        className="text-[10px] font-mono text-rose-700 bg-rose-50 border border-rose-200 rounded px-1.5 py-0.5 inline-block mt-1.5"
                        data-testid={`badge-dismissed-by-${s.id}`}
                      >
                        Skjult av {s.dismissedByName ?? s.dismissedBy ?? "ukjent"} {relativeTime(s.dismissedAt)}
                      </div>
                    ) : s.snoozedUntil && new Date(s.snoozedUntil).getTime() > Date.now() ? (
                      <div
                        className="text-[10px] font-mono text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5 inline-block mt-1.5"
                        data-testid={`badge-snoozed-${s.id}`}
                      >
                        Utsatt til {new Date(s.snoozedUntil).toLocaleString("nb-NO")}
                      </div>
                    ) : null}
                    {s.type === "budget_pacing_burnout" ? (
                      <PacingSignalCard signalId={s.id} context={s.context} onAction={invalidate} />
                    ) : null}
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
                      {"Utfør"}
                    </button>
                  ) : null}
                  {!s.dismissedAt ? (
                    <>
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
                    </>
                  ) : null}
                  <button
                    type="button"
                    className="text-[11px] font-mono px-2.5 py-1 rounded border border-slate-200 text-slate-500 hover:bg-slate-50 ml-auto"
                    onClick={() => setAuditSignal(s)}
                    data-testid={`button-inboxalt-audit-${s.id}`}
                  >
                    Historikk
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
            <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500 mb-1">{"Bekreft handling"}</div>
            <div className="text-[15px] font-semibold text-slate-900 mb-2" data-testid="text-inboxalt-confirm-title">{confirmSignal.title}</div>
            <div className="text-[13px] text-slate-700 mb-3" data-testid="text-inboxalt-confirm-body">{confirmSignal.body}</div>
            <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1.5 mb-4">
              {"Reverserbart i 24 timer fra utførelse."}
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                className="text-[12px] font-mono px-3 py-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-50"
                onClick={() => setConfirmSignal(null)}
                data-testid="button-inboxalt-confirm-cancel"
              >
                {"Avbryt"}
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
      {auditSignal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" data-testid="modal-inboxalt-audit">
          <div className="bg-white rounded-lg shadow-xl max-w-lg w-full mx-4 p-5">
            <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500 mb-1">Audit-historikk</div>
            <div className="text-[14px] font-semibold text-slate-900 mb-3" data-testid="text-inboxalt-audit-title">
              {auditSignal.title}
            </div>
            <div className="max-h-80 overflow-y-auto border border-slate-100 rounded">
              {auditQuery.isLoading ? (
                <div className="text-[12px] text-slate-500 px-3 py-2" data-testid="state-inboxalt-audit-loading">Henter…</div>
              ) : (auditQuery.data?.entries ?? []).length === 0 ? (
                <div className="text-[12px] text-slate-500 px-3 py-2" data-testid="state-inboxalt-audit-empty">
                  {"Ingen audit-oppføringer ennå."}
                </div>
              ) : (
                <ul className="divide-y divide-slate-100" data-testid="list-inboxalt-audit">
                  {(auditQuery.data?.entries ?? []).map((e) => (
                    <li key={e.id} className="px-3 py-2 text-[12px]" data-testid={`row-inboxalt-audit-${e.id}`}>
                      <div className="flex items-center justify-between gap-3">
                        <span className="font-mono text-slate-700">{e.action}</span>
                        <span className="text-[10px] font-mono text-slate-400">
                          {new Date(e.createdAt).toLocaleString("nb-NO")}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600 mt-0.5">
                        {e.adminDisplayName ?? e.adminUsername ?? e.adminUser ?? "ukjent"}
                        {e.ipAddress ? ` · ${e.ipAddress}` : ""}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="flex items-center justify-end gap-2 mt-4">
              <button
                type="button"
                className="text-[12px] font-mono px-3 py-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-50"
                onClick={() => setAuditSignal(null)}
                data-testid="button-inboxalt-audit-close"
              >
                Lukk
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </NerveShell>
  );
}
