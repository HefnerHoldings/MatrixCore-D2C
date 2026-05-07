import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, LineChart, StatusPill, ACCENTS, useNerveNavSelect } from "./_shell";
import { HubTabs, SVINDEL_HUB_TABS } from "./HubTabs";
import { useFraudHighRisk, useFraudProfiles, useOrders, useOrderStats, formatNok, formatOreAsKr, formatRelative, type FraudOrder, type OrderRow } from "@/hooks/useAdminApi";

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

function ordreLabel(o: { firstName: string | null; lastName: string | null; phone: string | null }): string {
  const fn = (o.firstName || "").trim();
  const ln = (o.lastName || "").trim();
  return `${fn} ${ln}`.trim() || o.phone || "—";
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

const svindelRegler: { label: string; sub: string; on: boolean }[] = [
  { label: t("svindelSenter:blokkerIpFraHoeyRisiko"),            sub: "12 land i listen — auto-oppdatert ukentlig",     on: true  },
  { label: "Krev 3DS over kr 3 000",                    sub: t("svindelSenter:sterkAutentiseringForStoreBeloep"),             on: true  },
  { label: "Match kort-adresse mot leverings-adresse",  sub: t("svindelSenter:toleranseByPostnrMaaMatche"),                on: true  },
  { label: t("svindelSenter:maks3ForsoekPerKort"),             sub: t("svindelSenter:bruteForceVernPaaBetaling"),                    on: true  },
  { label: t("svindelSenter:flaggNyEPostNy"),              sub: t("svindelSenter:sendTilManuellSjekkKoe"),                       on: false },
  { label: "AI risiko-score over 75 = manuell sjekk",   sub: "Terskel kan justeres per produkt-kategori",       on: true  },
];

const vippsBeskyttelse: { label: string; sub: string; on: boolean }[] = [
  { label: "Sterk autentisering",   sub: t("svindelSenter:bankIDViaVippsForNye"),         on: true  },
  { label: "3DS",                   sub: "Aktivert for alle kort-transaksjoner",    on: true  },
  { label: "Risiko-API",            sub: "Sanntids risiko-score fra Vipps",         on: true  },
  { label: "Refusjon-flagg",        sub: "Auto-flagg ordre fra refusjon-historikk", on: false },
];

const klarnaBeskyttelse: { label: string; sub: string; on: boolean }[] = [
  { label: "Klarna Risk Suite",         sub: "ML-basert svindel-deteksjon",            on: true  },
  { label: "Auto-decline-regler",       sub: "12 aktive regler · 6 fra Royal Tan",     on: true  },
  { label: t("svindelSenter:manualReviewKoe"),          sub: "Ordre med score 60-80 til manuell sjekk", on: true  },
  { label: t("svindelSenter:fakturaSvindelDeteksjon"), sub: "Identitets-verifisering for faktura",    on: false },
];

function ToggleRow({ label, sub, on, testId }: { label: string; sub: string; on: boolean; testId: string }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2.5 border-b border-slate-50 last:border-0" data-testid={testId}>
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-slate-800 leading-snug">{label}</div>
        <div className="text-[11px] text-slate-500 mt-0.5">{sub}</div>
      </div>
      <button
        type="button"
        className={`relative shrink-0 w-9 h-5 rounded-full transition ${on ? accent.bg : "bg-slate-200"}`}
        data-testid={`toggle-${testId}`}
        aria-pressed={on}
      >
        <span className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
      </button>
    </div>
  );
}

export default function SvindelSenter() {
  const fraudQ = useFraudHighRisk({ minScore: 50 });
  const profilesQ = useFraudProfiles();
  const ordersQ = useOrders({ limit: 200 });
  const statsQ = useOrderStats(30);

  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

  const fraud = fraudQ.data || [];
  const profiles = profilesQ.data || [];
  const orders = ordersQ.data || [];
  const stats = statsQ.data;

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

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Svindel & risiko", "Svindel-senter"]}
      pageTitle="Svindel-senter"
      pageSubtitle={t("svindelSenter:aIRisikoScoringAvOrdre")}
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-export-rapport">{t("svindelSenter:eksporterRapport")}</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-ny-regel">+ Ny svindel-regel</button>
        </>
      }
    >
      <HubTabs activeId="svindel" tabs={SVINDEL_HUB_TABS} />
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Svindel-senter</div>
        <div className="text-sm text-slate-500 mt-0.5">
          {fraudQ.isSuccess
            ? t("svindelSenter:fraudLengthHoeyRisikoOrdre", { profileslength: profiles.length })
            : "Henter risiko-data…"}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label={t("svindelSenter:hoeyRisikoOrdre")} value={fraudQ.isSuccess ? String(fraud.length) : "—"} sub={t("svindelSenter:scoreOver50")} delta={t("svindelSenter:reviewedSjekket", { count: reviewed })} deltaTone="up" icon="◔" />
        <KpiCard accent={accent} label="BLOKKERT 7d" value={ordersQ.isSuccess ? String(blocked7d) : "—"} sub="cancelled/failed/fraud_held" delta={stats ? `${stats.cancelledOrders} 30d` : "—"} deltaTone="down" icon="!" />
        <KpiCard accent={accent} label="RISIKO-PROFILER" value={profilesQ.isSuccess ? String(profiles.length) : "—"} sub="aktive regler" delta={profiles.length > 0 ? `${profiles.filter((p) => p.isActive).length} aktiv` : "—"} deltaTone="neutral" icon="◇" />
        <KpiCard accent={accent} label="FRAUD_HELD-ORDRE" value={ordersQ.isSuccess ? String(fraudHeldOrders.length) : "—"} sub="venter manuell" delta="utvalg" deltaTone="neutral" icon="$" />
      </div>

      <AiInsightRow
        items={[
          { tone: ipCount.length > 0 ? "kritisk" : "advarsel", label: t("svindelSenter:iPMoenster"),
            text: ipCount.length > 0 ? `${ipCount[0][0]} har ${ipCount[0][1].ordre} høy-risiko-ordre` : "Ingen IP-mønstre detektert i utvalget",
            sub: ipCount.length > 0 ? `Total: ${formatOreAsKr(ipCount[0][1].total)} kr — vurder auto-blokkering.` : "Mønstre vises når flere risiko-ordre deler IP.",
            onClick: goto("ordre"), testId: "ai-svindel-0" },
          { tone: "advarsel", label: "PROFILER",
            text: profilesQ.isSuccess ? `${profiles.length} risiko-profiler i bruk` : "Henter…",
            sub: profilesQ.isError ? `Feil: ${(profilesQ.error as Error).message}` : "Profiler bygger på historikk og oppdateres automatisk.",
            {t("svindelSenter:onClickGotoRapportTestidAi")}
          { tone: fraud.length > 0 ? "mulighet" : "advarsel", label: "MULIGHET",
            text: fraud.length > 0 ? `${fraud.length} høy-risiko-saker venter avklaring` : "Ingen høy-risiko-saker akkurat nå",
            sub: t("svindelSenter:settEnInternSlaPaa"),
            onClick: goto("kunder"), testId: "ai-svindel-2" },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title=t("svindelSenter:risikoKoe") subtitle={t("svindelSenter:fraudlengthHoeyRisikoOrdreSortert", { fraudlength: fraud.length })} className="col-span-7">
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
                  <th className="text-right">{t("svindelSenter:beloep")}</th>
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
                        <button className="text-[11px] text-emerald-600 font-medium hover:underline mr-2" data-testid={`btn-tillat-${r.id}`}>Tillat</button>
                        <button className="text-[11px] text-rose-600 font-medium hover:underline" data-testid={`btn-avvis-${r.id}`}>Avvis</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>

        <Card title={t("svindelSenter:moensterDeteksjon")} subtitle={t("svindelSenter:aggregertFraHoeyRisikoOrdre")} className="col-span-5">
          <div className="space-y-4">
            <div>
              <div className="text-[11px] font-semibold text-slate-700 uppercase tracking-wider mb-2">{t("svindelSenter:toppByerIRisikoKoe")}</div>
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
                  <th className="text-right">{t("svindelSenter:beloep")}</th>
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
                      <button className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-bestrid-${o.id}`}>Vis →</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card title="Aktive svindel-regler" subtitle="6 regler · visuell" className="col-span-4">
          <div>
            {svindelRegler.map((r, i) => (
              <ToggleRow key={i} label={r.label} sub={r.sub} on={r.on} testId={`regel-${i}`} />
            ))}
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Vipps & Klarna-integrering" subtitle={t("svindelSenter:tilgjengeligeBeskyttelsesFunksjonerPerLe")} className="col-span-12">
          <div className="grid grid-cols-2 gap-6">
            <div>
              <div className="flex items-center gap-2 mb-3">
                <span className="inline-grid place-items-center w-6 h-6 rounded text-[10px] font-bold text-white bg-[#FF5B24]">V</span>
                <div className="text-[13px] font-semibold text-slate-800">Vipps</div>
                <span className="text-[10px] text-emerald-600 ml-1">3 av 4 aktive</span>
              </div>
              {vippsBeskyttelse.map((b, i) => (
                <ToggleRow key={i} label={b.label} sub={b.sub} on={b.on} testId={`vipps-${i}`} />
              ))}
            </div>

            <div>
              <div className="flex items-center gap-2 mb-3">
                <span className="inline-grid place-items-center w-6 h-6 rounded text-[10px] font-bold text-black bg-[#FFB3C7]">K</span>
                <div className="text-[13px] font-semibold text-slate-800">Klarna</div>
                <span className="text-[10px] text-emerald-600 ml-1">3 av 4 aktive</span>
              </div>
              {klarnaBeskyttelse.map((b, i) => (
                <ToggleRow key={i} label={b.label} sub={b.sub} on={b.on} testId={`klarna-${i}`} />
              ))}
            </div>
          </div>
        </Card>
      </div>

      <TrackingFirewallSection />
    </NerveShell>
  );
}

function TrackingFirewallSection() {
  const queueQ = useQuery<{ ok: boolean; queue: Array<{ id: string; orderId: string; eventKind: string; status: string; attempts: number; lastError: string | null; createdAt: string }> }>({
    queryKey: ["/api/admin/pending-tracking"],
    refetchInterval: 30_000,
  });
  const blacklistQ = useQuery<{ ok: boolean; entries: Array<{ id: string; phone: string; reason: string | null; addedBy: string | null; createdAt: string }> }>({
    queryKey: ["/api/admin/phone-blacklist"],
  });
  const queue = queueQ.data?.queue ?? [];
  const entries = blacklistQ.data?.entries ?? [];
  const grouped = useMemo(() => {
    const m = new Map<string, number>();
    for (const q of queue) m.set(q.status, (m.get(q.status) ?? 0) + 1);
    return Array.from(m.entries());
  }, [queue]);

  return (
    <div className="grid grid-cols-12 gap-4 mt-4" data-testid="section-tracking-firewall">
      <Card title={t("svindelSenter:trackingFirewallPendingKoe")} subtitle={t("svindelSenter:ordreMedTrackinggatestatusPendingIngen")} className="col-span-7">
        <div className="flex gap-2 mb-3">
          {grouped.map(([k, n]) => (
            <span key={k} className="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-700" data-testid={`pill-tracking-${k}`}>
              {k}: <strong>{n}</strong>
            </span>
          ))}
          {grouped.length === 0 && <span className="text-[11px] text-slate-400">{t("svindelSenter:ingenOrdrerIKoe")}</span>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead className="text-[10px] uppercase text-slate-500">
              <tr><th className="text-left py-1">Ordre</th><th className="text-left py-1">Event</th><th className="text-left py-1">Status</th><th className="text-right py-1">{t("svindelSenter:forsoek")}</th></tr>
            </thead>
            <tbody>
              {queue.slice(0, 12).map((q) => (
                <tr key={q.id} className="border-t border-slate-100" data-testid={`row-tracking-${q.id}`}>
                  <td className="py-1.5 font-mono text-[11px] text-slate-600">{q.orderId.slice(0, 8)}</td>
                  <td className="py-1.5">{q.eventKind}</td>
                  <td className="py-1.5">
                    <span className={`text-[10px] px-1.5 py-0.5 rounded ${q.status === "sent" ? "bg-emerald-50 text-emerald-700" : q.status === "discarded" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700"}`}>{q.status}</span>
                  </td>
                  <td className="py-1.5 text-right text-slate-600">{q.attempts}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title="Telefon-svarteliste" subtitle="Numre som blokkeres globalt under checkout" className="col-span-5">
        <div className="text-[11px] text-slate-500 mb-2" data-testid="text-blacklist-count">{t("svindelSenter:aktiveOppfoeringer", { count: entries.length })}</div>
        <div className="overflow-x-auto max-h-[260px]">
          <table className="w-full text-[12px]">
            <thead className="text-[10px] uppercase text-slate-500">
              <tr><th className="text-left py-1">Telefon</th><th className="text-left py-1">{t("svindelSenter:aarsak")}</th></tr>
            </thead>
            <tbody>
              {entries.slice(0, 12).map((e) => (
                <tr key={e.id} className="border-t border-slate-100" data-testid={`row-blacklist-${e.id}`}>
                  <td className="py-1.5 font-mono">{e.phone}</td>
                  <td className="py-1.5 text-slate-600">{e.reason ?? "—"}</td>
                </tr>
              ))}
              {entries.length === 0 && <tr><td colSpan={2} className="py-3 text-slate-400 text-center">{t("svindelSenter:ingenOppfoeringer")}</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
