import { useEffect, useMemo, useState } from "react";
import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS } from "./_shell";
import { HubTabs, AVSTEMMING_HUB_TABS } from "./HubTabs";
import { formatNok } from "@/hooks/useAdminApi";
import { useTranslation } from "react-i18next";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("avstemming");

interface UnmatchedRow {
  id: string;
  importBatchId: string | null;
  amount: number;
  currency: string;
  payerName: string | null;
  payerAccount: string | null;
  bankReference: string | null;
  kid: string | null;
  message: string | null;
  bookingDate: string | null;
  valueDate: string | null;
  reason: string | null;
  status: string | null;
  matchedInvoiceId: string | null;
}

interface Candidate {
  invoiceId: string;
  invoiceNumber: string | null;
  amount: number;
  outstanding: number;
  dueAt: string | null;
  status: string;
  kid: string | null;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
}

function fmtDate(d: string | null): string {
  if (!d) return "—";
  const dt = new Date(d);
  return `${String(dt.getDate()).padStart(2, "0")}.${String(dt.getMonth() + 1).padStart(2, "0")}.${dt.getFullYear()}`;
}

export default function BankImportMatching() {
  const { t } = useTranslation();
  const [rows, setRows] = useState<UnmatchedRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);
  const [selected, setSelected] = useState<UnmatchedRow | null>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [candLoading, setCandLoading] = useState(false);
  const [matching, setMatching] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/collections/unmatched", { credentials: "include" });
      if (res.ok) {
        const j = await res.json();
        setRows(j.rows ?? []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const loadCandidates = async (p: UnmatchedRow) => {
    setSelected(p);
    setCandLoading(true);
    setCandidates([]);
    try {
      const res = await fetch(`/api/admin/collections/match-candidates/${p.id}`, { credentials: "include" });
      if (res.ok) {
        const j = await res.json();
        setCandidates(j.candidates ?? []);
      }
    } finally {
      setCandLoading(false);
    }
  };

  const runAuto = async () => {
    setRunning(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/collections/auto-match", {
        method: "POST",
        credentials: "include",
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error ?? "Feil");
      setFeedback({ kind: "ok", msg: `Auto-matchet ${j.matched ?? 0} av ${j.scanned ?? 0} innbetalinger.` });
      await load();
    } catch (e) {
      setFeedback({ kind: "err", msg: e instanceof Error ? e.message : t("bankImportMatching:kunneIkkeKjoereAutoMatch") });
    } finally {
      setRunning(false);
    }
  };

  const matchTo = async (invoiceId: string) => {
    if (!selected) return;
    setMatching(invoiceId);
    try {
      const res = await fetch("/api/admin/collections/match", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentId: selected.id, invoiceId }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error ?? "Match feilet");
      setFeedback({ kind: "ok", msg: t("bankImportMatching:innbetalingMatchetMotFaktura") });
      setSelected(null);
      setCandidates([]);
      await load();
    } catch (e) {
      setFeedback({ kind: "err", msg: e instanceof Error ? e.message : "Kunne ikke matche" });
    } finally {
      setMatching(null);
    }
  };

  const stats = useMemo(() => {
    const total = rows.length;
    const sumOre = rows.reduce((s, r) => s + (r.amount ?? 0), 0);
    return { total, sumOre };
  }, [rows]);

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Avstemming", "Bank-matching"]}
      pageTitle={t("accounting.bankImport.title")}
      pageSubtitle={t("accounting.bankImport.subtitle")}
      nav={nav}
      accent={accent}
    >
      <HubTabs activeId="regnskap-import" tabs={AVSTEMMING_HUB_TABS} />
      <div className="grid grid-cols-3 gap-4">
        <KpiCard label="Umatchede" value={String(stats.total)} sub="venter manuell match" accent={ACCENTS.violet} testId="kpi-unmatched" />
        <KpiCard label="Sum" value={formatNok(stats.sumOre / 100)} sub={t("bankImportMatching:ukvittertBeloep")} accent={ACCENTS.blue} testId="kpi-sum" />
        <KpiCard label="Auto-match" value=t("bankImportMatching:kjoer") sub="manuell trigger" accent={ACCENTS.emerald} testId="kpi-auto" />
      </div>

      <div className="flex justify-end gap-2 mt-4">
        <button
          onClick={runAuto}
          disabled={running}
          className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800 disabled:opacity-50"
          data-testId="button-run-automatch"
        >
          {running ? t("bankImportMatching:kjoerer") : t("bankImportMatching:kjoerAutoMatchNaa")}
        </button>
        <button
          onClick={load}
          className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
          data-testId="button-reload"
        >
          Oppdater
        </button>
      </div>

      {feedback && (
        <div
          className={`mt-3 text-[12px] px-3 py-2 border rounded ${feedback.kind === "ok" ? "bg-emerald-50 border-emerald-200 text-emerald-800" : "bg-rose-50 border-rose-200 text-rose-800"}`}
          data-testId={`feedback-${feedback.kind}`}
        >
          {feedback.msg}
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 mt-4">
        <Card title="Umatchede innbetalinger" subtitle={`${rows.length} venter`}>
          {loading ? (
            <div className="text-[12px] text-slate-500 py-4">Laster…</div>
          ) : rows.length === 0 ? (
            <div className="text-[12px] text-slate-500 py-4" data-testId="state-tom-unmatched">
              Ingen umatchede innbetalinger. Alt er kvittert ut. ✓
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 max-h-[600px] overflow-auto">
              {rows.map((r) => (
                <li
                  key={r.id}
                  onClick={() => loadCandidates(r)}
                  className={`px-2 py-2.5 cursor-pointer hover:bg-slate-50 ${selected?.id === r.id ? "bg-blue-50/50" : ""}`}
                  data-testId={`row-payment-${r.id}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-slate-800 truncate">{r.payerName ?? "Ukjent betaler"}</div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {r.kid ? `KID ${r.kid}` : "ingen KID"} · {r.bankReference ?? r.message ?? "—"}
                      </div>
                      <div className="text-[11px] text-slate-500">{fmtDate(r.valueDate)} · {r.payerAccount ?? "—"}</div>
                    </div>
                    <div className="text-sm font-semibold tabular-nums text-slate-800 shrink-0">
                      {formatNok((r.amount ?? 0) / 100)}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Match-kandidater" subtitle={selected ? `for innbetaling ${formatNok((selected.amount ?? 0) / 100)}` : "velg en innbetaling til venstre"}>
          {!selected ? (
            <div className="text-[12px] text-slate-500 py-4" data-testId="state-vente">
              {t("bankImportMatching:klikkEnInnbetalingForAa")}
            </div>
          ) : candLoading ? (
            <div className="text-[12px] text-slate-500 py-4">Laster kandidater…</div>
          ) : candidates.length === 0 ? (
            <div className="text-[12px] text-slate-500 py-4" data-testId="state-ingen-kandidater">
              {t("bankImportMatching:ingenAapneFakturaerFantSamsvar")}
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 max-h-[600px] overflow-auto">
              {candidates.map((c) => {
                const diff = (selected.amount ?? 0) - (c.outstanding ?? 0);
                const exact = Math.abs(diff) <= 100;
                const navn = `${c.firstName ?? ""} ${c.lastName ?? ""}`.trim() || c.phone || "—";
                return (
                  <li key={c.invoiceId} className="px-2 py-2.5" data-testId={`row-candidate-${c.invoiceId}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-slate-800">
                          Faktura #{c.invoiceNumber ?? "?"} — {navn}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          KID: {c.kid ?? "—"} · forfall {fmtDate(c.dueAt)} · status {c.status}
                        </div>
                        <div className="text-[11px] mt-1">
                          Utestående: <span className="tabular-nums font-medium">{formatNok((c.outstanding ?? 0) / 100)}</span>
                          {exact ? (
                            <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">≈ eksakt</span>
                          ) : (
                            <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                              diff {formatNok(Math.abs(diff) / 100)}
                            </span>
                          )}
                        </div>
                      </div>
                      <button
                        onClick={() => matchTo(c.invoiceId)}
                        disabled={matching === c.invoiceId}
                        className="text-[12px] bg-blue-600 text-white rounded-md px-2.5 py-1 hover:bg-blue-700 disabled:opacity-50 shrink-0"
                        data-testId={`button-match-${c.invoiceId}`}
                      >
                        {matching === c.invoiceId ? "Matcher…" : "Match"}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </NerveShell>
  );
}
