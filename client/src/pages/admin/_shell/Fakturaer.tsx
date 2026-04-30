import { useEffect, useMemo, useState } from "react";
import { NerveShell, nettbutikkNav, KpiCard, Card, StatusPill, ACCENTS } from "./_shell";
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

function statusLabel(s: string): string {
  return ({ paid: "Betalt", overdue: "Forfalt", issued: "Utstedt", reminder_sent: "Purring", inkasso: "Inkasso", credited: "Kreditert", cancelled: "Voided", draft: "Utkast" } as Record<string, string>)[s] ?? s;
}

function fmtDate(d: string | null): string {
  if (!d) return "—";
  const dt = new Date(d);
  return `${String(dt.getDate()).padStart(2, "0")}.${String(dt.getMonth() + 1).padStart(2, "0")}.${dt.getFullYear()}`;
}

export default function Fakturaer() {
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
        setFeedback({ kind: "ok", msg: `Faktura ${j.invoiceNumber} utstedt${j.voided ? " (void — PDF feilet)" : ""}` });
        setIssueOrderId("");
        await load();
      } else {
        setFeedback({ kind: "err", msg: j.error ?? "Feil" });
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
      setFeedback({ kind: "ok", msg: `${action} ok` });
      await load();
      if (selected === id) await openDetail(id);
    } else {
      setFeedback({ kind: "err", msg: j.error ?? "Feil" });
    }
  };

  return (
    <NerveShell activeHub="nettbutikk" sidebar={nav} title="Fakturaer" subtitle="Salgsfakturaer · KID · arkiv">
      <div className="grid grid-cols-4 gap-3 mb-4">
        <KpiCard label="Utstedte (synlig)" value={String(stats.totalIssued)} accent={accent} testId="kpi-issued" />
        <KpiCard label="Åpent fordring" value={`kr ${formatNok(stats.totalOpen)}`} accent={accent} testId="kpi-open" />
        <KpiCard label="Forfalte" value={String(stats.overdue)} accent={ACCENTS.red ?? accent} testId="kpi-overdue" />
        <KpiCard label="Innbetalt (synlig)" value={`kr ${formatNok(stats.collected)}`} accent={ACCENTS.green ?? accent} testId="kpi-collected" />
      </div>

      <Card title="Utsted manuelt for ordre" className="mb-4">
        <div className="flex gap-2 items-center">
          <input
            data-testid="input-issue-order"
            placeholder="Ordre-ID"
            value={issueOrderId}
            onChange={(e) => setIssueOrderId(e.target.value)}
            className="px-3 py-2 border border-slate-200 rounded text-sm flex-1"
          />
          <button
            data-testid="button-issue-invoice"
            disabled={issuing}
            onClick={onIssue}
            className="px-4 py-2 bg-blue-600 text-white rounded text-sm disabled:opacity-50"
          >{issuing ? "Utsteder…" : "Utsted faktura"}</button>
        </div>
        {feedback && (
          <div data-testid={`status-feedback-${feedback.kind}`} className={`mt-2 text-xs ${feedback.kind === "ok" ? "text-green-700" : "text-red-700"}`}>
            {feedback.msg}
          </div>
        )}
      </Card>

      <Card title="Fakturaer" subtitle={loading ? "Laster…" : `${rows.length} rader`} className="mb-4">
        <div className="flex flex-wrap gap-2 mb-3 items-center">
          <select
            data-testid="select-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2 py-1 border border-slate-200 rounded text-sm"
          >
            <option value="">Alle statuser</option>
            <option value="issued">Utstedt</option>
            <option value="overdue">Forfalt</option>
            <option value="paid">Betalt</option>
            <option value="credited">Kreditert</option>
            <option value="cancelled">Void</option>
          </select>
          <select
            data-testid="select-kind-filter"
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value)}
            className="px-2 py-1 border border-slate-200 rounded text-sm"
          >
            <option value="">Alle typer</option>
            <option value="standard">Standard (online)</option>
            <option value="manual">Manuell</option>
            <option value="renewal">Fornyelse</option>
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
            placeholder="Søk i fakturanummer"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") void load(); }}
            className="px-3 py-1 border border-slate-200 rounded text-sm flex-1"
          />
          <button onClick={() => void load()} data-testid="button-search" className="px-3 py-1 bg-slate-100 rounded text-sm">Søk</button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-slate-500 border-b border-slate-100">
              <tr>
                <th className="text-left py-2 px-2">Nr</th>
                <th className="text-left px-2">KID</th>
                <th className="text-left px-2">Lev.</th>
                <th className="text-left px-2">Utstedt</th>
                <th className="text-left px-2">Forfall</th>
                <th className="text-right px-2">Beløp</th>
                <th className="text-left px-2">Status</th>
                <th className="text-left px-2"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.invoice.id} className="border-b border-slate-50 hover:bg-slate-50" data-testid={`row-invoice-${r.invoice.id}`}>
                  <td className="py-2 px-2 font-mono text-xs">{r.invoice.invoiceNumber ?? "—"}</td>
                  <td className="px-2 font-mono text-xs" data-testid={`text-kid-${r.invoice.id}`}>{r.extra?.kid ?? "—"}</td>
                  <td className="px-2 text-xs">{r.extra?.deliveryMethod ?? "—"}</td>
                  <td className="px-2 text-xs">{fmtDate(r.invoice.issuedAt)}</td>
                  <td className="px-2 text-xs">{fmtDate(r.invoice.dueAt)}</td>
                  <td className="px-2 text-right font-mono text-xs">kr {formatNok(r.invoice.amount)}</td>
                  <td className="px-2"><StatusPill tone={statusTone(r.invoice.status)}>{statusLabel(r.invoice.status)}</StatusPill></td>
                  <td className="px-2">
                    <button data-testid={`button-detail-${r.invoice.id}`} onClick={() => void openDetail(r.invoice.id)} className="text-xs text-blue-600 hover:underline">Detaljer</button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && !loading && (
                <tr><td colSpan={8} className="text-center py-6 text-slate-400 text-xs">Ingen fakturaer</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Restkontroll (åpne fordringer)" subtitle={`${restkontroll.length} åpne`}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-slate-500 border-b border-slate-100">
              <tr>
                <th className="text-left py-2 px-2">Nr</th>
                <th className="text-left px-2">Forfall</th>
                <th className="text-right px-2">Åpent</th>
                <th className="text-left px-2">Aldring</th>
                <th className="text-left px-2">Bucket</th>
              </tr>
            </thead>
            <tbody>
              {restkontroll.map((r) => (
                <tr key={r.invoiceId} className="border-b border-slate-50" data-testid={`row-rest-${r.invoiceId}`}>
                  <td className="py-2 px-2 font-mono text-xs">{r.invoiceNumber ?? "—"}</td>
                  <td className="px-2 text-xs">{fmtDate(r.dueAt)}</td>
                  <td className="px-2 text-right font-mono text-xs">kr {formatNok(r.outstanding)}</td>
                  <td className="px-2 text-xs">{r.ageDays} d</td>
                  <td className="px-2"><StatusPill tone={r.bucket === ">90" ? "crit" : r.bucket.startsWith("60") ? "warn" : "info"}>{r.bucket}</StatusPill></td>
                </tr>
              ))}
              {restkontroll.length === 0 && (
                <tr><td colSpan={5} className="text-center py-6 text-slate-400 text-xs">Ingen åpne fordringer</td></tr>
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
          <h2 className="text-lg font-semibold">Faktura {d?.invoice?.invoiceNumber ?? "…"}</h2>
          <button data-testid="button-close-drawer" onClick={onClose} className="text-slate-500">✕</button>
        </div>
        {!d ? (
          <div className="text-sm text-slate-500">Laster…</div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 text-xs mb-4">
              <div><div className="text-slate-500">Status</div><div className="font-semibold" data-testid="text-detail-status">{d.invoice.status}</div></div>
              <div><div className="text-slate-500">KID</div><div className="font-mono">{d.extra?.kid ?? "—"}</div></div>
              <div><div className="text-slate-500">Beløp inkl. mva</div><div className="font-mono">kr {formatNok(d.invoice.amount)}</div></div>
              <div><div className="text-slate-500">MVA</div><div className="font-mono">kr {formatNok(d.invoice.vatAmount)}</div></div>
              <div><div className="text-slate-500">Utstedt</div><div>{fmtDate(d.invoice.issuedAt)}</div></div>
              <div><div className="text-slate-500">Forfall</div><div>{fmtDate(d.invoice.dueAt)}</div></div>
            </div>

            <div className="mb-4">
              <div className="text-xs text-slate-500 mb-1">MVA-spesifikasjon</div>
              <table className="w-full text-xs">
                <tbody>
                  {(d.extra?.vatBreakdown ?? []).map((v, i) => (
                    <tr key={i}><td>{v.rate}%</td><td className="text-right">grunnlag {formatNok(v.base)}</td><td className="text-right">mva {formatNok(v.vat)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>

            {d.archive && (
              <div className="mb-4 p-3 bg-slate-50 rounded text-xs">
                <div className="text-slate-500 mb-1">Arkiv</div>
                <div className="font-mono break-all">{d.archive.pdfPath}</div>
                <div className="font-mono break-all text-slate-400 mt-1">SHA-256: {d.archive.pdfHash.slice(0, 32)}…</div>
                {d.pdfDownloadUrl && (
                  <a data-testid="link-pdf" href={d.pdfDownloadUrl} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline mt-2 inline-block">Åpne PDF</a>
                )}
              </div>
            )}

            <div className="mb-4">
              <div className="text-xs text-slate-500 mb-1">Hendelseslogg (ledger)</div>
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
              <button data-testid="button-mark-paid" onClick={() => void onAction("pay", invoiceId)} className="px-3 py-2 bg-green-600 text-white rounded text-xs">Marker betalt</button>
              <button data-testid="button-credit" onClick={() => void onAction("credit", invoiceId)} className="px-3 py-2 bg-amber-600 text-white rounded text-xs">Kreditnota</button>
              <button data-testid="button-writeoff" onClick={() => void onAction("writeoff", invoiceId)} className="px-3 py-2 bg-red-600 text-white rounded text-xs">Avskriv</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
