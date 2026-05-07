import { useEffect, useMemo, useState } from "react";
import { NerveShell, nettbutikkNav, KpiCard, Card, StatusPill, ACCENTS } from "./_shell";
import { HubTabs, OKONOMI_HUB_TABS } from "./HubTabs";
import {
  formatNok,
  useFinalFailedInkassoReminders,
  useRequeueFinalFailedInkasso,
  useFinalFailedSmsReminders,
  useRequeueFinalFailedSms,
  type FinalFailedInkassoReminderRow,
  type FinalFailedSmsReminderRow,
} from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.blue;
// Task #1661 — Inkasso er nå en fane under "Økonomi-detaljer" i sidebar.
const nav = nettbutikkNav("okonomi-detaljer");

interface OverdueRow {
  invoiceId: string;
  invoiceNumber: string | null;
  customerId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  amount: number;
  outstanding: number;
  dueAt: string | null;
  daysOverdue: number;
  status: string;
  lastReminderKind: string | null;
  lastReminderAt: string | null;
}

function fmtDate(d: string | null): string {
  if (!d) return "—";
  const dt = new Date(d);
  return `${String(dt.getDate()).padStart(2, "0")}.${String(dt.getMonth() + 1).padStart(2, "0")}.${dt.getFullYear()}`;
}

function bucketFor(days: number): { label: string; tone: "info" | "warn" | "crit"; chip: string } {
  if (days >= 28) return { label: "Inkasso-handoff", tone: "crit", chip: "bg-rose-50 text-rose-800 border-rose-200" };
  if (days >= 14) return { label: "Inkasso-varsel", tone: "warn", chip: "bg-amber-50 text-amber-800 border-amber-200" };
  if (days >= 1)  return { label: t("inkassoOversikt:paaminnelse2"), tone: "info", chip: "bg-blue-50 text-blue-800 border-blue-200" };
  return { label: "Forfalt", tone: "info", chip: "bg-slate-50 text-slate-700 border-slate-200" };
}

export default function InkassoOversikt() {
  const [rows, setRows] = useState<OverdueRow[]>([]);
  const [handoff, setHandoff] = useState<OverdueRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState<"tick" | "handoff" | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);
  const [filter, setFilter] = useState<"alle" | "1d" | "14d" | "28d">("alle");

  const load = async () => {
    setLoading(true);
    try {
      const [r1, r2] = await Promise.all([
        fetch("/api/admin/collections/overdue?minDays=1", { credentials: "include" }),
        fetch("/api/admin/collections/ready-for-handoff", { credentials: "include" }),
      ]);
      if (r1.ok) {
        const j = await r1.json();
        setRows(j.items ?? []);
      }
      if (r2.ok) {
        const j = await r2.json();
        setHandoff(j.items ?? []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const runTick = async () => {
    setRunning("tick");
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/collections/inkasso-tick", { method: "POST", credentials: "include" });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error ?? "Feil");
      setFeedback({
        kind: "ok",
        msg: t("inkassoOversikt:inkassoTickJReminders0", { jhandoffs0: j.handoffs ?? 0 }),
      });
      await load();
    } catch (e) {
      setFeedback({ kind: "err", msg: e instanceof Error ? e.message : "Tick feilet" });
    } finally {
      setRunning(null);
    }
  };

  const runHandoff = async () => {
    setRunning("handoff");
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/collections/handoff", { method: "POST", credentials: "include" });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error ?? "Feil");
      setFeedback({ kind: "ok", msg: `Riverty-eksport opprettet: batch ${j.batchId ?? "—"}, ${j.count ?? 0} fakturaer.` });
      await load();
    } catch (e) {
      setFeedback({ kind: "err", msg: e instanceof Error ? e.message : "Handoff feilet" });
    } finally {
      setRunning(null);
    }
  };

  const stats = useMemo(() => {
    const total = rows.length;
    const sumOre = rows.reduce((s, r) => s + (r.outstanding ?? 0), 0);
    const c1 = rows.filter((r) => r.daysOverdue >= 1 && r.daysOverdue < 14).length;
    const c14 = rows.filter((r) => r.daysOverdue >= 14 && r.daysOverdue < 28).length;
    const c28 = rows.filter((r) => r.daysOverdue >= 28).length;
    return { total, sumOre, c1, c14, c28 };
  }, [rows]);

  const filtered = useMemo(() => {
    if (filter === "alle") return rows;
    if (filter === "1d") return rows.filter((r) => r.daysOverdue >= 1 && r.daysOverdue < 14);
    if (filter === "14d") return rows.filter((r) => r.daysOverdue >= 14 && r.daysOverdue < 28);
    return rows.filter((r) => r.daysOverdue >= 28);
  }, [rows, filter]);

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", t("inkassoOversikt:oekonomiDetaljer"), "Inkasso"]}
      pageTitle={t("inkassoOversikt:inkassoOversikt")}
      pageSubtitle={t("inkassoOversikt:1DagPaaminnelse14Dager")}
      nav={nav}
      accent={accent}
    >
      <HubTabs activeId="inkasso" tabs={OKONOMI_HUB_TABS} ariaLabel=t("inkassoOversikt:oekonomiDetaljerFaner") />
      <div className="grid grid-cols-4 gap-4">
        <KpiCard label="Forfalt" value={String(stats.total)} sub={t("inkassoOversikt:aapneFakturaer")} accent={ACCENTS.violet} testId="kpi-total" />
        <KpiCard label="1-13 d" value={String(stats.c1)} sub={t("inkassoOversikt:paaminnelse")} accent={ACCENTS.blue} testId="kpi-1d" />
        <KpiCard label="14-27 d" value={String(stats.c14)} sub="inkasso-varsel" accent={ACCENTS.violet} testId="kpi-14d" />
        <KpiCard label="≥ 28 d" value={String(stats.c28)} sub="klar for Riverty" accent={ACCENTS.pink} testId="kpi-28d" />
      </div>

      <div className="flex justify-between items-center mt-4 gap-2 flex-wrap">
        <div className="flex gap-1.5">
          {(["alle", "1d", "14d", "28d"] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`text-[12px] px-2.5 py-1 rounded-full border ${filter === f ? "bg-slate-900 text-white border-transparent" : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}
              data-testId={`filter-${f}`}
            >
              {f === "alle" ? "Alle" : f === "1d" ? "1-13 dager" : f === "14d" ? "14-27 dager" : "≥ 28 dager"}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <button
            onClick={runTick}
            disabled={running !== null}
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 disabled:opacity-50"
            data-testId="button-run-tick"
          >
            {running === "tick" ? t("inkassoOversikt:kjoerer") : t("inkassoOversikt:kjoerInkassoTick")}
          </button>
          <button
            onClick={runHandoff}
            disabled={running !== null || handoff.length === 0}
            className="text-sm bg-rose-700 text-white rounded-md px-3 py-1.5 hover:bg-rose-800 disabled:opacity-50"
            data-testId="button-handoff-riverty"
          >
            {running === "handoff" ? "Eksporterer…" : `Send ${handoff.length} til Riverty`}
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`mt-3 text-[12px] px-3 py-2 border rounded ${feedback.kind === "ok" ? "bg-emerald-50 border-emerald-200 text-emerald-800" : "bg-rose-50 border-rose-200 text-rose-800"}`}
          data-testId={`feedback-${feedback.kind}`}
        >
          {feedback.msg}
        </div>
      )}

      <FinalFailedInkassoCard />

      <FinalFailedSmsCard />

      <Card title={t("inkassoOversikt:forfalteFakturaer")} subtitle={t("inkassoOversikt:sumUtestaaendeFormatnokstatssumore", { formatNokstatssumOre: formatNok(stats.sumOre / 100) })} className="mt-4">
        {loading ? (
          <div className="text-[12px] text-slate-500 py-4">Laster…</div>
        ) : filtered.length === 0 ? (
          <div className="text-[12px] text-slate-500 py-4" data-testId="state-tom">
            {t("inkassoOversikt:ingenForfalteFakturaerIDette")}
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {filtered.map((r) => {
              const b = bucketFor(r.daysOverdue);
              return (
                <li key={r.invoiceId} className="px-1 py-3" data-testId={`row-overdue-${r.invoiceId}`}>
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium text-slate-800">Faktura #{r.invoiceNumber ?? "?"}</span>
                        <span className={`text-[10px] px-1.5 py-0.5 rounded-full border ${b.chip}`}>{b.label}</span>
                        <StatusPill tone={b.tone}>{r.daysOverdue} d forfalt</StatusPill>
                      </div>
                      <div className="text-[12px] text-slate-600 mt-1">
                        {r.customerName ?? "—"} · {r.customerPhone ?? "—"}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {t("inkassoOversikt:forfallFmtDateRDueAt", { date: fmtDate(r.dueAt) })} · {t("inkassoOversikt:sistPurring")}: {r.lastReminderKind ? `${r.lastReminderKind} (${fmtDate(r.lastReminderAt)})` : t("inkassoOversikt:ingenEnnaa")}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-sm font-semibold tabular-nums text-rose-700" data-testId={`text-amount-${r.invoiceId}`}>
                        {formatNok((r.outstanding ?? 0) / 100)}
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5">av {formatNok((r.amount ?? 0) / 100)}</div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </NerveShell>
  );
}

// Task #1149 — Liste over inkasso-varsel som flush-jobben har gitt opp
// (kind='inkasso_notice', emailMessageId IS NULL, retryCount >= 3).
// Speiler "Permanent feilet (gitt opp)"-filteret i Markedsføring → Utboks
// for AI win-back, men her i Nettbutikk → Inkasso fordi inkasso-flyten bor
// i en separat tabell (`invoice_reminders`) og er lovpålagt (Inkassoloven §9
// — varselet må sendes 14 dager før evt. handoff til Riverty).
function FinalFailedInkassoCard() {
  const list = useFinalFailedInkassoReminders(100);
  const requeue = useRequeueFinalFailedInkasso();
  const [requeueingId, setRequeueingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);

  const items: FinalFailedInkassoReminderRow[] = list.data?.items ?? [];

  const onRequeue = async (row: FinalFailedInkassoReminderRow) => {
    setRequeueingId(row.id);
    setFeedback(null);
    try {
      await requeue.mutateAsync({ id: row.id });
      setFeedback({
        kind: "ok",
        msg: t("inkassoOversikt:reTriggetInkassoVarselFor", { rowinvoiceNumberrowi: row.invoiceNumber ?? row.invoiceId.slice(0, 8) }),
      });
    } catch (e) {
      setFeedback({
        kind: "err",
        msg: e instanceof Error ? e.message : "Kunne ikke re-trigge raden",
      });
    } finally {
      setRequeueingId(null);
    }
  };

  return (
    <Card
      title="Inkasso-varsel som ga opp"
      subtitle={
        list.isLoading
          ? "Henter rader …"
          : t("inkassoOversikt:itemslengthRaderHvorFlushJobben", { itemslength: items.length })
      }
      className="mt-4"
    >
      {feedback && (
        <div
          className={`mb-3 text-[12px] px-3 py-2 border rounded ${
            feedback.kind === "ok"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
          data-testid={`text-requeue-${feedback.kind}`}
        >
          {feedback.msg}
        </div>
      )}
      {list.isLoading ? (
        <div className="text-[12px] text-slate-500 py-4" data-testid="text-final-failed-loading">
          Laster …
        </div>
      ) : list.isError ? (
        <div className="text-[12px] text-rose-600 py-4" data-testid="text-final-failed-error">
          Kunne ikke hente gitt-opp-rader.
        </div>
      ) : items.length === 0 ? (
        <div className="text-[12px] text-slate-500 py-4" data-testid="state-final-failed-tom">
          {t("inkassoOversikt:ingenInkassoVarselHarGitt")}
        </div>
      ) : (
        <ul className="divide-y divide-slate-100" data-testid="list-final-failed">
          {items.map((row) => {
            const isThisRequeueing = requeueingId === row.id && requeue.isPending;
            return (
              <li
                key={row.id}
                className="px-1 py-3"
                data-testid={`row-final-failed-${row.id}`}
              >
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className="text-sm font-medium text-slate-800"
                        data-testid={`text-invoice-${row.id}`}
                      >
                        Faktura #{row.invoiceNumber ?? row.invoiceId.slice(0, 8)}
                      </span>
                      <span
                        className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide bg-rose-100 text-rose-800 border border-rose-200 rounded-full px-2 py-0.5"
                        title={t("inkassoOversikt:gittOppEtterRowretrycountForsoek", { rowretryCount: row.retryCount })}
                        data-testid={`badge-final-failed-${row.id}`}
                      >
                        ⛔ {t("inkassoOversikt:gittOppEtterRetryCountForsok", { count: row.retryCount })}
                      </span>
                      <StatusPill tone="crit">Inkassoloven §9</StatusPill>
                    </div>
                    <div
                      className="text-[12px] text-slate-600 mt-1"
                      data-testid={`text-customer-${row.id}`}
                    >
                      {row.customerName ?? "—"}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Opprettet {fmtDate(row.createdAt)} · §9-frist {fmtDate(row.dueByLawAt)}
                      {row.flushFinalFailedAt
                        ? ` · ga opp ${fmtDate(row.flushFinalFailedAt)}`
                        : ""}
                    </div>
                    {row.flushError && (
                      <div
                        className="text-[11px] text-rose-600 mt-1 truncate max-w-[480px]"
                        title={row.flushError}
                        data-testid={`text-error-${row.id}`}
                      >
                        Feil: {row.flushError}
                      </div>
                    )}
                  </div>
                  <div className="flex items-end flex-col gap-2 shrink-0">
                    <div
                      className="text-sm font-semibold tabular-nums text-rose-700"
                      data-testid={`text-amount-${row.id}`}
                    >
                      {row.amount != null ? formatNok(row.amount / 100) : "—"}
                    </div>
                    <button
                      onClick={() => onRequeue(row)}
                      disabled={isThisRequeueing}
                      className="text-[11px] border border-rose-300 text-rose-700 bg-rose-50 rounded-md px-2 py-1 hover:bg-rose-100 disabled:opacity-50"
                      title={t("inkassoOversikt:resettRetrycountOgLeggRaden")}
                      data-testid={`btn-requeue-${row.id}`}
                    >
                      {isThisRequeueing ? "Re-trigger …" : t("inkassoOversikt:proevIgjen")}
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

// Task #1153 — Liste over SMS-purringer (kind='reminder_1', channel='sms')
// som flush-jobben har gitt opp (retryCount >= 3). Speiler
// FinalFailedInkassoCard for inkasso-varsel — driftsteamet får samme
// "Gitt opp"-synlighet og manuelle "Prøv igjen"-handling også for SMS-
// kanalen, slik at en SMS-purring som aldri ble sendt ikke forblir
// usynlig til kunden ringer og klager.
function FinalFailedSmsCard() {
  const list = useFinalFailedSmsReminders(100);
  const requeue = useRequeueFinalFailedSms();
  const [requeueingId, setRequeueingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);

  const items: FinalFailedSmsReminderRow[] = list.data?.items ?? [];

  const onRequeue = async (row: FinalFailedSmsReminderRow) => {
    setRequeueingId(row.id);
    setFeedback(null);
    try {
      await requeue.mutateAsync({ id: row.id });
      setFeedback({
        kind: "ok",
        msg: t("inkassoOversikt:reTriggetSmsPurringFor", { rowinvoiceNumberrowi: row.invoiceNumber ?? row.invoiceId.slice(0, 8) }),
      });
    } catch (e) {
      setFeedback({
        kind: "err",
        msg: e instanceof Error ? e.message : "Kunne ikke re-trigge raden",
      });
    } finally {
      setRequeueingId(null);
    }
  };

  return (
    <Card
      title="SMS-purring som ga opp"
      subtitle={
        list.isLoading
          ? "Henter rader …"
          : t("inkassoOversikt:itemslengthRaderHvorFlushJobben2", { itemslength: items.length })
      }
      className="mt-4"
    >
      {feedback && (
        <div
          className={`mb-3 text-[12px] px-3 py-2 border rounded ${
            feedback.kind === "ok"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
          data-testid={`text-sms-requeue-${feedback.kind}`}
        >
          {feedback.msg}
        </div>
      )}
      {list.isLoading ? (
        <div className="text-[12px] text-slate-500 py-4" data-testid="text-sms-final-failed-loading">
          Laster …
        </div>
      ) : list.isError ? (
        <div className="text-[12px] text-rose-600 py-4" data-testid="text-sms-final-failed-error">
          Kunne ikke hente gitt-opp-rader.
        </div>
      ) : items.length === 0 ? (
        <div className="text-[12px] text-slate-500 py-4" data-testid="state-sms-final-failed-tom">
          Ingen SMS-purringer har gitt opp. ✓
        </div>
      ) : (
        <ul className="divide-y divide-slate-100" data-testid="list-sms-final-failed">
          {items.map((row) => {
            const isThisRequeueing = requeueingId === row.id && requeue.isPending;
            return (
              <li
                key={row.id}
                className="px-1 py-3"
                data-testid={`row-sms-final-failed-${row.id}`}
              >
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className="text-sm font-medium text-slate-800"
                        data-testid={`text-sms-invoice-${row.id}`}
                      >
                        Faktura #{row.invoiceNumber ?? row.invoiceId.slice(0, 8)}
                      </span>
                      <span
                        className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide bg-rose-100 text-rose-800 border border-rose-200 rounded-full px-2 py-0.5"
                        title={t("inkassoOversikt:gittOppEtterRowretrycountForsoek", { rowretryCount: row.retryCount })}
                        data-testid={`badge-sms-final-failed-${row.id}`}
                      >
                        ⛔ {t("inkassoOversikt:gittOppEtterRetryCountForsok", { count: row.retryCount })}
                      </span>
                      <StatusPill tone="warn">SMS-purring</StatusPill>
                    </div>
                    <div
                      className="text-[12px] text-slate-600 mt-1"
                      data-testid={`text-sms-customer-${row.id}`}
                    >
                      {row.customerName ?? "—"} · {row.customerPhone ?? "—"}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Opprettet {fmtDate(row.createdAt)}
                      {row.flushFinalFailedAt
                        ? ` · ga opp ${fmtDate(row.flushFinalFailedAt)}`
                        : ""}
                    </div>
                    {row.flushError && (
                      <div
                        className="text-[11px] text-rose-600 mt-1 truncate max-w-[480px]"
                        title={row.flushError}
                        data-testid={`text-sms-error-${row.id}`}
                      >
                        Feil: {row.flushError}
                      </div>
                    )}
                  </div>
                  <div className="flex items-end flex-col gap-2 shrink-0">
                    <div
                      className="text-sm font-semibold tabular-nums text-rose-700"
                      data-testid={`text-sms-amount-${row.id}`}
                    >
                      {row.amount != null ? formatNok(row.amount / 100) : "—"}
                    </div>
                    <button
                      onClick={() => onRequeue(row)}
                      disabled={isThisRequeueing}
                      className="text-[11px] border border-rose-300 text-rose-700 bg-rose-50 rounded-md px-2 py-1 hover:bg-rose-100 disabled:opacity-50"
                      title={t("inkassoOversikt:resettRetrycountOgLeggRaden")}
                      data-testid={`btn-sms-requeue-${row.id}`}
                    >
                      {isThisRequeueing ? "Re-trigger …" : t("inkassoOversikt:proevIgjen")}
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
