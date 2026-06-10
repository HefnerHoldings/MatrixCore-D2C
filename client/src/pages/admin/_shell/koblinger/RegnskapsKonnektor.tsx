// Regnskaps-system-konnektorer. Liste over installerte konnektorer + katalog
// over tilgjengelige (Tripletex, Fiken, PowerOffice, Visma, Conta + CSV/SIE-fallbacks).
// Test-/push-knapper bruker de samme endepunktene som batch-jobber gjør.
// Task #228 (T7).

import { useEffect, useMemo, useState } from "react";
import { NerveShell, Card, StatusPill, ACCENTS } from "../shared/_shell";
import { useKoblingerNav } from "./useKoblingerNav";
import { AdminEmptyState } from "../shared/_states";
import { useTranslation } from "react-i18next";

const accent = ACCENTS.violet;

interface ConfigField {
  key: string;
  label: string;
  type: "text" | "password" | "select" | "boolean" | "json";
  required: boolean;
  helpText?: string;
  options?: Array<{ value: string; label: string }>;
}

interface AvailableConnector {
  id: string;
  displayName: string;
  description: string;
  supportsTest: boolean;
  isStub: boolean;
  requiredConfigFields: ConfigField[];
}

function isFallback(id: string): boolean {
  return id === "csv" || id === "sie4";
}

interface InstalledConnector {
  id: string;
  connectorId: string;
  displayName: string;
  config: Record<string, unknown>;
  isActive: boolean;
  isDefault: boolean;
  autoExportOnClose: boolean;
  lastTestAt: string | null;
  lastTestOk: boolean | null;
  lastTestMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ExportRow {
  id: string;
  kind: string;
  format: string;
  periodSpec: string | null;
  connectorId: string | null;
  voucherCount: number | null;
  status: string;
  externalRef: string | null;
  errorMessage: string | null;
  createdAt: string;
}

function defaultPeriod(): string {
  const d = new Date();
  d.setDate(1); d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("nb-NO");
}

interface SyncSummaryRow {
  kind: string;
  lastSyncedAt: string | null;
  externalId: string | null;
  status: string | null;
  ref: string | null;
  errorRate7d: number;
  totalRuns7d: number;
  failedRuns7d: number;
}

const SYNC_KIND_LABELS: Record<string, string> = {
  voucher: "Bilag",
  customer: "Kunde",
  attachment: "PDF-vedlegg",
  period_close: "Periode-lukking",
  payments_pull: "Betalings-pull",
};

function TripletexSyncStatus({ connectorRowId }: { connectorRowId: string }) {
  const [rows, setRows] = useState<SyncSummaryRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(
          `/api/admin/accounting/connectors/${connectorRowId}/sync-summary`,
          { credentials: "include" },
        );
        if (!res.ok) { if (!cancelled) setLoaded(true); return; }
        const data = await res.json() as { syncSummary?: SyncSummaryRow[] };
        if (!cancelled) {
          setRows(data.syncSummary ?? []);
          setLoaded(true);
        }
      } catch { if (!cancelled) setLoaded(true); }
    })();
    return () => { cancelled = true; };
  }, [connectorRowId]);
  if (!loaded) return null;
  return (
    <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px] text-slate-600 border-t border-slate-100 pt-2"
         data-testid={`sync-summary-${connectorRowId}`}>
      {rows.map((r) => {
        const ratePct = Math.round((r.errorRate7d ?? 0) * 100);
        const rateColor = ratePct === 0 ? "text-emerald-700"
          : ratePct < 25 ? "text-amber-700"
          : "text-rose-700";
        return (
          <div key={r.kind} className="flex justify-between gap-2" data-testid={`sync-row-${r.kind}-${connectorRowId}`}>
            <span className="text-slate-500">{SYNC_KIND_LABELS[r.kind] ?? r.kind}</span>
            <span className="flex items-center gap-2">
              <span className="font-mono text-slate-700">
                {r.lastSyncedAt ? formatDate(r.lastSyncedAt) : "aldri"}
              </span>
              {r.totalRuns7d > 0 && (
                <span className={`font-mono ${rateColor}`}
                      data-testid={`sync-error-rate-${r.kind}-${connectorRowId}`}
                      title={`${r.failedRuns7d} av ${r.totalRuns7d} kjøringer feilet siste 7 døgn`}>
                  {ratePct}%
                </span>
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export default function RegnskapsKonnektor() {
  const { t } = useTranslation();
  const [available, setAvailable] = useState<AvailableConnector[]>([]);
  const [isProduction, setIsProduction] = useState<boolean>(false);
  const [stubBlockMessage, setStubBlockMessage] = useState<string>(
    "Denne konnektoren er ikke aktivert i prod ennå.",
  );
  const [installed, setInstalled] = useState<InstalledConnector[]>([]);
  const [exports, setExports] = useState<ExportRow[]>([]);
  const [installing, setInstalling] = useState<AvailableConnector | null>(null);
  const [editing, setEditing] = useState<InstalledConnector | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pushPeriod, setPushPeriod] = useState<string>(defaultPeriod());
  const [actionResult, setActionResult] = useState<{ id: string; text: string } | null>(null);

  useEffect(() => { void loadAll(); }, []);

  async function runConnectorAction(id: string, path: string, body: Record<string, unknown>, key: string) {
    setBusy(`${key}-${id}`);
    setError(null);
    setActionResult(null);
    try {
      const res = await fetch(`/api/admin/accounting/connectors/${id}/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setActionResult({ id, text: JSON.stringify(json, null, 2) });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Handling feilet");
    } finally {
      setBusy(null);
      void loadAll();
    }
  }

  async function loadAll() {
    try {
      const [a, i, e] = await Promise.all([
        fetch("/api/admin/accounting/connectors/available", { credentials: "include" }),
        fetch("/api/admin/accounting/connectors", { credentials: "include" }),
        fetch("/api/admin/accounting/exports?limit=20", { credentials: "include" }),
      ]);
      if (a.ok) {
        const aJson = await a.json();
        setAvailable(aJson.connectors ?? []);
        setIsProduction(Boolean(aJson.isProduction));
        if (typeof aJson.stubBlockMessage === "string") setStubBlockMessage(aJson.stubBlockMessage);
      }
      if (i.ok) setInstalled((await i.json()).connectors ?? []);
      if (e.ok) setExports((await e.json()).exports ?? []);
    } catch (err) {
      setError("Klarte ikke laste konnektorer.");
    }
  }

  async function install(input: { connectorId: string; displayName: string; config: Record<string, unknown>; isDefault: boolean; autoExportOnClose: boolean }) {
    setBusy("install");
    setError(null);
    try {
      const res = await fetch("/api/admin/accounting/connectors", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...input, isActive: true }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error ?? "Installasjon feilet"); return; }
      setInstalling(null);
      await loadAll();
    } finally { setBusy(null); }
  }

  async function update(id: string, partial: Partial<InstalledConnector> & { config?: Record<string, unknown> }) {
    setBusy("update");
    setError(null);
    try {
      const res = await fetch(`/api/admin/accounting/connectors/${id}`, {
        method: "PATCH", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(partial),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error ?? "Oppdatering feilet"); return; }
      setEditing(null);
      await loadAll();
    } finally { setBusy(null); }
  }

  async function remove(id: string) {
    if (!confirm("Slette denne konnektoren? Audit-loggen blir bevart.")) return;
    setBusy("remove");
    try {
      await fetch(`/api/admin/accounting/connectors/${id}`, { method: "DELETE", credentials: "include" });
      await loadAll();
    } finally { setBusy(null); }
  }

  async function test(id: string) {
    setBusy(`test-${id}`);
    setError(null);
    try {
      const res = await fetch(`/api/admin/accounting/connectors/${id}/test`, { method: "POST", credentials: "include" });
      const data = await res.json();
      if (!res.ok) setError(data.error ?? "Test feilet");
      await loadAll();
    } finally { setBusy(null); }
  }

  async function push(id: string, kind: "journal" | "customers") {
    setBusy(`push-${id}`);
    setError(null);
    try {
      const res = await fetch(`/api/admin/accounting/connectors/${id}/push`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ period: pushPeriod, kind }),
      });
      const data = await res.json();
      if (!res.ok) setError(data.error ?? "Push feilet");
      await loadAll();
    } finally { setBusy(null); }
  }

  const installedIds = useMemo(() => new Set(installed.map((i) => i.connectorId)), [installed]);

  return (
    <NerveShell
      activeHub="koblinger"
      brand="Ditt Produkt"
      productName="KOBLINGER"
      pageCrumbs={["Koblinger", "Infrastruktur", "Regnskaps-system"]}
      pageTitle={t("accounting.connectors.title")}
      pageSubtitle={t("accounting.connectors.subtitle")}
      nav={useKoblingerNav("regnskap")}
      accent={accent}
    >
      {error && (
        <div className="mb-3 text-sm bg-red-50 border border-red-200 rounded px-3 py-2 text-red-800" data-testid="text-error">{error}</div>
      )}

      <div className="grid grid-cols-12 gap-4">
        {/* Installerte */}
        <div className="col-span-7 space-y-4">
          <Card title="Installerte konnektorer">
            {installed.length === 0 && (
              <AdminEmptyState />
            )}
            <div className="space-y-3">
              {installed.map((c) => {
                const def = available.find((a) => a.id === c.connectorId);
                const lastTone = c.lastTestOk === true ? "ok" : c.lastTestOk === false ? "crit" : "neutral";
                return (
                  <div key={c.id} className="border border-slate-200 rounded p-3" data-testid={`card-installed-${c.connectorId}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-800 text-sm flex items-center gap-2">
                          <span data-testid={`text-installed-name-${c.id}`}>{c.displayName}</span>
                          {c.isDefault && <StatusPill tone="info">DEFAULT</StatusPill>}
                          {!c.isActive && <StatusPill tone="warn">PAUSET</StatusPill>}
                          {def?.isStub && <StatusPill tone="warn">STUB</StatusPill>}
                        </div>
                        <div className="text-[12px] text-slate-500 mt-0.5">{def?.description ?? c.connectorId}</div>
                      </div>
                      <div className="flex gap-1">
                        <button
                          disabled={busy !== null}
                          onClick={() => void test(c.id)}
                          className="text-[11px] px-2 py-1 rounded border border-slate-300 hover:bg-slate-50 disabled:opacity-50"
                          data-testid={`btn-test-${c.id}`}
                        >{busy === `test-${c.id}` ? "..." : "Test"}</button>
                        <button
                          disabled={busy !== null}
                          onClick={() => setEditing(c)}
                          className="text-[11px] px-2 py-1 rounded border border-slate-300 hover:bg-slate-50 disabled:opacity-50"
                          data-testid={`btn-edit-${c.id}`}
                        >{"Rediger"}</button>
                        <button
                          disabled={busy !== null}
                          onClick={() => void remove(c.id)}
                          className="text-[11px] px-2 py-1 rounded border border-red-300 text-red-700 hover:bg-red-50 disabled:opacity-50"
                          data-testid={`btn-remove-${c.id}`}
                        >{"Slett"}</button>
                      </div>
                    </div>
                    <div className="mt-2 text-[11px] text-slate-600 flex gap-3 flex-wrap items-center">
                      <StatusPill tone={c.lastTestOk === true ? "ok" : c.lastTestOk === false ? "crit" : "neutral"}>
                        {c.lastTestOk === true ? "Tilkoblet" : c.lastTestOk === false ? "Ikke tilkoblet" : "Ukjent status"}
                      </StatusPill>
                      <span>Sist testet: {formatDate(c.lastTestAt)}</span>
                      <StatusPill tone={lastTone}>{c.lastTestOk === null ? "ukjent" : c.lastTestOk ? "ok" : "feil"}</StatusPill>
                      {c.lastTestMessage && <span className="text-slate-500 italic">{c.lastTestMessage}</span>}
                    </div>
                    {c.connectorId === "tripletex" && <TripletexSyncStatus connectorRowId={c.id} />}
                    <div className="mt-3 flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                      <input
                        type="text"
                        value={pushPeriod}
                        onChange={(e) => setPushPeriod(e.target.value)}
                        placeholder="2026-04"
                        className="border border-slate-300 rounded px-2 py-1 text-[12px] font-mono w-24"
                        data-testid={`input-push-period-${c.id}`}
                      />
                      <button
                        disabled={busy !== null}
                        onClick={() => void push(c.id, "journal")}
                        className={`text-[11px] px-2.5 py-1 rounded ${accent.bg} text-white disabled:opacity-50`}
                        data-testid={`btn-push-journal-${c.id}`}
                      >{busy === `push-${c.id}` ? "..." : "Push samle-bilag"}</button>
                      <button
                        disabled={busy !== null}
                        onClick={() => void push(c.id, "customers")}
                        className="text-[11px] px-2.5 py-1 rounded border border-slate-300 hover:bg-slate-50 disabled:opacity-50"
                        data-testid={`btn-push-customers-${c.id}`}
                      >Push kundespesifikasjoner</button>
                    </div>
                    {/* Toveis-sync-handlinger (Task #455) */}
                    <div className="mt-2 flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                      <button
                        disabled={busy !== null}
                        onClick={() => void runConnectorAction(c.id, "pull-payments", {}, "pull")}
                        className="text-[11px] px-2.5 py-1 rounded border border-slate-300 hover:bg-slate-50 disabled:opacity-50"
                        data-testid={`btn-pull-payments-${c.id}`}
                      >{busy === `pull-${c.id}` ? "..." : "Pull betalinger"}</button>
                      <button
                        disabled={busy !== null}
                        onClick={() => void runConnectorAction(c.id, "sync-customers", { direction: "both" }, "sync")}
                        className="text-[11px] px-2.5 py-1 rounded border border-slate-300 hover:bg-slate-50 disabled:opacity-50"
                        data-testid={`btn-sync-customers-${c.id}`}
                      >{busy === `sync-${c.id}` ? "..." : "Sync kunder (toveis)"}</button>
                      <button
                        disabled={busy !== null}
                        onClick={() => void runConnectorAction(c.id, "close-period", { period: pushPeriod }, "close")}
                        className="text-[11px] px-2.5 py-1 rounded border border-amber-300 text-amber-800 hover:bg-amber-50 disabled:opacity-50"
                        data-testid={`btn-close-period-${c.id}`}
                      >{busy === `close-${c.id}` ? "..." : `Lukk periode ${pushPeriod}`}</button>
                    </div>
                    {actionResult?.id === c.id && (
                      <pre
                        className="mt-2 text-[11px] bg-slate-50 border border-slate-200 rounded p-2 overflow-auto max-h-40 font-mono"
                        data-testid={`text-action-result-${c.id}`}
                      >{actionResult.text}</pre>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>

          <Card title="Eksport-historikk (audit-logg)">
            <div className="space-y-1">
              <div className="grid grid-cols-12 text-[11px] uppercase tracking-wider text-slate-500 px-2 py-1 border-b border-slate-200">
                <div className="col-span-3">Type</div>
                <div className="col-span-2">Konnektor</div>
                <div className="col-span-2">Periode</div>
                <div className="col-span-1 text-right">Bilag</div>
                <div className="col-span-2">Status</div>
                <div className="col-span-2">Tidspunkt</div>
              </div>
              {exports.length === 0 && (
                <AdminEmptyState />
              )}
              {exports.map((e) => (
                <div key={e.id} className="grid grid-cols-12 text-[12px] px-2 py-1.5 border-b border-slate-100 hover:bg-slate-50" data-testid={`row-export-${e.id}`}>
                  <div className="col-span-3 font-medium text-slate-700">{e.kind}<span className="ml-1 text-slate-400 uppercase">({e.format})</span></div>
                  <div className="col-span-2 text-slate-600">{e.connectorId ?? "—"}</div>
                  <div className="col-span-2 text-slate-600 font-mono">{e.periodSpec ?? "—"}</div>
                  <div className="col-span-1 text-right text-slate-600">{e.voucherCount ?? "—"}</div>
                  <div className="col-span-2">
                    <StatusPill tone={e.status === "success" ? "ok" : e.status === "failed" ? "crit" : "warn"}>{e.status}</StatusPill>
                  </div>
                  <div className="col-span-2 text-slate-500">{formatDate(e.createdAt)}</div>
                  {e.errorMessage && (
                    <div className="col-span-12 text-[11px] text-red-700 italic mt-1 pl-2">{e.errorMessage}</div>
                  )}
                  {e.externalRef && (
                    <div className="col-span-12 text-[11px] text-slate-500 mt-1 pl-2">Ref: <span className="font-mono">{e.externalRef}</span></div>
                  )}
                </div>
              ))}
            </div>
          </Card>
        </div>

        {/* Tilgjengelige */}
        <div className="col-span-5">
          <Card title="Tilgjengelige konnektorer">
            <div className="space-y-2">
              {available.map((a) => {
                const stubBlocked = a.isStub && isProduction;
                const blockedTitle = stubBlocked ? stubBlockMessage : undefined;
                const installDisabled = stubBlocked || (installedIds.has(a.id) && !isFallback(a.id));
                return (
                  <div key={a.id} className="border border-slate-200 rounded p-3" data-testid={`card-available-${a.id}`}>
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="font-semibold text-slate-800 text-sm flex items-center gap-2">
                          <span data-testid={`text-available-name-${a.id}`}>{a.displayName}</span>
                          {a.isStub && (
                            <StatusPill tone="warn">
                              {isProduction ? "STUB — ikke aktivert" : "STUB"}
                            </StatusPill>
                          )}
                          {isFallback(a.id) && <StatusPill tone="info">FALLBACK</StatusPill>}
                        </div>
                        <div className="text-[12px] text-slate-500 mt-0.5">{a.description}</div>
                        {stubBlocked && (
                          <div
                            className="text-[11px] text-amber-700 mt-1 italic"
                            data-testid={`text-stub-blocked-${a.id}`}
                          >{stubBlockMessage}</div>
                        )}
                      </div>
                      <button
                        disabled={installDisabled}
                        title={blockedTitle}
                        onClick={() => setInstalling(a)}
                        className={`text-[11px] px-2 py-1 rounded ${accent.bg} text-white disabled:opacity-30 disabled:cursor-not-allowed`}
                        data-testid={`btn-install-${a.id}`}
                      >{installedIds.has(a.id) ? "Installer en til" : "Installer"}</button>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      </div>

      {/* Install-modal */}
      {installing && (
        <ConnectorForm
          mode="install"
          def={installing}
          initial={{ displayName: installing.displayName, config: {}, isDefault: installed.length === 0, autoExportOnClose: false }}
          busy={busy === "install"}
          onSubmit={(v) => void install({ connectorId: installing.id, ...v })}
          onClose={() => setInstalling(null)}
        />
      )}
      {editing && (
        <ConnectorForm
          mode="edit"
          def={available.find((a) => a.id === editing.connectorId) ?? null}
          initial={{ displayName: editing.displayName, config: editing.config, isDefault: editing.isDefault, autoExportOnClose: editing.autoExportOnClose }}
          busy={busy === "update"}
          onSubmit={(v) => void update(editing.id, v)}
          onClose={() => setEditing(null)}
        />
      )}
    </NerveShell>
  );
}

interface FormValues {
  displayName: string;
  config: Record<string, unknown>;
  isDefault: boolean;
  autoExportOnClose: boolean;
}

function ConnectorForm({
  mode, def, initial, busy, onSubmit, onClose,
}: {
  mode: "install" | "edit";
  def: AvailableConnector | null;
  initial: FormValues;
  busy: boolean;
  onSubmit: (v: FormValues) => void;
  onClose: () => void;
}) {
  const [values, setValues] = useState<FormValues>(initial);

  function setField<K extends keyof FormValues>(k: K, v: FormValues[K]) {
    setValues((p) => ({ ...p, [k]: v }));
  }
  function setConfigField(k: string, v: unknown) {
    setValues((p) => ({ ...p, config: { ...p.config, [k]: v } }));
  }

  return (
    <div className="fixed inset-0 bg-black/40 z-[80] flex items-center justify-center p-4" onClick={onClose} data-testid="modal-connector-form">
      <div className="bg-white rounded-lg max-w-lg w-full max-h-[90vh] overflow-auto" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
          <div>
            <div className="font-semibold text-slate-800">{mode === "install" ? "Installer" : "Rediger"} konnektor</div>
            <div className="text-[12px] text-slate-500">{def?.displayName ?? "Ukjent konnektor"}</div>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700" data-testid="btn-close-modal">×</button>
        </div>
        <div className="p-5 space-y-3">
          <div>
            <label className="text-[11px] uppercase tracking-wider text-slate-500">Visningsnavn</label>
            <input
              type="text"
              value={values.displayName}
              onChange={(e) => setField("displayName", e.target.value)}
              className="mt-1 w-full border border-slate-300 rounded px-2 py-1.5 text-sm"
              data-testid="input-display-name"
            />
          </div>

          {def?.requiredConfigFields?.map((field) => {
            const v = values.config[field.key];
            if (field.type === "boolean") {
              return (
                <label key={field.key} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={Boolean(v)}
                    onChange={(e) => setConfigField(field.key, e.target.checked)}
                    data-testid={`input-config-${field.key}`}
                  />
                  <span>{field.label}</span>
                </label>
              );
            }
            if (field.type === "json") {
              return (
                <div key={field.key}>
                  <label className="text-[11px] uppercase tracking-wider text-slate-500">
                    {field.label}{field.required && <span className="text-red-500"> *</span>}
                  </label>
                  <textarea
                    rows={5}
                    value={typeof v === "string" ? v : v ? JSON.stringify(v, null, 2) : ""}
                    onChange={(e) => setConfigField(field.key, e.target.value)}
                    placeholder='{ "3000": "3000", "1500": "1500" }'
                    className="mt-1 w-full border border-slate-300 rounded px-2 py-1.5 text-[12px] font-mono"
                    data-testid={`input-config-${field.key}`}
                  />
                  {field.helpText && <div className="text-[11px] text-slate-500 mt-1">{field.helpText}</div>}
                </div>
              );
            }
            if (field.type === "select" && field.options) {
              return (
                <div key={field.key}>
                  <label className="text-[11px] uppercase tracking-wider text-slate-500">
                    {field.label}{field.required && <span className="text-red-500"> *</span>}
                  </label>
                  <select
                    value={typeof v === "string" ? v : ""}
                    onChange={(e) => setConfigField(field.key, e.target.value)}
                    className="mt-1 w-full border border-slate-300 rounded px-2 py-1.5 text-sm"
                    data-testid={`input-config-${field.key}`}
                  >
                    <option value="">{"— velg —"}</option>
                    {field.options.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                  </select>
                  {field.helpText && <div className="text-[11px] text-slate-500 mt-1">{field.helpText}</div>}
                </div>
              );
            }
            return (
              <div key={field.key}>
                <label className="text-[11px] uppercase tracking-wider text-slate-500">
                  {field.label}{field.required && <span className="text-red-500"> *</span>}
                </label>
                <input
                  type={field.type === "password" ? "password" : "text"}
                  value={typeof v === "string" ? v : ""}
                  onChange={(e) => setConfigField(field.key, e.target.value)}
                  placeholder={field.type === "password" && mode === "edit" ? t("regnskapsKonnektor.uendretLaStaaTomt", "(uendret — la stå tomt)") : ""}
                  className="mt-1 w-full border border-slate-300 rounded px-2 py-1.5 text-sm font-mono"
                  data-testid={`input-config-${field.key}`}
                />
                {field.helpText && <div className="text-[11px] text-slate-500 mt-1">{field.helpText}</div>}
              </div>
            );
          })}

          <label className="flex items-center gap-2 text-sm pt-2 border-t border-slate-100">
            <input
              type="checkbox"
              checked={values.isDefault}
              onChange={(e) => setField("isDefault", e.target.checked)}
              data-testid="input-is-default"
            />
            <span>Sett som standard regnskapssystem</span>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={values.autoExportOnClose}
              onChange={(e) => setField("autoExportOnClose", e.target.checked)}
              data-testid="input-auto-export"
            />
            <span>Auto-eksport ved periodelukking</span>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={Boolean(values.config.autoAttachInvoicePdf)}
              onChange={(e) => setConfigField("autoAttachInvoicePdf", e.target.checked)}
              data-testid="input-auto-attach-pdf"
            />
            <span>{"Last opp faktura-PDF automatisk som vedlegg"}</span>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={Boolean(values.config.autoSync)}
              onChange={(e) => setConfigField("autoSync", e.target.checked)}
              data-testid="input-auto-sync"
            />
            <span>{"Aktiver daglig auto-synk (betalinger + kunder)"}</span>
          </label>
        </div>
        <div className="px-5 py-3 border-t border-slate-200 flex justify-end gap-2">
          <button onClick={onClose} className="text-sm px-3 py-1.5 rounded border border-slate-300 hover:bg-slate-50" data-testid="btn-cancel">{"Avbryt"}</button>
          <button
            disabled={busy || !values.displayName.trim()}
            onClick={() => onSubmit(values)}
            className="text-sm px-3 py-1.5 rounded bg-violet-600 text-white disabled:opacity-50"
            data-testid="btn-submit-connector"
          >{busy ? "..." : mode === "install" ? "Installer" : "Lagre"}</button>
        </div>
      </div>
    </div>
  );
}
