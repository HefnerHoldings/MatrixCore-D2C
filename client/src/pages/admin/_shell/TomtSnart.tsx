import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS } from "./_shell";
import { HubTabs, LAGER_HUB_TABS } from "./HubTabs";
import { fetchJson } from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.blue;
// Task #1661 — Tomt-snart-prognose er nå en fane på Lager-flaten. Sidebar
// markerer "Lager"-raden, og HubTabs viser fane-rekka med aktiv "tomt-snart".
const nav = nettbutikkNav("lager");

interface PredictionRow {
  id: string;
  frontId: string | null;
  customerId: string;
  customerName: string | null;
  customerEmail: string | null;
  productId: string;
  productName: string | null;
  intervalDays: number;
  lastOrderAt: string;
  predictedRunoutAt: string;
  daysUntilRunout: number;
  expectedQuantity: number;
  lastUnitPriceMinor: number | null;
  status: string;
  notifiedChannels: string[];
  notifiedAt: string | null;
  usedAt: string | null;
  expiresAt: string;
  createdAt: string;
}

interface ListResponse {
  rows: PredictionRow[];
  buckets: {
    zeroToSeven: PredictionRow[];
    eightToFourteen: PredictionRow[];
    fifteenToThirty: PredictionRow[];
    later: PredictionRow[];
  };
}

function formatMinor(minor: number | null): string {
  if (minor == null) return "—";
  return `${(minor / 100).toFixed(2)} kr`;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("nb-NO");
  } catch {
    return iso;
  }
}

function statusLabel(status: string): string {
  switch (status) {
    case "pending": return "Klar";
    case "sent": return "Sendt";
    case "skipped": return "Hoppet over";
    case "used": return "Brukt";
    case "expired": return t("tomtSnart:utloept");
    default: return status;
  }
}

function PredictionTable({ rows, onAction }: {
  rows: PredictionRow[];
  onAction: (id: string, kind: "send" | "skip") => void;
}) {
  if (rows.length === 0) {
    return (
      <div data-testid="text-empty-bucket" className="text-sm text-slate-500 px-4 py-6">
        Ingen prediksjoner i denne perioden.
      </div>
    );
  }
  return (
    <table className="w-full text-sm" data-testid="table-predictions">
      <thead>
        <tr className="text-left text-slate-500 text-[12px] uppercase tracking-wide border-b">
          <th className="py-2 px-3">Kunde</th>
          <th className="py-2 px-3">Produkt</th>
          <th className="py-2 px-3">Tomt</th>
          <th className="py-2 px-3">Intervall</th>
          <th className="py-2 px-3">Verdi</th>
          <th className="py-2 px-3">Status</th>
          <th className="py-2 px-3 text-right">Handlinger</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} className="border-b last:border-b-0" data-testid={`row-prediction-${r.id}`}>
            <td className="py-2 px-3">
              <div data-testid={`text-customer-name-${r.id}`}>{r.customerName ?? r.customerId.slice(0, 8)}</div>
              <div className="text-[11px] text-slate-500">{r.customerEmail ?? ""}</div>
            </td>
            <td className="py-2 px-3" data-testid={`text-product-name-${r.id}`}>
              {r.productName ?? r.productId.slice(0, 8)}
              <span className="text-slate-500"> × {r.expectedQuantity}</span>
            </td>
            <td className="py-2 px-3">
              <div data-testid={`text-runout-date-${r.id}`}>{formatDate(r.predictedRunoutAt)}</div>
              <div className="text-[11px] text-slate-500" data-testid={`text-days-until-${r.id}`}>
                om {r.daysUntilRunout} dager
              </div>
            </td>
            <td className="py-2 px-3 text-slate-600">{r.intervalDays} d</td>
            <td className="py-2 px-3" data-testid={`text-value-${r.id}`}>{formatMinor(r.lastUnitPriceMinor)}</td>
            <td className="py-2 px-3">
              <span className="text-[12px] px-2 py-0.5 rounded bg-slate-100" data-testid={`status-prediction-${r.id}`}>
                {statusLabel(r.status)}
              </span>
              {r.notifiedChannels.length > 0 && (
                <div className="text-[11px] text-slate-500 mt-1">
                  via {r.notifiedChannels.join(", ")}
                </div>
              )}
            </td>
            <td className="py-2 px-3 text-right">
              <button
                type="button"
                className="text-[12px] px-2 py-1 border rounded mr-2 hover:bg-slate-50 disabled:opacity-50"
                disabled={r.status === "used" || r.status === "expired"}
                onClick={() => onAction(r.id, "send")}
                data-testid={`button-send-now-${r.id}`}
              >
                {t("tomtSnart:sendNaa")}
              </button>
              <button
                type="button"
                className="text-[12px] px-2 py-1 border rounded hover:bg-slate-50 disabled:opacity-50"
                disabled={r.status === "skipped" || r.status === "used"}
                onClick={() => onAction(r.id, "skip")}
                data-testid={`button-skip-${r.id}`}
              >
                Hopp over
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type WindowFilter = "all" | "0-7" | "8-14" | "15-30" | "later";
type StatusFilter = "all" | "pending" | "sent" | "skipped" | "used" | "expired";

export default function TomtSnart() {
  const qc = useQueryClient();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [windowFilter, setWindowFilter] = useState<WindowFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const queryString = useMemo(() => {
    const params = new URLSearchParams();
    if (search.trim().length > 0) params.set("search", search.trim());
    if (windowFilter !== "all") params.set("window", windowFilter);
    if (statusFilter !== "all") params.set("status", statusFilter);
    const qs = params.toString();
    return qs.length > 0 ? `?${qs}` : "";
  }, [search, windowFilter, statusFilter]);

  const query = useQuery<ListResponse>({
    queryKey: ["admin", "replenishment", "predictions", queryString],
    queryFn: () => fetchJson<ListResponse>(`/api/admin/replenishment/predictions${queryString}`),
  });

  const mutation = useMutation({
    mutationFn: async ({ id, kind }: { id: string; kind: "send" | "skip" }) => {
      const path = kind === "send" ? "send-now" : "skip";
      const res = await fetch(`/api/admin/replenishment/predictions/${id}/${path}`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `${res.status}`);
      }
      return res.json();
    },
    onSuccess: (_d, vars) => {
      setFeedback(vars.kind === "send" ? "Varsel sendt." : "Hoppet over.");
      qc.invalidateQueries({ queryKey: ["admin", "replenishment", "predictions"], exact: false });
      setTimeout(() => setFeedback(null), 3000);
    },
    onError: (err) => {
      setFeedback( t("tomtSnart:feilErrinstanceoferrorE", { errinstanceofError_e: err instanceof Error ? err.message : String(err) }));
      setTimeout(() => setFeedback(null), 5000);
    },
  });

  const data = query.data;
  const summary = useMemo(() => {
    if (!data) return { total: 0, due: 0, sent: 0, used: 0 };
    return {
      total: data.rows.length,
      due: data.buckets.zeroToSeven.length,
      sent: data.rows.filter((r) => r.status === "sent").length,
      used: data.rows.filter((r) => r.status === "used").length,
    };
  }, [data]);

  function handleAction(id: string, kind: "send" | "skip") {
    mutation.mutate({ id, kind });
  }

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Lager", "Tomt-snart-prognose"]}
      pageTitle="Tomt-snart-prognose"
      pageSubtitle={t("tomtSnart:proaktivePaaminnelserMedFerdigHandlekurv")}
      nav={nav}
      accent={accent}
    >
      <HubTabs activeId="tomt-snart" tabs={LAGER_HUB_TABS} />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
        <KpiCard accent={accent} label={t("tomtSnart:totaltIKoe")} value={String(summary.total)} testId="kpi-total" />
        <KpiCard accent={accent} label="0–7 dager" value={String(summary.due)} testId="kpi-due" />
        <KpiCard accent={accent} label={t("tomtSnart:sendt")} value={String(summary.sent)} testId="kpi-sent" />
        <KpiCard accent={accent} label="Brukt" value={String(summary.used)} testId="kpi-used" />
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t("tomtSnart:soekPaaKundeEllerProdukt")}
          className="px-3 py-1.5 text-sm border rounded w-64"
          data-testid="input-search"
        />
        <select
          value={windowFilter}
          onChange={(e) => setWindowFilter(e.target.value as WindowFilter)}
          className="px-2 py-1.5 text-sm border rounded"
          data-testid="select-window"
        >
          <option value="all">Alle vinduer</option>
          <option value="0-7">0–7 dager</option>
          <option value="8-14">8–14 dager</option>
          <option value="15-30">15–30 dager</option>
          <option value="later">Senere (&gt;30 dager)</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
          className="px-2 py-1.5 text-sm border rounded"
          data-testid="select-status"
        >
          <option value="all">Alle statuser</option>
          <option value="pending">Klar</option>
          <option value="sent">Sendt</option>
          <option value="skipped">Hoppet over</option>
          <option value="used">Brukt</option>
          <option value="expired">{t("tomtSnart:utloept")}</option>
        </select>
        {(search || windowFilter !== "all" || statusFilter !== "all") && (
          <button
            type="button"
            onClick={() => { setSearch(""); setWindowFilter("all"); setStatusFilter("all"); }}
            className="text-[12px] px-2 py-1 border rounded hover:bg-slate-50"
            data-testid="button-clear-filters"
          >
            Nullstill
          </button>
        )}
      </div>

      {feedback && (
        <div
          className="mb-3 px-3 py-2 text-[13px] rounded bg-blue-50 border border-blue-200 text-blue-800"
          data-testid="text-feedback"
        >
          {feedback}
        </div>
      )}

      {query.isLoading && <div data-testid="text-loading">Laster prediksjoner …</div>}
      {query.error && (
        <div data-testid="text-error" className="text-red-700 text-sm">
          Kunne ikke hente prediksjoner: {String(query.error)}
        </div>
      )}

      {data && (
        <div className="space-y-4">
          <div data-testid="card-bucket-0-7">
            <Card title="0–7 dager til tomt">
              <PredictionTable rows={data.buckets.zeroToSeven} onAction={handleAction} />
            </Card>
          </div>
          <div data-testid="card-bucket-8-14">
            <Card title="8–14 dager til tomt">
              <PredictionTable rows={data.buckets.eightToFourteen} onAction={handleAction} />
            </Card>
          </div>
          <div data-testid="card-bucket-15-30">
            <Card title="15–30 dager til tomt">
              <PredictionTable rows={data.buckets.fifteenToThirty} onAction={handleAction} />
            </Card>
          </div>
          {data.buckets.later.length > 0 && (
            <div data-testid="card-bucket-later">
              <Card title="Senere (>30 dager)">
                <PredictionTable rows={data.buckets.later} onAction={handleAction} />
              </Card>
            </div>
          )}
        </div>
      )}
    </NerveShell>
  );
}
