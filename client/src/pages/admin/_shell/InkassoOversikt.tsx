import { useEffect, useMemo, useState } from "react";
import { NerveShell, nettbutikkNav, KpiCard, Card, StatusPill, ACCENTS } from "./_shell";
import { formatNok } from "@/hooks/useAdminApi";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("inkasso");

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
  if (days >= 1)  return { label: "Påminnelse", tone: "info", chip: "bg-blue-50 text-blue-800 border-blue-200" };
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
        msg: `Inkasso-tick: ${j.reminders ?? 0} påminnelser, ${j.notices ?? 0} inkasso-varsler, ${j.handoffs ?? 0} klar for Riverty.`,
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
      pageCrumbs={["Nettbutikk", "Inkasso-oversikt"]}
      pageTitle="Inkasso-oversikt"
      pageSubtitle="1 dag → påminnelse, 14 dager → inkasso-varsel (245 kr gebyr), 28 dager → handoff til Riverty."
      nav={nav}
      accent={accent}
    >
      <div className="grid grid-cols-4 gap-4">
        <KpiCard label="Forfalt" value={String(stats.total)} sub="åpne fakturaer" accent={ACCENTS.violet} testId="kpi-total" />
        <KpiCard label="1-13 d" value={String(stats.c1)} sub="påminnelse" accent={ACCENTS.blue} testId="kpi-1d" />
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
            {running === "tick" ? "Kjører…" : "Kjør inkasso-tick"}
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

      <Card title="Forfalte fakturaer" subtitle={`Sum utestående: ${formatNok(stats.sumOre / 100)}`} className="mt-4">
        {loading ? (
          <div className="text-[12px] text-slate-500 py-4">Laster…</div>
        ) : filtered.length === 0 ? (
          <div className="text-[12px] text-slate-500 py-4" data-testId="state-tom">
            Ingen forfalte fakturaer i dette spennet. ✓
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
                        Forfall {fmtDate(r.dueAt)} · sist purring: {r.lastReminderKind ? `${r.lastReminderKind} (${fmtDate(r.lastReminderAt)})` : "ingen ennå"}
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
