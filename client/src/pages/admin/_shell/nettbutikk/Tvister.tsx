// Task #447 — Tvister-innboks (Stripe/Klarna/Vipps).
//
// Liste over åpne disputes med frist-nedtelling, evidence-utkast, fil-
// vedlegg (objektlagring) og «Send til provider»-knapp.

import { useEffect, useMemo, useState, type ReactElement } from "react";
import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS } from "../shared/_shell";
import { HubTabs, OKONOMI_HUB_TABS } from "../shared/HubTabs";
import { formatNok } from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.blue;
// Task #1661 — Tvister er nå en fane under "Økonomi-detaljer" i sidebar.
const nav = nettbutikkNav("okonomi-detaljer");

type Provider = "stripe" | "klarna" | "vipps";

interface EvidenceFile {
  filename: string;
  path: string;
  hash: string;
  size: number;
  uploadedAt: string;
  uploadedBy: string | null;
}

interface EvidenceDraft {
  customerCommunication?: string;
  productDescription?: string;
  shippingProof?: string;
  refundPolicy?: string;
  serviceDocumentation?: string;
  freeText?: string;
}

interface Dispute {
  id: string;
  provider: Provider;
  externalId: string;
  paymentId: string | null;
  orderId: string | null;
  amount: number;
  currency: string;
  reason: string | null;
  status: string;
  evidenceDueBy: string | null;
  openedAt: string | null;
  submittedAt: string | null;
  closedAt: string | null;
  outcome: string | null;
  evidenceDraft: EvidenceDraft | null;
  evidenceFiles: EvidenceFile[] | null;
  notes: string | null;
}

function fmtDateTime(d: string | null): string {
  if (!d) return "—";
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return d;
  return `${String(dt.getDate()).padStart(2, "0")}.${String(dt.getMonth() + 1).padStart(2, "0")}.${dt.getFullYear()} ${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
}

function countdown(due: string | null): { label: string; tone: "ok" | "warn" | "crit" | "expired" | "none" } {
  if (!due) return { label: "—", tone: "none" };
  const ms = new Date(due).getTime() - Date.now();
  if (Number.isNaN(ms)) return { label: due, tone: "none" };
  if (ms <= 0) return { label: "FRIST UTLØPT", tone: "expired" };
  const hours = Math.floor(ms / (1000 * 60 * 60));
  const mins = Math.floor((ms % (1000 * 60 * 60)) / (1000 * 60));
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  let tone: "ok" | "warn" | "crit" = "ok";
  if (hours < 24) tone = "crit";
  else if (hours < 72) tone = "warn";
  const label = days > 0 ? `${days}d ${remHours}t` : `${hours}t ${mins}m`;
  return { label, tone };
}

function providerBadge(p: Provider): ReactElement {
  const colors: Record<Provider, string> = {
    stripe: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
    klarna: "bg-pink-500/15 text-pink-300 border-pink-500/30",
    vipps: "bg-orange-500/15 text-orange-300 border-orange-500/30",
  };
  return (
    <span className={`text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded border ${colors[p]}`}>{p}</span>
  );
}

function statusBadge(status: string): ReactElement {
  const map: Record<string, string> = {
    needs_response: "bg-red-500/15 text-red-300 border-red-500/30",
    under_review: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    won: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    lost: "bg-zinc-500/15 text-zinc-400 border-zinc-500/30",
    warning_closed: "bg-slate-500/15 text-slate-300 border-slate-500/30",
  };
  const cls = map[status] ?? "bg-slate-500/15 text-slate-300 border-slate-500/30";
  return <span className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded border ${cls}`}>{status.replace(/_/g, " ")}</span>;
}

function countdownClass(tone: "ok" | "warn" | "crit" | "expired" | "none"): string {
  switch (tone) {
    case "expired": return "text-red-400 font-bold";
    case "crit": return "text-red-300 font-semibold";
    case "warn": return "text-amber-300 font-semibold";
    case "ok": return "text-emerald-300";
    default: return "text-slate-500";
  }
}

async function uploadFileToObjectStorage(file: File): Promise<{ path: string; hash: string }> {
  // 1. Be backend om en signert PUT-URL
  const reqRes = await fetch("/api/uploads/request-url", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: file.name, size: file.size, contentType: file.type }),
  });
  if (!reqRes.ok) throw new Error("Kunne ikke signere opplasting");
  const { uploadURL, objectPath } = await reqRes.json() as { uploadURL: string; objectPath: string };

  // 2. PUT raw bytes til signert URL
  const putRes = await fetch(uploadURL, {
    method: "PUT",
    headers: { "Content-Type": file.type || "application/octet-stream" },
    body: file,
  });
  if (!putRes.ok) throw new Error("Opplasting til lager feilet");

  // 3. Beregn SHA-256 lokalt for revisjons-hash
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buf);
  const hash = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  return { path: objectPath, hash };
}

export default function Tvister() {
  const { t } = useTranslation();
  const [providerFilter, setProviderFilter] = useState<"" | Provider>("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [openOnly, setOpenOnly] = useState<boolean>(true);

  const [rows, setRows] = useState<Dispute[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);

  const [openId, setOpenId] = useState<string | null>(null);
  const [draftLocal, setDraftLocal] = useState<EvidenceDraft>({});
  const [savingDraft, setSavingDraft] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [manualNote, setManualNote] = useState<string>("");

  // Re-render hvert minutt så countdown forblir oppdatert
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 60_000);
    return () => clearInterval(t);
  }, []);

  const load = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (providerFilter) params.set("provider", providerFilter);
      if (statusFilter) params.set("status", statusFilter);
      if (openOnly) params.set("openOnly", "true");
      const res = await fetch(`/api/admin/finance/disputes?${params.toString()}`, { credentials: "include" });
      if (res.ok) {
        const j = await res.json();
        setRows(j.disputes ?? []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); /* eslint-disable-next-line */ }, [providerFilter, statusFilter, openOnly]);

  const open = useMemo(() => rows.find((r) => r.id === openId) ?? null, [rows, openId]);

  useEffect(() => {
    setDraftLocal(open?.evidenceDraft ?? {});
    setManualNote("");
  }, [openId, open]);

  const runSync = async () => {
    setSyncing(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/finance/disputes/sync", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error ?? "Sync feilet");
      setFeedback({ kind: "ok", msg: t("tvister.syncFullfoertHentetOppdatert", { jfetched: j.fetched ?? 0, jwritten0: j.written ?? 0 }) });
      await load();
    } catch (e) {
      setFeedback({ kind: "err", msg: e instanceof Error ? e.message : "Sync feilet" });
    } finally {
      setSyncing(false);
    }
  };

  const saveDraft = async () => {
    if (!openId) return;
    setSavingDraft(true);
    try {
      const res = await fetch(`/api/admin/finance/disputes/${openId}/draft`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draftLocal),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        throw new Error(j?.error ?? "Kunne ikke lagre");
      }
      setFeedback({ kind: "ok", msg: "Bevis-utkast lagret." });
      await load();
    } catch (e) {
      setFeedback({ kind: "err", msg: e instanceof Error ? e.message : "Kunne ikke lagre" });
    } finally {
      setSavingDraft(false);
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!openId || !e.target.files || e.target.files.length === 0) return;
    const file = e.target.files[0];
    setUploading(true);
    try {
      const { path, hash } = await uploadFileToObjectStorage(file);
      const res = await fetch(`/api/admin/finance/disputes/${openId}/files`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: file.name, path, hash, size: file.size }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        throw new Error(j?.error ?? "Kunne ikke registrere fil");
      }
      setFeedback({ kind: "ok", msg: `Fil «${file.name}» lastet opp.` });
      await load();
    } catch (err) {
      setFeedback({ kind: "err", msg: err instanceof Error ? err.message : "Opplasting feilet" });
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const removeFile = async (path: string) => {
    if (!openId) return;
    try {
      const res = await fetch(`/api/admin/finance/disputes/${openId}/files`, {
        method: "DELETE",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path }),
      });
      if (!res.ok) throw new Error("Kunne ikke fjerne");
      setFeedback({ kind: "ok", msg: "Fil fjernet." });
      await load();
    } catch (e) {
      setFeedback({ kind: "err", msg: e instanceof Error ? e.message : "Kunne ikke fjerne" });
    }
  };

  const submitNow = async () => {
    if (!openId) return;
    if (!confirm("Sende bevis til provider nå? Dette kan ikke angres.")) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/admin/finance/disputes/${openId}/submit`, {
        method: "POST",
        credentials: "include",
      });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j?.error ?? "Innsending feilet");
      setFeedback({ kind: "ok", msg: "Bevis sendt til provider." });
      await load();
    } catch (e) {
      setFeedback({ kind: "err", msg: e instanceof Error ? e.message : "Innsending feilet" });
    } finally {
      setSubmitting(false);
    }
  };

  const markSubmitted = async () => {
    if (!openId || !manualNote.trim()) return;
    try {
      const res = await fetch(`/api/admin/finance/disputes/${openId}/mark-submitted`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: manualNote.trim() }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        throw new Error(j?.error ?? "Kunne ikke markere");
      }
      setFeedback({ kind: "ok", msg: "Tvist markert som manuelt sendt." });
      setManualNote("");
      await load();
    } catch (e) {
      setFeedback({ kind: "err", msg: e instanceof Error ? e.message : "Kunne ikke markere" });
    }
  };

  const totals = useMemo(() => {
    let openCount = 0;
    let critCount = 0;
    let totalAmount = 0;
    let lostAmount = 0;
    for (const r of rows) {
      if (r.status === "needs_response" || r.status === "under_review") {
        openCount += 1;
        totalAmount += r.amount;
        if (r.evidenceDueBy) {
          const ms = new Date(r.evidenceDueBy).getTime() - Date.now();
          if (ms < 72 * 60 * 60 * 1000) critCount += 1;
        }
      }
      if (r.status === "lost") lostAmount += r.amount;
    }
    return { openCount, critCount, totalAmount, lostAmount };
  }, [rows]);

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Økonomi-detaljer", "Tvister"]}
      pageTitle="Tviste-innboks"
      pageSubtitle="Disputes fra Stripe/Klarna/Vipps med frist-nedtelling, bevis-utkast og innsending."
      nav={nav}
      accent={accent}
    >
      <HubTabs activeId="tvister" tabs={OKONOMI_HUB_TABS} ariaLabel="Økonomi-detaljer-faner" />
      <div className="space-y-6">
        <div className="flex flex-wrap items-end gap-3" data-testid="filters-tvister">
          <div>
            <label className="text-[11px] uppercase tracking-wider text-slate-400 block mb-1">Provider</label>
            <select
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value as "" | Provider)}
              className="bg-slate-900/60 border border-slate-700 rounded px-2 py-1 text-sm text-slate-100"
              data-testid="select-provider"
            >
              <option value="">Alle</option>
              <option value="stripe">Stripe</option>
              <option value="klarna">Klarna</option>
              <option value="vipps">Vipps</option>
            </select>
          </div>
          <div>
            <label className="text-[11px] uppercase tracking-wider text-slate-400 block mb-1">Status</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-slate-900/60 border border-slate-700 rounded px-2 py-1 text-sm text-slate-100"
              data-testid="select-status"
            >
              <option value="">Alle</option>
              <option value="needs_response">Trenger svar</option>
              <option value="under_review">Under behandling</option>
              <option value="won">Vunnet</option>
              <option value="lost">Tapt</option>
              <option value="warning_closed">Advarsel lukket</option>
            </select>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-300 mb-1">
            <input
              type="checkbox"
              checked={openOnly}
              onChange={(e) => setOpenOnly(e.target.checked)}
              data-testid="checkbox-open-only"
            />
            {"Kun åpne"}
          </label>
          <button
            type="button"
            onClick={runSync}
            disabled={syncing}
            className="px-3 py-1.5 text-sm rounded bg-indigo-500/20 border border-indigo-500/40 text-indigo-200 hover:bg-indigo-500/30 disabled:opacity-50"
            data-testid="button-sync"
          >
            {syncing ? "Synker…" : "Hent fra Stripe"}
          </button>
          {feedback && (
            <div
              className={`text-xs px-3 py-1.5 rounded border ${
                feedback.kind === "ok"
                  ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/30"
                  : "bg-red-500/10 text-red-300 border-red-500/30"
              }`}
              data-testid="text-feedback"
            >
              {feedback.msg}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <KpiCard accent={accent} label={"Åpne tvister"} value={String(totals.openCount)} testId="kpi-open" />
          <KpiCard accent={accent} label="Frist <72t" value={String(totals.critCount)} testId="kpi-crit" />
          <KpiCard accent={accent} label={"Beløp i risiko"} value={formatNok(totals.totalAmount / 100)} testId="kpi-at-risk" />
          <KpiCard accent={accent} label="Tapt totalt" value={formatNok(totals.lostAmount / 100)} testId="kpi-lost" />
        </div>

        <Card title="Tviste-innboks" subtitle={"Klikk en rad for å se detaljer, redigere bevis-utkast og sende til provider."}>
          {loading ? (
            <div className="text-sm text-slate-400">Laster…</div>
          ) : rows.length === 0 ? (
            <div className="text-sm text-slate-500" data-testid="text-empty">Ingen tvister i dette filteret.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="text-[11px] uppercase text-slate-400">
                  <tr>
                    <th className="text-left py-2 pr-4">Provider</th>
                    <th className="text-left py-2 pr-4">Ekstern ID</th>
                    <th className="text-left py-2 pr-4">Status</th>
                    <th className="text-left py-2 pr-4">Grunn</th>
                    <th className="text-right py-2 pr-4">{"Beløp"}</th>
                    <th className="text-left py-2 pr-4">Frist</th>
                    <th className="text-left py-2 pr-4">Tid igjen</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((d) => {
                    const cd = countdown(d.evidenceDueBy);
                    return (
                      <tr
                        key={d.id}
                        className={`border-t border-slate-800/60 hover:bg-slate-800/30 cursor-pointer ${openId === d.id ? "bg-slate-800/40" : ""}`}
                        onClick={() => setOpenId(d.id)}
                        data-testid={`row-dispute-${d.id}`}
                      >
                        <td className="py-2 pr-4">{providerBadge(d.provider)}</td>
                        <td className="py-2 pr-4 font-mono text-xs text-slate-300">{d.externalId}</td>
                        <td className="py-2 pr-4">{statusBadge(d.status)}</td>
                        <td className="py-2 pr-4 text-xs text-slate-400">{d.reason ?? "—"}</td>
                        <td className="py-2 pr-4 text-right font-mono">{formatNok(d.amount / 100)}</td>
                        <td className="py-2 pr-4 text-xs">{fmtDateTime(d.evidenceDueBy)}</td>
                        <td className={`py-2 pr-4 text-xs font-mono ${countdownClass(cd.tone)}`} data-testid={`countdown-${d.id}`}>
                          {cd.label}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {open && (
          <Card
            title={`Tvist — ${open.externalId}`}
            subtitle={open.orderId ? `Ordre: ${open.orderId}` : undefined}
            action={
              <button
                type="button"
                onClick={() => setOpenId(null)}
                className="text-xs text-slate-400 hover:text-slate-200"
                data-testid="button-close-detail"
              >
                Lukk
              </button>
            }
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4 text-xs">
              <div>
                <div className="text-slate-500 uppercase tracking-wider">Provider</div>
                <div className="mt-1">{providerBadge(open.provider)}</div>
              </div>
              <div>
                <div className="text-slate-500 uppercase tracking-wider">{"Beløp"}</div>
                <div className="mt-1 font-mono text-slate-100 text-base">{formatNok(open.amount / 100)} {open.currency}</div>
              </div>
              <div>
                <div className="text-slate-500 uppercase tracking-wider">Frist</div>
                <div className={`mt-1 font-mono ${countdownClass(countdown(open.evidenceDueBy).tone)}`}>
                  {fmtDateTime(open.evidenceDueBy)} — {countdown(open.evidenceDueBy).label}
                </div>
              </div>
              <div>
                <div className="text-slate-500 uppercase tracking-wider">Status</div>
                <div className="mt-1">{statusBadge(open.status)}</div>
              </div>
              <div>
                <div className="text-slate-500 uppercase tracking-wider">{"Åpnet"}</div>
                <div className="mt-1 text-slate-300">{fmtDateTime(open.openedAt)}</div>
              </div>
              <div>
                <div className="text-slate-500 uppercase tracking-wider">Sendt</div>
                <div className="mt-1 text-slate-300">{open.submittedAt ? fmtDateTime(open.submittedAt) : "Ikke sendt"}</div>
              </div>
            </div>

            <div className="border-t border-slate-800 pt-4 mb-4">
              <div className="text-xs uppercase tracking-wider text-slate-400 mb-2">Bevis-utkast</div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {([
                  ["customerCommunication", "Kunde-kommunikasjon"],
                  ["productDescription", "Produktbeskrivelse"],
                  ["shippingProof", "Frakt-/leveringsbevis"],
                  ["refundPolicy", "Returnerings-/refusjonspolicy"],
                  ["serviceDocumentation", "Tjeneste-dokumentasjon"],
                  ["freeText", "Fritekst (sammendrag)"],
                ] as const).map(([key, label]) => (
                  <div key={key}>
                    <label className="text-[11px] uppercase tracking-wider text-slate-500 block mb-1">{label}</label>
                    <textarea
                      value={draftLocal[key] ?? ""}
                      onChange={(e) => setDraftLocal((prev) => ({ ...prev, [key]: e.target.value }))}
                      rows={3}
                      className="w-full bg-slate-900/60 border border-slate-700 rounded px-2 py-1 text-xs text-slate-100"
                      data-testid={`textarea-${key}`}
                      disabled={!!open.submittedAt}
                    />
                  </div>
                ))}
              </div>
              <div className="flex gap-2 mt-3">
                <button
                  type="button"
                  onClick={saveDraft}
                  disabled={savingDraft || !!open.submittedAt}
                  className="px-3 py-1.5 text-xs rounded bg-indigo-500/20 border border-indigo-500/40 text-indigo-200 hover:bg-indigo-500/30 disabled:opacity-50"
                  data-testid="button-save-draft"
                >
                  {savingDraft ? "Lagrer…" : "Lagre utkast"}
                </button>
              </div>
            </div>

            <div className="border-t border-slate-800 pt-4 mb-4">
              <div className="flex items-center justify-between mb-2">
                <div className="text-xs uppercase tracking-wider text-slate-400">Bevis-filer</div>
                <label className="px-3 py-1.5 text-xs rounded bg-slate-700/40 border border-slate-600 text-slate-200 hover:bg-slate-700/60 cursor-pointer">
                  {uploading ? "Laster opp…" : "Last opp fil"}
                  <input
                    type="file"
                    className="hidden"
                    onChange={handleUpload}
                    disabled={uploading || !!open.submittedAt}
                    data-testid="input-upload"
                  />
                </label>
              </div>
              {!open.evidenceFiles || open.evidenceFiles.length === 0 ? (
                <div className="text-xs text-slate-500" data-testid="text-no-files">{"Ingen filer lastet opp ennå."}</div>
              ) : (
                <ul className="space-y-1">
                  {open.evidenceFiles.map((f) => (
                    <li
                      key={f.path}
                      className="flex items-center justify-between gap-3 text-xs bg-slate-900/40 border border-slate-800 rounded px-3 py-2"
                      data-testid={`row-file-${f.hash.slice(0, 8)}`}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="text-slate-200 truncate">{f.filename}</div>
                        <div className="text-slate-500 font-mono">
                          {(f.size / 1024).toFixed(1)} kB · sha256 {f.hash.slice(0, 12)}…
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeFile(f.path)}
                        disabled={!!open.submittedAt}
                        className="text-red-300 hover:text-red-200 disabled:opacity-30"
                        data-testid={`button-remove-${f.hash.slice(0, 8)}`}
                      >
                        Fjern
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="border-t border-slate-800 pt-4 flex flex-wrap items-end gap-3">
              {open.provider === "stripe" && !open.submittedAt && (
                <button
                  type="button"
                  onClick={submitNow}
                  disabled={submitting}
                  className="px-4 py-2 text-sm rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-50 font-semibold"
                  data-testid="button-submit"
                >
                  {submitting ? "Sender…" : "Send bevis til Stripe"}
                </button>
              )}
              {!open.submittedAt && (
                <div className="flex items-end gap-2 flex-1 min-w-[280px]">
                  <div className="flex-1">
                    <label className="text-[11px] uppercase tracking-wider text-slate-500 block mb-1">
                      {"Manuelt sendt — notat (påkrevd)"}
                    </label>
                    <input
                      type="text"
                      value={manualNote}
                      onChange={(e) => setManualNote(e.target.value)}
                      placeholder="F.eks. «Sendt via Klarna-portal kl 14:30, ref ABC123»"
                      className="w-full bg-slate-900/60 border border-slate-700 rounded px-2 py-1 text-xs text-slate-100"
                      data-testid="input-manual-note"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={markSubmitted}
                    disabled={!manualNote.trim()}
                    className="px-3 py-1.5 text-xs rounded bg-slate-700/40 border border-slate-600 text-slate-200 hover:bg-slate-700/60 disabled:opacity-50"
                    data-testid="button-mark-submitted"
                  >
                    Marker som sendt
                  </button>
                </div>
              )}
              {open.submittedAt && (
                <div className="text-xs text-emerald-300">
                  ✓ Sendt {fmtDateTime(open.submittedAt)}
                </div>
              )}
            </div>

            {open.notes && (
              <div className="border-t border-slate-800 pt-4 mt-4">
                <div className="text-xs uppercase tracking-wider text-slate-500 mb-1">Notater</div>
                <pre className="text-xs text-slate-300 whitespace-pre-wrap font-mono bg-slate-900/40 border border-slate-800 rounded p-2" data-testid="text-notes">
                  {open.notes}
                </pre>
              </div>
            )}
          </Card>
        )}
      </div>
    </NerveShell>
  );
}
