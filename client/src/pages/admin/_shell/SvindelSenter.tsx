import { useMemo, useState } from "react";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, StatusPill, ACCENTS, useNerveNavSelect } from "./_shell";
import { HubTabs, SVINDEL_HUB_TABS } from "./HubTabs";
import {
  useFraudHighRisk, useFraudProfiles, useOrders, useOrderStats,
  formatNok, formatOreAsKr, formatRelative,
  useFraudDecision, useTrackingQueue, useTrackingBulkAction, useTrackingRowAction, useFraudConfig, useUpdateFraudConfig, useFraudKpi, useDiscardedTracking,
  type FraudOrder, type OrderRow,
} from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.blue;
const nav = nettbutikkNav("svindel");

const riskStatusTone: Record<string, "info" | "warn" | "crit" | "ok" | "neutral"> = {
  fraud_held:  "warn",
  blocked:     "crit",
  cancelled:   "neutral",
  completed:   "ok",
  pending:     "info",
  woo_pending: "info",
};

function recommendation(score: number | null): { label: "Avvis" | "Tillat" | "Eskaler"; chip: string } {
  if ((score || 0) >= 85) return { label: "Avvis",   chip: "bg-rose-50 text-rose-700" };
  if ((score || 0) >= 60) return { label: "Eskaler", chip: "bg-amber-50 text-amber-700" };
  return { label: "Tillat", chip: "bg-emerald-50 text-emerald-700" };
}

function scoreColor(score: number): string {
  if (score >= 85) return "#E11D48";
  if (score >= 70) return "#F59E0B";
  return "#10B981";
}

function StateNote({ children, testId, tone = "info" }: { children: React.ReactNode; testId: string; tone?: "info" | "warn" }) {
  const cls = tone === "warn"
    ? "bg-amber-50 border-amber-200 text-amber-800"
    : "bg-slate-50 border-slate-100 text-slate-500";
  return <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>{children}</div>;
}

function ordreLabel(o: { firstName: string | null; lastName: string | null; phone?: string | null }): string {
  const fn = (o.firstName || "").trim();
  const ln = (o.lastName || "").trim();
  return `${fn} ${ln}`.trim() || (o.phone ?? "—");
}

function flagsToList(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    if (Array.isArray(v)) return v.map(String).slice(0, 4);
    if (typeof v === "object" && v !== null) return Object.keys(v).slice(0, 4);
  } catch {
    /* fall through */
  }
  return raw.split(/[,;]/).map((s) => s.trim()).filter(Boolean).slice(0, 4);
}

function ToggleRow({ label, sub, on, testId, onToggle, disabled }: { label: string; sub: string; on: boolean; testId: string; onToggle?: () => void; disabled?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2.5 border-b border-slate-50 last:border-0" data-testid={testId}>
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-slate-800 leading-snug">{label}</div>
        <div className="text-[11px] text-slate-500 mt-0.5">{sub}</div>
      </div>
      <button
        type="button"
        className={`relative shrink-0 w-9 h-5 rounded-full transition ${on ? accent.bg : "bg-slate-200"} ${disabled ? "opacity-50 cursor-not-allowed" : ""}`}
        data-testid={`toggle-${testId}`}
        aria-pressed={on}
        disabled={disabled}
        onClick={onToggle}
      >
        <span className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
      </button>
    </div>
  );
}

export default function SvindelSenter() {
  const { t } = useTranslation();
  const fraudQ = useFraudHighRisk({ minScore: 50 });
  const profilesQ = useFraudProfiles();
  const ordersQ = useOrders({ limit: 200 });
  const statsQ = useOrderStats(30);
  const kpisQ = useFraudFirewallKpis();

  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

  const fraud = fraudQ.data || [];
  const profiles = profilesQ.data || [];
  const orders = ordersQ.data || [];
  const stats = statsQ.data;
  const kpis = kpisQ.data?.kpis;

  const decision = useFraudDecision();

  const blocked7d = useMemo(() => {
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    return orders.filter((o) => ["fraud_held", "failed", "cancelled"].includes(o.status) && new Date(o.createdAt).getTime() >= cutoff).length;
  }, [orders]);

  const reviewed = useMemo(() => fraud.filter((f) => f.fraudReviewed).length, [fraud]);

  const cityCount = useMemo(() => {
    const m = new Map<string, { ordre: number; total: number }>();
    for (const f of fraud) {
      const k = f.city || "Ukjent";
      const cur = m.get(k) || { ordre: 0, total: 0 };
      cur.ordre += 1;
      cur.total += Number(f.orderValue || 0);
      m.set(k, cur);
    }
    return Array.from(m.entries()).sort((a, b) => b[1].ordre - a[1].ordre).slice(0, 4);
  }, [fraud]);

  const ipCount = useMemo(() => {
    const m = new Map<string, { ordre: number; total: number }>();
    for (const f of fraud) {
      if (!f.ipAddress) continue;
      const cur = m.get(f.ipAddress) || { ordre: 0, total: 0 };
      cur.ordre += 1;
      cur.total += Number(f.orderValue || 0);
      m.set(f.ipAddress, cur);
    }
    return Array.from(m.entries()).filter(([, v]) => v.ordre > 1).sort((a, b) => b[1].ordre - a[1].ordre).slice(0, 4);
  }, [fraud]);

  const fraudHeldOrders = useMemo(() => fraud.filter((o) => o.status === "fraud_held"), [fraud]);

  const handleDecision = (orderId: string, action: "approve" | "reject" | "escalate") => () => {
    decision.mutate({ orderId, action });
  };

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Svindel & risiko", "Svindel-senter"]}
      pageTitle="Svindel-senter"
      pageSubtitle={"AI-risiko-scoring av ordre, mønster-deteksjon og chargeback-håndtering"}
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <a
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
            href="/api/admin/fraud/export.csv?days=30"
            data-testid="btn-export-rapport"
            download
          >
            {"⊕ Eksporter rapport"}
          </a>
          <button
            type="button"
            className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`}
            data-testid="btn-ny-regel"
            onClick={() => {
              if (!configQ.isSuccess) return;
              const label = window.prompt(t("svindelSenter.nyRegelLabelPrompt"));
              if (!label) return;
              const description = window.prompt(t("svindelSenter.nyRegelBeskrivelsePrompt")) || "";
              const id = `custom_${Date.now()}`;
              const order = configQ.data.rules.length;
              const rules = [...configQ.data.rules, { id, label, description, isActive: true, order }];
              updateConfigMut.mutate({ rules });
            }}
          >
            + {t("svindelSenter.nyRegel")}
          </button>
        </>
      }
    >
      <HubTabs activeId="svindel" tabs={SVINDEL_HUB_TABS} />
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Svindel-senter</div>
        <div className="text-sm text-slate-500 mt-0.5">
          {fraudQ.isSuccess
            ? t("svindelSenter.fraudLengthHoeyRisikoOrdre", { profileslength: profiles.length })
            : "Henter risiko-data…"}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label={"HØY-RISIKO-ORDRE"} value={fraudQ.isSuccess ? String(fraud.length) : "—"} sub={"score ≥ 50"} delta={t("svindelSenter.reviewedSjekket", { count: reviewed })} deltaTone="up" icon="◔" />
        <KpiCard accent={accent} label="TRACKING I KØ" value={kpis ? String(kpis.queued) : "—"} sub="venter admin-godkjenning" delta={kpis ? `${kpis.discarded7d} forkastet 7d` : "—"} deltaTone="down" icon="!" />
        <KpiCard accent={accent} label="FRAUD_HELD 30d" value={kpis ? String(kpis.fraudHeld30d) : (ordersQ.isSuccess ? String(fraudHeldOrders.length) : "—")} sub="venter manuell" delta={kpis ? `FP-rate ${kpis.falsePositiveRatePct}%` : "—"} deltaTone="neutral" icon="$" />
        <KpiCard accent={accent} label="ADMIN-VEDTAK 30d" value={kpis ? String(kpis.decisions30d.approves + kpis.decisions30d.rejects + kpis.decisions30d.escalates) : "—"} sub={kpis ? `${kpis.decisions30d.approves} tillat · ${kpis.decisions30d.rejects} avvis` : "—"} delta={kpis ? `${kpis.decisions30d.escalates} eskalert` : "—"} deltaTone="neutral" icon="◇" />
      </div>

      {kpiQ.isSuccess && kpiQ.data.sparkline.length > 0 && (
        <Card title={t("svindelSenter.sparklinePending")} subtitle="queued vs discarded · 14 d" className="col-span-12">
          <LineChart
            series={kpiQ.data.sparkline.map((p) => p.queued)}
            previousSeries={kpiQ.data.sparkline.map((p) => p.discarded)}
            labels={kpiQ.data.sparkline.map((p) => new Date(p.d).toLocaleDateString("no-NO", { day: "2-digit", month: "2-digit" }))}
            color={accent.hex}
            previousColor="#f43f5e"
            height={80}
          />
        </Card>
      )}

      {actionMsg && (
        <div
          className={`text-[12px] px-3 py-2 rounded ${actionMsg.kind === "ok" ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}
          data-testid="state-action-msg"
        >
          {actionMsg.text}
        </div>
      )}

      <AiInsightRow
        items={[
          { tone: ipCount.length > 0 ? "kritisk" : "advarsel", label: "IP-MØNSTER",
            text: ipCount.length > 0 ? `${ipCount[0][0]} har ${ipCount[0][1].ordre} høy-risiko-ordre` : "Ingen IP-mønstre detektert i utvalget",
            sub: ipCount.length > 0 ? `Total: ${formatOreAsKr(ipCount[0][1].total)} — vurder auto-blokkering.` : "Mønstre vises når flere risiko-ordre deler IP.",
            onClick: goto("ordre"), testId: "ai-svindel-0" },
          { tone: kpis && kpis.falsePositiveRatePct > 30 ? "kritisk" : "advarsel", label: "FALSK-POSITIV-RATE",
            text: kpis ? `${kpis.falsePositiveRatePct}% av admin-vedtak er Tillat` : "Henter…",
            sub: kpis && kpis.falsePositiveRatePct > 30 ? "Vurder å heve review-bandet i terskel-konfig." : "Sunn rate er 5–25 %.",
            onClick: goto("rapport"), testId: "ai-svindel-1" },
          { tone: fraud.length > 0 ? "mulighet" : "advarsel", label: "MULIGHET",
            text: fraud.length > 0 ? `${fraud.length} høy-risiko-saker venter avklaring` : "Ingen høy-risiko-saker akkurat nå",
            sub: "Sett en intern SLA på 4 timer for manuell sjekk.",
            onClick: goto("kunder"), testId: "ai-svindel-2" },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Risiko-kø" subtitle={t("svindelSenter.fraudlengthHoeyRisikoOrdreSortert", { fraudlength: fraud.length })} className="col-span-7">
          {fraudQ.isLoading && <StateNote testId="state-fraud-loading">Henter risiko-data…</StateNote>}
          {fraudQ.isError && <StateNote testId="state-fraud-error" tone="warn">Feil: {(fraudQ.error as Error).message}</StateNote>}
          {fraudQ.isSuccess && fraud.length === 0 && <StateNote testId="state-fraud-empty">Ingen ordre over score-terskel.</StateNote>}
          {fraud.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Ordre</th>
                  <th className="text-left">Tid</th>
                  <th className="text-left">Kunde</th>
                  <th className="text-right">Beløp</th>
                  <th className="text-left pl-3">Risiko</th>
                  <th className="text-left pl-3">Flagg</th>
                  <th className="text-left pl-3">Status</th>
                  <th className="text-left pl-3">AI</th>
                  <th className="text-right">Handling</th>
                </tr>
              </thead>
              <tbody>
                {fraud.slice(0, 12).map((r) => {
                  const rec = recommendation(r.fraudScore);
                  const flags = flagsToList(r.fraudFlags);
                  const score = r.fraudScore || 0;
                  return (
                    <tr key={r.id} className="border-b border-slate-50 last:border-0 align-top" data-testid={`row-risk-${r.id}`}>
                      <td className="py-2.5 font-mono text-[12px] text-slate-700">{r.id.slice(0, 8)}</td>
                      <td className="text-slate-500 text-xs">{formatRelative(r.createdAt)}</td>
                      <td className="text-slate-800">{ordreLabel(r)}</td>
                      <td className="text-right font-semibold tabular-nums">{formatOreAsKr(Number(r.orderValue || 0))}</td>
                      <td className="pl-3 min-w-[110px]">
                        <div className="flex items-center gap-2">
                          <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div className="h-full rounded-full" style={{ width: `${Math.min(100, score)}%`, background: scoreColor(score) }} />
                          </div>
                          <span className="text-[11px] font-semibold tabular-nums" style={{ color: scoreColor(score) }}>{score}</span>
                        </div>
                      </td>
                      <td className="pl-3">
                        <div className="flex flex-wrap gap-1 max-w-[180px]">
                          {flags.length === 0 ? <span className="text-[10px] text-slate-400">—</span> :
                            flags.map((a, i) => (<span key={i} className="text-[10px] px-1.5 py-0.5 bg-slate-100 text-slate-600 rounded">{a}</span>))}
                        </div>
                      </td>
                      <td className="pl-3"><StatusPill tone={riskStatusTone[r.status] || "neutral"}>{r.status}</StatusPill></td>
                      <td className="pl-3"><span className={`text-[10px] font-medium px-2 py-0.5 rounded ${rec.chip}`}>{rec.label}</span></td>
                      <td className="text-right whitespace-nowrap">
                        <button
                          className="text-[11px] text-emerald-600 font-medium hover:underline mr-2 disabled:opacity-50"
                          data-testid={`btn-tillat-${r.id}`}
                          disabled={decision.isPending}
                          onClick={handleDecision(r.id, "approve")}
                        >Tillat</button>
                        <button
                          className="text-[11px] text-amber-600 font-medium hover:underline mr-2 disabled:opacity-50"
                          data-testid={`btn-eskaler-${r.id}`}
                          disabled={decision.isPending}
                          onClick={handleDecision(r.id, "escalate")}
                        >Eskaler</button>
                        <button
                          className="text-[11px] text-rose-600 font-medium hover:underline disabled:opacity-50"
                          data-testid={`btn-avvis-${r.id}`}
                          disabled={decision.isPending}
                          onClick={handleDecision(r.id, "reject")}
                        >Avvis</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>

        <Card title={"Mønster-deteksjon"} subtitle={"Aggregert fra høy-risiko-ordre"} className="col-span-5">
          <div className="space-y-4">
            <div>
              <div className="text-[11px] font-semibold text-slate-700 uppercase tracking-wider mb-2">{"Topp byer i risiko-kø"}</div>
              {cityCount.length === 0 ? (
                <StateNote testId="state-city-empty">Ingen by-data tilgjengelig.</StateNote>
              ) : cityCount.map(([city, v], i) => (
                <div key={city} className="flex items-center justify-between py-1.5 border-b border-slate-50 last:border-0" data-testid={`pattern-by-${i}`}>
                  <div className="text-[12px] text-slate-700">{city}</div>
                  <div className="flex items-center gap-3">
                    <span className="text-[11px] text-slate-500">{v.ordre} ordre</span>
                    <span className="text-[11px] font-semibold text-slate-800 tabular-nums">{formatOreAsKr(v.total)}</span>
                  </div>
                </div>
              ))}
            </div>

            <div>
              <div className="text-[11px] font-semibold text-slate-700 uppercase tracking-wider mb-2">Gjentakende IP-er</div>
              {ipCount.length === 0 ? (
                <StateNote testId="state-ip-empty">Ingen IP gjentas i utvalget.</StateNote>
              ) : ipCount.map(([ip, v], i) => (
                <div key={ip} className="flex items-center justify-between py-1.5 border-b border-slate-50 last:border-0" data-testid={`pattern-ip-${i}`}>
                  <div className="text-[12px] font-mono text-slate-700">{ip}</div>
                  <div className="flex items-center gap-3">
                    <span className="text-[11px] text-slate-500">{v.ordre} ordre</span>
                    <span className="text-[11px] font-semibold text-slate-800 tabular-nums">{formatOreAsKr(v.total)}</span>
                  </div>
                </div>
              ))}
            </div>

            <div>
              <div className="text-[11px] font-semibold text-slate-700 uppercase tracking-wider mb-2">Risiko-profiler i bruk</div>
              {profilesQ.isLoading && <StateNote testId="state-prof-loading">Henter…</StateNote>}
              {profilesQ.isError && <StateNote testId="state-prof-error" tone="warn">Feil: {(profilesQ.error as Error).message}</StateNote>}
              {profilesQ.isSuccess && profiles.length === 0 && <StateNote testId="state-prof-empty">Ingen profiler registrert.</StateNote>}
              {profiles.slice(0, 4).map((p) => (
                <div key={p.id} className="flex items-center justify-between py-1.5 border-b border-slate-50 last:border-0" data-testid={`profile-${p.id}`}>
                  <div className="min-w-0">
                    <div className="text-[12px] text-slate-800 truncate">{p.name || "—"}</div>
                    <div className="text-[10px] text-slate-500 truncate">{p.description || "uten beskrivelse"}</div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-[11px] text-slate-500">{p.matchCount ?? 0} treff</span>
                    <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${p.isActive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>{p.isActive ? "AKTIV" : "PAUSE"}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Fraud_held-ordre" subtitle={`${fraudHeldOrders.length} ordre med status fraud_held`} className="col-span-8">
          {ordersQ.isLoading && <StateNote testId="state-held-loading">Henter ordre…</StateNote>}
          {ordersQ.isError && <StateNote testId="state-held-error" tone="warn">Feil: {(ordersQ.error as Error).message}</StateNote>}
          {ordersQ.isSuccess && fraudHeldOrders.length === 0 && <StateNote testId="state-held-empty">Ingen ordre i fraud_held.</StateNote>}
          {fraudHeldOrders.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Ordre</th>
                  <th className="text-left">Kunde</th>
                  <th className="text-right">Beløp</th>
                  <th className="text-left pl-3">Score</th>
                  <th className="text-left pl-3">Tid</th>
                  <th className="text-right">Handling</th>
                </tr>
              </thead>
              <tbody>
                {fraudHeldOrders.slice(0, 10).map((o) => (
                  <tr key={o.id} className="border-b border-slate-50 last:border-0" data-testid={`row-held-${o.id}`}>
                    <td className="py-2 font-mono text-[12px] text-slate-700">{o.id.slice(0, 8)}</td>
                    <td className="text-slate-800 text-[13px]">{ordreLabel(o)}</td>
                    <td className="text-right font-semibold tabular-nums">{formatOreAsKr(Number(o.orderValue || 0))}</td>
                    <td className="pl-3 text-[11px] tabular-nums" style={{ color: scoreColor(o.fraudScore || 0) }}>{o.fraudScore ?? "—"}</td>
                    <td className="pl-3 text-[12px] text-slate-500">{formatRelative(o.createdAt)}</td>
                    <td className="text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          className="text-[11px] text-amber-700 font-medium hover:underline"
                          data-testid={`btn-eskaler-${o.id}`}
                          disabled={decisionMut.isPending}
                          onClick={async () => {
                            const reason = window.prompt(t("_shell.fraud.eskalerReasonPrompt")) || "manual_escalate";
                            try { await decisionMut.mutateAsync({ orderId: o.id, action: "escalate", reason }); } catch {}
                          }}
                        >{t("_shell.fraud.eskaler")}</button>
                        <a
                          className={`text-[11px] ${accent.text} font-medium hover:underline`}
                          href={`/admin/ordre/${o.id}`}
                          data-testid={`btn-bestrid-${o.id}`}
                        >Vis →</a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <ThresholdEditor />
      </div>

      <FraudRulesSection />
      <TrackingFirewallSection />
    </NerveShell>
  );
}

function ThresholdEditor() {
  const q = useFraudThresholds();
  const m = useUpdateFraudThresholds();
  const [reviewBandMin, setReview] = useState<number | null>(null);
  const [finalBlockScore, setBlock] = useState<number | null>(null);
  const current = q.data?.thresholds;
  const review = reviewBandMin ?? current?.reviewBandMin ?? 61;
  const block = finalBlockScore ?? current?.finalBlockScore ?? 91;
  const dirty = current && (review !== current.reviewBandMin || block !== current.finalBlockScore);
  const valid = block > review && review >= 1 && block <= 100;
  return (
    <Card title="Score-terskler" subtitle="Konfigurerbar fraud-policy" className="col-span-4">
      {q.isLoading && <StateNote testId="state-thresholds-loading">Henter…</StateNote>}
      {q.isError && <StateNote testId="state-thresholds-error" tone="warn">Feil: {(q.error as Error).message}</StateNote>}
      {q.isSuccess && (
        <div className="space-y-3">
          <div>
            <label className="text-[11px] uppercase tracking-wider text-slate-600 font-semibold">Review-bånd starter på</label>
            <input
              type="number" min={1} max={99} value={review}
              onChange={(e) => setReview(Number(e.target.value))}
              className="w-full mt-1 px-2 py-1 text-sm border border-slate-200 rounded"
              data-testid="input-review-band-min"
            />
            <div className="text-[10px] text-slate-500 mt-1">Score ≥ dette → ordre i status `review`, tracking-event holdes tilbake</div>
          </div>
          {configQ.isSuccess && (
            <div className="mt-3 pt-3 border-t border-slate-100">
              {/* Task #1758-fix — terskler-editor (gateApprovedMax / gatePendingReviewMax / reviewBandMin / finalBlockScore) */}
              <div className="text-[10px] uppercase text-slate-500 mb-2">{t("svindelSenter.konfigurerTerskler")}</div>
              <div className="grid grid-cols-2 gap-2 mb-3">
                {([
                  ["gateApprovedMax", "≤ approved"],
                  ["gatePendingReviewMax", "≤ pending_review"],
                  ["reviewBandMin", "review_band_min"],
                  ["finalBlockScore", "final_block_score"],
                ] as const).map(([key, label]) => (
                  <label key={key} className="flex items-center gap-2 text-[11px] text-slate-600">
                    <span className="w-32 truncate">{label}</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      defaultValue={configQ.data.thresholds[key] ?? 0}
                      className="border border-slate-200 rounded px-1.5 py-0.5 w-16 text-[11px]"
                      data-testid={`input-threshold-${key}`}
                      onBlur={(e) => {
                        const next = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                        if (next !== (configQ.data.thresholds[key] ?? 0)) {
                          updateConfigMut.mutate({ thresholds: { ...configQ.data.thresholds, [key]: next } });
                        }
                      }}
                    />
                  </label>
                ))}
              </div>
              <div className="text-[10px] uppercase text-slate-500 mb-2">{t("svindelSenter.kanalerHeader")}</div>
              {(["meta_capi", "google_ec", "tiktok_capi", "ga4"] as const).map((k) => (
                <ToggleRow
                  key={k}
                  label={k}
                  sub=""
                  on={configQ.data.channels[k]}
                  testId={`kanal-${k}`}
                  disabled={updateConfigMut.isPending}
                  onToggle={(next) => updateConfigMut.mutate({ channels: { ...configQ.data.channels, [k]: next } })}
                />
              ))}
              <div className="mt-3 pt-3 border-t border-slate-100">
                <div className="text-[10px] uppercase text-slate-500 mb-2">{t("svindelSenter.autoDiscardHeader")}</div>
                <ToggleRow
                  label={t("svindelSenter.autoDiscardLabel")}
                  sub={t("svindelSenter.autoDiscardSub", { days: configQ.data.autoDiscard?.afterDays ?? 7 })}
                  on={Boolean(configQ.data.autoDiscard?.enabled)}
                  testId="auto-discard"
                  disabled={updateConfigMut.isPending}
                  onToggle={(next) => updateConfigMut.mutate({ autoDiscard: { enabled: next, afterDays: configQ.data.autoDiscard?.afterDays ?? 7 } })}
                />
                <div className="flex items-center gap-2 mt-2">
                  <label className="text-[11px] text-slate-500">{t("svindelSenter.autoDiscardDager")}:</label>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    defaultValue={configQ.data.autoDiscard?.afterDays ?? 7}
                    className="text-[11px] border border-slate-200 rounded px-1.5 py-0.5 w-16"
                    data-testid="input-auto-discard-days"
                    onBlur={(e) => {
                      const days = Math.max(1, Math.min(365, Number(e.target.value) || 7));
                      if (days !== (configQ.data.autoDiscard?.afterDays ?? 7)) {
                        updateConfigMut.mutate({ autoDiscard: { enabled: Boolean(configQ.data.autoDiscard?.enabled), afterDays: days } });
                      }
                    }}
                  />
                </div>
              </div>
            </div>
          )}
          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="text-[10px] text-slate-500">
              {current?.updatedAt ? `Sist endret ${formatRelative(current.updatedAt)}` : "Standard-verdier"}
            </div>
            <div className="flex gap-2">
              {dirty && (
                <button
                  className="text-[11px] text-slate-500 hover:text-slate-700"
                  onClick={() => { setReview(null); setBlock(null); }}
                  data-testid="btn-thresholds-reset"
                >Avbryt</button>
              )}
              <button
                className={`text-[11px] px-3 py-1.5 rounded ${dirty && valid ? `${accent.bg} text-white` : "bg-slate-100 text-slate-400 cursor-not-allowed"}`}
                disabled={!dirty || !valid || m.isPending}
                onClick={() => m.mutate({ reviewBandMin: review, finalBlockScore: block }, {
                  onSuccess: () => { setReview(null); setBlock(null); },
                })}
                data-testid="btn-thresholds-save"
              >{m.isPending ? "Lagrer…" : "Lagre"}</button>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}

function FraudRulesSection() {
  const q = useFraudRules();
  const m = useToggleFraudRule();
  const groups = useMemo(() => {
    const all = q.data?.rules ?? [];
    return {
      core: all.filter((r) => r.category === "core"),
      vipps: all.filter((r) => r.category === "vipps"),
      klarna: all.filter((r) => r.category === "klarna"),
    };
  }, [q.data]);

  const renderGroup = (rules: FraudRuleEntry[], prefix: string) => (
    rules.map((r) => (
      <ToggleRow
        key={r.id}
        label={r.label}
        sub={r.sub}
        on={r.enabled}
        testId={`${prefix}-${r.id}`}
        disabled={m.isPending}
        onToggle={() => m.mutate({ id: r.id, enabled: !r.enabled })}
      />
    ))
  );

  return (
    <>
      <div className="grid grid-cols-12 gap-4">
        <Card title="Aktive svindel-regler" subtitle={`${groups.core.filter((r) => r.enabled).length} av ${groups.core.length} aktive`} className="col-span-12">
          {q.isLoading && <StateNote testId="state-rules-loading">Henter regler…</StateNote>}
          {q.isError && <StateNote testId="state-rules-error" tone="warn">Feil: {(q.error as Error).message}</StateNote>}
          {q.isSuccess && renderGroup(groups.core, "regel")}
        </Card>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Vipps & Klarna-integrering" subtitle="Tilgjengelige beskyttelses-funksjoner per leverandør" className="col-span-12">
          <div className="grid grid-cols-2 gap-6">
            <div>
              <div className="flex items-center gap-2 mb-3">
                <span className="inline-grid place-items-center w-6 h-6 rounded text-[10px] font-bold text-white bg-[#FF5B24]">V</span>
                <div className="text-[13px] font-semibold text-slate-800">Vipps</div>
                <span className="text-[10px] text-emerald-600 ml-1">{groups.vipps.filter((r) => r.enabled).length} av {groups.vipps.length} aktive</span>
              </div>
              {q.isSuccess && renderGroup(groups.vipps, "vipps")}
            </div>

            <div>
              <div className="flex items-center gap-2 mb-3">
                <span className="inline-grid place-items-center w-6 h-6 rounded text-[10px] font-bold text-black bg-[#FFB3C7]">K</span>
                <div className="text-[13px] font-semibold text-slate-800">Klarna</div>
                <span className="text-[10px] text-emerald-600 ml-1">{groups.klarna.filter((r) => r.enabled).length} av {groups.klarna.length} aktive</span>
              </div>
              {q.isSuccess && renderGroup(groups.klarna, "klarna")}
            </div>
          </div>
        </Card>
      </div>
    </>
  );
}

function TrackingFirewallSection() {
  const { t } = useTranslation();
  // Task #1758 — egne tabs: queued, fired, failed (queue-status) +
  // discarded_log (separat audit-feed fra discarded_tracking_log).
  const [tab, setTab] = useState<"queued" | "fired" | "failed" | "discarded_log">("queued");
  const [kindFilter, setKindFilter] = useState<string>("");
  const [channelFilter, setChannelFilter] = useState<string>("");
  const [scoreBand, setScoreBand] = useState<string>("");
  const [ageDays, setAgeDays] = useState<string>("");
  const [frontFilter, setFrontFilter] = useState<string>("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkMsg, setBulkMsg] = useState<string | null>(null);
  // Task #1758-fix — score-bånd matcher spec: 61–75 / 76–90 / 91+
  const scoreRange: { min?: number; max?: number } =
    scoreBand === "61_75" ? { min: 61, max: 75 } :
    scoreBand === "76_90" ? { min: 76, max: 90 } :
    scoreBand === "91_plus" ? { min: 91 } : {};
  const rowMut = useTrackingRowAction();
  const queueQ = useTrackingQueue({
    status: tab === "discarded_log" ? undefined : tab,
    eventKind: kindFilter || undefined,
    channel: channelFilter || undefined,
    scoreMin: scoreRange.min,
    scoreMax: scoreRange.max,
    ageDaysMax: ageDays ? Number(ageDays) : undefined,
    frontId: frontFilter || undefined,
    limit: 100,
  });
  const discardedLogQ = useDiscardedTracking({
    eventKind: kindFilter || undefined,
    channel: channelFilter || undefined,
    frontId: frontFilter || undefined,
    ageDaysMax: ageDays ? Number(ageDays) : 30,
    limit: 100,
  });
  const bulkMut = useTrackingBulkAction();
  const blacklistQ = useQuery<{ ok: boolean; entries: Array<{ id: string; phone: string; reason: string | null; addedBy: string | null; createdAt: string }> }>({
    queryKey: ["/api/admin/phone-blacklist"],
  });
  const queue = queueQ.data?.queue ?? [];
  const entries = blacklistQ.data?.entries ?? [];

  const queueQ = usePendingTracking({ channel, scoreBand });
  const discardedQ = useDiscardedTracking(7);
  const channelsQ = useTrackingFirewallChannels();
  const channelsM = useUpdateTrackingFirewallChannels();
  const bulk = useFraudDecisionsBulk();

  const queue = queueQ.data?.queue ?? [];
  const discarded = discardedQ.data?.log ?? [];

  const toggleSel = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id); else next.add(id);
    setSelected(next);
  };

  const bulkAction = (action: "approve" | "reject") => {
    const orderIds = Array.from(selected).map((sel) => sel).filter(Boolean);
    if (orderIds.length === 0) return;
    bulk.mutate({ orderIds, action }, { onSuccess: () => setSelected(new Set()) });
  };

  const channelToggle = (k: keyof NonNullable<typeof channelsQ.data>["channels"]) => () => {
    const cur = channelsQ.data;
    if (!cur) return;
    channelsM.mutate({
      channels: { ...cur.channels, [k]: !cur.channels[k] },
      autoDiscardAfterDays: cur.autoDiscardAfterDays,
    });
  };

  const selectedOrderIds = useMemo(() => {
    const orderSet = new Set<string>();
    for (const q of queue) if (selected.has(q.id)) orderSet.add(q.orderId);
    return Array.from(orderSet);
  }, [queue, selected]);

  const runBulk = async (action: "approve" | "reject") => {
    if (selectedOrderIds.length === 0) return;
    try {
      const r = await bulkMut.mutateAsync({ orderIds: selectedOrderIds, action });
      setBulkMsg(t("svindelSenter.bulkVellykket", { count: r.count }));
      setSelected(new Set());
    } catch (err) {
      setBulkMsg(t("svindelSenter.feilHandling", { message: err instanceof Error ? err.message : String(err) }));
    }
  };

  return (
    <div className="grid grid-cols-12 gap-4 mt-4" data-testid="section-tracking-firewall">
      <Card title={t("svindelSenter.trackingFirewallPendingKoe")} subtitle={"Ordre med trackingGateStatus = pending — ingen pixels før admin godkjenner"} className="col-span-7">
        <div className="flex items-center gap-1 mb-3 border-b border-slate-100" data-testid="tabs-tracking">
          {(["queued", "discarded_log", "fired", "failed"] as const).map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => { setTab(id); setSelected(new Set()); }}
              className={`text-[11px] px-2 py-1 -mb-px border-b-2 ${tab === id ? `${accent.text} border-current font-semibold` : "border-transparent text-slate-500 hover:text-slate-700"}`}
              data-testid={`tab-tracking-${id}`}
            >
              {id === "discarded_log" ? t("_shell.fraud.tabDiscardedLog") : t(`svindelSenter.tab_${id}`)}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <label className="text-[11px] text-slate-500 ml-2">{t("svindelSenter.filterEventKind")}:</label>
          <select
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value)}
            className="text-[11px] border border-slate-200 rounded px-1.5 py-0.5"
            data-testid="select-tracking-kind"
          >
            <option value="">{t("svindelSenter.alle")}</option>
            {eventKinds.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
          <label className="text-[11px] text-slate-500">{t("_shell.fraud.filterChannel")}:</label>
          <select value={channelFilter} onChange={(e) => setChannelFilter(e.target.value)} className="text-[11px] border border-slate-200 rounded px-1.5 py-0.5" data-testid="select-tracking-channel">
            <option value="">{t("svindelSenter.alle")}</option>
            <option value="meta_capi">meta_capi</option>
            <option value="google_ec">google_ec</option>
            <option value="tiktok_capi">tiktok_capi</option>
            <option value="ga4">ga4</option>
          </select>
          <label className="text-[11px] text-slate-500">{t("_shell.fraud.filterScoreBand")}:</label>
          <select value={scoreBand} onChange={(e) => setScoreBand(e.target.value)} className="text-[11px] border border-slate-200 rounded px-1.5 py-0.5" data-testid="select-tracking-score-band">
            <option value="">{t("svindelSenter.alle")}</option>
            <option value="61_75">61–75</option>
            <option value="76_90">76–90</option>
            <option value="91_plus">91+</option>
          </select>
          <label className="text-[11px] text-slate-500">{t("_shell.fraud.filterAgeDays")}:</label>
          <input type="number" min={1} max={365} value={ageDays} onChange={(e) => setAgeDays(e.target.value)} placeholder={t("svindelSenter.alle")} className="text-[11px] border border-slate-200 rounded px-1.5 py-0.5 w-16" data-testid="input-tracking-age-days" />
          <label className="text-[11px] text-slate-500">{t("_shell.fraud.filterFront")}:</label>
          <input type="text" value={frontFilter} onChange={(e) => setFrontFilter(e.target.value)} placeholder={t("svindelSenter.alle")} className="text-[11px] border border-slate-200 rounded px-1.5 py-0.5 w-28" data-testid="input-tracking-front" />
          <div className="ml-auto flex items-center gap-2">
            <select
              value={channel} onChange={(e) => setChannel(e.target.value)}
              className="text-[11px] border border-slate-200 rounded px-2 py-1"
              data-testid="select-firewall-channel"
            >
              <option value="">Alle kanaler</option>
              <option value="purchase_pixel">Meta pixel</option>
              <option value="purchase_capi">Meta CAPI</option>
              <option value="purchase_gads">Google Ads</option>
              <option value="purchase_tiktok">TikTok</option>
              <option value="purchase_ga4">GA4</option>
            </select>
            <select
              value={scoreBand} onChange={(e) => setScoreBand(e.target.value as "" | "low" | "mid" | "high")}
              className="text-[11px] border border-slate-200 rounded px-2 py-1"
              data-testid="select-firewall-band"
            >
              <option value="">Alle scorer</option>
              <option value="low">61–75</option>
              <option value="mid">76–90</option>
              <option value="high">91+</option>
            </select>
          </div>
        </div>

        {tab === "queue" && (
          <>
            {selected.size > 0 && (
              <div className="flex items-center gap-2 mb-2 p-2 bg-amber-50 border border-amber-200 rounded">
                <span className="text-[12px] text-amber-800">{selected.size} valgt</span>
                <button
                  className="ml-auto text-[11px] px-2 py-1 bg-emerald-600 text-white rounded disabled:opacity-50"
                  disabled={bulk.isPending}
                  onClick={() => bulkAction("approve")}
                  data-testid="btn-bulk-approve"
                >Tillat alle</button>
                <button
                  className="text-[11px] px-2 py-1 bg-rose-600 text-white rounded disabled:opacity-50"
                  disabled={bulk.isPending}
                  onClick={() => bulkAction("reject")}
                  data-testid="btn-bulk-reject"
                >Avvis alle</button>
                <button
                  className="text-[11px] text-slate-500 hover:text-slate-700"
                  onClick={() => setSelected(new Set())}
                  data-testid="btn-bulk-clear"
                >Tøm</button>
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-[12px]">
                <thead className="text-[10px] uppercase text-slate-500">
                  <tr>
                    <th className="w-6"></th>
                    <th className="text-left py-1">Ordre</th>
                    <th className="text-left py-1">Kunde</th>
                    <th className="text-left py-1">Event</th>
                    <th className="text-left py-1">Score</th>
                    <th className="text-left py-1">Status</th>
                    <th className="text-right py-1">Beløp</th>
                    <th className="text-left py-1 pl-3">Tid</th>
                  </tr>
                </thead>
                <tbody>
                  {queueQ.isLoading && <tr><td colSpan={8} className="py-2 text-center text-slate-500">Henter…</td></tr>}
                  {queueQ.isSuccess && queue.length === 0 && <tr><td colSpan={8} className="py-3 text-center text-slate-400">Ingen ordrer i kø.</td></tr>}
                  {queue.slice(0, 30).map((q) => {
                    const score = q.fraudScore ?? 0;
                    return (
                      <tr key={q.id} className="border-t border-slate-100" data-testid={`row-tracking-${q.id}`}>
                        <td>
                          <input
                            type="checkbox"
                            checked={selected.has(q.orderId)}
                            onChange={() => toggleSel(q.orderId)}
                            data-testid={`check-${q.id}`}
                          />
                        </td>
                        <td className="py-1.5 font-mono text-[11px] text-slate-600">{q.orderId.slice(0, 8)}</td>
                        <td className="py-1.5 text-slate-800">{ordreLabel(q)}</td>
                        <td className="py-1.5">{q.eventKind}</td>
                        <td className="py-1.5 tabular-nums" style={{ color: scoreColor(score) }}>{q.fraudScore ?? "—"}</td>
                        <td className="py-1.5">
                          <span className={`text-[10px] px-1.5 py-0.5 rounded ${q.status === "sent" ? "bg-emerald-50 text-emerald-700" : q.status === "discarded" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700"}`}>{q.status}</span>
                        </td>
                        <td className="py-1.5 text-right tabular-nums">{formatOreAsKr(Number(q.orderValue || 0))}</td>
                        <td className="py-1.5 pl-3 text-slate-500">{formatRelative(q.createdAt)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
        <div className="overflow-x-auto">
          {tab === "discarded_log" ? (
            <table className="w-full text-[12px]" data-testid="table-discarded-log">
              <thead className="text-[10px] uppercase text-slate-500">
                <tr>
                  <th className="text-left py-1">Ordre</th>
                  <th className="text-left py-1">Event</th>
                  <th className="text-left py-1">{t("_shell.fraud.kolonneAarsak")}</th>
                  <th className="text-left py-1">{t("_shell.fraud.kolonneRejectedBy")}</th>
                  <th className="text-right py-1">Tid</th>
                  <th className="text-right py-1"></th>
                </tr>
              </thead>
              <tbody>
                {(discardedLogQ.data?.log ?? []).slice(0, 50).map((d) => (
                  <tr key={d.id} className="border-t border-slate-100" data-testid={`row-discarded-${d.id}`}>
                    <td className="py-1.5 font-mono text-[11px] text-slate-600">{d.orderId.slice(0, 8)}</td>
                    <td className="py-1.5">{d.eventKind}</td>
                    <td className="py-1.5 text-slate-700">{d.reason ?? "—"}</td>
                    <td className="py-1.5 text-slate-600">{d.rejectedBy ?? "—"}</td>
                    <td className="py-1.5 text-right text-[11px] text-slate-500">{formatRelative(d.createdAt)}</td>
                    <td className="py-1.5 text-right">
                      <a className={`text-[11px] ${accent.text} hover:underline`} href={`/admin/ordre/${d.orderId}`} data-testid={`btn-view-discarded-${d.id}`}>Vis →</a>
                    </td>
                  </tr>
                ))}
                {(discardedLogQ.data?.log ?? []).length === 0 && (
                  <tr><td colSpan={6} className="py-3 text-slate-400 text-center" data-testid="state-discarded-empty">{t("_shell.fraud.ingenForkastet")}</td></tr>
                )}
              </tbody>
            </table>
          ) : (
          <table className="w-full text-[12px]">
            <thead className="text-[10px] uppercase text-slate-500">
              <tr>
                <th className="text-left py-1 w-6"></th>
                <th className="text-left py-1">Ordre</th>
                <th className="text-left py-1">Event</th>
                <th className="text-left py-1">Status</th>
                <th className="text-right py-1">{t("svindelSenter.forsoek")}</th>
                <th className="text-right py-1"></th>
              </tr>
            </thead>
            <tbody>
              {queue.slice(0, 50).map((q) => (
                <tr key={q.id} className="border-t border-slate-100" data-testid={`row-tracking-${q.id}`}>
                  <td className="py-1.5">
                    <input
                      type="checkbox"
                      checked={selected.has(q.id)}
                      onChange={(e) => {
                        const next = new Set(selected);
                        if (e.target.checked) next.add(q.id); else next.delete(q.id);
                        setSelected(next);
                      }}
                      data-testid={`check-tracking-${q.id}`}
                    />
                  </td>
                  <td className="py-1.5 font-mono text-[11px] text-slate-600">{q.orderId.slice(0, 8)}</td>
                  <td className="py-1.5">{q.eventKind}</td>
                  <td className="py-1.5">
                    <span className={`text-[10px] px-1.5 py-0.5 rounded ${q.status === "fired" ? "bg-emerald-50 text-emerald-700" : q.status === "discarded" ? "bg-rose-50 text-rose-700" : q.status === "failed" ? "bg-rose-100 text-rose-800" : "bg-amber-50 text-amber-700"}`}>{q.status}</span>
                  </td>
                  <td className="py-1.5 text-right text-slate-600">{q.attempts}</td>
                  <td className="py-1.5 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        className="text-[11px] text-emerald-700 hover:underline disabled:opacity-50"
                        disabled={rowMut.isPending}
                        onClick={() => rowMut.mutate({ orderId: q.orderId, action: "approve" })}
                        data-testid={`btn-approve-tracking-${q.id}`}
                      >{t("svindelSenter.tillat")}</button>
                      <button
                        type="button"
                        className="text-[11px] text-rose-700 hover:underline disabled:opacity-50"
                        disabled={rowMut.isPending}
                        onClick={() => {
                          const reason = window.prompt(t("_shell.fraud.eskalerReasonPrompt")) || "manual_reject";
                          rowMut.mutate({ orderId: q.orderId, action: "reject", reason });
                        }}
                        data-testid={`btn-reject-tracking-${q.id}`}
                      >{t("svindelSenter.avvis")}</button>
                      <a className={`text-[11px] ${accent.text} hover:underline`} href={`/admin/ordre/${q.orderId}`} data-testid={`btn-view-tracking-${q.id}`}>Vis →</a>
                    </div>
                  </td>
                </tr>
              ))}
              {queue.length === 0 && (
                <tr><td colSpan={6} className="py-3 text-slate-400 text-center" data-testid="state-tracking-empty">{t("svindelSenter.ingenOrdrerIKoe")}</td></tr>
              )}
            </tbody>
          </table>
          )}
        </div>
      </Card>

      <Card title="Firewall-kanaler" subtitle="Hvilke tracking-kanaler som er underlagt gate" className="col-span-4">
        {channelsQ.isLoading && <StateNote testId="state-channels-loading">Henter…</StateNote>}
        {channelsQ.isError && <StateNote testId="state-channels-error" tone="warn">Feil: {(channelsQ.error as Error).message}</StateNote>}
        {channelsQ.isSuccess && (
          <div>
            <ToggleRow
              label="Meta (Facebook + Instagram)"
              sub="Pixel + Conversions API"
              on={channelsQ.data.channels.meta}
              testId="ch-meta"
              disabled={channelsM.isPending}
              onToggle={channelToggle("meta")}
            />
            <ToggleRow
              label="Google Ads"
              sub="Enhanced Conversions"
              on={channelsQ.data.channels.google}
              testId="ch-google"
              disabled={channelsM.isPending}
              onToggle={channelToggle("google")}
            />
            <ToggleRow
              label="TikTok"
              sub="Events API"
              on={channelsQ.data.channels.tiktok}
              testId="ch-tiktok"
              disabled={channelsM.isPending}
              onToggle={channelToggle("tiktok")}
            />
            <ToggleRow
              label="GA4"
              sub="Measurement Protocol"
              on={channelsQ.data.channels.ga4}
              testId="ch-ga4"
              disabled={channelsM.isPending}
              onToggle={channelToggle("ga4")}
            />
            <div className="text-[10px] text-slate-500 mt-3">
              Auto-forkast etter <strong>{channelsQ.data.autoDiscardAfterDays}</strong> dager i kø.
            </div>
            {channelsQ.data.updatedAt && (
              <div className="text-[10px] text-slate-400 mt-1">
                Sist endret {formatRelative(channelsQ.data.updatedAt)}
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
