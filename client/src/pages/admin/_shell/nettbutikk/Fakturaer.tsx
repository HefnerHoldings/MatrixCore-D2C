import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { NerveShell, nettbutikkNav, KpiCard, Card, StatusPill, ACCENTS } from "../shared/_shell";
import { formatNok } from "@/hooks/useAdminApi";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("fakturaer");

interface InvoiceRow {
  invoice: {
    id: string;
    invoiceNumber: string | null;
    orderId: string | null;
    customerId: string | null;
    frontId: string | null;
    status: string;
    amount: number;
    vatAmount: number;
    currency: string;
    issuedAt: string | null;
    dueAt: string | null;
    paidAt: string | null;
  };
  extra: { kid: string | null; deliveryMethod: string | null; freeTextNote: string | null } | null;
}

interface RestkontrollRow {
  invoiceId: string;
  invoiceNumber: string | null;
  outstanding: number;
  ageDays: number;
  bucket: string;
  dueAt: string | null;
}

function statusTone(s: string): "ok" | "warn" | "crit" | "info" | "neutral" {
  if (s === "paid") return "ok";
  if (s === "overdue" || s === "reminder_sent" || s === "inkasso") return "crit";
  if (s === "issued") return "info";
  if (s === "credited" || s === "cancelled") return "neutral";
  return "neutral";
}

function statusLabelKey(s: string): string {
  return ({ paid: "statusPaid", overdue: "statusOverdue", issued: "statusIssued", reminder_sent: "statusReminder", inkasso: "statusInkasso", credited: "statusCredited", cancelled: "statusCancelled", draft: "statusDraft" } as Record<string, string>)[s] ?? "";
}

function fmtDate(d: string | null): string {
  if (!d) return "—";
  const dt = new Date(d);
  return `${String(dt.getDate()).padStart(2, "0")}.${String(dt.getMonth() + 1).padStart(2, "0")}.${dt.getFullYear()}`;
}

export default function Fakturaer() {
  const { t } = useTranslation();
  const [rows, setRows] = useState<InvoiceRow[]>([]);
  const [restkontroll, setRestkontroll] = useState<RestkontrollRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("");
  // Task #451 — B2B + EU-OSS-filter
  const [b2bOnly, setB2bOnly] = useState(false);
  const [ossOnly, setOssOnly] = useState(false);
  const [kindFilter, setKindFilter] = useState<string>("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [issuing, setIssuing] = useState(false);
  const [issueOrderId, setIssueOrderId] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<unknown>(null);

  const load = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      if (search) params.set("q", search);
      if (kindFilter) params.set("kind", kindFilter);
      if (b2bOnly) params.set("b2b", "true");
      if (ossOnly) params.set("oss", "true");
      params.set("limit", "200");
      const [r1, r2] = await Promise.all([
        fetch(`/api/admin/billing/invoices?${params}`, { credentials: "include" }),
        fetch(`/api/admin/billing/restkontroll`, { credentials: "include" }),
      ]);
      if (r1.ok) {
        const j = await r1.json();
        setRows(j.invoices ?? []);
      }
      if (r2.ok) {
        const j = await r2.json();
        setRestkontroll(j.rows ?? []);
      }
    } finally { setLoading(false); }
  };

  useEffect(() => { void load(); }, [statusFilter, kindFilter, b2bOnly, ossOnly]); // eslint-disable-line react-hooks/exhaustive-deps

  const stats = useMemo(() => {
    const totalIssued = rows.filter((r) => r.invoice.status !== "draft" && r.invoice.status !== "cancelled").length;
    const totalOpen = restkontroll.reduce((s, r) => s + r.outstanding, 0);
    const overdue = restkontroll.filter((r) => r.ageDays > 0).length;
    const collected = rows.filter((r) => r.invoice.status === "paid").reduce((s, r) => s + r.invoice.amount, 0);
    return { totalIssued, totalOpen, overdue, collected };
  }, [rows, restkontroll]);

  const onIssue = async () => {
    if (!issueOrderId.trim()) return;
    setIssuing(true);
    try {
      const r = await fetch(`/api/admin/billing/invoices/issue`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ orderId: issueOrderId.trim() }),
      });
      const j = await r.json();
      if (r.ok) {
        const suffix = j.voided ? t("invoices.list.voidedSuffix") : "";
        setFeedback({ kind: "ok", msg: `${t("invoices.list.issuedToast", { number: j.invoiceNumber })}${suffix}` });
        setIssueOrderId("");
        await load();
      } else {
        setFeedback({ kind: "err", msg: j.error ?? t("invoices.list.errorGeneric") });
      }
    } finally { setIssuing(false); }
  };

  const openDetail = async (id: string) => {
    setSelected(id);
    setDetail(null);
    const r = await fetch(`/api/admin/billing/invoices/${id}`, { credentials: "include" });
    if (r.ok) setDetail(await r.json());
  };

  const onAction = async (action: "pay" | "credit" | "writeoff", id: string) => {
    const r = await fetch(`/api/admin/billing/invoices/${id}/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({}),
    });
    const j = await r.json();
    if (r.ok) {
      setFeedback({ kind: "ok", msg: t("invoices.list.actionToast", { action }) });
      await load();
      if (selected === id) await openDetail(id);
    } else {
      setFeedback({ kind: "err", msg: j.error ?? t("invoices.list.errorGeneric") });
    }
  };

  return (
    <NerveShell activeHub="nettbutikk" brand="Ditt Produkt" productName="MATRIX" pageCrumbs={["Nettbutikk", "Fakturaer"]} pageTitle={t("invoices.list.title")} pageSubtitle={t("invoices.list.subtitle")} nav={nav} accent={accent}>
      <div className="grid grid-cols-4 gap-3 mb-4">
        <KpiCard label={t("adminPages.fakturaer.kpiIssued")} value={String(stats.totalIssued)} accent={accent} testId="kpi-issued" />
        <KpiCard label={t("adminPages.fakturaer.kpiOpen")} value={`kr ${formatNok(stats.totalOpen)}`} accent={accent} testId="kpi-open" />
        <KpiCard label={t("adminPages.fakturaer.kpiOverdue")} value={String(stats.overdue)} accent={ACCENTS.amber ?? accent} testId="kpi-overdue" />
        <KpiCard label={t("adminPages.fakturaer.kpiCollected")} value={`kr ${formatNok(stats.collected)}`} accent={ACCENTS.emerald ?? accent} testId="kpi-collected" />
      </div>

      <Card title={t("adminPages.fakturaer.issueManualTitle")} className="mb-4">
        <div className="flex gap-2 items-center">
          <input
            data-testid="input-issue-order"
            placeholder={t("adminPages.fakturaer.orderIdPlaceholder")}
            value={issueOrderId}
            onChange={(e) => setIssueOrderId(e.target.value)}
            className="px-3 py-2 border border-slate-200 rounded text-sm flex-1"
          />
          <button
            data-testid="button-issue-invoice"
            disabled={issuing}
            onClick={onIssue}
            className="px-4 py-2 bg-blue-600 text-white rounded text-sm disabled:opacity-50"
          >{issuing ? t("adminPages.fakturaer.issuing") : t("adminPages.fakturaer.issueBtn")}</button>
        </div>
        {feedback && (
          <div data-testid={`status-feedback-${feedback.kind}`} className={`mt-2 text-xs ${feedback.kind === "ok" ? "text-green-700" : "text-red-700"}`}>
            {feedback.msg}
          </div>
        )}
      </Card>

      <Card title={t("adminPages.fakturaer.listTitle")} subtitle={loading ? t("common.loading") : t("adminPages.fakturaer.rowsCount", { count: rows.length })} className="mb-4">
        <div className="flex flex-wrap gap-2 mb-3 items-center">
          <select
            data-testid="select-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2 py-1 border border-slate-200 rounded text-sm"
          >
            <option value="">{"{t(\"adminPages.fakturaer.allStatuses\")}"}</option>
            <option value="issued">{"{t(\"adminPages.fakturaer.statusIssued\")}"}</option>
            <option value="overdue">{"{t(\"adminPages.fakturaer.statusOverdue\")}"}</option>
            <option value="paid">{"{t(\"adminPages.fakturaer.statusPaid\")}"}</option>
            <option value="credited">{"{t(\"adminPages.fakturaer.statusCredited\")}"}</option>
            <option value="cancelled">{"{t(\"adminPages.fakturaer.statusCancelled\")}"}</option>
          </select>
          <select
            data-testid="select-kind-filter"
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value)}
            className="px-2 py-1 border border-slate-200 rounded text-sm"
          >
            <option value="">{"{t(\"adminPages.fakturaer.allTypes\")}"}</option>
            <option value="standard">{"{t(\"adminPages.fakturaer.typeStandard\")}"}</option>
            <option value="manual">{"{t(\"adminPages.fakturaer.typeManual\")}"}</option>
            <option value="renewal">{"{t(\"adminPages.fakturaer.typeRenewal\")}"}</option>
          </select>
          <button
            data-testid="chip-filter-b2b"
            onClick={() => setB2bOnly((v) => !v)}
            className={`text-[11px] px-2 py-0.5 rounded-full border ${b2bOnly ? "bg-blue-50 text-blue-700 border-transparent" : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
          >B2B</button>
          <button
            data-testid="chip-filter-eu-oss"
            onClick={() => setOssOnly((v) => !v)}
            className={`text-[11px] px-2 py-0.5 rounded-full border ${ossOnly ? "bg-blue-50 text-blue-700 border-transparent" : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
          >EU-OSS</button>
          <input
            data-testid="input-search"
            placeholder={t("adminPages.fakturaer.searchPlaceholder")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") void load(); }}
            className="px-3 py-1 border border-slate-200 rounded text-sm flex-1"
          />
          <button onClick={() => void load()} data-testid="button-search" className="px-3 py-1 bg-slate-100 rounded text-sm">{t("adminPages.fakturaer.searchBtn")}</button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-slate-500 border-b border-slate-100">
              <tr>
                <th className="text-left py-2 px-2">{t("adminPages.fakturaer.colNr")}</th>
                <th className="text-left px-2">{t("adminPages.fakturaer.colKid")}</th>
                <th className="text-left px-2">{t("adminPages.fakturaer.colDelivery")}</th>
                <th className="text-left px-2">{t("adminPages.fakturaer.colIssued")}</th>
                <th className="text-left px-2">{t("adminPages.fakturaer.colDue")}</th>
                <th className="text-right px-2">{t("adminPages.fakturaer.colAmount")}</th>
                <th className="text-left px-2">{t("adminPages.fakturaer.colStatus")}</th>
                <th className="text-left px-2"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const labelKey = statusLabelKey(r.invoice.status);
                return (
                <tr key={r.invoice.id} className="border-b border-slate-50 hover:bg-slate-50" data-testid={`row-invoice-${r.invoice.id}`}>
                  <td className="py-2 px-2 font-mono text-xs">{r.invoice.invoiceNumber ?? "—"}</td>
                  <td className="px-2 font-mono text-xs" data-testid={`text-kid-${r.invoice.id}`}>{r.extra?.kid ?? "—"}</td>
                  <td className="px-2 text-xs">{r.extra?.deliveryMethod ?? "—"}</td>
                  <td className="px-2 text-xs">{fmtDate(r.invoice.issuedAt)}</td>
                  <td className="px-2 text-xs">{fmtDate(r.invoice.dueAt)}</td>
                  <td className="px-2 text-right font-mono text-xs">kr {formatNok(r.invoice.amount)}</td>
                  <td className="px-2"><StatusPill tone={statusTone(r.invoice.status)}>{labelKey ? t(`adminPages.fakturaer.${labelKey}`) : r.invoice.status}</StatusPill></td>
                  <td className="px-2">
                    <button data-testid={`button-detail-${r.invoice.id}`} onClick={() => void openDetail(r.invoice.id)} className="text-xs text-blue-600 hover:underline">{t("adminPages.fakturaer.detailsBtn")}</button>
                  </td>
                </tr>
              );})}
              {rows.length === 0 && !loading && (
                <tr><td colSpan={8} className="text-center py-6 text-slate-400 text-xs">{t("adminPages.fakturaer.noInvoices")}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title={t("adminPages.fakturaer.restTitle")} subtitle={t("adminPages.fakturaer.restOpenSubtitle", { count: restkontroll.length })}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-slate-500 border-b border-slate-100">
              <tr>
                <th className="text-left py-2 px-2">{t("adminPages.fakturaer.colNr")}</th>
                <th className="text-left px-2">{t("adminPages.fakturaer.colDue")}</th>
                <th className="text-right px-2">{t("adminPages.fakturaer.restColOpen")}</th>
                <th className="text-left px-2">{t("adminPages.fakturaer.restColAge")}</th>
                <th className="text-left px-2">{t("adminPages.fakturaer.restColBucket")}</th>
              </tr>
            </thead>
            <tbody>
              {restkontroll.map((r) => (
                <tr key={r.invoiceId} className="border-b border-slate-50" data-testid={`row-rest-${r.invoiceId}`}>
                  <td className="py-2 px-2 font-mono text-xs">{r.invoiceNumber ?? "—"}</td>
                  <td className="px-2 text-xs">{fmtDate(r.dueAt)}</td>
                  <td className="px-2 text-right font-mono text-xs">kr {formatNok(r.outstanding)}</td>
                  <td className="px-2 text-xs">{t("invoices.rest.ageDays", { days: r.ageDays })}</td>
                  <td className="px-2"><StatusPill tone={r.bucket === ">90" ? "crit" : r.bucket.startsWith("60") ? "warn" : "info"}>{r.bucket}</StatusPill></td>
                </tr>
              ))}
              {restkontroll.length === 0 && (
                <tr><td colSpan={5} className="text-center py-6 text-slate-400 text-xs">{t("adminPages.fakturaer.noRest")}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {selected && (
        <FakturaDetalj
          invoiceId={selected}
          data={detail}
          onClose={() => { setSelected(null); setDetail(null); }}
          onAction={onAction}
        />
      )}
    </NerveShell>
  );
}

function FakturaDetalj({
  invoiceId, data, onClose, onAction,
}: {
  invoiceId: string;
  data: unknown;
  onClose: () => void;
  onAction: (a: "pay" | "credit" | "writeoff", id: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const d = data as null | {
    invoice: { id: string; invoiceNumber: string | null; status: string; amount: number; vatAmount: number; issuedAt: string | null; dueAt: string | null };
    extra: { kid: string | null; deliveryMethod: string | null; freeTextNote: string | null; vatBreakdown: Array<{ rate: number; base: number; vat: number }> | null } | null;
    ledger: Array<{ id: string; eventType: string; amount: number; reference: string | null; description: string | null; occurredAt: string }>;
    archive: { pdfPath: string; pdfHash: string; archivedAt: string } | null;
    pdfDownloadUrl: string | null;
  };
  return (
    <div className="fixed inset-0 z-50 flex" data-testid="drawer-faktura">
      <div className="flex-1 bg-black/30" onClick={onClose} />
      <div className="w-[520px] bg-white shadow-xl overflow-y-auto p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">{t("invoices.detail.title", { number: d?.invoice?.invoiceNumber ?? "…" })}</h2>
          <button data-testid="button-close-drawer" onClick={onClose} className="text-slate-500" aria-label={t("invoices.drawer.close")}>✕</button>
        </div>
        {!d ? (
          <div className="text-sm text-slate-500">{t("invoices.detail.loading")}</div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 text-xs mb-4">
              <div><div className="text-slate-500">{t("invoices.detail.status")}</div><div className="font-semibold" data-testid="text-detail-status">{d.invoice.status}</div></div>
              <div><div className="text-slate-500">{t("invoices.detail.kid")}</div><div className="font-mono">{d.extra?.kid ?? "—"}</div></div>
              <div><div className="text-slate-500">{t("invoices.detail.amountIncVat")}</div><div className="font-mono">kr {formatNok(d.invoice.amount)}</div></div>
              <div><div className="text-slate-500">{t("invoices.detail.vat")}</div><div className="font-mono">kr {formatNok(d.invoice.vatAmount)}</div></div>
              <div><div className="text-slate-500">{t("invoices.detail.issued")}</div><div>{fmtDate(d.invoice.issuedAt)}</div></div>
              <div><div className="text-slate-500">{t("invoices.detail.due")}</div><div>{fmtDate(d.invoice.dueAt)}</div></div>
            </div>

            <div className="mb-4">
              <div className="text-xs text-slate-500 mb-1">{t("invoices.detail.vatBreakdown")}</div>
              <table className="w-full text-xs">
                <tbody>
                  {(d.extra?.vatBreakdown ?? []).map((v, i) => (
                    <tr key={i}><td>{v.rate}%</td><td className="text-right">{t("invoices.detail.vatBase", { value: formatNok(v.base) })}</td><td className="text-right">{t("invoices.detail.vatTax", { value: formatNok(v.vat) })}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>

            {d.archive && (
              <div className="mb-4 p-3 bg-slate-50 rounded text-xs">
                <div className="text-slate-500 mb-1">{t("invoices.detail.archive")}</div>
                <div className="font-mono break-all">{d.archive.pdfPath}</div>
                <div className="font-mono break-all text-slate-400 mt-1">SHA-256: {d.archive.pdfHash.slice(0, 32)}…</div>
                {d.pdfDownloadUrl && (
                  <a data-testid="link-pdf" href={d.pdfDownloadUrl} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline mt-2 inline-block">{t("invoices.detail.openPdf")}</a>
                )}
              </div>
            )}

            <div className="mb-4">
              <div className="text-xs text-slate-500 mb-1">{t("invoices.detail.ledger")}</div>
              <table className="w-full text-xs">
                <tbody>
                  {d.ledger.map((l) => (
                    <tr key={l.id} className="border-b border-slate-50">
                      <td className="py-1">{new Date(l.occurredAt).toLocaleDateString("nb-NO")}</td>
                      <td className="py-1">{l.eventType}</td>
                      <td className="py-1 font-mono text-right">{formatNok(l.amount)}</td>
                      <td className="py-1 text-slate-500">{l.description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex gap-2">
              <button data-testid="button-mark-paid" onClick={() => void onAction("pay", invoiceId)} className="px-3 py-2 bg-green-600 text-white rounded text-xs">{t("invoices.detail.markPaid")}</button>
              <button data-testid="button-credit" onClick={() => void onAction("credit", invoiceId)} className="px-3 py-2 bg-amber-600 text-white rounded text-xs">{t("invoices.detail.creditNote")}</button>
              <button data-testid="button-writeoff" onClick={() => void onAction("writeoff", invoiceId)} className="px-3 py-2 bg-red-600 text-white rounded text-xs">{t("invoices.detail.writeOff")}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
