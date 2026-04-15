import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { Campaign, SalesData, FraudOrder, AlertConfig, AlertEvent } from "./PortalApp-types";
import { fmtDate } from "./PortalApp-types";
import { formatKrCompact } from "@/lib/admin-utils";
import { KPICard, LoadingSpinner } from "./PortalApp-views";

export function SalgView() {
  const { data, isLoading } = useQuery<SalesData>({
    queryKey: ["portal-sales"],
    queryFn: async () => {
      const res = await fetch("/api/portal/sales", { credentials: "include" });
      if (!res.ok) throw new Error();
      return res.json();
    },
  });

  if (isLoading || !data) return <LoadingSpinner />;

  const statusColors: Record<string, string> = {
    completed: "text-emerald-400",
    processing: "text-blue-400",
    pending: "text-amber-400",
    cancelled: "text-red-400",
    failed: "text-red-400",
    "on-hold": "text-zinc-400",
  };

  return (
    <div className="p-4 pb-24" data-testid="portal-salg">
      <h2 className="text-lg font-bold text-white mb-4">Salg</h2>

      <div className="grid grid-cols-2 gap-3 mb-5">
        <KPICard label="Ordrer (30d)" value={String(data.totalOrders)} />
        <KPICard label="Omsetning" value={formatKrCompact(data.totalRevenue)} />
        <KPICard label="Fullført" value={String(data.completedCount)} />
        <KPICard label="Konv.rate" value={`${data.conversionRate}%`} />
      </div>

      <h3 className="text-sm font-medium text-zinc-400 mb-3">Siste ordrer</h3>
      <div className="space-y-2">
        {data.orders.slice(0, 20).map(order => (
          <div key={order.id} className="flex items-center justify-between bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-3" data-testid={`row-order-${order.id}`}>
            <div>
              <span className="text-white text-sm">{order.firstName} {order.lastName}</span>
              <span className="text-zinc-500 text-[11px] ml-2">{fmtDate(order.createdAt)}</span>
            </div>
            <div className="text-right">
              <span className="text-[#D4AF37] text-sm font-medium">{order.orderValue} kr</span>
              <span className={`block text-[10px] ${statusColors[order.status] || "text-zinc-400"}`}>{order.status}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SvindelView() {
  const queryClient = useQueryClient();
  const { data: fraudOrders = [], isLoading } = useQuery<FraudOrder[]>({
    queryKey: ["portal-fraud"],
    queryFn: async () => {
      const res = await fetch("/api/portal/fraud", { credentials: "include" });
      if (!res.ok) throw new Error();
      return res.json();
    },
  });

  const markReviewedMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/portal/fraud/${id}/reviewed`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) throw new Error();
      return res.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["portal-fraud"] }),
  });

  if (isLoading) return <LoadingSpinner />;

  const scoreColor = (score: number) => {
    if (score >= 70) return "text-red-400";
    if (score >= 40) return "text-amber-400";
    return "text-emerald-400";
  };

  return (
    <div className="p-4 pb-24" data-testid="portal-svindel">
      <h2 className="text-lg font-bold text-white mb-4">Svindeloversikt</h2>

      <div className="grid grid-cols-3 gap-3 mb-5">
        <KPICard label="Flagget" value={String(fraudOrders.length)} />
        <KPICard label="Gjennomgått" value={String(fraudOrders.filter(o => o.fraudReviewed).length)} />
        <KPICard label="Ubehandlet" value={String(fraudOrders.filter(o => !o.fraudReviewed).length)} />
      </div>

      <div className="space-y-3">
        {fraudOrders.map(order => {
          let flags: string[] = [];
          try { flags = order.fraudFlags ? JSON.parse(order.fraudFlags) : []; } catch {}
          return (
            <div key={order.id} className="bg-zinc-900 border border-zinc-800 rounded-lg p-4" data-testid={`card-fraud-${order.id}`}>
              <div className="flex items-center justify-between mb-2">
                <span className="text-white text-sm font-medium">{order.firstName} {order.lastName}</span>
                <span className={`text-lg font-bold ${scoreColor(order.fraudScore)}`}>{order.fraudScore}</span>
              </div>
              <div className="text-[11px] text-zinc-500 mb-2">
                {order.email} · {order.phone} · {order.orderValue} kr
              </div>
              {flags.length > 0 && (
                <div className="flex flex-wrap gap-1 mb-2">
                  {flags.map((f, i) => (
                    <span key={i} className="text-[10px] bg-red-900/30 text-red-400 px-2 py-0.5 rounded">{f}</span>
                  ))}
                </div>
              )}
              <div className="flex items-center justify-between mt-2">
                <span className="text-[11px] text-zinc-500">{fmtDate(order.createdAt)}</span>
                {order.fraudReviewed ? (
                  <span className="text-[11px] text-emerald-400">Gjennomgått</span>
                ) : (
                  <button
                    onClick={() => markReviewedMutation.mutate(order.id)}
                    disabled={markReviewedMutation.isPending}
                    className="text-[11px] bg-zinc-800 text-zinc-300 px-3 py-1.5 rounded"
                    data-testid={`button-review-${order.id}`}
                  >
                    Marker gjennomgått
                  </button>
                )}
              </div>
            </div>
          );
        })}
        {fraudOrders.length === 0 && <p className="text-zinc-500 text-sm text-center py-8">Ingen flaggede ordrer</p>}
      </div>
    </div>
  );
}

export function VarslerView() {
  const queryClient = useQueryClient();

  const { data: alertConfigs = [] } = useQuery<AlertConfig[]>({
    queryKey: ["portal-alert-configs"],
    queryFn: async () => {
      const res = await fetch("/api/portal/alerts/config", { credentials: "include" });
      if (!res.ok) throw new Error();
      return res.json();
    },
  });

  const { data: alertHistory = [], isLoading } = useQuery<AlertEvent[]>({
    queryKey: ["portal-alert-history"],
    queryFn: async () => {
      const res = await fetch("/api/portal/alerts/history", { credentials: "include" });
      if (!res.ok) throw new Error();
      return res.json();
    },
  });

  const { data: campaigns = [] } = useQuery<Campaign[]>({
    queryKey: ["portal-campaigns"],
    queryFn: async () => {
      const res = await fetch("/api/portal/campaigns", { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
  });

  const [showForm, setShowForm] = useState(false);
  const [newAlert, setNewAlert] = useState({
    campaignId: "",
    kpiType: "ctr" as string,
    operator: "over" as string,
    threshold: 0,
    alertLevel: "info" as string,
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/portal/alerts/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newAlert),
        credentials: "include",
      });
      if (!res.ok) throw new Error();
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["portal-alert-configs"] });
      setShowForm(false);
      setNewAlert({ campaignId: "", kpiType: "ctr", operator: "over", threshold: 0, alertLevel: "info" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await fetch(`/api/portal/alerts/config/${id}`, { method: "DELETE", credentials: "include" });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["portal-alert-configs"] }),
  });

  const markReadMutation = useMutation({
    mutationFn: async (id: string) => {
      await fetch(`/api/portal/alerts/events/${id}/read`, { method: "POST", credentials: "include" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["portal-alert-history"] });
      queryClient.invalidateQueries({ queryKey: ["portal-unread-count"] });
    },
  });

  const alertLevelColors: Record<string, string> = {
    kritisk: "border-red-800 bg-red-900/20",
    advarsel: "border-amber-800 bg-amber-900/20",
    info: "border-blue-800 bg-blue-900/20",
  };

  const kpiLabels: Record<string, string> = {
    ctr: "CTR (%)",
    cpa: "CPA (kr)",
    roas: "ROAS (x)",
    spend: "Forbruk (kr)",
    clicks: "Klikk",
    sales: "Salg",
  };

  if (isLoading) return <LoadingSpinner />;

  return (
    <div className="p-4 pb-24" data-testid="portal-varsler">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-bold text-white">Varsler</h2>
        <button
          onClick={() => setShowForm(!showForm)}
          className="text-xs bg-[#D4AF37] text-[#0d0d0d] px-3 py-1.5 rounded-lg font-medium"
          data-testid="button-new-alert"
        >
          + Nytt varsel
        </button>
      </div>

      {showForm && (
        <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-4 mb-4" data-testid="form-new-alert">
          <div className="space-y-3">
            <div>
              <label className="text-[11px] text-zinc-400 block mb-1">Kampanje</label>
              <select
                value={newAlert.campaignId}
                onChange={e => setNewAlert(p => ({ ...p, campaignId: e.target.value }))}
                className="w-full bg-zinc-800 text-white text-sm rounded px-3 py-2 border border-zinc-700"
                data-testid="select-alert-campaign"
              >
                <option value="">Velg kampanje</option>
                {campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">KPI</label>
                <select
                  value={newAlert.kpiType}
                  onChange={e => setNewAlert(p => ({ ...p, kpiType: e.target.value }))}
                  className="w-full bg-zinc-800 text-white text-sm rounded px-3 py-2 border border-zinc-700"
                  data-testid="select-alert-kpi"
                >
                  {Object.entries(kpiLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">Operator</label>
                <select
                  value={newAlert.operator}
                  onChange={e => setNewAlert(p => ({ ...p, operator: e.target.value }))}
                  className="w-full bg-zinc-800 text-white text-sm rounded px-3 py-2 border border-zinc-700"
                  data-testid="select-alert-operator"
                >
                  <option value="over">Over</option>
                  <option value="under">Under</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">Terskel</label>
                <input
                  type="number"
                  value={newAlert.threshold}
                  onChange={e => setNewAlert(p => ({ ...p, threshold: parseFloat(e.target.value) || 0 }))}
                  className="w-full bg-zinc-800 text-white text-sm rounded px-3 py-2 border border-zinc-700"
                  data-testid="input-alert-threshold"
                />
              </div>
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">Nivå</label>
                <select
                  value={newAlert.alertLevel}
                  onChange={e => setNewAlert(p => ({ ...p, alertLevel: e.target.value }))}
                  className="w-full bg-zinc-800 text-white text-sm rounded px-3 py-2 border border-zinc-700"
                  data-testid="select-alert-level"
                >
                  <option value="info">Info</option>
                  <option value="advarsel">Advarsel</option>
                  <option value="kritisk">Kritisk</option>
                </select>
              </div>
            </div>
            <button
              onClick={() => createMutation.mutate()}
              disabled={!newAlert.campaignId || createMutation.isPending}
              className="w-full py-2.5 bg-[#D4AF37] text-[#0d0d0d] font-medium rounded-lg text-sm disabled:opacity-50"
              data-testid="button-save-alert"
            >
              {createMutation.isPending ? "Lagrer..." : "Opprett varsel"}
            </button>
          </div>
        </div>
      )}

      {alertConfigs.length > 0 && (
        <div className="mb-6">
          <h3 className="text-sm text-zinc-400 font-medium mb-2">Aktive varsler</h3>
          <div className="space-y-2">
            {alertConfigs.map(config => (
              <div key={config.id} className="flex items-center justify-between bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-3" data-testid={`config-alert-${config.id}`}>
                <div className="text-sm">
                  <span className="text-white">{kpiLabels[config.kpiType] || config.kpiType}</span>
                  <span className="text-zinc-500 mx-1">{config.operator === "over" ? ">" : "<"}</span>
                  <span className="text-[#D4AF37]">{config.threshold}</span>
                  <span className={`ml-2 text-[10px] px-1.5 py-0.5 rounded ${config.alertLevel === "kritisk" ? "bg-red-900/50 text-red-400" : config.alertLevel === "advarsel" ? "bg-amber-900/50 text-amber-400" : "bg-blue-900/50 text-blue-400"}`}>
                    {config.alertLevel}
                  </span>
                </div>
                <button
                  onClick={() => deleteMutation.mutate(config.id)}
                  className="text-zinc-600 text-xs hover:text-red-400"
                  data-testid={`button-delete-alert-${config.id}`}
                >
                  Slett
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <h3 className="text-sm text-zinc-400 font-medium mb-2">Varselhistorikk</h3>
      <div className="space-y-2">
        {alertHistory.map(event => (
          <div
            key={event.id}
            className={`border rounded-lg px-4 py-3 ${event.read ? "bg-zinc-900/50 border-zinc-800/50" : alertLevelColors[event.alertLevel] || "border-zinc-800 bg-zinc-900"}`}
            data-testid={`event-alert-${event.id}`}
            onClick={() => !event.read && markReadMutation.mutate(event.id)}
          >
            <div className="flex items-center justify-between text-sm">
              <span className="text-white">
                {kpiLabels[event.kpiType] || event.kpiType}: <strong className="text-[#D4AF37]">{Math.round(event.actualValue * 100) / 100}</strong>
                <span className="text-zinc-500 mx-1">({event.operator === "over" ? ">" : "<"} {event.threshold})</span>
              </span>
              {!event.read && <span className="w-2 h-2 rounded-full bg-[#D4AF37]" />}
            </div>
            <span className="text-[11px] text-zinc-500">{fmtDate(event.createdAt)}</span>
          </div>
        ))}
        {alertHistory.length === 0 && <p className="text-zinc-500 text-sm text-center py-8">Ingen varsler ennå</p>}
      </div>
    </div>
  );
}
