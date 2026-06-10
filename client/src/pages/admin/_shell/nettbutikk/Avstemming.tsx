// Task #447 — PSP-avstemming (Stripe/Klarna/Vipps).
//
// Viser daglig aggregat per provider/dag (gross/fee/net/count) basert på
// payout-data hentet fra PSP-portalene, samt en liste med utbetalinger der
// admin kan koble en utbetaling til en bank-rad og bore seg inn i de
// underliggende transaksjons-linjene (charge/refund/fee).

import { useEffect, useMemo, useState, type ReactElement } from "react";
import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS } from "../shared/_shell";
import { HubTabs, AVSTEMMING_HUB_TABS, OKONOMI_HUB_TABS } from "../shared/HubTabs";
import { formatNok, useGiftCardLiability } from "@/hooks/useAdminApi";
import { useTranslation } from "react-i18next";

const accent = ACCENTS.blue;
// Task #1661 — Avstemming er nå en fane under "Økonomi-detaljer" i sidebar.
const nav = nettbutikkNav("okonomi-detaljer");

type Provider = "stripe" | "klarna" | "vipps";

interface DailyRow {
  date: string;
  provider: Provider;
  payoutCount: number;
  txCount: number;
  grossAmount: number;
  feeAmount: number;
  netAmount: number;
  matchedCount: number;
  unmatchedCount: number;
  matchedNet: number;
  unmatchedNet: number;
  currency: string;
}

interface PayoutRow {
  id: string;
  provider: Provider;
  externalId: string;
  status: string;
  grossAmount: number;
  feeAmount: number;
  netAmount: number;
  currency: string;
  periodStart: string | null;
  periodEnd: string | null;
  expectedArrivalDate: string | null;
  bankMatched: boolean;
  bankTransactionId: string | null;
  payoutCount?: number;
}

interface PayoutLine {
  id: string;
  externalId: string | null;
  type: string;
  description: string | null;
  amount: number;
  feeAmount: number;
  netAmount: number;
  currency: string;
  occurredAt: string | null;
  paymentId: string | null;
  refundId: string | null;
  orderId: string | null;
}

function fmtDate(d: string | null): string {
  if (!d) return "—";
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return d;
  return `${String(dt.getDate()).padStart(2, "0")}.${String(dt.getMonth() + 1).padStart(2, "0")}.${dt.getFullYear()}`;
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
    paid: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    in_transit: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    pending: "bg-slate-500/15 text-slate-300 border-slate-500/30",
    failed: "bg-red-500/15 text-red-300 border-red-500/30",
    cancelled: "bg-zinc-500/15 text-zinc-300 border-zinc-500/30",
  };
  const cls = map[status] ?? map.pending;
  return <span className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded border ${cls}`}>{status}</span>;
}

export default function Avstemming() {
  const { t } = useTranslation();
  const today = new Date().toISOString().slice(0, 10);
  const initialFrom = (() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().slice(0, 10);
  })();

  const [from, setFrom] = useState<string>(initialFrom);
  const [to, setTo] = useState<string>(today);
  const [providerFilter, setProviderFilter] = useState<"" | Provider>("");

  const [daily, setDaily] = useState<DailyRow[]>([]);
  const [payouts, setPayouts] = useState<PayoutRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);

  const [openPayoutId, setOpenPayoutId] = useState<string | null>(null);
  const [openLines, setOpenLines] = useState<PayoutLine[]>([]);
  const [openLoading, setOpenLoading] = useState(false);
  const [bankRefDraft, setBankRefDraft] = useState<string>("");

  const load = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ from, to });
      if (providerFilter) params.set("provider", providerFilter);

      const [dRes, pRes] = await Promise.all([
        fetch(`/api/admin/finance/reconciliation/daily?${params.toString()}`, { credentials: "include" }),
        fetch(`/api/admin/finance/payouts?${params.toString()}`, { credentials: "include" }),
      ]);
      if (dRes.ok) {
        const j = await dRes.json();
        setDaily(j.rows ?? []);
      }
      if (pRes.ok) {
        const j = await pRes.json();
        setPayouts(j.payouts ?? []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); /* eslint-disable-next-line */ }, [from, to, providerFilter]);

  const runSync = async () => {
    setSyncing(true);
    setFeedback(null);
    try {
      const body: Record<string, unknown> = { lookbackDays: 30 };
      if (providerFilter) body.provider = providerFilter;
      const res = await fetch("/api/admin/finance/payouts/sync", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error ?? "Sync feilet");
      const summary = (j.results ?? [])
        .map((r: { provider: string; fetched: number; written: number }) => `${r.provider}: ${r.written}/${r.fetched}`)
        .join(", ");
      setFeedback({ kind: "ok", msg: t("avstemming.syncFullfoert", { summary: summary }) });
      await load();
    } catch (e) {
      setFeedback({ kind: "err", msg: e instanceof Error ? e.message : "Sync feilet" });
    } finally {
      setSyncing(false);
    }
  };

  const openPayout = async (id: string) => {
    setOpenPayoutId(id);
    setOpenLoading(true);
    setOpenLines([]);
    setBankRefDraft("");
    try {
      const res = await fetch(`/api/admin/finance/payouts/${id}`, { credentials: "include" });
      if (res.ok) {
        const j = await res.json();
        setOpenLines(j.lines ?? []);
        setBankRefDraft(j.payout?.bankTransactionId ?? "");
      }
    } finally {
      setOpenLoading(false);
    }
  };

  const setBankMatch = async (id: string, value: string | null) => {
    try {
      const res = await fetch(`/api/admin/finance/payouts/${id}/bank-match`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bankTransactionId: value }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        throw new Error(j?.error ?? "Kunne ikke lagre");
      }
      setFeedback({ kind: "ok", msg: value ? "Bank-rad koblet til utbetaling." : "Bank-kobling fjernet." });
      await load();
    } catch (e) {
      setFeedback({ kind: "err", msg: e instanceof Error ? e.message : "Kunne ikke lagre" });
    }
  };

  const totals = useMemo(() => {
    let gross = 0, fee = 0, net = 0, matched = 0, unmatched = 0;
    for (const r of daily) {
      gross += r.grossAmount;
      fee += r.feeAmount;
      net += r.netAmount;
      matched += r.matchedCount;
      unmatched += r.unmatchedCount;
    }
    return { gross, fee, net, matched, unmatched };
  }, [daily]);

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Økonomi-detaljer", "Avstemming", "PSP-avstemming"]}
      pageTitle={t("accounting.reconciliation.title")}
      pageSubtitle={t("accounting.reconciliation.subtitle")}
      nav={nav}
      accent={accent}
    >
      <HubTabs activeId="avstemming" tabs={OKONOMI_HUB_TABS} ariaLabel="Økonomi-detaljer-faner" />
      <HubTabs activeId="avstemming" tabs={AVSTEMMING_HUB_TABS} ariaLabel="Avstemmings-faner" />
      <div className="space-y-6">
        <div className="flex flex-wrap items-end gap-3" data-testid="filters-avstemming">
          <div>
            <label className="text-[11px] uppercase tracking-wider text-slate-400 block mb-1">Fra dato</label>
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="bg-slate-900/60 border border-slate-700 rounded px-2 py-1 text-sm text-slate-100"
              data-testid="input-from"
            />
          </div>
          <div>
            <label className="text-[11px] uppercase tracking-wider text-slate-400 block mb-1">Til dato</label>
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="bg-slate-900/60 border border-slate-700 rounded px-2 py-1 text-sm text-slate-100"
              data-testid="input-to"
            />
          </div>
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
          <button
            type="button"
            onClick={runSync}
            disabled={syncing}
            className="px-3 py-1.5 text-sm rounded bg-indigo-500/20 border border-indigo-500/40 text-indigo-200 hover:bg-indigo-500/30 disabled:opacity-50"
            data-testid="button-sync"
          >
            {syncing ? "Synker…" : "Hent fra PSP"}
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

        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <KpiCard accent={accent} label="Brutto" value={formatNok(totals.gross / 100)} testId="kpi-gross" />
          <KpiCard accent={accent} label="Avgifter" value={formatNok(totals.fee / 100)} testId="kpi-fee" />
          <KpiCard accent={accent} label="Netto" value={formatNok(totals.net / 100)} testId="kpi-net" />
          <KpiCard accent={accent} label="Matchet (bank)" value={String(totals.matched)} testId="kpi-matched" />
          <KpiCard accent={accent} label="Umatchet" value={String(totals.unmatched)} testId="kpi-unmatched" />
        </div>

        <GiftCardLiabilityCard />

        <Card title="Daglig avstemming">
          {loading ? (
            <div className="text-sm text-slate-400">Laster…</div>
          ) : daily.length === 0 ? (
            <div className="text-sm text-slate-500" data-testid="text-empty-daily">
              {"Ingen utbetalinger registrert i perioden. Trykk «Hent fra PSP» for å synke siste 30 dager."}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="text-[11px] uppercase text-slate-400">
                  <tr>
                    <th className="text-left py-2 pr-4">Dato</th>
                    <th className="text-left py-2 pr-4">Provider</th>
                    <th className="text-right py-2 pr-4">#Utb</th>
                    <th className="text-right py-2 pr-4">#Tx</th>
                    <th className="text-right py-2 pr-4">Brutto</th>
                    <th className="text-right py-2 pr-4">Avgift</th>
                    <th className="text-right py-2 pr-4">Netto</th>
                    <th className="text-right py-2 pr-4">Match</th>
                    <th className="text-right py-2 pr-4">Umatch</th>
                  </tr>
                </thead>
                <tbody>
                  {daily.map((r) => (
                    <tr
                      key={`${r.date}-${r.provider}`}
                      className="border-t border-slate-800/60 hover:bg-slate-800/30"
                      data-testid={`row-daily-${r.date}-${r.provider}`}
                    >
                      <td className="py-2 pr-4 font-mono text-xs">{fmtDate(r.date)}</td>
                      <td className="py-2 pr-4">{providerBadge(r.provider)}</td>
                      <td className="py-2 pr-4 text-right">{r.payoutCount}</td>
                      <td className="py-2 pr-4 text-right">{r.txCount}</td>
                      <td className="py-2 pr-4 text-right font-mono">{formatNok(r.grossAmount / 100)}</td>
                      <td className="py-2 pr-4 text-right font-mono text-amber-300">−{formatNok(r.feeAmount / 100)}</td>
                      <td className="py-2 pr-4 text-right font-mono text-emerald-300">{formatNok(r.netAmount / 100)}</td>
                      <td className="py-2 pr-4 text-right">{r.matchedCount}</td>
                      <td className={`py-2 pr-4 text-right ${r.unmatchedCount > 0 ? "text-red-300 font-semibold" : ""}`}>
                        {r.unmatchedCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Utbetalinger" subtitle={"Klikk en rad for å se underliggende transaksjons-linjer og koble til bank-rad."}>
          {loading ? (
            <div className="text-sm text-slate-400">Laster…</div>
          ) : payouts.length === 0 ? (
            <div className="text-sm text-slate-500" data-testid="text-empty-payouts">Ingen utbetalinger.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="text-[11px] uppercase text-slate-400">
                  <tr>
                    <th className="text-left py-2 pr-4">Provider</th>
                    <th className="text-left py-2 pr-4">Ekstern ID</th>
                    <th className="text-left py-2 pr-4">Status</th>
                    <th className="text-left py-2 pr-4">Periode</th>
                    <th className="text-left py-2 pr-4">Forventet</th>
                    <th className="text-right py-2 pr-4">Brutto</th>
                    <th className="text-right py-2 pr-4">Netto</th>
                    <th className="text-left py-2 pr-4">Bank</th>
                  </tr>
                </thead>
                <tbody>
                  {payouts.map((p) => (
                    <tr
                      key={p.id}
                      className="border-t border-slate-800/60 hover:bg-slate-800/30 cursor-pointer"
                      onClick={() => openPayout(p.id)}
                      data-testid={`row-payout-${p.id}`}
                    >
                      <td className="py-2 pr-4">{providerBadge(p.provider)}</td>
                      <td className="py-2 pr-4 font-mono text-xs text-slate-300">{p.externalId}</td>
                      <td className="py-2 pr-4">{statusBadge(p.status)}</td>
                      <td className="py-2 pr-4 text-xs text-slate-400">
                        {p.periodStart ? fmtDate(p.periodStart) : "—"}
                        {p.periodEnd && p.periodEnd !== p.periodStart ? ` – ${fmtDate(p.periodEnd)}` : ""}
                      </td>
                      <td className="py-2 pr-4 text-xs">{fmtDate(p.expectedArrivalDate)}</td>
                      <td className="py-2 pr-4 text-right font-mono">{formatNok(p.grossAmount / 100)}</td>
                      <td className="py-2 pr-4 text-right font-mono text-emerald-300">{formatNok(p.netAmount / 100)}</td>
                      <td className="py-2 pr-4">
                        {p.bankMatched ? (
                          <span className="text-[10px] text-emerald-300" data-testid={`status-bank-${p.id}`}>
                            ✓ matchet
                          </span>
                        ) : (
                          <span className="text-[10px] text-amber-300" data-testid={`status-bank-${p.id}`}>
                            ikke matchet
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {openPayoutId && (
          <Card
            title={`Utbetaling — ${openPayoutId.slice(0, 8)}`}
            action={
              <button
                type="button"
                onClick={() => { setOpenPayoutId(null); setOpenLines([]); }}
                className="text-xs text-slate-400 hover:text-slate-200"
                data-testid="button-close-detail"
              >
                Lukk
              </button>
            }
          >
            <div className="mb-4 flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[260px]">
                <label className="text-[11px] uppercase tracking-wider text-slate-400 block mb-1">
                  Bank-transaksjons-ID
                </label>
                <input
                  type="text"
                  value={bankRefDraft}
                  onChange={(e) => setBankRefDraft(e.target.value)}
                  placeholder="UUID fra bank-import"
                  className="w-full bg-slate-900/60 border border-slate-700 rounded px-2 py-1 text-sm text-slate-100 font-mono"
                  data-testid="input-bank-ref"
                />
              </div>
              <button
                type="button"
                onClick={() => setBankMatch(openPayoutId, bankRefDraft.trim() || null)}
                className="px-3 py-1.5 text-sm rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/30"
                data-testid="button-save-bank-ref"
              >
                {"Lagre kobling"}
              </button>
              <button
                type="button"
                onClick={() => { setBankRefDraft(""); setBankMatch(openPayoutId, null); }}
                className="px-3 py-1.5 text-sm rounded bg-slate-700/40 border border-slate-600 text-slate-300 hover:bg-slate-700/60"
                data-testid="button-clear-bank-ref"
              >
                Fjern
              </button>
            </div>

            {openLoading ? (
              <div className="text-sm text-slate-400">Laster linjer…</div>
            ) : openLines.length === 0 ? (
              <div className="text-sm text-slate-500" data-testid="text-empty-lines">Ingen linjer registrert.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="text-[11px] uppercase text-slate-400">
                    <tr>
                      <th className="text-left py-2 pr-4">Tid</th>
                      <th className="text-left py-2 pr-4">Type</th>
                      <th className="text-left py-2 pr-4">Beskrivelse</th>
                      <th className="text-left py-2 pr-4">Ordre</th>
                      <th className="text-right py-2 pr-4">{"Beløp"}</th>
                      <th className="text-right py-2 pr-4">Avgift</th>
                      <th className="text-right py-2 pr-4">Netto</th>
                    </tr>
                  </thead>
                  <tbody>
                    {openLines.map((l) => (
                      <tr key={l.id} className="border-t border-slate-800/60" data-testid={`row-line-${l.id}`}>
                        <td className="py-1.5 pr-4 font-mono text-xs text-slate-400">{fmtDate(l.occurredAt)}</td>
                        <td className="py-1.5 pr-4 text-xs uppercase tracking-wider text-slate-300">{l.type}</td>
                        <td className="py-1.5 pr-4 text-xs text-slate-400 max-w-[280px] truncate">
                          {l.description ?? l.externalId ?? "—"}
                        </td>
                        <td className="py-1.5 pr-4">
                          {l.orderId ? (
                            <a
                              href={`/admin/nettbutikk/ordre?id=${l.orderId}`}
                              className="text-indigo-300 hover:underline text-xs font-mono"
                              data-testid={`link-order-${l.id}`}
                            >
                              {l.orderId.slice(0, 8)}
                            </a>
                          ) : (
                            <span className="text-slate-600 text-xs">—</span>
                          )}
                        </td>
                        <td className="py-1.5 pr-4 text-right font-mono">{formatNok(l.amount / 100)}</td>
                        <td className="py-1.5 pr-4 text-right font-mono text-amber-300">
                          {l.feeAmount ? `−${formatNok(l.feeAmount / 100)}` : "—"}
                        </td>
                        <td className="py-1.5 pr-4 text-right font-mono text-emerald-300">{formatNok(l.netAmount / 100)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}
      </div>
    </NerveShell>
  );
}

function GiftCardLiabilityCard(): ReactElement {
  const liabQ = useGiftCardLiability();
  const rows = liabQ.data?.rows ?? [];
  const total = rows.reduce((s, r) => s + Number(r.outstandingBalanceOre || 0), 0);
  const cards = rows.reduce((s, r) => s + Number(r.cardCount || 0), 0);
  return (
    <Card title="Gavekort-forpliktelser" subtitle={"Utestående saldo per utstedende front (regnskaps-passiva)"}>
      <div className="flex items-center justify-between mb-3">
        <div className="text-2xl font-semibold" data-testid="text-gift-card-liability-total">
          {formatNok(total / 100)}
          <span className="text-[12px] text-slate-500 font-normal ml-2">({cards} kort)</span>
        </div>
        <a
          href="/api/admin/gift-cards/liability-report"
          target="_blank"
          rel="noreferrer"
          className="text-[12px] text-blue-600 hover:underline"
          data-testid="link-gift-card-liability-report"
        >{"Se rapport →"}</a>
      </div>
      {rows.length === 0 ? (
        <div className="text-[12px] text-slate-500" data-testid="text-gift-card-liability-empty">
          {liabQ.isLoading ? "Henter…" : "Ingen aktive kort."}
        </div>
      ) : (
        <table className="w-full text-[12px]">
          <thead className="text-left text-slate-500 border-b border-slate-200">
            <tr><th className="py-1">Front</th><th className="text-right">Antall</th><th className="text-right">{"Utestående"}</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.frontId ?? "null"} className="border-b border-slate-100" data-testid={`row-finance-liability-${r.frontId ?? "null"}`}>
                <td className="py-1 font-mono">{r.frontId ?? "(ingen front)"}</td>
                <td className="text-right">{r.cardCount}</td>
                <td className="text-right">{formatNok(Number(r.outstandingBalanceOre || 0) / 100)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
