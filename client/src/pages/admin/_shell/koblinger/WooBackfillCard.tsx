// Task #2390 — Engangs backfill av WooCommerce-ordrelinjer.
// Knapp i Koblinger-hub-en som starter en bakgrunnsjobb og polles via
// /api/admin/woo-sync-log for fremdrift.
import { useEffect, useMemo, useState } from "react";
import { Card } from "../shared/_shell";
import { useWooBackfillOrderItemsMutation, useWooSyncLog, formatRelative } from "@/hooks/useAdminApi";

export function WooBackfillCard() {
  const mut = useWooBackfillOrderItemsMutation();
  const [pollEnabled, setPollEnabled] = useState(false);
  const logQ = useWooSyncLog({ limit: 5 });

  // Poll i 90 sek etter start for å vise progresjon.
  useEffect(() => {
    if (!pollEnabled) return;
    const id = setInterval(() => logQ.refetch(), 3000);
    const stop = setTimeout(() => setPollEnabled(false), 90_000);
    return () => { clearInterval(id); clearTimeout(stop); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pollEnabled]);

  const latest = useMemo(() => {
    const rows = logQ.data ?? [];
    return rows.find((r) => r.syncType === "order_items_backfill" || r.syncType?.includes("backfill"))
      ?? rows[0]
      ?? null;
  }, [logQ.data]);

  const onStart = async (limit: number) => {
    try {
      await mut.mutateAsync({ limit });
      setPollEnabled(true);
      void logQ.refetch();
    } catch {
      /* error vises via mut.error */
    }
  };

  return (
    <Card
      title="Backfill ordrelinjer (Woo)"
      subtitle="Kjør engang for ordre som mangler linje-detaljer"
      action={<span className="text-[11px] text-slate-400 font-mono tracking-wider">BACKFILL</span>}
    >
      <div className="space-y-3">
        <div className="text-[12px] text-slate-600">
          Henter ordrelinjer fra WooCommerce for ordre som er importert uten linjer (typisk eldre ordre eller
          ordre fra før order-items-modulen var aktiv). Jobben kjører i bakgrunnen og oppdaterer fremdriften
          her.
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => onStart(50)}
            disabled={mut.isPending}
            className="text-sm border border-slate-300 rounded-md px-3 py-1.5 hover:bg-slate-50 disabled:opacity-50"
            data-testid="btn-woo-backfill-50"
          >
            {mut.isPending ? "Starter…" : "Backfill 50 ordre"}
          </button>
          <button
            onClick={() => onStart(500)}
            disabled={mut.isPending}
            className="text-sm border border-slate-300 rounded-md px-3 py-1.5 hover:bg-slate-50 disabled:opacity-50"
            data-testid="btn-woo-backfill-500"
          >
            {mut.isPending ? "Starter…" : "Backfill 500 ordre"}
          </button>
          {pollEnabled && (
            <span className="text-[11px] text-emerald-700" data-testid="text-backfill-polling">● Følger fremdrift…</span>
          )}
        </div>
        {mut.isError && (
          <div className="text-[12px] text-rose-600" data-testid="text-backfill-error">
            Klarte ikke starte: {(mut.error as Error).message}
          </div>
        )}
        {latest && (
          <div
            className="text-[12px] border border-slate-200 rounded px-3 py-2 bg-slate-50/50"
            data-testid="text-backfill-latest"
          >
            <div className="flex items-center justify-between">
              <span className="font-mono text-slate-700">{latest.syncType}</span>
              <span className="text-slate-500">{formatRelative(latest.startedAt)}</span>
            </div>
            <div className="mt-1 text-slate-700">
              Status: <span className="font-medium">{latest.status}</span>
              {" · "}
              behandlet: <span className="font-mono tabular-nums">{latest.recordsProcessed ?? 0}</span>
              {" · "}
              opprettet: <span className="font-mono tabular-nums">{latest.recordsCreated ?? 0}</span>
              {latest.recordsUpdated != null && (
                <>{" · oppdatert: "}<span className="font-mono tabular-nums">{latest.recordsUpdated}</span></>
              )}
            </div>
            {latest.errors && (
              <div className="mt-1 text-rose-600 text-[11px]">Feil: {latest.errors}</div>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
