import { useState } from "react";
import { NerveShell, nettbutikkNav, Card, ACCENTS } from "./_shell";
import { HubTabs, RABATT_HUB_TABS } from "./HubTabs";
import {
  useGiftCards,
  useGiftCardTransactions,
  useGiftCardLiability,
  useGiftCardReminderReport,
  useIssueGiftCard,
  useAdjustGiftCard,
  useSetGiftCardStatus,
  useVoidGiftCard,
  useRefundGiftCard,
  useGiftCardDesigns,
  useFronts,
  type GiftCardRow,
} from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.blue;
// Task #966 — Gavekort-saldo er nå en fane i Rabatter & gavekort-hub-en.
const nav = nettbutikkNav("rabatt");

function formatKr(ore: number): string {
  return `kr ${(ore / 100).toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function StatusPill({ status }: { status: GiftCardRow["status"] }) {
  const colors: Record<string, string> = {
    active: "bg-emerald-100 text-emerald-800",
    blocked: "bg-rose-100 text-rose-800",
    exhausted: "bg-slate-100 text-slate-600",
    expired: "bg-amber-100 text-amber-800",
    voided: "bg-zinc-200 text-zinc-700 line-through",
  };
  return (
    <span className={`text-[11px] px-2 py-0.5 rounded ${colors[status] ?? "bg-slate-100"}`} data-testid={`status-${status}`}>
      {status}
    </span>
  );
}

export default function GavekortAdministrasjon() {
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [search, setSearch] = useState<string>("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [issueOpen, setIssueOpen] = useState(false);

  const cardsQ = useGiftCards({ status: statusFilter || undefined, search: search || undefined });
  const txQ = useGiftCardTransactions(selectedId);
  const liabilityQ = useGiftCardLiability();
  const reminderReportQ = useGiftCardReminderReport();
  const frontsListQ = useFronts();
  const issueMut = useIssueGiftCard();
  const adjustMut = useAdjustGiftCard();
  const statusMut = useSetGiftCardStatus();
  const voidMut = useVoidGiftCard();
  const refundMut = useRefundGiftCard();

  const cards = cardsQ.data?.rows ?? [];
  const liability = liabilityQ.data?.rows ?? [];
  const totalOutstanding = liability.reduce((s, r) => s + Number(r.outstandingBalanceOre || 0), 0);
  // Task #926 — siste auto-utløp-kjøring (timestamp + antall + trigger).
  const lastAutoExpiryRun = liabilityQ.data?.lastAutoExpiryRun ?? null;
  const lastAutoExpiryLabel = lastAutoExpiryRun
    ? (() => {
        const when = new Date(lastAutoExpiryRun.finishedAt ?? lastAutoExpiryRun.startedAt)
          .toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" });
        const triggerLabel =
          lastAutoExpiryRun.trigger === "scheduler"
            ? "scheduler"
            : lastAutoExpiryRun.trigger === "liability_report"
              ? t("gavekortAdministrasjon:manuellRapportAapning")
              : "manuell";
        return  t("gavekortAdministrasjon:sistAutoUtloepWhenLastautoexpiryrun", { triggerLabel: triggerLabel });
      })()
    : t("gavekortAdministrasjon:sistAutoUtloepIngenKjoering");

  return (
    <NerveShell
      brand="Nettbutikk"
      productName="Nettbutikk"
      pageCrumbs={["Nettbutikk", "Rabatter & gavekort", "Gavekort-saldo"]}
      pageTitle="Gavekort-saldo"
      pageSubtitle={t("gavekortAdministrasjon:multiFrontGavekortUtstedelseSaldo")}
      nav={nav}
      accent={accent}
      activeHub="nettbutikk"
      headerActions={
        <button
          onClick={() => setIssueOpen(true)}
          className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`}
          data-testid="button-issue-gift-card"
        >+ Utsted kort</button>
      }
    >
      <HubTabs activeId="gavekort-saldo" tabs={RABATT_HUB_TABS} />
      <div className="px-6 py-6 space-y-6" data-testid="page-gavekort-saldo">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card title={t("gavekortAdministrasjon:utestaaendeSaldo")} subtitle="Sum aktive + sperrede kort">
            <div className="text-2xl font-semibold" data-testid="text-outstanding-total">
              {formatKr(totalOutstanding)}
            </div>
          </Card>
          <Card title={t("gavekortAdministrasjon:antallKortIPortefoeljen")}>
            <div className="text-2xl font-semibold" data-testid="text-card-total">
              {cardsQ.data?.total ?? 0}
            </div>
          </Card>
          <Card title="Liability pr utstedende front">
            <div
              className="text-[11px] text-slate-500 mb-2 border-l-2 border-amber-300 pl-2"
              data-testid="text-last-auto-expiry-run"
            >
              {lastAutoExpiryLabel}
            </div>
            <div className="space-y-1 text-[12px]">
              {liability.length === 0 ? (
                <div className="text-slate-500">Ingen aktive kort.</div>
              ) : liability.map((r) => (
                <div key={r.frontId ?? "null"} className="flex justify-between" data-testid={`row-liability-${r.frontId ?? "null"}`}>
                  <span className="font-mono">{r.frontId ?? "(ingen front)"}</span>
                  <span>{formatKr(Number(r.outstandingBalanceOre || 0))} ({r.cardCount})</span>
                </div>
              ))}
            </div>
          </Card>
        </div>

        <ReminderReport
          report={reminderReportQ.data}
          isLoading={reminderReportQ.isLoading}
          fronts={frontsListQ.data ?? []}
        />

        <Card title="Kort">
          <div className="flex gap-2 mb-3">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("gavekortAdministrasjon:soekPaaKodeGcXxxx")}
              className="text-[12px] border border-slate-300 rounded px-2 py-1 flex-1"
              data-testid="input-search-cards"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="text-[12px] border border-slate-300 rounded px-2 py-1"
              data-testid="select-status-filter"
            >
              <option value="">Alle statuser</option>
              <option value="active">active</option>
              <option value="blocked">blocked</option>
              <option value="exhausted">exhausted</option>
              <option value="expired">expired</option>
              <option value="voided">voided</option>
            </select>
          </div>
          <table className="w-full text-[12px]">
            <thead className="text-left text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-1">Kode</th>
                <th>Status</th>
                <th>Initial</th>
                <th>Saldo</th>
                <th>Mottaker</th>
                <th>Utstedt</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {cards.map((c) => (
                <tr key={c.id} className="border-b border-slate-100" data-testid={`row-card-${c.id}`}>
                  <td className="py-1 font-mono" data-testid={`text-code-${c.id}`}>{c.code}</td>
                  <td><StatusPill status={c.status} /></td>
                  <td>{formatKr(c.initialBalanceOre)}</td>
                  <td data-testid={`text-balance-${c.id}`}>{formatKr(c.currentBalanceOre)}</td>
                  <td>{c.recipientEmail ?? c.recipientName ?? "-"}</td>
                  <td>{new Date(c.createdAt).toLocaleDateString("nb-NO")}</td>
                  <td className="text-right space-x-2">
                    <button
                      onClick={() => setSelectedId(c.id)}
                      className="text-blue-700 hover:underline"
                      data-testid={`button-view-${c.id}`}
                    >Vis</button>
                    {c.status === "active" ? (
                      <button
                        onClick={() => {
                          if (!confirm(`Sperre kort ${c.code}?`)) return;
                          statusMut.mutate({ id: c.id, status: "blocked", note: "Sperret av admin" });
                        }}
                        className="text-rose-600 hover:underline"
                        data-testid={`button-block-${c.id}`}
                      >Sperr</button>
                    ) : c.status === "blocked" ? (
                      <button
                        onClick={() => statusMut.mutate({ id: c.id, status: "active", note: "Aktivert av admin" })}
                        className="text-emerald-600 hover:underline"
                        data-testid={`button-unblock-${c.id}`}
                      >Aktiver</button>
                    ) : null}
                    {c.status !== "voided" && (
                      <button
                        onClick={() => {
                          const note = prompt(`Annullere kort ${c.code}? Dette nullstiller saldoen og kan ikke angres. Skriv begrunnelse:`);
                          if (!note || !note.trim()) return;
                          voidMut.mutate({ id: c.id, note: note.trim() });
                        }}
                        className="text-zinc-600 hover:underline"
                        data-testid={`button-void-${c.id}`}
                      >Annullér</button>
                    )}
                    {c.status !== "voided" && (
                      <button
                        onClick={() => {
                          const v = prompt( t("gavekortAdministrasjon:refunderePaaKortCcodeKr", { ccode: c.code }));
                          if (!v) return;
                          const ore = Math.round(parseFloat(v) * 100);
                          if (!Number.isFinite(ore) || ore <= 0) return alert(t("gavekortAdministrasjon:ugyldigBeloep"));
                          const note = prompt(t("gavekortAdministrasjon:notatPaakrevdForRevisjonsSpor")) ?? "";
                          if (!note.trim()) return alert(t("gavekortAdministrasjon:notatErPaakrevd"));
                          refundMut.mutate({ id: c.id, amountOre: ore, note: note.trim() });
                        }}
                        className="text-amber-700 hover:underline"
                        data-testid={`button-refund-${c.id}`}
                      >Refundér</button>
                    )}
                  </td>
                </tr>
              ))}
              {cards.length === 0 && (
                <tr><td colSpan={7} className="py-4 text-center text-slate-500" data-testid="text-empty-cards">Ingen kort funnet.</td></tr>
              )}
            </tbody>
          </table>
        </Card>

        {selectedId && (
          <Card title="Transaksjoner" subtitle={`Kort ${selectedId}`}>
            <button
              onClick={() => setSelectedId(null)}
              className="text-[11px] text-slate-500 mb-2"
              data-testid="button-close-tx"
            >× Lukk</button>
            <table className="w-full text-[12px]">
              <thead className="text-left text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-1">Tid</th>
                  <th>Type</th>
                  <th>{t("gavekortAdministrasjon:beloep")}</th>
                  <th>Saldo etter</th>
                  <th>Notat</th>
                </tr>
              </thead>
              <tbody>
                {(txQ.data?.rows ?? []).map((t) => (
                  <tr key={t.id} className="border-b border-slate-100" data-testid={`row-tx-${t.id}`}>
                    <td className="py-1">{new Date(t.createdAt).toLocaleString("nb-NO")}</td>
                    <td><span className="font-mono">{t.kind}</span></td>
                    <td>{formatKr(t.amountOre)}</td>
                    <td>{formatKr(t.balanceAfterOre)}</td>
                    <td className="text-slate-500">{t.note ?? "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-3 flex gap-2">
              <button
                onClick={() => {
                  const v = prompt(t("gavekortAdministrasjon:justerSaldoMedOereKan"));
                  if (!v) return;
                  const delta = parseInt(v, 10);
                  if (!Number.isFinite(delta) || delta === 0) return alert("Ugyldig delta");
                  const note = prompt(t("gavekortAdministrasjon:notatPaakrevdForRevisjonsSpor")) ?? "";
                  adjustMut.mutate({ id: selectedId, deltaOre: delta, note });
                }}
                className="text-[11px] border border-slate-300 rounded px-2 py-1"
                data-testid="button-adjust-balance"
              >Juster saldo manuelt</button>
            </div>
          </Card>
        )}

        {issueOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" data-testid="modal-issue-card">
            <div className="bg-white rounded-md p-6 w-[420px] space-y-3">
              <h3 className="font-semibold">Utsted nytt gavekort</h3>
              <IssueForm
                onCancel={() => setIssueOpen(false)}
                onSubmit={(body) => {
                  issueMut.mutate(body, {
                    onSuccess: () => { setIssueOpen(false); },
                  });
                }}
                pending={issueMut.isPending}
              />
            </div>
          </div>
        )}
      </div>
    </NerveShell>
  );
}

// Task #947 — Påminnelses-rapport. Viser per terskel (30/7d) hvor mange
// utløp-påminnelser som ble sendt, åpnet og brukt før utløp. Tillater
// filtrering pr front slik at eier kan vurdere om en gitt terskel faktisk
// driver konvertering på akkurat den butikken.
function ReminderReport({
  report,
  isLoading,
  fronts,
}: {
  report: import("@/hooks/useAdminApi").GiftCardReminderReport | undefined;
  isLoading: boolean;
  fronts: Array<{ id: string; name: string }>;
}) {
  const [frontFilter, setFrontFilter] = useState<string>("");
  // Hent på nytt med filter (super-admin har lov til å filtrere; front-
  // bundne admins får uansett kun egen front fra serveren).
  const filteredQ = useGiftCardReminderReport({ frontId: frontFilter || undefined });
  const data = frontFilter ? filteredQ.data : report;
  const loading = frontFilter ? filteredQ.isLoading : isLoading;

  const fmtPct = (v: number) => `${(v * 100).toFixed(1)} %`;
  // Task #1445 — Vis kr-beløp pr terskel. Beløp kommer i øre fra serveren.
  const fmtKr = (ore: number) => {
    const kr = ore / 100;
    return `kr ${kr.toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };
  const fmtRoi = (roi: number | null) => {
    if (roi === null || !Number.isFinite(roi)) return "—";
    const sign = roi > 0 ? "+" : "";
    return `${sign}${(roi * 100).toFixed(0)} %`;
  };
  const fmtBreakEven = (n: number | null) => {
    if (n === null || !Number.isFinite(n)) return "—";
    return n.toFixed(1);
  };
  const frontName = (id: string | null) => {
    if (!id) return "(ingen front)";
    return fronts.find((f) => f.id === id)?.name ?? id;
  };

  return (
    <Card
      title={t("gavekortAdministrasjon:paaminnelsesRapport")}
      subtitle="Konvertering pr terskel: ble kortet faktisk brukt etter at vi sendte varselet?"
    >
      <div className="flex items-center gap-2 mb-3 text-[12px]">
        <label className="text-slate-600">Filtrér front:</label>
        <select
          value={frontFilter}
          onChange={(e) => setFrontFilter(e.target.value)}
          className="border border-slate-300 rounded px-2 py-1"
          data-testid="select-reminder-front-filter"
        >
          <option value="">Alle fronter</option>
          {fronts.map((f) => (
            <option key={f.id} value={f.id}>{f.name}</option>
          ))}
        </select>
        {data?.frontFilter && (
          <span className="text-slate-500" data-testid="text-reminder-active-front">
            (viser kun front: {frontName(data.frontFilter)})
          </span>
        )}
      </div>

      {data?.economics && (
        <div className="text-[11px] text-slate-500 mb-2" data-testid="text-reminder-econ-config">
          Estimert e-post-kostnad: {fmtKr(data.economics.costPerEmailOre)} pr utsending
          {t("gavekortAdministrasjon:resendProKostnad")}{" "}
          <code>gift_card_reminder_economics</code>.
        </div>
      )}

      {loading ? (
        <div className="text-slate-500 text-[12px]" data-testid="text-reminder-loading">Laster…</div>
      ) : !data || data.byThreshold.length === 0 ? (
        <div className="text-slate-500 text-[12px]" data-testid="text-reminder-empty">
          {t("gavekortAdministrasjon:ingenUtsendtePaaminnelserEnnaaTallene")}
        </div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]" data-testid="table-reminder-summary">
              <thead className="text-left text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-1">Terskel</th>
                  <th className="text-right">Sendt</th>
                  <th className="text-right">Levert</th>
                  <th className="text-right">{t("gavekortAdministrasjon:aapnet")}</th>
                  <th className="text-right">{t("gavekortAdministrasjon:aapneRate")}</th>
                  <th className="text-right">{t("gavekortAdministrasjon:bruktFoerUtloep")}</th>
                  <th className="text-right">Konvertering</th>
                  <th className="text-right">Bounced</th>
                  <th className="text-right">Kostnad</th>
                  <th className="text-right">Inntekt vunnet</th>
                  <th className="text-right">Kost / konv.</th>
                  <th className="text-right">ROI</th>
                  <th className="text-right">Break-even</th>
                </tr>
              </thead>
              <tbody>
                {data.byThreshold.map((t) => {
                  const profitable = t.profitOre > 0;
                  const losing = t.sent > 0 && t.profitOre < 0;
                  return (
                  <tr
                    key={t.thresholdDays}
                    className="border-b border-slate-100"
                    data-testid={`row-reminder-summary-${t.thresholdDays}`}
                  >
                    <td className="py-1 font-medium">{t.thresholdDays} {tFn("gavekortAdministrasjon:dagerFoerUtloep")}</td>
                    <td className="text-right" data-testid={`text-reminder-sent-${t.thresholdDays}`}>{t.sent}</td>
                    <td className="text-right">{t.delivered}</td>
                    <td className="text-right" data-testid={`text-reminder-opened-${t.thresholdDays}`}>{t.opened}</td>
                    <td className="text-right">{fmtPct(t.openRate)}</td>
                    <td className="text-right" data-testid={`text-reminder-used-${t.thresholdDays}`}>{t.usedBeforeExpiry}</td>
                    <td className="text-right font-semibold" data-testid={`text-reminder-conversion-${t.thresholdDays}`}>
                      {fmtPct(t.conversionRate)}
                    </td>
                    <td className="text-right text-rose-600">{t.bounced}</td>
                    <td className="text-right" data-testid={`text-reminder-cost-${t.thresholdDays}`}>
                      {fmtKr(t.costOre)}
                    </td>
                    <td className="text-right" data-testid={`text-reminder-revenue-${t.thresholdDays}`}>
                      {fmtKr(t.revenueOre)}
                    </td>
                    <td className="text-right" data-testid={`text-reminder-cost-per-conversion-${t.thresholdDays}`}>
                      {t.costPerConversionOre === null ? "—" : fmtKr(t.costPerConversionOre)}
                    </td>
                    <td
                      className={`text-right font-semibold ${
                        profitable ? "text-emerald-600" : losing ? "text-rose-600" : ""
                      }`}
                      data-testid={`text-reminder-roi-${t.thresholdDays}`}
                    >
                      {fmtRoi(t.roi)}
                    </td>
                    <td className="text-right" data-testid={`text-reminder-break-even-${t.thresholdDays}`}>
                      {fmtBreakEven(t.breakEvenConversions)}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {!data.frontFilter && data.byThresholdAndFront.length > 0 && (
            <details className="mt-4 text-[12px]" data-testid="details-reminder-by-front">
              <summary className="cursor-pointer text-slate-600 select-none">
                Vis fordeling pr front ({data.byThresholdAndFront.length} kombinasjoner)
              </summary>
              <table className="w-full mt-2">
                <thead className="text-left text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-1">Front</th>
                    <th className="text-right">Terskel</th>
                    <th className="text-right">Sendt</th>
                    <th className="text-right">{t("gavekortAdministrasjon:aapnet")}</th>
                    <th className="text-right">Brukt</th>
                    <th className="text-right">Konvertering</th>
                    <th className="text-right">Kostnad</th>
                    <th className="text-right">Inntekt</th>
                    <th className="text-right">ROI</th>
                  </tr>
                </thead>
                <tbody>
                  {data.byThresholdAndFront.map((r) => {
                    const profitable = r.profitOre > 0;
                    const losing = r.sent > 0 && r.profitOre < 0;
                    return (
                    <tr
                      key={`${r.frontId ?? "null"}-${r.thresholdDays}`}
                      className="border-b border-slate-100"
                      data-testid={`row-reminder-front-${r.frontId ?? "null"}-${r.thresholdDays}`}
                    >
                      <td className="py-1 font-mono">{frontName(r.frontId)}</td>
                      <td className="text-right">{r.thresholdDays}d</td>
                      <td className="text-right">{r.sent}</td>
                      <td className="text-right">{r.opened}</td>
                      <td className="text-right">{r.usedBeforeExpiry}</td>
                      <td className="text-right font-semibold">{fmtPct(r.conversionRate)}</td>
                      <td className="text-right" data-testid={`text-reminder-front-cost-${r.frontId ?? "null"}-${r.thresholdDays}`}>
                        {fmtKr(r.costOre)}
                      </td>
                      <td className="text-right" data-testid={`text-reminder-front-revenue-${r.frontId ?? "null"}-${r.thresholdDays}`}>
                        {fmtKr(r.revenueOre)}
                      </td>
                      <td
                        className={`text-right font-semibold ${
                          profitable ? "text-emerald-600" : losing ? "text-rose-600" : ""
                        }`}
                        data-testid={`text-reminder-front-roi-${r.frontId ?? "null"}-${r.thresholdDays}`}
                      >
                        {fmtRoi(r.roi)}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </details>
          )}
        </>
      )}
    </Card>
  );
}

function IssueForm({
  onSubmit,
  onCancel,
  pending,
}: {
  onSubmit: (body: {
    amountOre: number;
    recipientEmail?: string | null;
    recipientName?: string | null;
    note?: string | null;
    expiresAt?: string | null;
    frontScope?: "global" | "fronts";
    frontIds?: string[];
    designId?: string | null;
  }) => void;
  onCancel: () => void;
  pending: boolean;
}) {
  const [amountKr, setAmountKr] = useState<string>("500");
  const [email, setEmail] = useState<string>("");
  const [name, setName] = useState<string>("");
  const [note, setNote] = useState<string>("");
  const [scope, setScope] = useState<"global" | "fronts">("global");
  const [selectedFronts, setSelectedFronts] = useState<string[]>([]);
  const [expiresAt, setExpiresAt] = useState<string>("");
  const [designId, setDesignId] = useState<string>("");

  const designsQ = useGiftCardDesigns({ page: 1 });
  const frontsQ = useFronts();
  const designs = designsQ.data?.rows ?? [];
  const fronts = frontsQ.data ?? [];

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const ore = Math.round(parseFloat(amountKr) * 100);
        if (!Number.isFinite(ore) || ore <= 0) {
          alert(t("gavekortAdministrasjon:beloepMaaVaereStoerreEnn"));
          return;
        }
        if (scope === "fronts" && selectedFronts.length === 0) {
          alert(t("gavekortAdministrasjon:velgMinstNFrontNaar"));
          return;
        }
        let expiresIso: string | null = null;
        if (expiresAt) {
          const d = new Date(expiresAt);
          if (Number.isNaN(d.getTime())) { alert(t("gavekortAdministrasjon:ugyldigUtloepsdato")); return; }
          expiresIso = d.toISOString();
        }
        onSubmit({
          amountOre: ore,
          recipientEmail: email || null,
          recipientName: name || null,
          note: note || null,
          expiresAt: expiresIso,
          frontScope: scope,
          frontIds: scope === "fronts" ? selectedFronts : undefined,
          designId: designId || null,
        });
      }}
      className="space-y-2 text-[12px]"
    >
      <label className="block">
        <span className="text-slate-600">{t("gavekortAdministrasjon:beloepKr")}</span>
        <input
          value={amountKr}
          onChange={(e) => setAmountKr(e.target.value)}
          type="number"
          min={1}
          step="0.01"
          className="w-full border border-slate-300 rounded px-2 py-1 mt-1"
          data-testid="input-amount-kr"
        />
      </label>
      <label className="block">
        <span className="text-slate-600">Mottaker e-post (valgfritt)</span>
        <input
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          type="email"
          className="w-full border border-slate-300 rounded px-2 py-1 mt-1"
          data-testid="input-recipient-email"
        />
      </label>
      <label className="block">
        <span className="text-slate-600">Mottakers navn (valgfritt)</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-full border border-slate-300 rounded px-2 py-1 mt-1"
          data-testid="input-recipient-name"
        />
      </label>
      <label className="block">
        <span className="text-slate-600">{t("gavekortAdministrasjon:utloepsdatoValgfrittDefault12Mnd")}</span>
        <input
          value={expiresAt}
          onChange={(e) => setExpiresAt(e.target.value)}
          type="date"
          className="w-full border border-slate-300 rounded px-2 py-1 mt-1"
          data-testid="input-expires-at"
        />
      </label>
      <label className="block">
        <span className="text-slate-600">Design (valgfritt)</span>
        <select
          value={designId}
          onChange={(e) => setDesignId(e.target.value)}
          className="w-full border border-slate-300 rounded px-2 py-1 mt-1"
          data-testid="select-design"
        >
          <option value="">(ingen)</option>
          {designs.map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="text-slate-600">Front-scope</span>
        <select
          value={scope}
          onChange={(e) => setScope(e.target.value as "global" | "fronts")}
          className="w-full border border-slate-300 rounded px-2 py-1 mt-1"
          data-testid="select-front-scope"
        >
          <option value="global">Global (alle fronter)</option>
          <option value="fronts">Begrenset til valgte fronter</option>
        </select>
      </label>
      {scope === "fronts" && (
        <div data-testid="group-front-ids">
          <span className="text-slate-600">{t("gavekortAdministrasjon:velgFronter")}</span>
          <div className="border border-slate-300 rounded p-2 mt-1 max-h-32 overflow-y-auto space-y-1">
            {fronts.length === 0 ? (
              <div className="text-slate-500 text-[11px]">Ingen fronter tilgjengelige.</div>
            ) : fronts.map((f) => (
              <label key={f.id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={selectedFronts.includes(f.id)}
                  onChange={(e) => {
                    setSelectedFronts((prev) =>
                      e.target.checked ? [...prev, f.id] : prev.filter((x) => x !== f.id),
                    );
                  }}
                  data-testid={`checkbox-front-${f.id}`}
                />
                <span>{f.name}</span>
              </label>
            ))}
          </div>
        </div>
      )}
      <label className="block">
        <span className="text-slate-600">Notat</span>
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="w-full border border-slate-300 rounded px-2 py-1 mt-1"
          data-testid="input-note"
        />
      </label>
      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onCancel} className="text-[12px] px-3 py-1 border border-slate-300 rounded" data-testid="button-cancel-issue">{t("gavekortAdministrasjon:avbryt")}<//button>
        <button type="submit" disabled={pending} className="text-[12px] px-3 py-1 bg-blue-600 text-white rounded disabled:opacity-50" data-testid="button-submit-issue">
          {pending ? "Utsteder…" : "Utsted"}
        </button>
      </div>
    </form>
  );
}
