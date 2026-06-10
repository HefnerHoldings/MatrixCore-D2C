import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, Bars, Donut, StatusPill, ACCENTS, useNerveNavSelect } from "../shared/_shell";
import { HubTabs, ORDRE_HUB_TABS } from "../shared/HubTabs";
import { RefusjonsWizardOverlay, RefusjonRecord } from "./RefusjonsWizard";
import { useOverlayParam } from "../shared/useOverlayParam";
import {
  useRefunds, useRefundStats, usePatchRefund, useFronts, formatNok,
  type RefundListItem, type RefundStatus, type RefundReason,
} from "@/hooks/useAdminApi";
import { AdminEmptyState } from "../shared/_states";

const accent = ACCENTS.blue;
// Task #966 — Refusjoner er nå en fane i Ordre-hub-en. Sidebaren highlighter
// "Ordre" når brukeren er her, men URL-en /admin/nettbutikk/ref består.
const nav = nettbutikkNav("ordre");

const statusTone: Record<RefundStatus, "info" | "warn" | "ok" | "neutral" | "crit"> = {
  open:     "warn",
  approved: "info",
  rejected: "crit",
  received: "info",
  done:     "ok",
};

function StateNote({ children, testId, tone = "info" }: { children: React.ReactNode; testId: string; tone?: "info" | "warn" }) {
  const cls = tone === "warn"
    ? "bg-amber-50 border-amber-200 text-amber-800"
    : "bg-slate-50 border-slate-100 text-slate-500";
  return <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>{children}</div>;
}

function customerLabel(item: RefundListItem): string {
  const fn = (item.customer?.firstName || item.order?.firstName || "").trim();
  const ln = (item.customer?.lastName || item.order?.lastName || "").trim();
  const name = `${fn} ${ln}`.trim();
  return name || item.customer?.phone || item.order?.phone || item.order?.email || "—";
}

function orderRef(item: RefundListItem): string {
  return item.order?.orderNumber || item.order?.id?.slice(0, 8) || item.refund.orderId.slice(0, 8);
}

// Task #1366 — Mapper PSP-provider + bnplMethod til en tydelig badge.
// Vipps Senere skal være eksplisitt synlig som distinct metode, ikke
// klumpet sammen med vanlig Vipps eller Klarna-variantene.
type MethodTone = "vipps_senere" | "vipps" | "klarna" | "stripe" | "neutral";
function methodBadge(item: RefundListItem): { label: string; tone: MethodTone } {
  const p = item.payment;
  if (!p) return { label: "—", tone: "neutral" };
  if (p.bnplMethod === "vipps_senere" || p.provider === "vipps_senere") {
    return { label: "Vipps Senere", tone: "vipps_senere" };
  }
  if (p.provider === "vipps") return { label: "Vipps", tone: "vipps" };
  if (p.provider === "klarna") {
    if (p.bnplMethod === "klarna_pay_later") return { label: "Klarna senere", tone: "klarna" };
    if (p.bnplMethod === "klarna_pay_over_time") return { label: "Klarna del opp", tone: "klarna" };
    if (p.bnplMethod === "klarna_pay_now") return { label: "Klarna nå", tone: "klarna" };
    return { label: "Klarna", tone: "klarna" };
  }
  if (p.provider === "stripe") return { label: "Stripe", tone: "stripe" };
  return { label: p.provider, tone: "neutral" };
}

const METHOD_BADGE_CLASS: Record<MethodTone, string> = {
  vipps_senere: "bg-orange-100 text-orange-800 border-orange-300",
  vipps:        "bg-orange-50 text-orange-700 border-orange-200",
  klarna:       "bg-pink-50 text-pink-700 border-pink-200",
  stripe:       "bg-indigo-50 text-indigo-700 border-indigo-200",
  neutral:      "bg-slate-50 text-slate-600 border-slate-200",
};

const ALL_STATUSES: RefundStatus[] = ["open", "approved", "rejected", "received", "done"];
const ALL_REASONS: RefundReason[] = [
  "damaged", "wrong_item", "not_as_described", "late_delivery",
  "duplicate", "fraudulent", "requested_by_customer", "other",
];

// Task #1576 — Metode-filter-chips. Hver chip mapper til enten en
// provider-verdi (payments.provider) eller en bnplMethod-verdi
// (metadata.bnplMethod). API-et OR-er sammen disse.
type MethodChip = {
  key: string;
  label: string;
  provider?: string;
  bnplMethod?: string;
};
const METHOD_CHIPS: MethodChip[] = [
  { key: "vipps",                label: "Vipps",          provider: "vipps" },
  { key: "vipps_senere",         label: "Vipps Senere",   bnplMethod: "vipps_senere" },
  { key: "klarna_pay_now",       label: "Klarna nå",      bnplMethod: "klarna_pay_now" },
  { key: "klarna_pay_later",     label: "Klarna senere",  bnplMethod: "klarna_pay_later" },
  { key: "klarna_pay_over_time", label: "Klarna del opp", bnplMethod: "klarna_pay_over_time" },
  { key: "stripe",               label: "Stripe",         provider: "stripe" },
];

export default function Refusjoner() {
  const { t } = useTranslation();
  const [statusFilter, setStatusFilter] = useState<RefundStatus[]>([]);
  const [reasonFilter, setReasonFilter] = useState<RefundReason[]>([]);
  const [frontFilter, setFrontFilter] = useState<string>("");
  const [methodFilter, setMethodFilter] = useState<string[]>([]);

  // Task #1576 — Splitt valgte metode-chips i provider/bnplMethod-arrays
  // som API-et forstår.
  const { providerParam, bnplMethodParam } = useMemo(() => {
    const providers: string[] = [];
    const bnpl: string[] = [];
    for (const key of methodFilter) {
      const chip = METHOD_CHIPS.find((c) => c.key === key);
      if (!chip) continue;
      if (chip.provider) providers.push(chip.provider);
      if (chip.bnplMethod) bnpl.push(chip.bnplMethod);
    }
    return { providerParam: providers, bnplMethodParam: bnpl };
  }, [methodFilter]);

  const refundsQ = useRefunds({
    status: statusFilter.length > 0 ? statusFilter : undefined,
    reason: reasonFilter.length > 0 ? reasonFilter : undefined,
    frontId: frontFilter || undefined,
    provider: providerParam.length > 0 ? providerParam : undefined,
    bnplMethod: bnplMethodParam.length > 0 ? bnplMethodParam : undefined,
    limit: 200,
  });
  const statsQ = useRefundStats();
  const frontsQ = useFronts();
  const patchM = usePatchRefund();

  const items = refundsQ.data?.refunds ?? [];
  const stats = statsQ.data;

  const totalRefundedOre = useMemo(
    () => items.reduce((s, it) => s + Number(it.refund.amountOre || 0), 0),
    [items],
  );

  const statusBreakdown = useMemo(() => {
    const m = new Map<RefundStatus, number>();
    for (const it of items) m.set(it.refund.status, (m.get(it.refund.status) || 0) + 1);
    return Array.from(m.entries());
  }, [items]);

  const reasonBars = useMemo(() => {
    const m = new Map<RefundReason, number>();
    for (const it of items) m.set(it.refund.reason, (m.get(it.refund.reason) || 0) + 1);
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [items]);

  const openCount = items.filter((it) => it.refund.status === "open").length;
  const doneCount = items.filter((it) => it.refund.status === "done").length;
  const restockedCount = items.filter((it) => it.refund.restocked).length;

  const manualPlaceholder: RefusjonRecord = {
    id: "Ny",
    ordre: t("refunds.manualPlaceholder.order"),
    kunde: t("refunds.manualPlaceholder.customer"),
    belop: t("refunds.manualPlaceholder.amount"),
  };

  const resolveRefusjon = useCallback((id: string): RefusjonRecord | null => {
    if (id === "Ny") return manualPlaceholder;
    const it = items.find((x) => x.refund.id === id);
    if (!it) return null;
    return {
      id: it.refund.id,
      ordre: orderRef(it),
      kunde: customerLabel(it),
      belop: `kr ${formatNok(Number(it.refund.amountOre || 0) / 100)}`,
      // Task #3098 — slik at wizarden kan hente ekte ordrelinjer.
      orderId: it.refund.orderId || it.order?.id,
      amountOre: Number(it.refund.amountOre || 0),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  const [valgtRefusjon, setValgtRefusjon] = useOverlayParam<RefusjonRecord>("refusjon", resolveRefusjon);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

  function toggleStatus(s: RefundStatus) {
    setStatusFilter((cur) => cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]);
  }
  function toggleReason(r: RefundReason) {
    setReasonFilter((cur) => cur.includes(r) ? cur.filter((x) => x !== r) : [...cur, r]);
  }
  function toggleMethod(key: string) {
    setMethodFilter((cur) => cur.includes(key) ? cur.filter((x) => x !== key) : [...cur, key]);
  }

  async function quickAction(refundId: string, action: "approve" | "reject" | "receive_restock" | "mark_done") {
    try {
      await patchM.mutateAsync({ id: refundId, action, restock: action === "receive_restock" ? true : undefined });
    } catch {
      /* feilmelding håndteres av React Query */
    }
  }

  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={[t("refunds.crumbStore"), t("refunds.crumbOrders"), t("refunds.crumbRefundsReturns")]}
      pageTitle={t("refunds.pageTitle")}
      pageSubtitle={t("refunds.pageSubtitle")}
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-export-csv">{t("refunds.exportCsv")}</button>
          <button onClick={() => setValgtRefusjon(manualPlaceholder, "Ny")} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-manual-refund">{t("refunds.manualRefund")}</button>
        </>
      }
    >
      <HubTabs activeId="ref" tabs={ORDRE_HUB_TABS} />
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">{t("refunds.sectionTitle")}</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-results-summary">
          {refundsQ.isSuccess
            ? t("refunds.summary", { count: items.length, amount: formatNok(totalRefundedOre / 100) })
            : t("refunds.summaryLoading")}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard
          accent={accent}
          label={t("refunds.kpi.open")}
          value={String(openCount)}
          sub={t("refunds.kpi.openSub")}
          delta={t("refunds.kpi.openDelta", { count: doneCount })}
          deltaTone="up"
          icon="↶"
        />
        <KpiCard
          accent={accent}
          label={t("refunds.kpi.totalSelection")}
          value={String(items.length)}
          sub={stats ? t("refunds.kpi.totalSelectionSub", { count: stats.totalCount }) : t("refunds.kpi.dash")}
          delta={frontFilter ? t("refunds.kpi.totalSelectionDelta") : t("refunds.kpi.totalSelectionDeltaAll")}
          deltaTone="neutral"
          icon="✓"
        />
        <KpiCard
          accent={accent}
          label={t("refunds.kpi.amount")}
          value={`${Math.round(totalRefundedOre / 100 / 1000)}k`}
          sub={t("refunds.kpi.amountSub")}
          delta={stats ? t("refunds.kpi.amountDelta", { amount: formatNok(stats.totalOre / 100) }) : t("refunds.kpi.dash")}
          deltaTone="down"
          icon="$"
        />
        <KpiCard
          accent={accent}
          label={t("refunds.kpi.restock")}
          value={String(restockedCount)}
          sub={t("refunds.kpi.restockSub")}
          delta={t("refunds.kpi.restockDelta", { count: items.length - restockedCount })}
          deltaTone="neutral"
          icon="◔"
        />
      </div>

      <AiInsightRow
        items={[
          { tone: openCount > 0 ? "advarsel" : "ok", label: t("refunds.insight.openLabel"),
            text: t("refunds.insight.openText", { count: openCount }),
            sub: openCount > 0 ? t("refunds.insight.openSubAction") : t("refunds.insight.openSubOk"),
            onClick: goto("rapport"), testId: "ai-ref-0" },
          { tone: stats && stats.byReason.fraudulent?.count ? "kritisk" : "advarsel", label: t("refunds.insight.fraudLabel"),
            text: stats?.byReason.fraudulent?.count ? t("refunds.insight.fraudText", { count: stats.byReason.fraudulent.count }) : t("refunds.insight.fraudNone"),
            sub: t("refunds.insight.fraudSub"),
            onClick: goto("svindel"), testId: "ai-ref-1" },
        ]}
      />

      <Card title={t("refunds.filters.title")} subtitle={t("refunds.filters.subtitle")} className="">
        <div className="space-y-3">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1.5">{t("refunds.filters.status")}</div>
            <div className="flex flex-wrap gap-1.5">
              {ALL_STATUSES.map((s) => {
                const on = statusFilter.includes(s);
                return (
                  <button
                    key={s}
                    onClick={() => toggleStatus(s)}
                    className={`text-[11px] px-2 py-1 rounded border ${on ? `${accent.bg} text-white border-transparent` : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                    data-testid={`filter-status-${s}`}
                  >
                    {t(`refunds.status.${s}`)}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1.5">{t("refunds.filters.reason")}</div>
            <div className="flex flex-wrap gap-1.5">
              {ALL_REASONS.map((r) => {
                const on = reasonFilter.includes(r);
                return (
                  <button
                    key={r}
                    onClick={() => toggleReason(r)}
                    className={`text-[11px] px-2 py-1 rounded border ${on ? `${accent.bg} text-white border-transparent` : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                    data-testid={`filter-reason-${r}`}
                  >
                    {t(`refunds.reason.${r}`)}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1.5">{t("refunds.filters.method")}</div>
            <div className="flex flex-wrap gap-1.5">
              {METHOD_CHIPS.map((chip) => {
                const on = methodFilter.includes(chip.key);
                return (
                  <button
                    key={chip.key}
                    onClick={() => toggleMethod(chip.key)}
                    className={`text-[11px] px-2 py-1 rounded border ${on ? `${accent.bg} text-white border-transparent` : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                    data-testid={`filter-method-${chip.key}`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          </div>
          {frontsQ.data && frontsQ.data.length > 1 && (
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1.5">{t("refunds.filters.front")}</div>
              <select
                value={frontFilter}
                onChange={(e) => setFrontFilter(e.target.value)}
                className="text-[12px] border border-slate-200 rounded px-2 py-1"
                data-testid="filter-front"
              >
                <option value="">{t("refunds.filters.allFronts")}</option>
                {frontsQ.data.map((f) => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
              </select>
            </div>
          )}
        </div>
      </Card>

      <div className="grid grid-cols-12 gap-4">
        <Card title={t("refunds.list.title")} subtitle={t("refunds.list.subtitle", { count: items.length })} className="col-span-12">
          {refundsQ.isLoading && <StateNote testId="state-ref-loading">{t("refunds.list.loading")}</StateNote>}
          {refundsQ.isError && <StateNote testId="state-ref-error" tone="warn">{t("refunds.list.error", { message: (refundsQ.error as Error).message })}</StateNote>}
          {refundsQ.isSuccess && items.length === 0 && <AdminEmptyState />}
          {items.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">{t("refunds.list.col.order")}</th>
                  <th className="text-left">{t("refunds.list.col.customer")}</th>
                  <th className="text-left">{t("refunds.list.col.front")}</th>
                  <th className="text-left">{t("refunds.list.col.method")}</th>
                  <th className="text-left">{t("refunds.list.col.reason")}</th>
                  <th className="text-left">{t("refunds.list.col.type")}</th>
                  <th className="text-right">{t("refunds.list.col.amount")}</th>
                  <th className="text-left pl-4">{t("refunds.list.col.status")}</th>
                  <th className="text-right">{t("refunds.list.col.action")}</th>
                </tr>
              </thead>
              <tbody>
                {items.slice(0, 50).map((it) => {
                  const r = it.refund;
                  const m = methodBadge(it);
                  return (
                    <tr key={r.id} className="border-b border-slate-50 last:border-0" data-testid={`row-refusjon-${r.id}`}>
                      <td className="py-2.5 font-mono text-[12px] text-slate-700">{orderRef(it)}</td>
                      <td className="text-slate-800" data-testid={`cell-customer-${r.id}`}>{customerLabel(it)}</td>
                      <td className="text-slate-500 text-[12px]">{it.front?.name || "—"}</td>
                      <td data-testid={`cell-method-${r.id}`}>
                        <span
                          className={`inline-block text-[10.5px] font-medium px-1.5 py-0.5 rounded border ${METHOD_BADGE_CLASS[m.tone]}`}
                          data-testid={`badge-method-${m.tone}-${r.id}`}
                        >
                          {m.label}
                        </span>
                      </td>
                      <td className="text-slate-600 text-[12px]" data-testid={`cell-reason-${r.id}`}>{t(`refunds.reason.${r.reason}`)}</td>
                      <td className="text-slate-500 text-[12px]">{r.type === "full" ? t("refunds.type.full") : t("refunds.type.partial")}</td>
                      <td className="text-right font-semibold tabular-nums" data-testid={`cell-amount-${r.id}`}>
                        {formatNok(Number(r.amountOre || 0) / 100)}
                      </td>
                      <td className="pl-4" data-testid={`cell-status-${r.id}`}>
                        <StatusPill tone={statusTone[r.status]}>{t(`refunds.status.${r.status}`)}</StatusPill>
                      </td>
                      <td className="text-right">
                        <div className="flex justify-end gap-2">
                          {r.status === "open" && (
                            <>
                              <button
                                onClick={() => quickAction(r.id, "approve")}
                                disabled={patchM.isPending}
                                className="text-[11px] text-emerald-700 hover:underline disabled:opacity-50"
                                data-testid={`btn-approve-${r.id}`}
                              >
                                {t("refunds.actions.approve")}
                              </button>
                              <button
                                onClick={() => quickAction(r.id, "reject")}
                                disabled={patchM.isPending}
                                className="text-[11px] text-rose-700 hover:underline disabled:opacity-50"
                                data-testid={`btn-reject-${r.id}`}
                              >
                                {t("refunds.actions.reject")}
                              </button>
                            </>
                          )}
                          {r.status === "approved" && (
                            <button
                              onClick={() => quickAction(r.id, "receive_restock")}
                              disabled={patchM.isPending}
                              className="text-[11px] text-indigo-700 hover:underline disabled:opacity-50"
                              data-testid={`btn-receive-${r.id}`}
                            >
                              {t("refunds.actions.receiveRestock")}
                            </button>
                          )}
                          {r.status === "received" && (
                            <button
                              onClick={() => quickAction(r.id, "mark_done")}
                              disabled={patchM.isPending}
                              className="text-[11px] text-emerald-700 hover:underline disabled:opacity-50"
                              data-testid={`btn-done-${r.id}`}
                            >
                              {t("refunds.actions.markDone")}
                            </button>
                          )}
                          <button
                            onClick={() => setValgtRefusjon({
                              id: r.id,
                              ordre: orderRef(it),
                              kunde: customerLabel(it),
                              belop: `kr ${formatNok(Number(r.amountOre || 0) / 100)}`,
                              orderId: r.orderId || it.order?.id,
                              amountOre: Number(r.amountOre || 0),
                            }, r.id)}
                            className={`text-[11px] ${accent.text} font-medium hover:underline`}
                            data-testid={`btn-vis-${r.id}`}
                          >
                            {t("refunds.actions.show")}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card title={t("refunds.charts.statusTitle")} subtitle={t("refunds.charts.statusSubtitle", { count: items.length })} className="col-span-6">
          {statusBreakdown.length === 0 ? (
            <StateNote testId="state-status-empty">{t("refunds.empty")}</StateNote>
          ) : (
            <div className="flex items-center gap-6">
              <Donut
                value={items.length > 0 ? Math.round(((statusBreakdown.find((x) => x[0] === "done")?.[1] || 0) / items.length) * 100) : 0}
                label={String(items.length)}
                sub={t("refunds.charts.statusDonutSub")}
                color={accent.hex}
              />
              <ul className="flex-1 text-[12px] space-y-2">
                {statusBreakdown.map(([s, n], i) => (
                  <li key={s} className="flex items-center justify-between" data-testid={`legend-status-${i}`}>
                    <span className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full ${accent.bg}`} />{t(`refunds.status.${s}`)}</span>
                    <span className="text-slate-500 tabular-nums">{n}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>

        <Card title={t("refunds.charts.reasonTitle")} subtitle={t("refunds.charts.reasonSubtitle")} className="col-span-6">
          {reasonBars.length === 0 ? (
            <StateNote testId="state-reason-empty">{t("refunds.empty")}</StateNote>
          ) : (
            <>
              <Bars
                data={reasonBars.map(([, n]) => n)}
                color={accent.hex}
                labels={reasonBars.map(([k]) => t(`refunds.reason.${k}`))}
                height={160}
                highlight={0}
              />
              <div className="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-500">
                {t("refunds.charts.topReasonLabel")}<span className="font-semibold text-slate-800">{t("refunds.charts.topReasonValue", { label: t(`refunds.reason.${reasonBars[0][0]}`), count: reasonBars[0][1] })}</span>
              </div>
            </>
          )}
        </Card>
      </div>
    </NerveShell>
    {valgtRefusjon && <RefusjonsWizardOverlay record={valgtRefusjon} onClose={() => setValgtRefusjon(null)} />}
    </>
  );
}
