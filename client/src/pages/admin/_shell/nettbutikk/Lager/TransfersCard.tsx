import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, StatusPill, ACCENTS } from "../../shared/_shell";
import { AdminEmptyState } from "../../shared/_states";
import { useTranslation } from "react-i18next";
import { CapacityWarningBanner } from "./CapacityWarningBanner";
import type { CapacityWarning } from "./types";
import i18n from "@/i18n";

const accent = ACCENTS.blue;

type TransfersResp = {
  transfers: Array<{
    id: string;
    reference: string;
    status: string;
    fromWarehouseId: string;
    toWarehouseId: string;
    createdAt: string;
    items: Array<{ sku: string; quantity: number }>;
  }>;
};

// Task #1973 — Lager-overføringer-fane med kapasitets-varsel etter mottak.
export function TransfersCard() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [capacityWarning, setCapacityWarning] = useState<CapacityWarning | null>(null);

  const transfersQ = useQuery<TransfersResp>({
    queryKey: ["/api/admin/inventory/transfers"],
    queryFn: async () => {
      const r = await fetch("/api/admin/inventory/transfers", { credentials: "include" });
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    },
  });
  const transferAction = useMutation({
    mutationFn: async ({ id, action }: { id: string; action: "ship" | "receive" | "cancel" }) => {
      const r = await fetch(`/api/admin/inventory/transfers/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (!r.ok) throw new Error(await r.text());
      return r.json() as Promise<{ ok: boolean; capacityWarning?: CapacityWarning | null }>;
    },
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ["/api/admin/inventory/transfers"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/inventory/by-warehouse"] });
      if (data?.capacityWarning) setCapacityWarning(data.capacityWarning);
    },
  });

  return (
    <Card
      title={i18n.t("adminI18n.transfersCard.title", "Lager-overføringer")}
      subtitle={transfersQ.data ? t("lager.transfersLength", { count: transfersQ.data.transfers.length }) : "Henter…"}
      className="col-span-12"
    >
      {capacityWarning && (
        <CapacityWarningBanner warning={capacityWarning} onDismiss={() => setCapacityWarning(null)} />
      )}
      {transfersQ.isLoading && <div className="text-sm text-slate-500 px-3 py-2" data-testid="state-transfers-loading">Henter…</div>}
      {transfersQ.data && transfersQ.data.transfers.length === 0 && <AdminEmptyState />}
      {transfersQ.data && transfersQ.data.transfers.length > 0 && (
        <table className="w-full text-sm">
          <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
            <tr><th className="text-left py-2">Ref</th><th className="text-left">Status</th><th className="text-left">Linjer</th><th className="text-right">Opprettet</th><th className="text-right">Handlinger</th></tr>
          </thead>
          <tbody>
            {transfersQ.data.transfers.map((tr) => (
              <tr key={tr.id} className="border-b border-slate-50" data-testid={`row-transfer-${tr.reference}`}>
                <td className="py-2 font-mono text-xs">{tr.reference}</td>
                <td>
                  <StatusPill tone={tr.status === "received" ? "ok" : tr.status === "in_transit" ? "info" : tr.status === "cancelled" ? "crit" : "neutral"}>
                    {tr.status === "draft" ? "Utkast" : tr.status === "in_transit" ? "Underveis" : tr.status === "received" ? "Mottatt" : "Kansellert"}
                  </StatusPill>
                </td>
                <td className="text-xs text-slate-500">{tr.items.map((i) => `${i.sku}×${i.quantity}`).join(", ")}</td>
                <td className="text-right text-xs text-slate-500">{new Date(tr.createdAt).toLocaleString("nb-NO")}</td>
                <td className="text-right">
                  <div className="flex justify-end gap-2 text-xs">
                    {tr.status === "draft" && <button className={`${accent.text} hover:underline`} onClick={() => transferAction.mutate({ id: tr.id, action: "ship" })} data-testid={`btn-ship-${tr.reference}`}>Send</button>}
                    {tr.status === "in_transit" && <button className={`${accent.text} hover:underline`} onClick={() => transferAction.mutate({ id: tr.id, action: "receive" })} data-testid={`btn-receive-${tr.reference}`}>Motta</button>}
                    {(tr.status === "draft" || tr.status === "in_transit") && <button className="text-rose-600 hover:underline" onClick={() => transferAction.mutate({ id: tr.id, action: "cancel" })} data-testid={`btn-cancel-${tr.reference}`}>Kanseller</button>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
