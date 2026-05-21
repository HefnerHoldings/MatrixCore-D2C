// Task #3034 — Hold-back-kø for konverterings-relay.
//
// Liste over purchase-events som er stoppet på vei ut til ad-/CRM-destinasjoner
// fordi de traff fraud-gate'n eller venter på faktura-betaling. Admin kan
// slippe gjennom, avvise, eller manuelt eksludere kjøpet.
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, Card, StatusPill, ACCENTS } from "../shared/_shell";
import { apiRequest } from "@/lib/queryClient";

const accent = ACCENTS.blue;

interface PendingItem {
  id: string;
  tenantId: string | null;
  frontId: string | null;
  orderId: string | null;
  customerId: string | null;
  eventId: string;
  eventName: string;
  fraudScore: number | null;
  reason: string;
  status: string;
  createdAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
  decisionNote: string | null;
}

interface TelemetrySummary {
  windowMinutes: number;
  heldBack: number;
  released: number;
  excluded: number;
  rejected: number;
  pendingNow: number;
  invoicePendingNow: number;
}

const STATUS_TONES: Record<string, "info" | "warn" | "crit" | "ok" | "neutral"> = {
  pending: "warn",
  invoice_pending: "info",
  released: "ok",
  rejected: "neutral",
  excluded: "crit",
};

const REASON_LABELS: Record<string, string> = {
  fraud_score: "Høy fraud-score",
  invoice_pending: "Faktura ikke betalt",
  manual_review: "Manuell vurdering",
  fraud_cluster: "Svindel-cluster",
  chargeback: "Chargeback",
  inkasso_handoff: "Inkasso-handoff",
};

function fmtRelative(iso: string): string {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return `${Math.round(diff)} sek siden`;
  if (diff < 3600) return `${Math.round(diff / 60)} min siden`;
  if (diff < 86400) return `${Math.round(diff / 3600)} t siden`;
  return `${Math.round(diff / 86400)} dgr siden`;
}

export default function HoldBackKo() {
  const nav = nettbutikkNav("svindel");
  const qc = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<"pending" | "invoice_pending" | "released" | "rejected" | "excluded" | "all">("pending");

  const list = useQuery<{ items: PendingItem[] }>({
    queryKey: ["cdp-holdback", statusFilter],
    queryFn: async () => (await apiRequest("GET", `/api/admin/cdp/holdback?status=${statusFilter}`)).json(),
    refetchInterval: 15_000,
  });

  const telemetry = useQuery<{ summary: TelemetrySummary }>({
    queryKey: ["cdp-holdback-telemetry"],
    queryFn: async () => (await apiRequest("GET", "/api/admin/cdp/holdback/telemetry")).json(),
    refetchInterval: 30_000,
  });

  const decide = useMutation({
    mutationFn: async (args: { id: string; action: "release" | "reject"; note?: string }) => {
      const res = await apiRequest("POST", `/api/admin/cdp/holdback/${args.id}/${args.action}`, { note: args.note });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["cdp-holdback"] });
      qc.invalidateQueries({ queryKey: ["cdp-holdback-telemetry"] });
    },
  });

  const exclude = useMutation({
    mutationFn: async (args: { orderId: string; note?: string }) => {
      const res = await apiRequest("POST", `/api/admin/cdp/holdback/order/${args.orderId}/exclude`, {
        reason: "manual_review", note: args.note,
      });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["cdp-holdback"] });
      qc.invalidateQueries({ queryKey: ["cdp-holdback-telemetry"] });
    },
  });

  const items = list.data?.items ?? [];
  const t = telemetry.data?.summary;

  return (
    <NerveShell title="Hold-back-kø" nav={nav} accent={accent}>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-4">
        <KpiCard label="Venter nå" value={String(t?.pendingNow ?? 0)} accent={accent} testId="kpi-pending" />
        <KpiCard label="Faktura-venter" value={String(t?.invoicePendingNow ?? 0)} accent={accent} testId="kpi-invoice-pending" />
        <KpiCard label="Sluppet siste døgn" value={String(t?.released ?? 0)} accent={accent} testId="kpi-released" />
        <KpiCard label="Avvist siste døgn" value={String(t?.rejected ?? 0)} accent={accent} testId="kpi-rejected" />
        <KpiCard label="Ekskludert siste døgn" value={String(t?.excluded ?? 0)} accent={accent} testId="kpi-excluded" />
      </div>

      <Card className="p-0">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
          <div className="text-[13px] font-semibold text-slate-800">Tilbakeholdte konverteringer</div>
          <select
            data-testid="select-status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="text-[12px] border rounded px-2 py-1"
          >
            <option value="pending">Pending</option>
            <option value="invoice_pending">Faktura-venter</option>
            <option value="released">Sluppet</option>
            <option value="rejected">Avvist</option>
            <option value="excluded">Ekskludert</option>
            <option value="all">Alle</option>
          </select>
        </div>

        {items.length === 0 ? (
          <div className="px-4 py-8 text-center text-[12px] text-slate-500" data-testid="text-empty">
            Ingen tilbakeholdte konverteringer akkurat nå.
          </div>
        ) : (
          <table className="w-full text-[12px]">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="text-left px-4 py-2">Ordre</th>
                <th className="text-left px-4 py-2">Event</th>
                <th className="text-left px-4 py-2">Årsak</th>
                <th className="text-left px-4 py-2">Score</th>
                <th className="text-left px-4 py-2">Status</th>
                <th className="text-left px-4 py-2">Mottatt</th>
                <th className="text-right px-4 py-2">Handling</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => (
                <tr key={it.id} className="border-t border-slate-50" data-testid={`row-holdback-${it.id}`}>
                  <td className="px-4 py-2 font-mono text-[11px]">{it.orderId?.slice(0, 8) ?? "—"}</td>
                  <td className="px-4 py-2">{it.eventName}</td>
                  <td className="px-4 py-2">{REASON_LABELS[it.reason] ?? it.reason}</td>
                  <td className="px-4 py-2">{it.fraudScore ?? "—"}</td>
                  <td className="px-4 py-2">
                    <StatusPill tone={STATUS_TONES[it.status] ?? "neutral"}>{it.status}</StatusPill>
                  </td>
                  <td className="px-4 py-2 text-slate-500">{fmtRelative(it.createdAt)}</td>
                  <td className="px-4 py-2 text-right space-x-2">
                    {(it.status === "pending" || it.status === "invoice_pending") && (
                      <>
                        <button
                          data-testid={`button-release-${it.id}`}
                          className="px-2 py-1 rounded bg-emerald-50 text-emerald-700 text-[11px] disabled:opacity-50"
                          disabled={decide.isPending}
                          onClick={() => decide.mutate({ id: it.id, action: "release" })}
                        >
                          Slipp
                        </button>
                        <button
                          data-testid={`button-reject-${it.id}`}
                          className="px-2 py-1 rounded bg-slate-100 text-slate-700 text-[11px] disabled:opacity-50"
                          disabled={decide.isPending}
                          onClick={() => decide.mutate({ id: it.id, action: "reject" })}
                        >
                          Avvis
                        </button>
                      </>
                    )}
                    {it.status === "released" && it.orderId && (
                      <button
                        data-testid={`button-exclude-${it.id}`}
                        className="px-2 py-1 rounded bg-rose-50 text-rose-700 text-[11px] disabled:opacity-50"
                        disabled={exclude.isPending}
                        onClick={() => exclude.mutate({ orderId: it.orderId! })}
                      >
                        Ekskluder
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </NerveShell>
  );
}
