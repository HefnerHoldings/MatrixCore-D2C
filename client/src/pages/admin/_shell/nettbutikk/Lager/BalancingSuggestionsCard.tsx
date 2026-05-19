import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, StatusPill } from "../../shared/_shell";
import { AdminEmptyState } from "../../shared/_states";
import i18n from "@/i18n";

interface Suggestion {
  id: string;
  sku: string;
  fromWarehouseId: string;
  fromWarehouseName: string;
  toWarehouseId: string;
  toWarehouseName: string;
  suggestedQuantity: number;
  reason: string;
  status: "pending" | "approved" | "rejected";
  generatedAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
  approvedTransferId: string | null;
  notes: string | null;
}

// Task #1973 — Cross-warehouse balansering.
// Forslag genereres av jobb (admin trykker "Kjør forslag nå"), admin kan
// godkjenne (oppretter draft transfer) eller avvise.
export function BalancingSuggestionsCard() {
  const qc = useQueryClient();
  const [status, setStatus] = useState<"pending" | "approved" | "rejected">("pending");
  const q = useQuery<{ items: Suggestion[] }>({
    queryKey: ["/api/admin/inventory/balancing-suggestions", status],
    queryFn: async () => {
      const r = await fetch(`/api/admin/inventory/balancing-suggestions?status=${status}`, { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });
  const runMut = useMutation({
    mutationFn: async () => {
      const r = await fetch("/api/admin/inventory/balancing-suggestions/run", { method: "POST", credentials: "include" });
      if (!r.ok) throw new Error(await r.text());
      return r.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/inventory/balancing-suggestions"] });
    },
  });
  const decideMut = useMutation({
    mutationFn: async ({ id, action }: { id: string; action: "approve" | "reject" }) => {
      const r = await fetch(`/api/admin/inventory/balancing-suggestions/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (!r.ok) throw new Error(await r.text());
      return r.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/inventory/balancing-suggestions"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/inventory/transfers"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/inventory/by-warehouse"] });
    },
  });
  const items = q.data?.items ?? [];
  return (
    <Card
      title={i18n.t("adminI18n.balancingSuggestionsCard.title", "Balansering på tvers av lagre")}
      subtitle={q.data ? `${items.length} forslag (${status})` : "Henter…"}
      className="col-span-12"
      action={
        <div className="flex items-center gap-2 text-xs">
          <select
            className="border border-slate-200 px-2 py-1"
            value={status}
            onChange={(e) => setStatus(e.target.value as typeof status)}
            data-testid="select-balancing-status"
          >
            <option value="pending">Venter</option>
            <option value="approved">Godkjent</option>
            <option value="rejected">Avvist</option>
          </select>
          <button
            type="button"
            className="bg-slate-900 text-white px-2.5 py-1 disabled:opacity-50"
            onClick={() => runMut.mutate()}
            disabled={runMut.isPending}
            data-testid="btn-balancing-run"
          >
            {runMut.isPending ? i18n.t("adminI18n.balancingSuggestionsCard.kjorer", "Kjører…") : i18n.t("adminI18n.balancingSuggestionsCard.kjorForslagNa", "Kjør forslag nå")}
          </button>
        </div>
      }
    >
      {runMut.isError && (
        <div className="text-xs text-rose-700 mb-2" data-testid="error-balancing-run">Feil: {(runMut.error as Error).message}</div>
      )}
      {runMut.data && (
        <div className="text-xs text-emerald-700 mb-2" data-testid="text-balancing-run-result">Opprettet {runMut.data.created} nye forslag.</div>
      )}
      {q.isLoading && <div className="text-sm text-slate-500 px-3 py-2" data-testid="state-balancing-loading">Henter forslag…</div>}
      {q.data && items.length === 0 && <AdminEmptyState />}
      {items.length > 0 && (
        <table className="w-full text-sm">
          <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
            <tr>
              <th className="text-left py-2">SKU</th>
              <th className="text-left">Fra → Til</th>
              <th className="text-right">Antall</th>
              <th className="text-left">Begrunnelse</th>
              <th className="text-right">Generert</th>
              <th className="text-right">Handling</th>
            </tr>
          </thead>
          <tbody>
            {items.map((s) => (
              <tr key={s.id} className="border-b border-slate-50" data-testid={`row-balancing-${s.id}`}>
                <td className="py-2 font-mono text-xs">{s.sku}</td>
                <td className="text-xs text-slate-700">{s.fromWarehouseName} → {s.toWarehouseName}</td>
                <td className="text-right tabular-nums font-medium">{s.suggestedQuantity}</td>
                <td className="text-xs text-slate-600 max-w-[400px]">{s.reason}</td>
                <td className="text-right text-xs text-slate-500">{new Date(s.generatedAt).toLocaleString("nb-NO")}</td>
                <td className="text-right">
                  {s.status === "pending" ? (
                    <div className="flex justify-end gap-2 text-xs">
                      <button
                        className="text-emerald-700 hover:underline disabled:opacity-50"
                        onClick={() => decideMut.mutate({ id: s.id, action: "approve" })}
                        disabled={decideMut.isPending}
                        data-testid={`btn-balancing-approve-${s.id}`}
                      >Godkjenn</button>
                      <button
                        className="text-rose-600 hover:underline disabled:opacity-50"
                        onClick={() => decideMut.mutate({ id: s.id, action: "reject" })}
                        disabled={decideMut.isPending}
                        data-testid={`btn-balancing-reject-${s.id}`}
                      >Avvis</button>
                    </div>
                  ) : (
                    <StatusPill tone={s.status === "approved" ? "ok" : "neutral"}>
                      {s.status === "approved" ? "Godkjent" : "Avvist"}
                    </StatusPill>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
