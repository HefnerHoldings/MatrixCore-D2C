// Task #808 — Admin-oversikt over re-bestillings-invitasjoner.
//
// Viser hvilke kunder som har fått én-klikk-rebestillingslenker, om de er
// aktive / brukt / utløpt, og lar support sende en helt ny invitasjon
// manuelt for et utvalgt (kunde, produkt)-par.

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS } from "./_shell";
import { fetchJson } from "@/hooks/useAdminApi";

const accent = ACCENTS.cyan;
const nav = nettbutikkNav("rebestillings-invitasjoner");

type Status = "active" | "used" | "expired";

interface InvitationRow {
  id: string;
  customerId: string;
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  productId: string;
  productName: string | null;
  productSlug: string | null;
  intervalDays: number;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  status: Status;
}

interface ListResponse {
  rows: InvitationRow[];
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("nb-NO", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function statusLabel(status: Status): string {
  switch (status) {
    case "active": return "Aktiv";
    case "used": return "Brukt";
    case "expired": return "Utløpt";
  }
}

function statusClass(status: Status): string {
  switch (status) {
    case "active": return "bg-emerald-50 text-emerald-700 border border-emerald-200";
    case "used": return "bg-slate-100 text-slate-700 border border-slate-200";
    case "expired": return "bg-amber-50 text-amber-800 border border-amber-200";
  }
}

type StatusFilter = "all" | Status;

export default function RebestillingsInvitasjoner() {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [feedbackKind, setFeedbackKind] = useState<"ok" | "err">("ok");
  const [draftCustomerId, setDraftCustomerId] = useState("");
  const [draftProductId, setDraftProductId] = useState("");

  const queryString = useMemo(() => {
    const params = new URLSearchParams();
    if (search.trim().length > 0) params.set("search", search.trim());
    if (statusFilter !== "all") params.set("status", statusFilter);
    const qs = params.toString();
    return qs.length > 0 ? `?${qs}` : "";
  }, [search, statusFilter]);

  const query = useQuery<ListResponse>({
    queryKey: ["admin", "reorder-invitations", queryString],
    queryFn: () => fetchJson<ListResponse>(`/api/admin/reorder-invitations${queryString}`),
  });

  const summary = useMemo(() => {
    const rows = query.data?.rows ?? [];
    return {
      total: rows.length,
      active: rows.filter((r) => r.status === "active").length,
      used: rows.filter((r) => r.status === "used").length,
      expired: rows.filter((r) => r.status === "expired").length,
    };
  }, [query.data]);

  function showFeedback(text: string, kind: "ok" | "err") {
    setFeedback(text);
    setFeedbackKind(kind);
    setTimeout(() => setFeedback(null), 4000);
  }

  const sendMutation = useMutation({
    mutationFn: async (input: { customerId: string; productId: string }) => {
      const res = await fetch("/api/admin/reorder-invitations/send", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? `${res.status}`);
      return body;
    },
    onSuccess: () => {
      showFeedback("Invitasjon sendt.", "ok");
      qc.invalidateQueries({ queryKey: ["admin", "reorder-invitations"], exact: false });
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : String(err);
      showFeedback(`Klarte ikke sende: ${msg}`, "err");
    },
  });

  function handleManualSend() {
    const cid = draftCustomerId.trim();
    const pid = draftProductId.trim();
    if (!cid || !pid) {
      showFeedback("Fyll inn både kunde-ID og produkt-ID.", "err");
      return;
    }
    sendMutation.mutate({ customerId: cid, productId: pid });
  }

  function handleResend(row: InvitationRow) {
    sendMutation.mutate({ customerId: row.customerId, productId: row.productId });
  }

  const rows = query.data?.rows ?? [];

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Re-bestillings-invitasjoner"]}
      pageTitle="Re-bestillings-invitasjoner"
      pageSubtitle="Oversikt over én-klikk-rebestillingslenker. Send manuelt når kunder ringer inn."
      nav={nav}
      accent={accent}
    >
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
        <KpiCard accent={accent} label="Totalt" value={String(summary.total)} testId="kpi-total" />
        <KpiCard accent={accent} label="Aktive" value={String(summary.active)} testId="kpi-active" />
        <KpiCard accent={accent} label="Brukt" value={String(summary.used)} testId="kpi-used" />
        <KpiCard accent={accent} label="Utløpt" value={String(summary.expired)} testId="kpi-expired" />
      </div>

      <div className="mb-4">
        <Card title="Send manuell invitasjon">
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-[12px] flex flex-col">
              Kunde-ID
              <input
                type="text"
                value={draftCustomerId}
                onChange={(e) => setDraftCustomerId(e.target.value)}
                placeholder="UUID"
                className="mt-1 px-2 py-1.5 border rounded text-sm font-mono w-72"
                data-testid="input-customer-id"
              />
            </label>
            <label className="text-[12px] flex flex-col">
              Produkt-ID
              <input
                type="text"
                value={draftProductId}
                onChange={(e) => setDraftProductId(e.target.value)}
                placeholder="UUID"
                className="mt-1 px-2 py-1.5 border rounded text-sm font-mono w-72"
                data-testid="input-product-id"
              />
            </label>
            <button
              type="button"
              onClick={handleManualSend}
              disabled={sendMutation.isPending}
              className="text-[13px] px-3 py-1.5 bg-cyan-600 text-white rounded hover:bg-cyan-700 disabled:opacity-50"
              data-testid="button-manual-send"
            >
              {sendMutation.isPending ? "Sender…" : "Send invitasjon"}
            </button>
          </div>
          <div className="mt-2 text-[11px] text-slate-500">
            En ny invitasjon opprettes uavhengig av throttle-vinduet og sendes via vanlig
            e-post + SMS-dispatcher. Lenken er gyldig i 7 dager.
          </div>
        </Card>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Søk på kunde, e-post, telefon eller produkt"
          className="px-3 py-1.5 text-sm border rounded w-72"
          data-testid="input-search"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
          className="px-2 py-1.5 text-sm border rounded"
          data-testid="select-status"
        >
          <option value="all">Alle statuser</option>
          <option value="active">Aktiv</option>
          <option value="used">Brukt</option>
          <option value="expired">Utløpt</option>
        </select>
        {(search || statusFilter !== "all") && (
          <button
            type="button"
            onClick={() => { setSearch(""); setStatusFilter("all"); }}
            className="text-[12px] px-2 py-1 border rounded hover:bg-slate-50"
            data-testid="button-clear-filters"
          >
            Nullstill
          </button>
        )}
      </div>

      {feedback && (
        <div
          className={`mb-3 px-3 py-2 text-[13px] rounded border ${
            feedbackKind === "ok"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-red-50 border-red-200 text-red-800"
          }`}
          data-testid="text-feedback"
        >
          {feedback}
        </div>
      )}

      {query.isLoading && <div data-testid="text-loading">Laster invitasjoner …</div>}
      {query.error && (
        <div data-testid="text-error" className="text-red-700 text-sm">
          Kunne ikke hente invitasjoner: {String(query.error)}
        </div>
      )}

      {query.data && (
        <Card title={`Invitasjoner (${rows.length})`}>
          {rows.length === 0 ? (
            <div data-testid="text-empty" className="text-sm text-slate-500 px-4 py-6">
              Ingen invitasjoner matcher filteret.
            </div>
          ) : (
            <table className="w-full text-sm" data-testid="table-invitations">
              <thead>
                <tr className="text-left text-slate-500 text-[12px] uppercase tracking-wide border-b">
                  <th className="py-2 px-3">Kunde</th>
                  <th className="py-2 px-3">Produkt</th>
                  <th className="py-2 px-3">Intervall</th>
                  <th className="py-2 px-3">Opprettet</th>
                  <th className="py-2 px-3">Utløp</th>
                  <th className="py-2 px-3">Brukt</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3 text-right">Handling</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b last:border-b-0" data-testid={`row-invitation-${r.id}`}>
                    <td className="py-2 px-3">
                      <div data-testid={`text-customer-name-${r.id}`}>
                        {r.customerName ?? r.customerId.slice(0, 8)}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {r.customerEmail ?? r.customerPhone ?? "—"}
                      </div>
                    </td>
                    <td className="py-2 px-3" data-testid={`text-product-name-${r.id}`}>
                      {r.productName ?? r.productId.slice(0, 8)}
                      {r.productSlug && (
                        <div className="text-[11px] text-slate-500 font-mono">{r.productSlug}</div>
                      )}
                    </td>
                    <td className="py-2 px-3 text-slate-600">{r.intervalDays} d</td>
                    <td className="py-2 px-3 text-slate-600" data-testid={`text-created-${r.id}`}>
                      {formatDate(r.createdAt)}
                    </td>
                    <td className="py-2 px-3 text-slate-600" data-testid={`text-expires-${r.id}`}>
                      {formatDate(r.expiresAt)}
                    </td>
                    <td className="py-2 px-3 text-slate-600" data-testid={`text-used-${r.id}`}>
                      {formatDate(r.usedAt)}
                    </td>
                    <td className="py-2 px-3">
                      <span
                        className={`text-[12px] px-2 py-0.5 rounded ${statusClass(r.status)}`}
                        data-testid={`status-invitation-${r.id}`}
                      >
                        {statusLabel(r.status)}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleResend(r)}
                        disabled={sendMutation.isPending}
                        className="text-[12px] px-2 py-1 border rounded hover:bg-slate-50 disabled:opacity-50"
                        data-testid={`button-resend-${r.id}`}
                      >
                        Send på nytt
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}
    </NerveShell>
  );
}
