// Task #3143 — PSP event ledger admin panel.
// Task #3151 — Linked action shortcut in drawer.
//
// Viser sentralisert logg over alle innkommende PSP webhook-events
// (Stripe, Vipps, Klarna). Støtter filtrering på provider, event-type,
// prosesseringsstatus og tidsrom — pluss replay og JSON-payload-visning.

import React, { useState, useCallback } from "react";
import { Link } from "wouter";
import { usePspWebhookEvents, useReplayPspEvent, usePspWebhookEventDetail, type PspEventListRow, type PspEventFilters } from "@/hooks/useAdminApi";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";

const PROVIDER_BADGE: Record<string, { label: string; className: string }> = {
  stripe:  { label: "Stripe", className: "bg-indigo-100 text-indigo-700 border-indigo-200" },
  vipps:   { label: "Vipps",  className: "bg-orange-100 text-orange-700 border-orange-200" },
  klarna:  { label: "Klarna", className: "bg-pink-100 text-pink-700 border-pink-200" },
};

function formatTs(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("nb-NO", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  } catch {
    return iso;
  }
}

function truncate(s: string | null | undefined, n = 36): string {
  if (!s) return "—";
  return s.length > n ? `${s.slice(0, n)}…` : s;
}

function ProviderBadge({ provider }: { provider: string }) {
  const cfg = PROVIDER_BADGE[provider.toLowerCase()] ?? { label: provider, className: "bg-slate-100 text-slate-700 border-slate-200" };
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-sm text-[10px] font-semibold border tracking-wide ${cfg.className}`}
      data-testid={`badge-provider-${provider}`}
    >
      {cfg.label}
    </span>
  );
}

function StatusBadge({ processedAt }: { processedAt: string | null }) {
  if (processedAt) {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-sm text-[10px] font-semibold border bg-emerald-50 text-emerald-700 border-emerald-200">
        Prosessert
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-sm text-[10px] font-semibold border bg-amber-50 text-amber-700 border-amber-200">
      Venter
    </span>
  );
}

// =====================================================================
// Payload drawer — viser raw/normalized JSON for ett event
// =====================================================================

function JsonBlock({ data, testId }: { data: Record<string, unknown> | null | undefined; testId: string }) {
  if (!data) return <span className="text-slate-400 italic">Ingen data</span>;
  try {
    return (
      <pre
        className="text-[10px] text-slate-600 whitespace-pre-wrap break-all bg-slate-50 rounded p-3 border border-slate-100"
        data-testid={testId}
      >
        {JSON.stringify(data, null, 2)}
      </pre>
    );
  } catch {
    return <span className="text-red-500 text-[10px]">Kunne ikke parse payload</span>;
  }
}

function PayloadDrawer({
  row,
  onClose,
  onReplay,
  replaying,
}: {
  row: PspEventListRow;
  onClose: () => void;
  onReplay: (id: string) => void;
  replaying: boolean;
}) {
  const [tab, setTab] = useState<"meta" | "raw" | "normalized">("meta");
  // Task #3143 — henter fullstendig event inkl. rawPayload og normalizedPayload
  // fra detail-endepunktet. Listepunkter inneholder ikke payload-data.
  const { data: detail, isLoading: detailLoading } = usePspWebhookEventDetail(row.id);

  return (
    <div
      className="fixed inset-y-0 right-0 z-50 w-[520px] max-w-full bg-white border-l border-slate-200 shadow-xl flex flex-col"
      data-testid="drawer-psp-event"
    >
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2">
            <ProviderBadge provider={row.provider} />
            <span className="font-mono text-[11px] text-slate-700">{row.eventType}</span>
          </div>
          <div className="mt-1 text-[10px] text-slate-400 font-mono truncate max-w-[420px]">
            {row.eventId}
          </div>
        </div>
        <button
          onClick={onClose}
          className="text-slate-400 hover:text-slate-700 text-lg leading-none px-1"
          data-testid="btn-close-drawer"
        >
          ×
        </button>
      </div>

      <div className="flex border-b border-slate-100">
        {(["meta", "raw", "normalized"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-2 text-[11px] font-medium border-b-2 transition-colors ${
              tab === t
                ? "border-emerald-600 text-slate-900"
                : "border-transparent text-slate-400 hover:text-slate-700"
            }`}
            data-testid={`tab-drawer-${t}`}
          >
            {t === "meta" ? "Metadata" : t === "raw" ? "Raw payload" : "Normalisert"}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-4 text-[11px]">
        {tab === "meta" && (
          <dl className="space-y-2" data-testid="drawer-meta">
            {(
              [
                ["Status", <StatusBadge key="s" processedAt={row.processedAt} />],
                ["Prosessert", formatTs(row.processedAt)],
                ["Mottatt", formatTs(row.createdAt)],
                ["Provider", row.provider],
                ["Event-type", row.eventType],
                ["Event ID", row.eventId],
                ["Customer ID", row.customerId ?? "—"],
                ["Subscription ID", row.subscriptionId ?? "—"],
                ["Tenant ID", row.tenantId ?? "—"],
                ["Front ID", row.frontId ?? "—"],
                ["Retry-teller", String(row.retryCount)],
              ] as [string, React.ReactNode][]
            ).map(([label, value]) => (
              <div key={String(label)} className="flex gap-3">
                <dt className="w-36 shrink-0 font-medium text-slate-500">{label}</dt>
                <dd className="text-slate-700 font-mono break-all">{value}</dd>
              </div>
            ))}

            {/* Task #3151 — linked action shortcut */}
            <div className="flex gap-3">
              <dt className="w-36 shrink-0 font-medium text-slate-500">Linked action</dt>
              <dd className="text-slate-700 font-mono break-all flex flex-col gap-1" data-testid="drawer-linked-action">
                {row.linkedActionId ? (
                  <>
                    <span>{row.linkedActionId}</span>
                    <div className="flex flex-wrap gap-2 mt-0.5" data-testid="drawer-linked-action-shortcuts">
                      <Link
                        href={`/admin/nettbutikk/ordre?focus=${encodeURIComponent(row.linkedActionId)}`}
                        onClick={onClose}
                        className="inline-flex items-center gap-1 text-emerald-700 hover:text-emerald-900 hover:underline text-[10px] font-sans font-medium"
                        data-testid="link-linked-order"
                      >
                        Vis ordre →
                      </Link>
                      <Link
                        href={`/admin/nettbutikk/fakturaer?focus=${encodeURIComponent(row.linkedActionId)}`}
                        onClick={onClose}
                        className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-700 hover:underline text-[10px] font-sans font-medium"
                        data-testid="link-linked-invoice"
                      >
                        Vis faktura →
                      </Link>
                    </div>
                  </>
                ) : (
                  <span className="text-slate-400">—</span>
                )}
              </dd>
            </div>
          </dl>
        )}
        {tab === "raw" && (
          detailLoading
            ? <div className="py-8 text-center text-slate-400" data-testid="drawer-loading">Laster payload…</div>
            : <JsonBlock data={detail?.rawPayload} testId="drawer-raw-payload" />
        )}
        {tab === "normalized" && (
          detailLoading
            ? <div className="py-8 text-center text-slate-400" data-testid="drawer-loading-normalized">Laster payload…</div>
            : <JsonBlock data={detail?.normalizedPayload} testId="drawer-normalized-payload" />
        )}
      </div>

      <div className="px-4 py-3 border-t border-slate-100 flex gap-2">
        <Button
          size="sm"
          variant="outline"
          className="flex-1 text-xs"
          disabled={replaying}
          onClick={() => onReplay(row.id)}
          data-testid="btn-drawer-replay"
        >
          {replaying ? "Sender replay…" : "Replay event"}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="text-xs"
          onClick={onClose}
          data-testid="btn-drawer-close"
        >
          Lukk
        </Button>
      </div>
    </div>
  );
}

// =====================================================================
// Event row
// =====================================================================

function EventRow({
  row,
  onSelect,
  onReplay,
  replayingId,
}: {
  row: PspEventListRow;
  onSelect: (row: PspEventListRow) => void;
  onReplay: (id: string) => void;
  replayingId: string | null;
}) {
  const isReplaying = replayingId === row.id;
  return (
    <tr
      className="border-b border-slate-100 hover:bg-slate-50 transition-colors cursor-pointer"
      onClick={() => onSelect(row)}
      data-testid={`row-psp-event-${row.id}`}
    >
      <td className="py-2.5 px-3 whitespace-nowrap">
        <ProviderBadge provider={row.provider} />
      </td>
      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap max-w-[180px] truncate" title={row.eventType}>
        {row.eventType}
      </td>
      <td className="py-2.5 px-3">
        <StatusBadge processedAt={row.processedAt} />
      </td>
      <td className="py-2.5 px-3 font-mono text-[10px] text-slate-500 whitespace-nowrap">
        {truncate(row.eventId, 28)}
      </td>
      <td className="py-2.5 px-3 text-[11px] text-slate-500 whitespace-nowrap">
        {row.subscriptionId ? truncate(row.subscriptionId, 24) : "—"}
      </td>
      <td className="py-2.5 px-3 text-[11px] text-slate-500 whitespace-nowrap tabular-nums">
        {row.retryCount > 0 ? (
          <span className="text-amber-600 font-semibold">{row.retryCount}</span>
        ) : row.retryCount}
      </td>
      <td className="py-2.5 px-3 text-[11px] text-slate-400 whitespace-nowrap tabular-nums">
        {formatTs(row.createdAt)}
      </td>
      <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
        <Button
          size="sm"
          variant="outline"
          className="h-6 px-2 text-[10px]"
          disabled={isReplaying}
          onClick={() => onReplay(row.id)}
          data-testid={`btn-replay-${row.id}`}
        >
          {isReplaying ? "…" : "Replay"}
        </Button>
      </td>
    </tr>
  );
}

// =====================================================================
// Main panel
// =====================================================================

export function PspHendelserPanel({ embedded }: { embedded?: boolean }) {
  const { toast } = useToast();
  const [filters, setFilters] = useState<PspEventFilters>({ limit: 50, offset: 0 });
  const [replayingId, setReplayingId] = useState<string | null>(null);
  const [selectedRow, setSelectedRow] = useState<PspEventListRow | null>(null);

  const { data, isLoading, error } = usePspWebhookEvents(filters);
  const replay = useReplayPspEvent();

  function handleFilter(patch: Partial<PspEventFilters>) {
    setFilters((f) => ({ ...f, ...patch, offset: 0 }));
  }

  const handleReplay = useCallback(async (id: string) => {
    setReplayingId(id);
    try {
      const result = await replay.mutateAsync(id);
      toast({
        title: result.ok ? "Replay sendt" : "Replay feilet",
        description: result.message,
        variant: result.ok ? "default" : "destructive",
      });
    } catch (err: unknown) {
      toast({
        title: "Replay feilet",
        description: err instanceof Error ? err.message : "Ukjent feil",
        variant: "destructive",
      });
    } finally {
      setReplayingId(null);
    }
  }, [replay, toast]);

  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const offset = filters.offset ?? 0;
  const limit = filters.limit ?? 50;

  return (
    <section
      className={embedded ? "" : "p-6"}
      data-testid="panel-psp-hendelser"
    >
      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <Select
          value={filters.provider ?? "alle"}
          onValueChange={(v) => handleFilter({ provider: v === "alle" ? undefined : v })}
        >
          <SelectTrigger className="h-8 w-28 text-xs" data-testid="select-provider">
            <SelectValue placeholder="Provider" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="alle">Alle PSP</SelectItem>
            <SelectItem value="stripe">Stripe</SelectItem>
            <SelectItem value="vipps">Vipps</SelectItem>
            <SelectItem value="klarna">Klarna</SelectItem>
          </SelectContent>
        </Select>

        <Select
          value={filters.processed === undefined ? "alle" : String(filters.processed)}
          onValueChange={(v) =>
            handleFilter({ processed: v === "alle" ? undefined : v === "true" })
          }
        >
          <SelectTrigger className="h-8 w-32 text-xs" data-testid="select-processed">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="alle">Alle statuser</SelectItem>
            <SelectItem value="true">Prosessert</SelectItem>
            <SelectItem value="false">Ventende</SelectItem>
          </SelectContent>
        </Select>

        <Input
          className="h-8 w-44 text-xs"
          placeholder="Event-type…"
          value={filters.eventType ?? ""}
          onChange={(e) => handleFilter({ eventType: e.target.value || undefined })}
          data-testid="input-event-type-filter"
        />

        {/* Time range filters */}
        <div className="flex items-center gap-1">
          <label className="text-[10px] text-slate-400 whitespace-nowrap">Fra</label>
          <Input
            type="datetime-local"
            className="h-8 w-44 text-xs"
            value={filters.from ?? ""}
            onChange={(e) => handleFilter({ from: e.target.value || undefined })}
            data-testid="input-time-from"
          />
        </div>
        <div className="flex items-center gap-1">
          <label className="text-[10px] text-slate-400 whitespace-nowrap">Til</label>
          <Input
            type="datetime-local"
            className="h-8 w-44 text-xs"
            value={filters.to ?? ""}
            onChange={(e) => handleFilter({ to: e.target.value || undefined })}
            data-testid="input-time-to"
          />
        </div>

        {(filters.from || filters.to || filters.provider || filters.eventType || filters.processed !== undefined) && (
          <Button
            variant="ghost"
            size="sm"
            className="h-8 text-xs text-slate-400"
            onClick={() => setFilters({ limit: 50, offset: 0 })}
            data-testid="btn-clear-filters"
          >
            Nullstill
          </Button>
        )}

        <span className="ml-auto text-xs text-slate-400 tabular-nums" data-testid="text-psp-total">
          {total} events
        </span>
      </div>

      {isLoading && (
        <div className="py-12 text-center text-sm text-slate-400" data-testid="loading-psp-events">
          Laster events…
        </div>
      )}

      {error && (
        <div className="py-8 text-center text-sm text-red-500" data-testid="error-psp-events">
          Kunne ikke hente PSP-events
        </div>
      )}

      {!isLoading && !error && rows.length === 0 && (
        <div className="py-12 text-center text-sm text-slate-400" data-testid="empty-psp-events">
          Ingen events matcher filteret
        </div>
      )}

      {!isLoading && !error && rows.length > 0 && (
        <div className="overflow-x-auto rounded-md border border-slate-200">
          <table className="w-full text-sm" data-testid="table-psp-events">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50">
                <th className="py-2 px-3 text-left text-[10px] font-semibold uppercase tracking-wide text-slate-400">PSP</th>
                <th className="py-2 px-3 text-left text-[10px] font-semibold uppercase tracking-wide text-slate-400">Event-type</th>
                <th className="py-2 px-3 text-left text-[10px] font-semibold uppercase tracking-wide text-slate-400">Status</th>
                <th className="py-2 px-3 text-left text-[10px] font-semibold uppercase tracking-wide text-slate-400">Event ID</th>
                <th className="py-2 px-3 text-left text-[10px] font-semibold uppercase tracking-wide text-slate-400">Subscription</th>
                <th className="py-2 px-3 text-left text-[10px] font-semibold uppercase tracking-wide text-slate-400">Retries</th>
                <th className="py-2 px-3 text-left text-[10px] font-semibold uppercase tracking-wide text-slate-400">Mottatt</th>
                <th className="py-2 px-3 text-left text-[10px] font-semibold uppercase tracking-wide text-slate-400 whitespace-nowrap">Klikk for detalj →</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <EventRow
                  key={row.id}
                  row={row}
                  onSelect={setSelectedRow}
                  onReplay={handleReplay}
                  replayingId={replayingId}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {total > limit && (
        <div className="flex items-center justify-between mt-3">
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            disabled={offset === 0}
            onClick={() => setFilters((f) => ({ ...f, offset: Math.max(0, (f.offset ?? 0) - limit) }))}
            data-testid="btn-psp-prev"
          >
            Forrige
          </Button>
          <span className="text-xs text-slate-400 tabular-nums" data-testid="text-psp-pagination">
            {offset + 1}–{Math.min(offset + limit, total)} av {total}
          </span>
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            disabled={offset + limit >= total}
            onClick={() => setFilters((f) => ({ ...f, offset: (f.offset ?? 0) + limit }))}
            data-testid="btn-psp-next"
          >
            Neste
          </Button>
        </div>
      )}

      {/* JSON payload drawer */}
      {selectedRow && (
        <>
          <div
            className="fixed inset-0 z-40 bg-black/20"
            onClick={() => setSelectedRow(null)}
            data-testid="drawer-backdrop"
          />
          <PayloadDrawer
            row={selectedRow}
            onClose={() => setSelectedRow(null)}
            onReplay={handleReplay}
            replaying={replayingId === selectedRow.id}
          />
        </>
      )}
    </section>
  );
}
