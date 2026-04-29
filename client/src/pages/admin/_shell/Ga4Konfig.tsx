import { useEffect, useMemo, useState } from "react";
import { ACCENTS, Card, KpiCard, NerveShell, StatusPill, koblingerNav } from "./_shell";
import { ErrorBanner, LoadingPanel, describeError } from "./_states";
import {
  formatRelative,
  useDisconnectGa4,
  useGa4Properties,
  useGa4Status,
  useGa4SyncHistory,
  useSelectGa4Property,
  useTriggerGa4Sync,
} from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/admin-utils";

// Task #392 — Dedikert GA4-oppkoblingsflate. Status, OAuth-start,
// property-velger, manuell sync, frakobling og sync-historikk samlet
// på én side under Koblinger-hub.

const accent = ACCENTS.emerald;

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("nb-NO", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export default function Ga4Konfig() {
  const statusQ = useGa4Status();
  const status = statusQ.data;
  const propertiesEnabled = !!status?.hasAnalyticsScope;
  const propertiesQ = useGa4Properties(propertiesEnabled);
  const historyQ = useGa4SyncHistory(30);
  const selectMutation = useSelectGa4Property();
  const syncMutation = useTriggerGa4Sync();
  const disconnectMutation = useDisconnectGa4();

  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  // Task #392 — fang opp callback-status fra OAuth-flyten. /api/auth/gsc/callback
  // sender brukeren tilbake hit med ?gsc_connected=1 eller ?gsc_error=... og vi
  // viser banner/feedback samtidig som vi rydder URL-en og refetcher status.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const ok = params.get("gsc_connected");
    const err = params.get("gsc_error");
    if (!ok && !err) return;
    if (ok) {
      setAuthNotice("Google-konto koblet til. Velg en GA4-property under for å fullføre oppsettet.");
      setAuthError(null);
      statusQ.refetch();
    } else if (err) {
      setAuthError(err);
      setAuthNotice(null);
    }
    params.delete("gsc_connected");
    params.delete("gsc_error");
    const next = params.toString();
    const cleanUrl = window.location.pathname + (next ? `?${next}` : "");
    window.history.replaceState(null, "", cleanUrl);
    // statusQ er stabil mellom rendere; vi vil bare kjøre én gang ved mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleConnect = async () => {
    setAuthError(null);
    setAuthNotice(null);
    setAuthBusy(true);
    try {
      // Be backend redirecte tilbake hit etter callback slik at admin
      // ikke ender opp på MatrixCore-startsiden.
      const returnTo = "/admin/koblinger/ga4";
      const data = await apiRequest<{ authUrl?: string; error?: string }>(
        `/api/auth/gsc/authorize?return_to=${encodeURIComponent(returnTo)}`,
      );
      if (data?.authUrl) {
        window.location.href = data.authUrl;
      } else {
        setAuthError(data?.error ?? "Kunne ikke starte OAuth-flyten");
      }
    } catch (err) {
      setAuthError(describeError(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleDisconnect = async () => {
    if (!confirmDisconnect) {
      setConfirmDisconnect(true);
      return;
    }
    try {
      await disconnectMutation.mutateAsync();
    } finally {
      setConfirmDisconnect(false);
    }
  };

  const handleSync = () => {
    syncMutation.mutate();
  };

  const handleSelect = (propertyId: string, propertyName?: string) => {
    selectMutation.mutate({ propertyId, propertyName });
  };

  const isLoading = statusQ.isLoading;
  const error = statusQ.error;

  return (
    <NerveShell
      activeHub="koblinger"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Koblinger", "GA4"]}
      pageTitle="Google Analytics 4"
      pageSubtitle="OAuth-oppkobling, property-valg og sync-historikk"
      nav={koblingerNav("ga4")}
      accent={accent}
      headerActions={
        <>
          <button
            type="button"
            onClick={handleSync}
            disabled={!status?.connected || !status?.propertyId || syncMutation.isPending}
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-md hover:bg-slate-50 font-mono tracking-wider disabled:opacity-50"
            data-testid="btn-ga4-manuell-sync"
          >
            {syncMutation.isPending ? "⟳ SYNKER …" : "⟳ MANUELL SYNC"}
          </button>
          <button
            type="button"
            onClick={handleConnect}
            disabled={authBusy}
            className="px-3 py-1.5 text-xs text-white rounded-md font-mono tracking-wider disabled:opacity-50"
            style={{ background: accent.hex }}
            data-testid="btn-ga4-koble-google"
          >
            {authBusy ? "ÅPNER GOOGLE …" : status?.connected ? "✓ BYTT KONTO" : "+ KOBLE TIL GOOGLE"}
          </button>
        </>
      }
    >
      {isLoading && <LoadingPanel label="Henter GA4-status …" />}
      {error && (
        <ErrorBanner
          title="Kunne ikke hente GA4-status"
          detail={describeError(error)}
          onRetry={() => statusQ.refetch()}
        />
      )}

      {status && (
        <>
          <StatusKpiRow status={status} />

          {authError && (
            <div
              className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-4 text-rose-800 text-sm"
              role="alert"
              data-testid="ga4-auth-error"
            >
              <div className="font-semibold">OAuth feilet</div>
              <div className="text-[12px] font-mono mt-1">{authError}</div>
            </div>
          )}

          {authNotice && (
            <div
              className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-emerald-800 text-sm"
              role="status"
              data-testid="ga4-auth-notice"
            >
              <div className="font-semibold">✓ Tilkobling fullført</div>
              <div className="text-[12px] mt-1">{authNotice}</div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mt-4">
            <ConnectionCard
              status={status}
              onConnect={handleConnect}
              onDisconnect={handleDisconnect}
              connectBusy={authBusy}
              disconnectBusy={disconnectMutation.isPending}
              confirmDisconnect={confirmDisconnect}
              onCancelConfirm={() => setConfirmDisconnect(false)}
              disconnectError={disconnectMutation.error ? describeError(disconnectMutation.error) : null}
            />

            <PropertyCard
              status={status}
              properties={propertiesQ.data?.properties ?? []}
              isLoading={propertiesQ.isLoading}
              error={propertiesQ.error ? describeError(propertiesQ.error) : null}
              onSelect={handleSelect}
              isSelecting={selectMutation.isPending}
              selectError={selectMutation.error ? describeError(selectMutation.error) : null}
              onRefetch={() => propertiesQ.refetch()}
            />

            <SyncCard
              status={status}
              syncBusy={syncMutation.isPending}
              syncResult={syncMutation.data}
              syncError={syncMutation.error ? describeError(syncMutation.error) : null}
              onSync={handleSync}
            />
          </div>

          <div className="mt-4">
            <SyncHistoryCard
              isLoading={historyQ.isLoading}
              error={historyQ.error ? describeError(historyQ.error) : null}
              history={historyQ.data?.history ?? []}
              onRetry={() => historyQ.refetch()}
              connected={status.connected && !!status.propertyId}
            />
          </div>
        </>
      )}
    </NerveShell>
  );
}

function StatusKpiRow({
  status,
}: {
  status: NonNullable<ReturnType<typeof useGa4Status>["data"]>;
}) {
  const label = status.connected ? "● koblet" : status.hasAnalyticsScope ? "▲ trenger property" : "○ ikke koblet";

  return (
    <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
      <KpiCard
        accent={accent}
        label="STATUS"
        value={label}
        sub={status.hasAnalyticsScope ? "Google OAuth tilgjengelig" : "Ingen Google-tokens lagret"}
        icon="◉"
        testId="kpi-ga4-status"
      />
      <KpiCard
        accent={accent}
        label="PROPERTY"
        value={status.propertyName ?? (status.propertyId ?? "—")}
        sub={status.propertyId ? `ID: ${status.propertyId}` : "Ingen property valgt"}
        icon="▦"
        testId="kpi-ga4-property"
      />
      <KpiCard
        accent={accent}
        label="SISTE SYNC"
        value={status.lastSyncAt ? formatRelative(status.lastSyncAt) : "—"}
        sub={status.lastSyncAt ? formatDate(status.lastSyncAt) : "Ingen sync registrert"}
        icon="↻"
        testId="kpi-ga4-last-sync"
      />
      <KpiCard
        accent={accent}
        label="RADER 24T"
        value={String(status.rowsLast24h)}
        sub="importert siste 24 timer"
        icon="∑"
        testId="kpi-ga4-rows-24h"
      />
    </div>
  );
}

function ConnectionCard({
  status,
  onConnect,
  onDisconnect,
  connectBusy,
  disconnectBusy,
  confirmDisconnect,
  onCancelConfirm,
  disconnectError,
}: {
  status: NonNullable<ReturnType<typeof useGa4Status>["data"]>;
  onConnect: () => void;
  onDisconnect: () => void;
  connectBusy: boolean;
  disconnectBusy: boolean;
  confirmDisconnect: boolean;
  onCancelConfirm: () => void;
  disconnectError: string | null;
}) {
  return (
    <Card title="Google-konto" subtitle="OAuth med Analytics-scope">
      <div className="space-y-3 text-[12px] text-slate-700">
        <div className="flex items-center justify-between">
          <span className="text-slate-500">Tilkobling</span>
          <StatusPill tone={status.connected ? "ok" : "neutral"}>
            {status.connected ? "tilkoblet" : "ikke tilkoblet"}
          </StatusPill>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-500">Analytics-scope</span>
          <StatusPill tone={status.hasAnalyticsScope ? "ok" : "warn"}>
            {status.hasAnalyticsScope ? "ja" : "nei"}
          </StatusPill>
        </div>
        <div className="text-[11px] text-slate-500 font-mono">
          Scope: <span className="text-slate-700">analytics.readonly</span>
        </div>

        <div className="border-t border-slate-100 pt-3 flex flex-col gap-2">
          <button
            type="button"
            onClick={onConnect}
            disabled={connectBusy}
            className="w-full px-3 py-2 text-xs text-white rounded-md font-mono tracking-wider disabled:opacity-50"
            style={{ background: accent.hex }}
            data-testid="btn-ga4-connect-card"
          >
            {connectBusy ? "ÅPNER GOOGLE …" : status.connected ? "↺ KOBLE TIL ANNEN KONTO" : "+ KOBLE TIL GOOGLE"}
          </button>

          {status.connected && (
            <>
              {!confirmDisconnect ? (
                <button
                  type="button"
                  onClick={onDisconnect}
                  className="w-full px-3 py-2 text-xs border border-rose-300 text-rose-700 rounded-md font-mono tracking-wider hover:bg-rose-50"
                  data-testid="btn-ga4-disconnect"
                >
                  ✕ FRAKOBLE GA4
                </button>
              ) : (
                <div className="rounded-md border border-rose-200 bg-rose-50 p-3 text-rose-800 text-[12px] space-y-2" data-testid="ga4-disconnect-confirm">
                  <div className="font-semibold">Bekreft frakobling</div>
                  <div className="text-[11px]">Property og sync-konfig fjernes. Tokens for Google Search Console beholdes (samme OAuth-flyt).</div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={onDisconnect}
                      disabled={disconnectBusy}
                      className="flex-1 px-3 py-1.5 text-[11px] bg-rose-600 text-white rounded font-mono tracking-wider disabled:opacity-50"
                      data-testid="btn-ga4-disconnect-confirm"
                    >
                      {disconnectBusy ? "FRAKOBLER …" : "JA, FRAKOBLE"}
                    </button>
                    <button
                      type="button"
                      onClick={onCancelConfirm}
                      className="flex-1 px-3 py-1.5 text-[11px] border border-rose-300 rounded font-mono tracking-wider"
                      data-testid="btn-ga4-disconnect-cancel"
                    >
                      AVBRYT
                    </button>
                  </div>
                </div>
              )}
              {disconnectError && (
                <div className="text-[11px] text-rose-700 font-mono" data-testid="ga4-disconnect-error">{disconnectError}</div>
              )}
            </>
          )}
        </div>
      </div>
    </Card>
  );
}

function PropertyCard({
  status,
  properties,
  isLoading,
  error,
  onSelect,
  isSelecting,
  selectError,
  onRefetch,
}: {
  status: NonNullable<ReturnType<typeof useGa4Status>["data"]>;
  properties: Array<{ propertyId: string; displayName: string }>;
  isLoading: boolean;
  error: string | null;
  onSelect: (propertyId: string, propertyName?: string) => void;
  isSelecting: boolean;
  selectError: string | null;
  onRefetch: () => void;
}) {
  const [draft, setDraft] = useState<string>("");

  const selectedId = status.propertyId ?? "";
  const value = draft || selectedId;

  const valueIsKnown = useMemo(() => properties.some((p) => p.propertyId === value), [properties, value]);

  return (
    <Card title="GA4 property" subtitle="Velg hvilken property som skal levere data">
      {!status.hasAnalyticsScope && (
        <div className="text-[12px] text-slate-500" data-testid="ga4-property-no-scope">
          Koble til Google først for å hente properties.
        </div>
      )}

      {status.hasAnalyticsScope && (
        <div className="space-y-3">
          {isLoading && <div className="text-[12px] text-slate-500" data-testid="ga4-property-loading">Henter properties …</div>}
          {error && (
            <div className="rounded border border-rose-200 bg-rose-50 p-2 text-[11px] text-rose-700" data-testid="ga4-property-error">
              <div className="font-semibold">Klarte ikke hente properties</div>
              <div className="font-mono">{error}</div>
              <button
                type="button"
                onClick={onRefetch}
                className="mt-1 text-[11px] underline"
                data-testid="btn-ga4-property-retry"
              >
                Prøv igjen
              </button>
            </div>
          )}

          {!isLoading && !error && properties.length === 0 && (
            <div className="text-[12px] text-slate-500" data-testid="ga4-property-empty">
              Ingen GA4 properties funnet på denne Google-kontoen.
            </div>
          )}

          {properties.length > 0 && (
            <>
              <label className="block text-[11px] font-mono uppercase tracking-wider text-slate-500">
                Tilgjengelige properties
              </label>
              <select
                value={value}
                onChange={(e) => setDraft(e.target.value)}
                className="w-full text-[12px] border border-slate-300 rounded-md px-2 py-1.5 bg-white"
                data-testid="select-ga4-property"
              >
                <option value="">— Velg property —</option>
                {properties.map((p) => (
                  <option key={p.propertyId} value={p.propertyId}>
                    {p.displayName} ({p.propertyId})
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={!value || value === selectedId || !valueIsKnown || isSelecting}
                onClick={() => {
                  const prop = properties.find((p) => p.propertyId === value);
                  onSelect(value, prop?.displayName);
                }}
                className="w-full px-3 py-2 text-xs text-white rounded-md font-mono tracking-wider disabled:opacity-50"
                style={{ background: accent.hex }}
                data-testid="btn-ga4-property-save"
              >
                {isSelecting
                  ? "LAGRER …"
                  : value === selectedId && selectedId
                    ? "✓ AKTIV"
                    : "LAGRE VALG"}
              </button>

              {selectError && (
                <div className="text-[11px] text-rose-700 font-mono" data-testid="ga4-property-save-error">{selectError}</div>
              )}
            </>
          )}

          {status.propertyId && (
            <div className="border-t border-slate-100 pt-2 text-[11px] text-slate-500">
              Aktiv: <span className="text-slate-800 font-medium">{status.propertyName ?? status.propertyId}</span>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function SyncCard({
  status,
  syncBusy,
  syncResult,
  syncError,
  onSync,
}: {
  status: NonNullable<ReturnType<typeof useGa4Status>["data"]>;
  syncBusy: boolean;
  syncResult: { synced?: number; errors?: string[] } | undefined;
  syncError: string | null;
  onSync: () => void;
}) {
  const ready = status.connected && !!status.propertyId;
  return (
    <Card title="Manuell sync" subtitle="Hent data for siste døgn nå">
      <div className="space-y-3 text-[12px]">
        <div className="text-slate-600">
          Daglig sync kjører automatisk i scheduler. Bruk knappen for å hente
          <strong className="ml-1">i går</strong> manuelt — for eksempel etter
          property-bytte.
        </div>
        <button
          type="button"
          onClick={onSync}
          disabled={!ready || syncBusy}
          className="w-full px-3 py-2 text-xs text-white rounded-md font-mono tracking-wider disabled:opacity-50"
          style={{ background: accent.hex }}
          data-testid="btn-ga4-sync-card"
        >
          {syncBusy ? "⟳ SYNKER …" : "⟳ KJØR SYNC NÅ"}
        </button>

        {syncResult && (
          <div
            className={`rounded border p-2 text-[11px] ${
              (syncResult.errors?.length ?? 0) > 0
                ? "bg-rose-50 border-rose-200 text-rose-700"
                : "bg-emerald-50 border-emerald-200 text-emerald-700"
            }`}
            data-testid="ga4-sync-result"
          >
            <div className="font-semibold">
              {(syncResult.errors?.length ?? 0) > 0 ? "Sync fullførte med feil" : "Sync ok"}
            </div>
            <div className="font-mono mt-0.5">{syncResult.synced ?? 0} ny rad{syncResult.synced === 1 ? "" : "er"}</div>
            {syncResult.errors?.map((e, i) => (
              <div key={i} className="font-mono mt-0.5">{e}</div>
            ))}
          </div>
        )}

        {syncError && (
          <div className="rounded border border-rose-200 bg-rose-50 p-2 text-[11px] text-rose-700 font-mono" data-testid="ga4-sync-error">
            {syncError}
          </div>
        )}
      </div>
    </Card>
  );
}

function SyncHistoryCard({
  isLoading,
  error,
  history,
  onRetry,
  connected,
}: {
  isLoading: boolean;
  error: string | null;
  history: import("@/hooks/useAdminApi").Ga4SyncHistoryEntry[];
  onRetry: () => void;
  connected: boolean;
}) {
  return (
    <Card
      title="Sync-historikk"
      subtitle="Siste 30 dager med importerte rader"
    >
      {!connected && (
        <div className="text-[12px] text-slate-500" data-testid="ga4-history-empty">
          Ingen sync-historikk — koble til GA4 og velg en property først.
        </div>
      )}

      {connected && isLoading && (
        <div className="text-[12px] text-slate-500" data-testid="ga4-history-loading">
          Henter sync-historikk …
        </div>
      )}

      {connected && error && (
        <div className="rounded border border-rose-200 bg-rose-50 p-3 text-[11px] text-rose-700" data-testid="ga4-history-error">
          <div className="font-semibold">Klarte ikke hente sync-historikk</div>
          <div className="font-mono">{error}</div>
          <button type="button" onClick={onRetry} className="mt-1 underline" data-testid="btn-ga4-history-retry">
            Prøv igjen
          </button>
        </div>
      )}

      {connected && !isLoading && !error && history.length === 0 && (
        <div className="text-[12px] text-slate-500" data-testid="ga4-history-no-rows">
          Ingen sync-data importert siste 30 dager. Trykk «Manuell sync» for å hente i går.
        </div>
      )}

      {connected && history.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="table-ga4-history">
            <thead className="text-[10px] text-slate-400 uppercase tracking-wider font-mono border-b border-slate-100">
              <tr>
                <th className="text-left py-2 font-medium">Dato</th>
                <th className="text-right py-2 font-medium">Rader</th>
                <th className="text-right py-2 font-medium">Sesjoner</th>
                <th className="text-right py-2 font-medium">Sidevisninger</th>
                <th className="text-right py-2 font-medium">Varighet</th>
                <th className="text-right py-2 font-medium">Synket</th>
                <th className="text-left py-2 font-medium">Feil</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {history.map((row) => (
                <tr key={row.date} className="hover:bg-slate-50 transition" data-testid={`row-ga4-history-${row.date}`}>
                  <td className="py-2 font-mono text-[11px] text-slate-700" data-testid={`text-ga4-history-date-${row.date}`}>
                    {row.date}
                  </td>
                  <td className="py-2 text-right tabular-nums" data-testid={`text-ga4-history-rows-${row.date}`}>
                    {row.rowsImported}
                  </td>
                  <td className="py-2 text-right tabular-nums">{row.sessions}</td>
                  <td className="py-2 text-right tabular-nums">{row.pageViews}</td>
                  <td className="py-2 text-right text-[11px] text-slate-500 font-mono">
                    {row.durationMs != null ? `${Math.round(row.durationMs)} ms` : "—"}
                  </td>
                  <td className="py-2 text-right text-[11px] text-slate-500 font-mono">
                    {row.syncedAt ? formatRelative(row.syncedAt) : "—"}
                  </td>
                  <td className="py-2 text-[11px] text-rose-700">
                    {row.error ? <StatusPill tone="crit">{row.error}</StatusPill> : <StatusPill tone="ok">ok</StatusPill>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
