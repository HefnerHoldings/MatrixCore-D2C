// Tilbud / Drafts (Task #451). Lister salgs-tilbud opprettet manuelt
// av admin (status: draft → sent → accepted/expired/cancelled). Inkluderer
// "Send"-knapp for å markere sendt og kopiere offentlig betalingslenke.

import { useEffect, useMemo, useState } from "react";
import { NerveShell, nettbutikkNav, KpiCard, Card, StatusPill, ACCENTS } from "./_shell";
import { formatCurrency } from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.blue;
const nav = nettbutikkNav("tilbud");

interface OfferRow {
  id: string;
  customerName: string | null;
  companyName: string | null;
  orgNumber: string | null;
  email: string | null;
  totalIncVatOre: number;
  currency: string | null;
  status: "draft" | "sent" | "accepted" | "expired" | "cancelled";
  expiresAt: string | null;
  createdAt: string;
  paymentLinkUrl: string | null;
  publicUrl: string | null;
}

function statusTone(s: OfferRow["status"]): "info" | "warn" | "ok" | "neutral" | "crit" {
  if (s === "accepted") return "ok";
  if (s === "sent") return "info";
  if (s === "draft") return "warn";
  if (s === "expired") return "crit";
  return "neutral";
}

function statusLabel(s: OfferRow["status"]): string {
  return ({ draft: "Utkast", sent: "Sendt", accepted: "Akseptert", expired: "Utløpt", cancelled: "Kansellert" })[s];
}

function fmtDate(d: string | null): string {
  if (!d) return "—";
  const dt = new Date(d);
  return `${String(dt.getDate()).padStart(2, "0")}.${String(dt.getMonth() + 1).padStart(2, "0")}.${dt.getFullYear()}`;
}

export default function Tilbud() {
  const { t } = useTranslation();
  const [rows, setRows] = useState<OfferRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      const r = await fetch(`/api/admin/sales/offers?${params}`, { credentials: "include" });
      if (r.ok) {
        const j = await r.json();
        setRows(j.offers ?? []);
      } else {
        setFeedback({ kind: "err", msg: "Kunne ikke hente tilbud" });
      }
    } finally { setLoading(false); }
  };

  useEffect(() => { void load(); }, [statusFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  const stats = useMemo(() => {
    const drafts = rows.filter((r) => r.status === "draft").length;
    const sent = rows.filter((r) => r.status === "sent").length;
    const accepted = rows.filter((r) => r.status === "accepted").length;
    const valueOpen = rows.filter((r) => r.status === "draft" || r.status === "sent")
      .reduce((s, r) => s + (r.totalIncVatOre ?? 0), 0);
    return { drafts, sent, accepted, valueOpen };
  }, [rows]);

  const onSend = async (id: string) => {
    const r = await fetch(`/api/admin/sales/offers/${id}/send`, { method: "POST", credentials: "include" });
    const j = await r.json().catch(() => ({}));
    if (r.ok) {
      setFeedback({ kind: "ok", msg: t("tilbud.sendtLinkJpublicurlGenerere", { jpublicUrl__generere: j.publicUrl ?? "(genereres)" })});
      await load();
    } else {
      setFeedback({ kind: "err", msg: j.error ?? "Feil" });
    }
  };

  const onConvert = async (id: string) => {
    const r = await fetch(`/api/admin/sales/offers/${id}/convert`, {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ issueInvoice: true }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok) {
      setFeedback({ kind: "ok", msg: `Konvertert til ordre ${j.orderId ?? ""}` });
      await load();
    } else {
      setFeedback({ kind: "err", msg: j.error ?? "Feil" });
    }
  };

  const onCopyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setFeedback({ kind: "ok", msg: "Link kopiert" });
    } catch {
      setFeedback({ kind: "err", msg: "Kunne ikke kopiere — kopier manuelt" });
    }
  };

  return (
    <NerveShell activeHub="nettbutikk" sidebar={nav} title="Tilbud / Drafts" subtitle="Salgs-tilbud med betalingslenke (Task #451)">
      <div className="grid grid-cols-4 gap-3 mb-4">
        <KpiCard label="Utkast" value={String(stats.drafts)} accent={accent} testId="kpi-drafts" />
        <KpiCard label={"Sendt"} value={String(stats.sent)} accent={accent} testId="kpi-sent" />
        <KpiCard label="Akseptert" value={String(stats.accepted)} accent={ACCENTS.green ?? accent} testId="kpi-accepted" />
        <KpiCard label={t("tilbud.aapenVerdi")} value={formatCurrency(stats.valueOpen, "NOK")} accent={accent} testId="kpi-open-value" />
      </div>

      <Card title="Tilbud" subtitle={loading ? "Laster…" : `${rows.length} rader`}>
        <div className="flex gap-2 mb-3">
          <select
            data-testid="select-status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2 py-1 border border-slate-200 rounded text-sm"
          >
            <option value="">Alle statuser</option>
            <option value="draft">Utkast</option>
            <option value="sent">Sendt</option>
            <option value="accepted">Akseptert</option>
            <option value="expired">{"Utløpt"}</option>
            <option value="cancelled">Kansellert</option>
          </select>
          {feedback && (
            <span data-testid={`text-feedback-${feedback.kind}`} className={`text-xs self-center ${feedback.kind === "ok" ? "text-green-700" : "text-red-700"}`}>
              {feedback.msg}
            </span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-slate-500 border-b border-slate-100">
              <tr>
                <th className="text-left py-2 px-2">Tilbud</th>
                <th className="text-left px-2">Kunde</th>
                <th className="text-left px-2">Org.nr</th>
                <th className="text-right px-2">{"Beløp inkl. mva"}</th>
                <th className="text-left px-2">{"Utløper"}</th>
                <th className="text-left px-2">Status</th>
                <th className="text-left px-2">Handling</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-slate-50 hover:bg-slate-50" data-testid={`row-offer-${r.id}`}>
                  <td className="py-2 px-2 font-mono text-xs">{r.id.slice(0, 8)}…</td>
                  <td className="px-2 text-xs">
                    <div>{r.companyName ?? r.customerName ?? "—"}</div>
                    <div className="text-slate-400">{r.email ?? ""}</div>
                  </td>
                  <td className="px-2 font-mono text-xs">{r.orgNumber ?? "—"}</td>
                  <td className="px-2 text-right font-mono text-xs">{formatCurrency(r.totalIncVatOre, r.currency ?? "NOK")}</td>
                  <td className="px-2 text-xs">{fmtDate(r.expiresAt)}</td>
                  <td className="px-2"><StatusPill tone={statusTone(r.status)}>{statusLabel(r.status)}</StatusPill></td>
                  <td className="px-2 flex gap-1">
                    {r.status === "draft" && (
                      <button data-testid={`button-send-${r.id}`} onClick={() => void onSend(r.id)} className="text-[11px] px-2 py-0.5 bg-blue-600 text-white rounded">Send</button>
                    )}
                    {r.publicUrl && (
                      <button data-testid={`button-copy-${r.id}`} onClick={() => void onCopyLink(r.publicUrl!)} className="text-[11px] px-2 py-0.5 border border-slate-200 rounded hover:bg-slate-50">Kopier link</button>
                    )}
                    {(r.status === "sent" || r.status === "accepted") && (
                      <button data-testid={`button-convert-${r.id}`} onClick={() => void onConvert(r.id)} className="text-[11px] px-2 py-0.5 bg-green-600 text-white rounded">Til ordre</button>
                    )}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && !loading && (
                <tr><td colSpan={7} className="text-center py-6 text-slate-400 text-xs">{"Ingen tilbud — opprett fra Ordre-siden via «Ny manuell ordre»."}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </NerveShell>
  );
}
