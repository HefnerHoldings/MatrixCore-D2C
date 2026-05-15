import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useEscClose } from "./_shell";
import { useMockApiMutation, useMockApiResource } from "@/lib/useMockApi";
import { loadJSON, parseTidToTs, formatTidShort } from "./_hubPersistence";
import IdentitetsGraf from "./_IdentitetsGraf";
import { EntityActivityHistory } from "@/components/admin/EntityActivityHistory";
import {
  formatCurrency, useCustomerJourney,
  useCustomerNotes, useCreateCustomerNote, useUpdateCustomerNote, useDeleteCustomerNote,
  useCustomerTasks, useCreateCustomerTask, useUpdateCustomerTask,
  useCustomerHealthHistory, useCustomerHealthCurrent,
  useCustomerLoyaltySnapshot, useCustomerSubscriptionSummary, useCustomerRecentCases,
  useUpdateCustomerTags, useSendCustomerSms, useSendCustomerEmail,
  useCustomerRecommendations, useMergeCustomers, useAdminUsers,
  type JourneySession, type JourneySignal,
} from "@/hooks/useAdminApi";

// Task #227 (T7) — utvidet Kunde-360: 5 nye faner + identitets-graf + saksmappe-eksport.
// Task #1984 (K-2) — utvidet med faner Helse, Notater & oppgaver, Anbefalinger,
// inline e-post/SMS, merge-dialog, tag-chip-editor og consent-tidslinje.
// Task #1986 (K-4) — utvidet med faner Reise-kart, AI-Innsikt og A/B-rapport.
type KundeFane =
  | "detaljer"
  | "reise"
  | "aktivitet"
  | "helse"
  | "notater"
  | "anbefalinger"
  | "dokumenter"
  | "vilkar"
  | "fingerprint"
  | "sporing"
  | "reskontro"
  | "reisekart"
  | "innsikt"
  | "abtest"
  | "historikk";

// Task #1986 (K-4) — typer for nye faner: bedrifts-info, AR-aging, journey-map,
// AI-insights og A/B-rapport. Felter speiler server-svar.
interface B2bHierarki {
  root: { id: string; company_name: string | null; org_number: string | null; customer_type: string | null; total_revenue: number | null; total_orders: number | null } | null;
  related: Array<{ id: string; company_name: string | null; org_number: string | null; total_revenue: number | null; total_orders: number | null }>;
  priceList: { id: string; name: string; currency: string | null; default_discount_pct: number | null; is_active: boolean } | null;
}
interface ArAging {
  totalOutstandingOre: number;
  buckets: { current: number; "0_30": number; "31_60": number; "61_90": number; over_90: number };
  oldestDueAt: string | null;
  creditLimitOre: number | null;
  creditAvailableOre: number | null;
}
interface JourneyMapData {
  events: Array<{ id: string; lane: string; occurredAt: string; title: string; body?: string | null }>;
  laneCounts: Record<string, number>;
}
interface AiInsight {
  customerId: string;
  summary: string;
  facets: { strengths?: string[]; risks?: string[]; opportunities?: string[]; recommendedTone?: string };
  nextActions: Array<{ kind: string; label: string; rationale?: string }>;
  model: string | null;
  generatedAt: string;
}
interface AbReport {
  tests: Array<{
    testId: string; name: string; page: string | null; status: string; winnerVariant: string | null;
    variants: Array<{ variant: string; impressions: number; conversions: number; conversionRate: number; lastSeen: string }>;
  }>;
}

interface KundeDokument {
  id: string;
  kind: string;
  fileUrl: string;
  uploadedAt: string;
  fileName: string | null;
  notes: string | null;
}

interface KundeSamtykke {
  id: string;
  termsVersionId: string;
  acceptedAt: string;
  ip: string | null;
  text: string | null;
  version: string | null;
}

interface KundeFingerprint {
  hash: string;
  count: number;
  lastSeen: string | null;
}

interface KundeShipment {
  id: string;
  carrier: string | null;
  trackingNumber: string | null;
  status: string | null;
  createdAt: string;
  deliveredAt: string | null;
  orderId: string | null;
}

interface KundeReskontroRad {
  invoiceId: string;
  invoiceNumber: string | null;
  amount: number;
  outstanding: number;
  status: string;
  dueAt: string | null;
  paidAt: string | null;
}

function fmtTid(d: string | null): string {
  if (!d) return "—";
  const dt = new Date(d);
  return `${String(dt.getDate()).padStart(2, "0")}.${String(dt.getMonth() + 1).padStart(2, "0")}.${dt.getFullYear()}`;
}

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-48 bg-slate-200 rounded" />
          <div className="space-y-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-10 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

type Kpi = { label: string; verdi: string };
type RawTag = { navn: string; tone: string };
type Tag = { navn: string; tone: string };
type Ordre = { id: string; dato: string; belop: string; status: string };
type Hendelse = { ikon: string; tekst: string; tid: string };
type Adresse = { gate: string; postnr: string; by: string; type: string };

type RawKundeDetalj = {
  kpiRader: Kpi[];
  tagger: RawTag[];
  ordrer: Ordre[];
  totalAntallOrdrer: number;
  interaksjoner: Hendelse[];
  adresse: Adresse;
};

type KundeDetalj = {
  kpiRader: Kpi[];
  tagger: Tag[];
  ordrer: Ordre[];
  totalAntallOrdrer: number;
  interaksjoner: Hendelse[];
  adresse: Adresse;
};

export type KundeRecord = {
  id: string;
  navn: string;
  initialer: string;
  segment?: string;
};

const standardRecord: KundeRecord = {
  id: "—",
  navn: "—",
  initialer: "—",
};

const tagTone: Record<string, string> = {
  VIP:    "bg-amber-50 text-amber-700",
  Loyal:  "bg-emerald-50 text-emerald-700",
  Steady: "bg-cyan-50 text-cyan-700",
  Risiko: "bg-rose-50 text-rose-700",
  Tapt:   "bg-slate-100 text-slate-500",
  Ny:     "bg-blue-50 text-blue-700",
  violet: "bg-violet-50 text-violet-700",
  default: "bg-slate-100 text-slate-700",
};

function tonePill(toneKey: string) {
  return tagTone[toneKey] ?? tagTone.default;
}

function mapDetalj(raw: RawKundeDetalj): KundeDetalj {
  return {
    ...raw,
    tagger: raw.tagger.map((t) => ({ navn: t.navn, tone: tonePill(t.tone) })),
  };
}

type RefusjonLink = { id: string; ordre: string; produkt: string; arsak: string; tid: string };

const refusjonerByKunde: Record<string, RefusjonLink[]> = {
  "AB": [{ id: "RET-1042", ordre: "#4892", produkt: "SPF50 Mineral", arsak: "Skadet", tid: "23 apr 2026" }],
  "IH": [{ id: "RET-1037", ordre: "#4879", produkt: "SPF50 Mineral", arsak: "Skadet", tid: "20 apr 2026" }],
};

function SkeletonBlock({ className = "" }: { className?: string }) {
  return <div className={`bg-slate-100 rounded animate-pulse ${className}`} />;
}

type AktivitetType = "notat" | "kommentar" | "endring";
type AktivitetEntry = {
  type: AktivitetType;
  ikon: string;
  ts: number;
  tid: string;
  av: string;
  tittel: string;
  sub?: string;
  kontekst: string;
};

type LagretNotat = { tekst: string; av: string; tid: string; ts?: number };
type LagretKommentar = { tekst: string; av: string; tid: string; ts?: number };

const typePillTone: Record<AktivitetType, string> = {
  notat:     "bg-amber-50 text-amber-700",
  kommentar: "bg-violet-50 text-violet-700",
  endring:   "bg-slate-100 text-slate-700",
};

const typeLabel: Record<AktivitetType, string> = {
  notat:     "Notat",
  kommentar: "Kommentar",
  endring:   "Endring",
};

// =================================================================
// Reise-fane: ekte adferdsdata for én kunde
// =================================================================

function relTid(d: string | null | undefined, tr: (k: string, opts?: Record<string, unknown>) => string): string {
  if (!d) return "—";
  const t = new Date(d).getTime();
  if (!Number.isFinite(t)) return String(d);
  const diff = Date.now() - t;
  const min = Math.round(diff / 60_000);
  if (min < 1) return tr("customers.drawer.journey.justNow");
  if (min < 60) return tr("customers.drawer.journey.minAgo", { count: min });
  const h = Math.round(min / 60);
  if (h < 24) return tr("customers.drawer.journey.hoursAgo", { count: h });
  const dager = Math.round(h / 24);
  if (dager < 30) return tr("customers.drawer.journey.daysAgo", { count: dager });
  return new Date(t).toLocaleDateString("nb-NO");
}

function durMs(ms: number | null | undefined): string {
  if (!ms || ms < 0) return "—";
  if (ms < 1000) return `${ms} ms`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  return `${m} min`;
}

function fraudTone(score: number | null | undefined, tr: (k: string) => string): { bg: string; text: string; label: string } {
  const s = score ?? 0;
  if (s >= 70) return { bg: "bg-rose-50",   text: "text-rose-700",    label: tr("customers.drawer.journey.highRisk") };
  if (s >= 40) return { bg: "bg-amber-50",  text: "text-amber-700",   label: tr("customers.drawer.journey.mediumRisk") };
  if (s > 0)   return { bg: "bg-emerald-50", text: "text-emerald-700", label: tr("customers.drawer.journey.lowRisk") };
  return        { bg: "bg-slate-50",   text: "text-slate-600",   label: tr("customers.drawer.journey.noScore") };
}

function ReisePanelKpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-md border border-slate-200 p-2.5 bg-white">
      <div className="text-[10px] tracking-wider text-slate-500 uppercase">{label}</div>
      <div className="text-sm font-semibold text-slate-900 mt-1 tabular-nums">{value}</div>
      {sub && <div className="text-[10px] text-slate-500 mt-0.5">{sub}</div>}
    </div>
  );
}

function ReiseSesjon({ s }: { s: JourneySession }) {
  const { t: tr } = useTranslation();
  const [open, setOpen] = useState(false);
  const b = s.behavioral;
  const flags: string[] = [];
  if (b?.honeypotFilled) flags.push("honeypot");
  if (b?.webdriverDetected) flags.push("webdriver");
  for (const h of b?.headlessSignals ?? []) flags.push(h);
  const utmLabel = s.utmSource ? `${s.utmSource}${s.utmMedium ? `/${s.utmMedium}` : ""}` : (s.trafficType ?? tr("customers.drawer.journey.direct"));
  return (
    <li className="border border-slate-200 rounded-md bg-white" data-testid={`row-sesjon-${s.id.slice(0, 8)}`}>
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full text-left px-3 py-2 flex items-start gap-3 hover:bg-slate-50"
        data-testid={`btn-toggle-sesjon-${s.id.slice(0, 8)}`}
      >
        <div className="text-[10px] tabular-nums w-16 text-slate-500 mt-0.5">{relTid(s.firstSeen, tr)}</div>
        <div className="flex-1 min-w-0">
          <div className="text-sm text-slate-800 truncate">
            {s.landingPage ?? "—"}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
            <span>{utmLabel}</span>
            <span>·</span>
            <span>{s.device ?? "?"} {s.browser ? `· ${s.browser}` : ""}</span>
            {b && <><span>·</span><span>{tr("customers.drawer.journey.pages", { count: b.pageViewCount })}</span></>}
            {b && <><span>·</span><span>{durMs(b.totalDurationMs)}</span></>}
            {flags.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-rose-50 text-rose-700 text-[10px]">{flags.join(", ")}</span>
            )}
          </div>
        </div>
        <div className="text-slate-400 text-xs">{open ? "▾" : "▸"}</div>
      </button>
      {open && (
        <div className="px-3 pb-3 pt-0 border-t border-slate-100 bg-slate-50/40">
          {b && (
            <div className="grid grid-cols-4 gap-2 text-[11px] my-2">
              <div><span className="text-slate-500">{tr("customers.drawer.journey.scrollDepth")}:</span> <span className="tabular-nums">{b.scrollDepthMaxPct ?? "—"}%</span></div>
              <div><span className="text-slate-500">{tr("customers.drawer.journey.toCheckout")}:</span> <span className="tabular-nums">{durMs(b.timeToCheckoutMs)}</span></div>
              <div><span className="text-slate-500">{tr("customers.drawer.journey.paste")}:</span> <span className="tabular-nums">{b.pasteEventCount}</span></div>
              <div><span className="text-slate-500">{tr("customers.drawer.journey.corrections")}:</span> <span className="tabular-nums">{b.fieldCorrectionCount}</span></div>
              <div><span className="text-slate-500">{tr("customers.drawer.journey.mouseLinearity")}:</span> <span className="tabular-nums">{b.mouseLinearityScore ?? "—"}</span></div>
              <div><span className="text-slate-500">{tr("customers.drawer.journey.events")}:</span> <span className="tabular-nums">{b.eventCount}</span></div>
              <div className="col-span-2"><span className="text-slate-500">{tr("customers.drawer.journey.resultedInOrder")}:</span> <span className="font-mono">{b.resultedInOrderId ? b.resultedInOrderId.slice(0, 8) : tr("customers.drawer.journey.no")}</span></div>
            </div>
          )}
          {s.pageViews.length > 0 ? (
            <ol className="space-y-1 mt-2">
              {s.pageViews.map((pv) => (
                <li key={pv.id} className="text-[11px] text-slate-700 flex items-baseline gap-2">
                  <span className="text-slate-400 tabular-nums w-12 shrink-0">{relTid(pv.createdAt, tr)}</span>
                  <span className="truncate flex-1" title={pv.url}>{pv.title || pv.url}</span>
                  <span className="text-slate-400 tabular-nums shrink-0">{durMs(pv.durationMs)}</span>
                </li>
              ))}
            </ol>
          ) : (
            <div className="text-[11px] text-slate-500 italic">{tr("customers.drawer.journey.noPages")}</div>
          )}
        </div>
      )}
    </li>
  );
}

function ReiseSignal({ s }: { s: JourneySignal }) {
  const { t: tr } = useTranslation();
  return (
    <li className="border border-slate-100 rounded px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2" data-testid={`row-signal-${s.id.slice(0, 8)}`}>
      <span className="font-mono text-slate-700">{s.eventKind}</span>
      <span className="text-slate-500 tabular-nums">{relTid(s.occurredAt, tr)}</span>
    </li>
  );
}

function ReisePanel({ customerId }: { customerId: string }) {
  const { t: tr } = useTranslation();
  const q = useCustomerJourney(customerId);
  const data = q.data;
  return (
    <div className="flex-1 overflow-auto px-6 py-5 space-y-5" data-testid="panel-reise">
      {q.isLoading && <div className="text-[12px] text-slate-500" data-testid="state-reise-laster">{tr("customers.drawer.journey.loading")}</div>}
      {q.isError && (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-3 text-sm text-rose-700" data-testid="state-reise-feil">
          {tr("customers.drawer.journey.errorPrefix")}: {(q.error as Error).message}
        </div>
      )}
      {data && (
        <>
          {/* KPI-strip — gir et raskt overblikk over kundens digitale fotavtrykk */}
          <section>
            <div className="grid grid-cols-4 gap-2">
              <ReisePanelKpi label={tr("customers.drawer.journey.kpiOrders")} value={String(data.summary.totalOrders)} sub={`${formatCurrency(data.summary.totalRevenue)}`} />
              <ReisePanelKpi label={tr("customers.drawer.journey.kpiSessions")} value={String(data.sessions.length)} sub={tr("customers.drawer.journey.visitorIds", { count: data.summary.visitorIdCount })} />
              <ReisePanelKpi label={tr("customers.drawer.journey.kpiTouchpoints")} value={String(data.touchpoints.length)} sub={tr("customers.drawer.journey.last100")} />
              <ReisePanelKpi
                label={tr("customers.drawer.journey.kpiFraudScore")}
                value={data.fraud.profiles[0]?.lastCompositeScore !== undefined && data.fraud.profiles[0]?.lastCompositeScore !== null
                  ? String(Math.round(data.fraud.profiles[0]!.lastCompositeScore!))
                  : "—"}
                sub={fraudTone(data.fraud.profiles[0]?.lastCompositeScore, tr).label}
              />
            </div>
          </section>

          {/* Fraud-signaler inline — viktig at kundeansvarlig ser dette uten å bytte fane */}
          {(data.fraud.profiles.length > 0 || data.fraud.recentSignals.length > 0) && (
            <section data-testid="section-reise-fraud">
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{tr("customers.drawer.journey.fraudSignals")}</div>
              {data.fraud.profiles.map((p) => {
                const tone = fraudTone(p.lastCompositeScore, tr);
                return (
                  <div key={p.id} className={`rounded-md border border-slate-200 p-3 mb-2 ${tone.bg}`} data-testid={`card-fraud-${p.id.slice(0, 8)}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className={`text-sm font-semibold ${tone.text}`}>
                          {tone.label}{p.lastCompositeScore !== null ? ` — ${tr("customers.drawer.journey.score")} ${Math.round(p.lastCompositeScore)}` : ""}
                        </div>
                        <div className="text-[11px] text-slate-600 mt-0.5">
                          {tr("customers.drawer.journey.sessionsCount", { count: p.sessionCount })} · {tr("customers.drawer.journey.ordersCount", { count: p.orderCount })} · {tr("customers.drawer.journey.lastSeen")} {relTid(p.lastSeenAt, tr)}
                        </div>
                        {p.manualLabel && (
                          <div className="text-[11px] text-slate-700 mt-1">
                            {tr("customers.drawer.journey.manual")}: <span className="font-medium">{p.manualLabel}</span>
                            {p.labelReason && <span className="text-slate-500"> — {p.labelReason}</span>}
                          </div>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-500 font-mono shrink-0">{p.visitorId.slice(0, 12)}…</div>
                    </div>
                    {p.preferredFingerprintIds.length > 0 && (
                      <div className="text-[10px] text-slate-500 mt-2">
                        {tr("customers.drawer.journey.fingerprints")}: <span className="font-mono">{p.preferredFingerprintIds.slice(0, 3).map((f) => f.slice(0, 8)).join(", ")}{p.preferredFingerprintIds.length > 3 ? "…" : ""}</span>
                      </div>
                    )}
                    {p.preferredIps.length > 0 && (
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        {tr("customers.drawer.journey.ip")}: <span className="font-mono">{p.preferredIps.slice(0, 3).join(", ")}{p.preferredIps.length > 3 ? "…" : ""}</span>
                      </div>
                    )}
                  </div>
                );
              })}
              {data.fraud.recentSignals.length > 0 && (
                <details className="mt-2">
                  <summary className="text-[11px] text-slate-600 cursor-pointer hover:underline">{tr("customers.drawer.journey.showRecentSignals", { count: data.fraud.recentSignals.length })}</summary>
                  <ul className="space-y-1 mt-2">
                    {data.fraud.recentSignals.map((s) => <ReiseSignal key={s.id} s={s} />)}
                  </ul>
                </details>
              )}
            </section>
          )}

          {/* Sesjon-tidslinje */}
          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{tr("customers.drawer.journey.sessionsTitle", { count: data.sessions.length })}</div>
            {data.sessions.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-reise-sesjoner-tom">
                {tr("customers.drawer.journey.noSessions")}
              </div>
            ) : (
              <ul className="space-y-2" data-testid="list-reise-sesjoner">
                {data.sessions.map((s) => <ReiseSesjon key={s.id} s={s} />)}
              </ul>
            )}
          </section>

          {/* Identitets-graf — viser knytninger mellom telefon, e-post, fingerprint, IP */}
          {data.identity.nodes.length > 0 && (
            <section data-testid="section-reise-identitet">
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{tr("customers.drawer.journey.identityGraph", { nodes: data.identity.nodes.length, edges: data.identity.edges.length })}</div>
              <ul className="border border-slate-200 rounded-md divide-y divide-slate-100">
                {data.identity.nodes.map((n) => (
                  <li key={n.id} className={`px-3 py-1.5 flex items-center justify-between text-[12px] ${n.isFlagged ? "bg-rose-50" : ""}`} data-testid={`row-identity-${n.id.slice(0, 8)}`}>
                    <span><span className="text-[10px] text-slate-500 uppercase mr-2">{n.kind}</span><span className="font-mono">{n.normalizedValue}</span></span>
                    {n.isFlagged && <span className="text-[10px] text-rose-700">⚑ {tr("customers.drawer.journey.flagged")}</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}

// =================================================================
// Task #1984 K-2 — Helse, Notater & oppgaver, Anbefalinger
// =================================================================

function fmtDateTime(d: string | null | undefined): string {
  if (!d) return "—";
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return String(d);
  return `${String(dt.getDate()).padStart(2, "0")}.${String(dt.getMonth() + 1).padStart(2, "0")}.${dt.getFullYear()} ${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
}

function HelsePanel({ customerId }: { customerId: string }) {
  const { t } = useTranslation();
  const current = useCustomerHealthCurrent(customerId);
  const history = useCustomerHealthHistory(customerId, 90);

  const score = current.data?.snapshot?.healthScore ?? current.data?.denormalized?.healthScore ?? null;
  const components = current.data?.snapshot?.components ?? {};
  const denorm = current.data?.denormalized;
  const points = history.data?.history ?? [];
  const max = 100;
  const w = 560;
  const h = 80;

  return (
    <div className="flex-1 overflow-auto px-6 py-5 space-y-5" data-testid="panel-helse">
      <section>
        <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">
          {t("customers.drawer.health.scoreLabel")}
        </div>
        {current.isLoading ? (
          <div className="text-[12px] text-slate-500">{t("common.loading")}</div>
        ) : (
          <div className="rounded-md border border-slate-200 p-4 bg-white">
            <div className="flex items-baseline gap-3">
              <div className="text-3xl font-semibold text-slate-900 tabular-nums" data-testid="text-helse-score">
                {score !== null ? Math.round(score) : "—"}
              </div>
              <div className="text-[11px] text-slate-500">/ 100</div>
            </div>
            {denorm?.healthScoreUpdatedAt && (
              <div className="text-[11px] text-slate-500 mt-1">
                {t("customers.drawer.health.lastUpdated")}: {fmtDateTime(denorm.healthScoreUpdatedAt)}
              </div>
            )}
          </div>
        )}
      </section>

      {Object.keys(components).length > 0 && (
        <section>
          <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">
            {t("customers.drawer.health.components")}
          </div>
          <ul className="border border-slate-200 rounded-md divide-y divide-slate-100 bg-white">
            {Object.entries(components).map(([key, val]) => (
              <li key={key} className="px-3 py-2 flex items-center justify-between" data-testid={`row-helse-komponent-${key}`}>
                <span className="text-sm text-slate-700 capitalize">{key}</span>
                <span className="text-sm font-semibold tabular-nums text-slate-900">{Math.round(Number(val) || 0)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">
          {t("customers.drawer.health.trend90d")}
        </div>
        {history.isLoading ? (
          <div className="text-[12px] text-slate-500">{t("common.loading")}</div>
        ) : points.length === 0 ? (
          <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-helse-trend-tom">
            {t("customers.drawer.health.noHistory")}
          </div>
        ) : (
          <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-20 border border-slate-200 rounded-md bg-white" data-testid="chart-helse-trend">
            <polyline
              fill="none"
              stroke="#0891b2"
              strokeWidth="1.5"
              points={points
                .map((p, i) => {
                  const x = (i / Math.max(1, points.length - 1)) * (w - 8) + 4;
                  const y = h - 4 - ((p.healthScore / max) * (h - 8));
                  return `${x.toFixed(1)},${y.toFixed(1)}`;
                })
                .join(" ")}
            />
          </svg>
        )}
      </section>

      {denorm && (
        <section>
          <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">
            {t("customers.drawer.health.predictions")}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-md border border-slate-200 p-2.5 bg-white" data-testid="card-helse-nps">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase">{t("customers.drawer.health.lastNps")}</div>
              <div className="text-sm font-semibold text-slate-900 mt-1 tabular-nums">{denorm.lastNpsScore ?? "—"}</div>
            </div>
            <div className="rounded-md border border-slate-200 p-2.5 bg-white" data-testid="card-helse-nextorder">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase">{t("customers.drawer.health.predictedNextOrder")}</div>
              <div className="text-sm font-semibold text-slate-900 mt-1">{fmtDateTime(denorm.predictedNextOrderAt)}</div>
            </div>
            <div className="rounded-md border border-slate-200 p-2.5 bg-white" data-testid="card-helse-clv">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase">{t("customers.drawer.health.predictedClv")}</div>
              <div className="text-sm font-semibold text-slate-900 mt-1 tabular-nums">
                {denorm.predictedClv12mOre !== null ? formatCurrency(denorm.predictedClv12mOre) : "—"}
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

function NotaterPanel({ customerId }: { customerId: string }) {
  const { t } = useTranslation();
  const notes = useCustomerNotes(customerId);
  const tasks = useCustomerTasks(customerId);
  const createNote = useCreateCustomerNote(customerId);
  const updateNote = useUpdateCustomerNote(customerId);
  const deleteNote = useDeleteCustomerNote(customerId);
  const createTask = useCreateCustomerTask(customerId);
  const updateTask = useUpdateCustomerTask(customerId);
  const adminUsers = useAdminUsers();

  const [noteText, setNoteText] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskAssignee, setTaskAssignee] = useState<string>("");
  const [taskDue, setTaskDue] = useState<string>("");

  const submitNote = async () => {
    const body = noteText.trim();
    if (!body) return;
    try {
      await createNote.mutateAsync({ body });
      setNoteText("");
    } catch { /* hook reports error via state */ }
  };

  const submitTask = async () => {
    const title = taskTitle.trim();
    if (!title) return;
    try {
      await createTask.mutateAsync({
        title,
        assignee: taskAssignee || null,
        dueAt: taskDue ? new Date(taskDue).toISOString() : null,
      });
      setTaskTitle("");
      setTaskDue("");
    } catch { /* */ }
  };

  return (
    <div className="flex-1 overflow-auto px-6 py-5 space-y-5" data-testid="panel-notater">
      <section>
        <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">
          {t("customers.drawer.notes.heading")}
        </div>

        <div className="mb-3 rounded-md border border-slate-200 p-3 bg-slate-50/60">
          <textarea
            rows={2}
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            placeholder={t("customers.drawer.notes.placeholder")}
            className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white focus:outline-none focus:ring-1 focus:ring-slate-400 resize-none"
            data-testid="textarea-nytt-notat"
          />
          <div className="flex justify-end mt-2">
            <button
              type="button"
              onClick={submitNote}
              disabled={!noteText.trim() || createNote.isPending}
              className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800 disabled:opacity-40"
              data-testid="btn-lagre-notat"
            >
              {createNote.isPending ? t("common.saving") : t("customers.drawer.notes.save")}
            </button>
          </div>
        </div>

        {notes.isLoading ? (
          <div className="text-[12px] text-slate-500">{t("common.loading")}</div>
        ) : (notes.data?.notes ?? []).length === 0 ? (
          <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-notater-tom">
            {t("customers.drawer.notes.empty")}
          </div>
        ) : (
          <ul className="space-y-2">
            {(notes.data?.notes ?? []).map((n) => (
              <li
                key={n.id}
                className={`border border-slate-200 rounded-md p-3 ${n.pinned ? "bg-amber-50/70 border-amber-200" : "bg-white"}`}
                data-testid={`row-notat-${n.id.slice(0, 8)}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="text-sm text-slate-800 whitespace-pre-wrap flex-1 min-w-0">{n.body}</div>
                  <div className="flex gap-1 shrink-0">
                    <button
                      onClick={() => updateNote.mutate({ noteId: n.id, pinned: !n.pinned })}
                      className="text-[11px] text-slate-500 hover:text-amber-700"
                      title={n.pinned ? t("customers.drawer.notes.unpin") : t("customers.drawer.notes.pin")}
                      data-testid={`btn-notat-pin-${n.id.slice(0, 8)}`}
                    >
                      {n.pinned ? "★" : "☆"}
                    </button>
                    <button
                      onClick={() => {
                        if (window.confirm(t("customers.drawer.notes.confirmDelete"))) deleteNote.mutate(n.id);
                      }}
                      className="text-[11px] text-slate-500 hover:text-rose-700"
                      data-testid={`btn-notat-slett-${n.id.slice(0, 8)}`}
                    >
                      ✕
                    </button>
                  </div>
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  {n.adminName ?? t("common.system")} · {fmtDateTime(n.createdAt)}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">
          {t("customers.drawer.tasks.heading")}
        </div>

        <div className="mb-3 rounded-md border border-slate-200 p-3 bg-slate-50/60">
          <input
            type="text"
            value={taskTitle}
            onChange={(e) => setTaskTitle(e.target.value)}
            placeholder={t("customers.drawer.tasks.titlePlaceholder")}
            className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white focus:outline-none focus:ring-1 focus:ring-slate-400 mb-2"
            data-testid="input-oppgave-tittel"
          />
          <div className="flex gap-2 flex-wrap">
            <select
              value={taskAssignee}
              onChange={(e) => setTaskAssignee(e.target.value)}
              className="text-sm border border-slate-200 rounded-md px-2 py-1.5 bg-white"
              data-testid="select-oppgave-assignee"
            >
              <option value="">{t("customers.drawer.tasks.unassigned")}</option>
              {(adminUsers.data?.users ?? []).map((u: { id: string; displayName?: string | null; username: string }) => (
                <option key={u.id} value={u.id}>{u.displayName || u.username}</option>
              ))}
            </select>
            <input
              type="date"
              value={taskDue}
              onChange={(e) => setTaskDue(e.target.value)}
              className="text-sm border border-slate-200 rounded-md px-2 py-1.5 bg-white"
              data-testid="input-oppgave-due"
            />
            <button
              type="button"
              onClick={submitTask}
              disabled={!taskTitle.trim() || createTask.isPending}
              className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800 disabled:opacity-40 ml-auto"
              data-testid="btn-lagre-oppgave"
            >
              {createTask.isPending ? t("common.saving") : t("customers.drawer.tasks.create")}
            </button>
          </div>
        </div>

        {tasks.isLoading ? (
          <div className="text-[12px] text-slate-500">{t("common.loading")}</div>
        ) : (tasks.data?.tasks ?? []).length === 0 ? (
          <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-oppgaver-tom">
            {t("customers.drawer.tasks.empty")}
          </div>
        ) : (
          <ul className="space-y-2">
            {(tasks.data?.tasks ?? []).map((tk) => (
              <li
                key={tk.id}
                className={`border border-slate-200 rounded-md p-3 ${tk.status === "done" ? "bg-emerald-50/40 opacity-75" : "bg-white"}`}
                data-testid={`row-oppgave-${tk.id.slice(0, 8)}`}
              >
                <div className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={tk.status === "done"}
                    onChange={(e) => updateTask.mutate({ taskId: tk.id, status: e.target.checked ? "done" : "open" })}
                    className="mt-1"
                    data-testid={`checkbox-oppgave-${tk.id.slice(0, 8)}`}
                  />
                  <div className="flex-1 min-w-0">
                    <div className={`text-sm ${tk.status === "done" ? "line-through text-slate-500" : "text-slate-800"}`}>{tk.title}</div>
                    {tk.body && <div className="text-[12px] text-slate-600 mt-0.5">{tk.body}</div>}
                    <div className="text-[11px] text-slate-500 mt-1">
                      {tk.assigneeName ?? t("customers.drawer.tasks.unassigned")}
                      {tk.dueAt ? ` · ${t("customers.drawer.tasks.due")} ${fmtTid(tk.dueAt)}` : ""}
                    </div>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function AnbefalingerPanel({ customerId }: { customerId: string }) {
  const { t } = useTranslation();
  const recommend = useCustomerRecommendations(customerId);
  const data = recommend.data;

  return (
    <div className="flex-1 overflow-auto px-6 py-5 space-y-4" data-testid="panel-anbefalinger">
      <div className="flex items-center justify-between">
        <div className="text-[11px] tracking-wider text-slate-500 uppercase">
          {t("customers.drawer.recommendations.heading")}
        </div>
        <button
          onClick={() => recommend.mutate()}
          disabled={recommend.isPending}
          className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800 disabled:opacity-40"
          data-testid="btn-generer-anbefalinger"
        >
          {recommend.isPending
            ? t("customers.drawer.recommendations.generating")
            : data
              ? t("customers.drawer.recommendations.regenerate")
              : t("customers.drawer.recommendations.generate")}
        </button>
      </div>

      <p className="text-[12px] text-slate-500">{t("customers.drawer.recommendations.intro")}</p>

      {recommend.isError && (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700" data-testid="state-anbefalinger-feil">
          {(recommend.error as Error).message}
        </div>
      )}

      {data && (
        <>
          {data.summary && (
            <div className="rounded-md border border-slate-200 p-3 bg-slate-50/60 text-sm text-slate-800" data-testid="text-anbefalinger-summary">
              {data.summary}
            </div>
          )}
          {(data.actions ?? []).length === 0 ? (
            <div className="text-[12px] text-slate-500">{t("customers.drawer.recommendations.empty")}</div>
          ) : (
            <ul className="space-y-2">
              {data.actions.map((a, i) => {
                const tone = a.priority === "high" ? "border-rose-200 bg-rose-50/40"
                  : a.priority === "medium" ? "border-amber-200 bg-amber-50/40"
                  : "border-slate-200 bg-white";
                return (
                  <li key={i} className={`rounded-md border p-3 ${tone}`} data-testid={`row-anbefaling-${i}`}>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-white/60 text-slate-700 font-medium">
                        {t(`customers.drawer.recommendations.priority.${a.priority}`)}
                      </span>
                      <span className="text-[10px] uppercase tracking-wider text-slate-500">{a.actionType}</span>
                    </div>
                    <div className="text-sm font-semibold text-slate-900">{a.title}</div>
                    <div className="text-[12px] text-slate-700 mt-1 whitespace-pre-wrap">{a.description}</div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {!data && !recommend.isPending && (
        <div className="rounded-md border border-dashed border-slate-200 p-4 text-[12px] text-slate-500" data-testid="text-anbefalinger-tom">
          {t("customers.drawer.recommendations.placeholder")}
        </div>
      )}
    </div>
  );
}

// =================================================================
// Task #2007 (RR-5) — Retur-fraud-badge i header
// Viser kun chip når serveren flagger kunden («≥3 returer på 90 dager»
// eller tilsvarende). Best-effort: feiler stille ved manglende data.
// =================================================================
interface ReturnFraudSummary {
  customerId: string;
  windowDays: number;
  totalReturns: number;
  refundedReturns: number;
  rejectedReturns: number;
  flagged: boolean;
  signals: Array<{ kind: string | null; severity: string | null; at: string | null; details: unknown }>;
}
function ReturFraudBadge({ customerId }: { customerId: string }) {
  const { t } = useTranslation();
  const q = useQuery<ReturnFraudSummary>({
    queryKey: [`/api/admin/customers/${customerId}/return-fraud-summary`],
    staleTime: 5 * 60_000,
    retry: false,
  });
  const d = q.data;
  if (!d || !d.flagged) return null;
  const signals = Array.isArray(d.signals) ? d.signals : [];
  const tooltip = signals.length > 0
    ? signals.map((s) => `${s.kind ?? "signal"}${s.severity ? ` (${s.severity})` : ""}`).join(" · ")
    : t("customers.drawer.returnFraud.tooltipFallback", {
        count: d.totalReturns,
        defaultValue: "{{count}} returer siste {{days}} dager",
        days: d.windowDays,
      });
  return (
    <div
      className="mt-2 inline-flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] text-amber-900"
      data-testid={`badge-return-fraud-${customerId}`}
      title={tooltip}
    >
      <span aria-hidden="true">⚠</span>
      <span className="font-medium">
        {t("customers.drawer.returnFraud.badge", {
          count: d.totalReturns,
          defaultValue: "{{count}} retur(er) siste {{days}} dager",
          days: d.windowDays,
        })}
      </span>
    </div>
  );
}

// =================================================================
// Tag chip-editor i header
// =================================================================
function TagChipEditor({ customerId, initialTags }: { customerId: string; initialTags: string[] }) {
  const { t } = useTranslation();
  const update = useUpdateCustomerTags(customerId);
  const [tags, setTags] = useState<string[]>(initialTags);
  const [editing, setEditing] = useState(false);
  const [input, setInput] = useState("");

  useEffect(() => { setTags(initialTags); }, [initialTags, customerId]);

  const commit = async (next: string[]) => {
    const cleaned = Array.from(new Set(next.map((s) => s.trim()).filter(Boolean)));
    setTags(cleaned);
    try { await update.mutateAsync(cleaned); } catch { setTags(tags); }
  };

  const addTag = async () => {
    const v = input.trim();
    if (!v) return;
    setInput("");
    await commit([...tags, v]);
  };

  const removeTag = async (tag: string) => {
    await commit(tags.filter((t) => t !== tag));
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5 mt-3" data-testid="tag-chip-editor">
      {tags.map((tag) => (
        <span key={tag} className="text-[11px] px-2 py-0.5 rounded-full font-medium bg-slate-100 text-slate-700 inline-flex items-center gap-1" data-testid={`chip-tag-${tag.toLowerCase()}`}>
          {tag}
          {editing && (
            <button
              onClick={() => removeTag(tag)}
              className="text-slate-500 hover:text-rose-700 ml-0.5"
              data-testid={`btn-fjern-tag-${tag.toLowerCase()}`}
              aria-label={t("customers.drawer.tags.remove")}
            >×</button>
          )}
        </span>
      ))}
      {editing ? (
        <>
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTag(); } }}
            placeholder={t("customers.drawer.tags.addPlaceholder")}
            className="text-[11px] border border-slate-200 rounded-full px-2 py-0.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-400"
            data-testid="input-ny-tag"
          />
          <button onClick={addTag} className="text-[11px] text-slate-700 hover:text-slate-900" data-testid="btn-legg-til-tag">+</button>
          <button onClick={() => setEditing(false)} className="text-[11px] text-slate-500 hover:text-slate-700" data-testid="btn-tag-ferdig">{t("common.done")}</button>
        </>
      ) : (
        <button
          onClick={() => setEditing(true)}
          className="text-[11px] px-2 py-0.5 rounded-full border border-dashed border-slate-300 text-slate-600 hover:bg-slate-50"
          data-testid="btn-rediger-tags"
        >
          {tags.length === 0 ? t("customers.drawer.tags.add") : t("customers.drawer.tags.edit")}
        </button>
      )}
    </div>
  );
}

// =================================================================
// Inline e-post / SMS-modal
// =================================================================
function InlineMessageModal({
  customerId, channel, onClose,
}: {
  customerId: string; channel: "email" | "sms"; onClose: () => void;
}) {
  const { t } = useTranslation();
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; msg: string } | null>(null);
  const sms = useSendCustomerSms(customerId);
  const email = useSendCustomerEmail(customerId);
  const isPending = channel === "sms" ? sms.isPending : email.isPending;

  const send = async () => {
    setFeedback(null);
    try {
      if (channel === "sms") {
        const r = await sms.mutateAsync({ body });
        setFeedback({ kind: "ok", msg: r.message });
      } else {
        await email.mutateAsync({ subject, htmlContent: body.replace(/\n/g, "<br/>") });
        setFeedback({ kind: "ok", msg: t("customers.drawer.send.emailSent") });
      }
      setTimeout(onClose, 900);
    } catch (e) {
      setFeedback({ kind: "error", msg: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <div className="fixed inset-0 z-[60] grid place-items-center" data-testid={`modal-send-${channel}`}>
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative bg-white rounded-lg border border-slate-200 shadow-xl w-[480px] max-w-[90vw] p-5">
        <div className="text-base font-semibold text-slate-900 mb-3">
          {channel === "sms" ? t("customers.drawer.send.smsTitle") : t("customers.drawer.send.emailTitle")}
        </div>
        {channel === "email" && (
          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder={t("customers.drawer.send.subjectPlaceholder")}
            className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 mb-2"
            data-testid="input-send-subject"
          />
        )}
        <textarea
          rows={6}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={t("customers.drawer.send.bodyPlaceholder")}
          className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 resize-none"
          data-testid="textarea-send-body"
        />
        {feedback && (
          <div
            className={`mt-2 text-[12px] ${feedback.kind === "ok" ? "text-emerald-700" : "text-rose-700"}`}
            data-testid={`text-send-${feedback.kind}`}
          >
            {feedback.msg}
          </div>
        )}
        <div className="flex justify-end gap-2 mt-4">
          <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-send-avbryt">
            {t("common.cancel")}
          </button>
          <button
            onClick={send}
            disabled={isPending || !body.trim() || (channel === "email" && !subject.trim())}
            className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800 disabled:opacity-40"
            data-testid="btn-send-bekreft"
          >
            {isPending ? t("common.saving") : t("customers.drawer.send.sendBtn")}
          </button>
        </div>
      </div>
    </div>
  );
}

// =================================================================
// Merge-dialog
// =================================================================
function MergeDialog({ primaryId, onClose }: { primaryId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const [duplicatesText, setDuplicatesText] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; msg: string } | null>(null);
  const merge = useMergeCustomers();

  const submit = async () => {
    const ids = duplicatesText.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
    if (ids.length === 0) {
      setFeedback({ kind: "error", msg: t("customers.drawer.merge.noIds") });
      return;
    }
    try {
      const r = await merge.mutateAsync({ primaryId, duplicateIds: ids });
      setFeedback({ kind: "ok", msg: r.message });
      setTimeout(onClose, 1200);
    } catch (e) {
      setFeedback({ kind: "error", msg: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <div className="fixed inset-0 z-[60] grid place-items-center" data-testid="modal-merge">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative bg-white rounded-lg border border-slate-200 shadow-xl w-[480px] max-w-[90vw] p-5">
        <div className="text-base font-semibold text-slate-900 mb-1">{t("customers.drawer.merge.title")}</div>
        <div className="text-[12px] text-slate-500 mb-3">{t("customers.drawer.merge.intro")}</div>
        <div className="text-[11px] text-slate-500">{t("customers.drawer.merge.primary")}: <span className="font-mono text-slate-800">{primaryId}</span></div>
        <textarea
          rows={4}
          value={duplicatesText}
          onChange={(e) => setDuplicatesText(e.target.value)}
          placeholder={t("customers.drawer.merge.placeholder")}
          className="mt-2 w-full text-sm border border-slate-200 rounded-md px-3 py-2 font-mono resize-none"
          data-testid="textarea-merge-duplikat-ids"
        />
        {feedback && (
          <div className={`mt-2 text-[12px] ${feedback.kind === "ok" ? "text-emerald-700" : "text-rose-700"}`} data-testid={`text-merge-${feedback.kind}`}>
            {feedback.msg}
          </div>
        )}
        <div className="flex justify-end gap-2 mt-4">
          <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-merge-avbryt">
            {t("common.cancel")}
          </button>
          <button
            onClick={submit}
            disabled={merge.isPending || !duplicatesText.trim()}
            className="text-sm bg-rose-600 text-white rounded-md px-3 py-1.5 hover:bg-rose-700 disabled:opacity-40"
            data-testid="btn-merge-bekreft"
          >
            {merge.isPending ? t("common.saving") : t("customers.drawer.merge.confirm")}
          </button>
        </div>
      </div>
    </div>
  );
}

// =================================================================
// Detaljer-utvidelser: lojalitet, abo-nedtelling, nylige saker
// =================================================================
function DetaljerUtvidelser({ customerId }: { customerId: string }) {
  const { t } = useTranslation();
  const loyalty = useCustomerLoyaltySnapshot(customerId);
  const subs = useCustomerSubscriptionSummary(customerId);
  const cases = useCustomerRecentCases(customerId, 5);

  return (
    <section className="space-y-4" data-testid="section-detaljer-utvidelser">
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-md border border-slate-200 p-2.5 bg-white" data-testid="card-loyalty">
          <div className="text-[10px] tracking-wider text-slate-500 uppercase">{t("customers.drawer.detaljer.loyaltyPoints")}</div>
          <div className="text-sm font-semibold text-slate-900 mt-1 tabular-nums">
            {loyalty.data?.pointsBalance ?? "—"}
          </div>
          {loyalty.data?.tierName && (
            <div className="text-[10px] text-amber-700 mt-0.5">{loyalty.data.tierName}</div>
          )}
        </div>
        <div className="rounded-md border border-slate-200 p-2.5 bg-white" data-testid="card-sub-countdown">
          <div className="text-[10px] tracking-wider text-slate-500 uppercase">{t("customers.drawer.detaljer.nextRenewal")}</div>
          <div className="text-sm font-semibold text-slate-900 mt-1 tabular-nums">
            {subs.data?.daysUntilNext !== null && subs.data?.daysUntilNext !== undefined
              ? t("customers.drawer.detaljer.daysCount", { count: subs.data.daysUntilNext })
              : "—"}
          </div>
          {subs.data?.activeCount !== undefined && subs.data.activeCount > 0 && (
            <div className="text-[10px] text-slate-500 mt-0.5">
              {t("customers.drawer.detaljer.activeSubs", { count: subs.data.activeCount })}
            </div>
          )}
        </div>
        <div className="rounded-md border border-slate-200 p-2.5 bg-white" data-testid="card-recent-cases">
          <div className="text-[10px] tracking-wider text-slate-500 uppercase">{t("customers.drawer.detaljer.openCases")}</div>
          <div className="text-sm font-semibold text-slate-900 mt-1 tabular-nums">
            {(cases.data?.cases ?? []).filter((c) => c.status === "open" || c.status === "pending").length}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            {t("customers.drawer.detaljer.casesTotal", { count: cases.data?.cases?.length ?? 0 })}
          </div>
        </div>
      </div>

      {(cases.data?.cases ?? []).length > 0 && (
        <div>
          <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">
            {t("customers.drawer.detaljer.recentCases")}
          </div>
          <ul className="border border-slate-200 rounded-md divide-y divide-slate-100 bg-white">
            {(cases.data?.cases ?? []).slice(0, 5).map((c) => (
              <li key={c.id} className="px-3 py-2 flex items-center justify-between" data-testid={`row-recent-case-${c.id.slice(0, 8)}`}>
                <div className="min-w-0">
                  <div className="text-sm text-slate-800 truncate">{c.subject ?? c.channel}</div>
                  <div className="text-[11px] text-slate-500">{c.channel} · {c.slaCategory} · {fmtTid(c.createdAt)}</div>
                </div>
                <span className={`text-[11px] px-2 py-0.5 rounded-full shrink-0 ${
                  c.status === "open" ? "bg-amber-50 text-amber-700"
                  : c.status === "resolved" ? "bg-emerald-50 text-emerald-700"
                  : "bg-slate-100 text-slate-600"
                }`}>{c.status}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export function Kunde360DrawerOverlay({ onClose, record }: { onClose: () => void; record?: KundeRecord }) {
  useEscClose(onClose);
  const { t } = useTranslation();
  const typeLabelI18n: Record<AktivitetType, string> = {
    notat: t("customers.drawer.activity.types.notat"),
    kommentar: t("customers.drawer.activity.types.kommentar"),
    endring: t("customers.drawer.activity.types.endring"),
  };
  const r = record ?? standardRecord;
  const state = useMockApiResource<RawKundeDetalj>("customers", r.id, {
    refetchIntervalMs: 3000,
  });
  const [optimistiskEkstra, setOptimistiskEkstra] = useState<Hendelse[]>([]);
  const [notatTekst, setNotatTekst] = useState<string>("");
  const [notatBekreft, setNotatBekreft] = useState<string | null>(null);
  const { state: notatState, mutate: lagreNotat, reset: nullstillNotat } = useMockApiMutation<RawKundeDetalj>(
    "customers",
    r.id,
  );

  useEffect(() => {
    setOptimistiskEkstra([]);
    setNotatTekst("");
    setNotatBekreft(null);
    nullstillNotat();
  }, [r.id, nullstillNotat]);

  // Når serveren har bekreftet et optimistisk notat (refetch tar det med i
  // `interaksjoner`), fjerner vi den optimistiske kopien for å unngå at
  // notatet vises to ganger. Vi matcher på de feltene som lagres uendret.
  useEffect(() => {
    if (state.status !== "ready") return;
    const serverInteraksjoner = state.data.interaksjoner ?? [];
    if (serverInteraksjoner.length === 0) return;
    setOptimistiskEkstra((tidligere) => {
      if (tidligere.length === 0) return tidligere;
      const filtrert = tidligere.filter(
        (opt) => !serverInteraksjoner.some(
          (s) => s.tekst === opt.tekst && s.tid === opt.tid && s.ikon === opt.ikon,
        ),
      );
      return filtrert.length === tidligere.length ? tidligere : filtrert;
    });
  }, [state]);

  const grunnDetalj = state.status === "ready" ? mapDetalj(state.data) : null;
  const detalj: KundeDetalj | null = grunnDetalj
    ? { ...grunnDetalj, interaksjoner: [...optimistiskEkstra, ...grunnDetalj.interaksjoner] }
    : null;
  const visteOrdrer = detalj?.ordrer.slice(0, 4) ?? [];

  const [aktivFane, setAktivFane] = useState<KundeFane>("detaljer");
  const [typeFilter, setTypeFilter] = useState<"alle" | AktivitetType>("alle");
  const [avsenderFilter, setAvsenderFilter] = useState<string>("alle");
  const [reloadKey, setReloadKey] = useState(0);

  // Real-data lasting for de nye fanene (T7).
  const [dokumenter, setDokumenter] = useState<KundeDokument[] | null>(null);
  const [samtykker, setSamtykker] = useState<KundeSamtykke[] | null>(null);
  const [fingerprints, setFingerprints] = useState<KundeFingerprint[] | null>(null);
  const [shipments, setShipments] = useState<KundeShipment[] | null>(null);
  const [reskontro, setReskontro] = useState<KundeReskontroRad[] | null>(null);
  const [eksportLaster, setEksportLaster] = useState(false);
  const [eksportFeil, setEksportFeil] = useState<string | null>(null);
  const [sendModal, setSendModal] = useState<"email" | "sms" | null>(null);
  const [mergeOpen, setMergeOpen] = useState(false);
  // K-4 state
  const [b2bHierarki, setB2bHierarki] = useState<B2bHierarki | null>(null);
  const [arAging, setArAging] = useState<ArAging | null>(null);
  const [journeyMap, setJourneyMap] = useState<JourneyMapData | null>(null);
  const [aiInsight, setAiInsight] = useState<AiInsight | null | "missing">(null);
  const [aiLaster, setAiLaster] = useState(false);
  const [aiFeil, setAiFeil] = useState<string | null>(null);
  const [abReport, setAbReport] = useState<AbReport | null>(null);

  useEffect(() => {
    setDokumenter(null);
    setSamtykker(null);
    setFingerprints(null);
    setShipments(null);
    setReskontro(null);
    setEksportFeil(null);
    setB2bHierarki(null);
    setArAging(null);
    setJourneyMap(null);
    setAiInsight(null);
    setAbReport(null);
  }, [r.id]);

  // B2B-banner data + AR-aging hentes alltid (lette spørringer, vises betinget).
  useEffect(() => {
    let alive = true;
    fetch(`/api/admin/customers/${r.id}/hierarchy`, { credentials: "include" })
      .then((res) => (res.ok ? res.json() : null))
      .then((j) => alive && setB2bHierarki(j))
      .catch(() => {});
    fetch(`/api/admin/customers/${r.id}/ar-aging`, { credentials: "include" })
      .then((res) => (res.ok ? res.json() : null))
      .then((j) => alive && setArAging(j))
      .catch(() => {});
    return () => { alive = false; };
  }, [r.id]);

  // Lazy-last journey-map, ai-insight, ab-rapport når relevant fane åpnes.
  useEffect(() => {
    let alive = true;
    if (aktivFane === "reisekart" && journeyMap === null) {
      fetch(`/api/admin/customers/${r.id}/journey-map?days=365`, { credentials: "include" })
        .then((res) => (res.ok ? res.json() : { events: [], laneCounts: {} }))
        .then((j) => alive && setJourneyMap(j));
    }
    if (aktivFane === "innsikt" && aiInsight === null) {
      fetch(`/api/admin/customers/${r.id}/ai-insights`, { credentials: "include" })
        .then((res) => (res.ok ? res.json() : { insight: null }))
        .then((j) => alive && setAiInsight(j.insight ?? "missing"));
    }
    if (aktivFane === "abtest" && abReport === null) {
      fetch(`/api/admin/customers/${r.id}/ab-report`, { credentials: "include" })
        .then((res) => (res.ok ? res.json() : { tests: [] }))
        .then((j) => alive && setAbReport(j));
    }
    return () => { alive = false; };
  }, [aktivFane, r.id, journeyMap, aiInsight, abReport]);

  const regenererInnsikt = async () => {
    setAiLaster(true);
    setAiFeil(null);
    try {
      const res = await fetch(`/api/admin/customers/${r.id}/ai-insights/regenerate`, {
        method: "POST", credentials: "include",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = await res.json();
      setAiInsight(j.insight ?? "missing");
    } catch (e) {
      setAiFeil(e instanceof Error ? e.message : "Ukjent feil");
    } finally {
      setAiLaster(false);
    }
  };

  const erB2b = b2bHierarki?.root?.customer_type === "b2b";

  useEffect(() => {
    let alive = true;
    if (aktivFane === "dokumenter" && dokumenter === null) {
      fetch(`/api/admin/customers/${r.id}/documents`, { credentials: "include" })
        .then((res) => (res.ok ? res.json() : { documents: [] }))
        .then((j) => alive && setDokumenter(j.documents ?? []))
        .catch(() => alive && setDokumenter([]));
    }
    if (aktivFane === "vilkar" && samtykker === null) {
      fetch(`/api/admin/customers/${r.id}/consents`, { credentials: "include" })
        .then((res) => (res.ok ? res.json() : { consents: [] }))
        .then((j) => alive && setSamtykker(j.consents ?? []))
        .catch(() => alive && setSamtykker([]));
    }
    if (aktivFane === "fingerprint" && fingerprints === null) {
      fetch(`/api/admin/customers/${r.id}/fingerprints`, { credentials: "include" })
        .then((res) => (res.ok ? res.json() : { fingerprints: [] }))
        .then((j) => alive && setFingerprints(j.fingerprints ?? []))
        .catch(() => alive && setFingerprints([]));
    }
    if (aktivFane === "sporing" && shipments === null) {
      fetch(`/api/admin/customers/${r.id}/shipments`, { credentials: "include" })
        .then((res) => (res.ok ? res.json() : { shipments: [] }))
        .then((j) => alive && setShipments(j.shipments ?? []))
        .catch(() => alive && setShipments([]));
    }
    if (aktivFane === "reskontro" && reskontro === null) {
      fetch(`/api/admin/customers/${r.id}/reskontro`, { credentials: "include" })
        .then((res) => (res.ok ? res.json() : { rows: [] }))
        .then((j) => alive && setReskontro(j.rows ?? []))
        .catch(() => alive && setReskontro([]));
    }
    return () => { alive = false; };
  }, [aktivFane, r.id, dokumenter, samtykker, fingerprints, shipments, reskontro]);

  const eksporterSaksmappe = async () => {
    setEksportLaster(true);
    setEksportFeil(null);
    try {
      const res = await fetch(`/api/admin/customers/${r.id}/case-file`, { credentials: "include" });
      if (!res.ok) throw new Error(await res.text().catch(() => "Eksport feilet"));
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `saksmappe-${r.id}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      setEksportFeil(e instanceof Error ? e.message : "Kunne ikke eksportere");
    } finally {
      setEksportLaster(false);
    }
  };

  // Last persisterte data på nytt når fanen åpnes (henter notater/kommentarer
  // som ble lagret i andre overlay i mellomtiden).
  useEffect(() => {
    if (aktivFane === "aktivitet") setReloadKey((k) => k + 1);
  }, [aktivFane]);

  const aktivitet = useMemo<AktivitetEntry[]>(() => {
    const acc: AktivitetEntry[] = [];
    const now = Date.now();
    if (!detalj) return acc;

    for (const o of detalj.ordrer) {
      const notater = loadJSON<LagretNotat[]>(`ordre-notater:${o.id}`, []);
      notater.forEach((n) => {
        acc.push({
          type: "notat",
          ikon: "✎",
          ts: n.ts ?? parseTidToTs(n.tid, now) ?? 0,
          tid: n.tid,
          av: n.av,
          tittel: n.tekst,
          kontekst: `Ordre ${o.id}`,
        });
      });
    }

    const refLinks = refusjonerByKunde[r.id] ?? [];
    for (const ref of refLinks) {
      const hist = loadJSON<LagretKommentar[]>(`refusjon-historikk:${ref.id}`, []);
      hist.forEach((h) => {
        acc.push({
          type: "kommentar",
          ikon: "◈",
          ts: h.ts ?? parseTidToTs(h.tid, now) ?? 0,
          tid: h.tid,
          av: h.av,
          tittel: h.tekst,
          kontekst: `Refusjon ${ref.id} — ${ref.produkt}`,
        });
      });
    }

    detalj.interaksjoner.forEach((it, i) => {
      const ts = parseTidToTs(it.tid, now);
      acc.push({
        type: "endring",
        ikon: it.ikon,
        ts: ts || (now - (i + 1) * 3_600_000),
        tid: it.tid,
        av: "System",
        tittel: it.tekst,
        kontekst: r.navn,
      });
    });

    detalj.ordrer.forEach((o, i) => {
      const ts = parseTidToTs(o.dato, now) || (now - (i + 1) * 86_400_000);
      acc.push({
        type: "endring",
        ikon: "$",
        ts,
        tid: o.dato,
        av: "Ordresystem",
        tittel: t("kunde360Drawer.status", { ostatus: o.status, oid: o.id }),
        sub: t("kunde360Drawer.beloepObelop", { obelop: o.belop }),
        kontekst: `Ordre ${o.id}`,
      });
    });

    return acc.sort((a, b) => b.ts - a.ts);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.id, detalj, reloadKey]);

  const tellPerType = useMemo(() => {
    const t: Record<AktivitetType, number> = { notat: 0, kommentar: 0, endring: 0 };
    aktivitet.forEach((e) => { t[e.type] += 1; });
    return t;
  }, [aktivitet]);

  const avsendere = useMemo(() => {
    const set = new Set<string>();
    aktivitet.forEach((e) => set.add(e.av));
    return Array.from(set).sort();
  }, [aktivitet]);

  const filtrert = useMemo(() => aktivitet.filter((e) => {
    if (typeFilter !== "alle" && e.type !== typeFilter) return false;
    if (avsenderFilter !== "alle" && e.av !== avsenderFilter) return false;
    return true;
  }), [aktivitet, typeFilter, avsenderFilter]);

  const notatFeil =
    notatState.status === "error"
      ? notatState.fieldErrors.interaksjoner ?? notatState.fieldErrors._root ?? notatState.message
      : null;

  const sendNotat = async () => {
    const tekst = notatTekst.trim();
    if (!tekst || state.status !== "ready") return;
    const nyttNotat: Hendelse = { ikon: "✎", tekst, tid: "akkurat nå" };
    const tidligereEkstra = optimistiskEkstra;
    setOptimistiskEkstra([nyttNotat, ...tidligereEkstra]);
    setNotatBekreft(null);

    const oppdatertBody = {
      ...state.data,
      interaksjoner: [nyttNotat, ...state.data.interaksjoner],
    };
    const result = await lagreNotat("PUT", oppdatertBody);
    if (result.ok) {
      setNotatTekst("");
      setNotatBekreft("Notat lagt til.");
    } else {
      setOptimistiskEkstra(tidligereEkstra);
    }
  };

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-kunde-360">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-kunde-360" />
      <div className="absolute right-0 top-0 bottom-0 w-[640px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-kunde-360">
        <div className="px-6 py-5 border-b border-slate-200">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-amber-100 grid place-items-center text-amber-700 text-base font-semibold" data-testid="text-kunde-initialer">{r.initialer}</div>
              <div>
                <div className="text-base font-semibold text-slate-900" data-testid="text-kunde-navn">{r.navn}</div>
                <div className="text-[12px] text-slate-500 mt-0.5">
                  {t("customers.drawer.customerId")}: <span className="font-mono">{r.id}</span>{r.segment ? ` — ${r.segment}` : ""}
                </div>
              </div>
            </div>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">{t("common.close")}</button>
          </div>

          {detalj ? (
            <>
              <div className="grid grid-cols-4 gap-2 mt-4">
                {detalj.kpiRader.map((k, i) => (
                  <div key={i} className="rounded-md border border-slate-200 p-2.5" data-testid={`card-kpi-${i}`}>
                    <div className="text-[10px] tracking-wider text-slate-500 uppercase">{k.label}</div>
                    <div className="text-sm font-semibold text-slate-900 mt-1 tabular-nums">{k.verdi}</div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-1.5 mt-3">
                {detalj.tagger.map((t, i) => (
                  <span key={i} className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${t.tone}`} data-testid={`tag-${t.navn.toLowerCase()}`}>
                    {t.navn}
                  </span>
                ))}
              </div>
              <TagChipEditor customerId={r.id} initialTags={detalj.tagger.map((tg) => tg.navn)} />
              {/* Task #2007 (RR-5) — fraud-flagg fra retur-historikken. */}
              <ReturFraudBadge customerId={r.id} />
            </>
          ) : (
            <div className="grid grid-cols-4 gap-2 mt-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <SkeletonBlock key={i} className="h-12 w-full" />
              ))}
            </div>
          )}
        </div>

        {erB2b && b2bHierarki?.root && (
          <div className="mx-6 mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5" data-testid="banner-b2b">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] tracking-wider text-amber-800 uppercase font-semibold">{t("customers.drawer.b2b.label")}</div>
                <div className="text-sm font-medium text-slate-900 truncate" data-testid="text-b2b-firma">
                  {b2bHierarki.root.company_name ?? "—"}
                  {b2bHierarki.root.org_number ? <span className="text-slate-500 font-normal ml-2">({b2bHierarki.root.org_number})</span> : null}
                </div>
                <div className="text-[11px] text-slate-600 mt-0.5">
                  {arAging && (
                    <>
                      {t("customers.drawer.b2b.outstanding")}: <span className="font-semibold tabular-nums">{formatCurrency(arAging.totalOutstandingOre, "NOK")}</span>
                      {arAging.creditLimitOre !== null && (
                        <> · {t("customers.drawer.b2b.creditAvailable")}: <span className="font-semibold tabular-nums">{formatCurrency(arAging.creditAvailableOre ?? 0, "NOK")}</span> {t("customers.drawer.b2b.of")} {formatCurrency(arAging.creditLimitOre, "NOK")}</>
                      )}
                    </>
                  )}
                  {b2bHierarki.priceList && (
                    <> · {t("customers.drawer.b2b.priceList")}: <span className="font-medium text-slate-800">{b2bHierarki.priceList.name}</span></>
                  )}
                </div>
              </div>
              {arAging && arAging.totalOutstandingOre > 0 && (
                <div className="flex flex-wrap gap-1 shrink-0">
                  {(["current", "0_30", "31_60", "61_90", "over_90"] as const).map((b) => (
                    arAging.buckets[b] > 0 ? (
                      <span key={b} className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${b === "over_90" ? "bg-rose-100 text-rose-800" : b === "61_90" ? "bg-orange-100 text-orange-800" : b === "31_60" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-700"}`} data-testid={`bucket-${b}`}>
                        {t(`customers.drawer.b2b.bucket.${b}`)}: {formatCurrency(arAging.buckets[b], "NOK")}
                      </span>
                    ) : null
                  ))}
                </div>
              )}
            </div>
            {b2bHierarki.related.length > 0 && (
              <div className="text-[11px] text-slate-600 mt-2">
                {t("customers.drawer.b2b.related", { count: b2bHierarki.related.length })}
              </div>
            )}
          </div>
        )}

        <div className="px-6 pt-3 border-b border-slate-200 bg-white">
          <div className="flex gap-1 flex-wrap">
            {([
              { id: "detaljer",    label: t("customers.drawer.tabs.detaljer") },
              { id: "reise",       label: t("customers.drawer.tabs.reise") },
              { id: "aktivitet",   label: `${t("customers.drawer.tabs.aktivitet")}${aktivitet.length ? ` (${aktivitet.length})` : ""}` },
              { id: "helse",        label: t("customers.drawer.tabs.helse") },
              { id: "notater",      label: t("customers.drawer.tabs.notater") },
              { id: "anbefalinger", label: t("customers.drawer.tabs.anbefalinger") },
              { id: "dokumenter",  label: t("customers.drawer.tabs.dokumenter") },
              { id: "vilkar",      label: t("customers.drawer.tabs.vilkar") },
              { id: "fingerprint", label: t("customers.drawer.tabs.fingerprint") },
              { id: "sporing",     label: t("customers.drawer.tabs.sporing") },
              { id: "reskontro",   label: t("customers.drawer.tabs.reskontro") },
              { id: "reisekart",   label: t("customers.drawer.tabs.reisekart") },
              { id: "innsikt",     label: t("customers.drawer.tabs.innsikt") },
              { id: "abtest",      label: t("customers.drawer.tabs.abtest") },
              { id: "historikk",   label: "Historikk" },
            ] as const).map((f) => (
              <button
                key={f.id}
                onClick={() => setAktivFane(f.id as KundeFane)}
                className={`text-[12px] px-3 py-2 border-b-2 transition ${aktivFane === f.id ? "border-amber-600 text-amber-700 font-semibold" : "border-transparent text-slate-500 hover:text-slate-800"}`}
                data-testid={`tab-kunde-${f.id}`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {aktivFane === "detaljer" && (
        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          {state.status === "loading" && (
            <div className="space-y-3" data-testid="state-laster">
              <SkeletonBlock className="h-4 w-32" />
              <SkeletonBlock className="h-24 w-full" />
              <SkeletonBlock className="h-4 w-32" />
              <SkeletonBlock className="h-24 w-full" />
            </div>
          )}

          {state.status === "error" && (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-3 text-sm text-rose-700" data-testid="state-feil">
              <div className="font-medium">{t("customers.drawer.fetchError")}</div>
              <div className="text-[12px] mt-1 opacity-90">{state.message}</div>
            </div>
          )}

          {state.status === "empty" && (
            <div className="rounded-md border border-dashed border-slate-200 p-4 text-[13px] text-slate-500" data-testid="state-tom">
              {t("customers.drawer.emptyHistoryPrefix")} <span className="font-mono">{r.id}</span> {t("customers.drawer.emptyHistorySuffix")}
            </div>
          )}

          {detalj && (
            <>
              <DetaljerUtvidelser customerId={r.id} />
              <section>
                <div className="flex items-center justify-between mb-2">
                  <div className="text-[11px] tracking-wider text-slate-500 uppercase">{t("customers.drawer.lastOrders", { count: visteOrdrer.length })}</div>
                  {detalj.totalAntallOrdrer > visteOrdrer.length && (
                    <button className="text-[11px] text-slate-600 hover:underline" data-testid="link-alle-ordrer">{t("customers.drawer.seeAll", { count: detalj.totalAntallOrdrer })} →</button>
                  )}
                </div>
                {visteOrdrer.length === 0 ? (
                  <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-ordrer-tom">
                    {t("customers.drawer.noOrders")}
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                    {visteOrdrer.map((o, i) => (
                      <li key={o.id} className="px-3 py-2.5 flex items-center justify-between" data-testid={`row-ordre-${i}`}>
                        <div>
                          <div className="text-sm font-mono text-slate-800">{o.id}</div>
                          <div className="text-[11px] text-slate-500">{o.dato} — {o.status}</div>
                        </div>
                        <div className="text-sm font-semibold tabular-nums">{o.belop}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section>
                <div className="flex items-center justify-between mb-2">
                  <div className="text-[11px] tracking-wider text-slate-500 uppercase">{t("customers.drawer.lastInteractions")}</div>
                  {notatBekreft && (
                    <div className="text-[11px] text-emerald-700 flex items-center gap-1" data-testid="text-notat-lagret">
                      <span>✓</span> {notatBekreft}
                    </div>
                  )}
                </div>

                <div className="mb-3 rounded-md border border-slate-200 p-3 bg-slate-50/60" data-testid="form-legg-til-notat">
                  <label className="text-[11px] text-slate-500 block mb-1">{t("customers.drawer.addInternalNote")}</label>
                  <textarea
                    rows={2}
                    value={notatTekst}
                    onChange={(e) => setNotatTekst(e.target.value)}
                    placeholder={t("customers.drawer.notePlaceholder")}
                    className={`w-full text-sm border rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400 resize-none ${notatFeil ? "border-rose-300 bg-rose-50/40" : "border-slate-200 bg-white"}`}
                    data-testid="textarea-notat"
                  />
                  {notatFeil && (
                    <div className="mt-2 text-[12px] text-rose-700" data-testid="text-notat-feil">
                      {notatFeil}
                    </div>
                  )}
                  <div className="flex justify-end mt-2">
                    <button
                      type="button"
                      onClick={sendNotat}
                      disabled={notatTekst.trim().length === 0 || notatState.status === "saving"}
                      className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
                      data-testid="btn-legg-til-notat"
                    >
                      {notatState.status === "saving" ? t("common.saving") : t("customers.drawer.addNote")}
                    </button>
                  </div>
                </div>

                {detalj.interaksjoner.length === 0 ? (
                  <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-interaksjoner-tom">
                    {t("customers.drawer.noInteractions")}
                  </div>
                ) : (
                  <ol className="relative border-l border-slate-200 ml-2 space-y-3 pl-4">
                    {detalj.interaksjoner.map((it, i) => (
                      <li key={i} className="relative" data-testid={`event-${i}`}>
                        <span className="absolute -left-[22px] top-0 w-4 h-4 rounded-full bg-slate-100 grid place-items-center text-[10px] text-slate-700">{it.ikon}</span>
                        <div className="text-sm text-slate-800">{it.tekst}</div>
                        <div className="text-[11px] text-slate-500">{it.tid}</div>
                      </li>
                    ))}
                  </ol>
                )}
              </section>

              <section>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("customers.drawer.addresses")}</div>
                <div className="rounded-md border border-slate-200 p-3 text-sm leading-snug text-slate-700" data-testid="text-adresse">
                  <div className="font-medium text-slate-900">{t("customers.drawer.shipping")}</div>
                  <div>{detalj.adresse.gate}{detalj.adresse.postnr ? `, ${detalj.adresse.postnr} ${detalj.adresse.by}` : ""}</div>
                  <div className="text-[11px] text-slate-500 mt-1">{detalj.adresse.type}</div>
                </div>
              </section>
            </>
          )}
        </div>
        )}

        {aktivFane === "reise" && (
          <ReisePanel customerId={r.id} />
        )}

        {aktivFane === "aktivitet" && (
        <div className="flex-1 overflow-auto px-6 py-5 space-y-4" data-testid="panel-aktivitet">
          <div className="flex items-center gap-2 mb-1">
            <button
              onClick={() => setSendModal("email")}
              className="text-[12px] border border-slate-200 rounded-md px-2.5 py-1 hover:bg-slate-50 inline-flex items-center gap-1"
              data-testid="btn-aktivitet-send-epost"
            >
              <span>✉</span>{t("customers.drawer.footer.sendEmail")}
            </button>
            <button
              onClick={() => setSendModal("sms")}
              className="text-[12px] border border-slate-200 rounded-md px-2.5 py-1 hover:bg-slate-50 inline-flex items-center gap-1"
              data-testid="btn-aktivitet-send-sms"
            >
              <span>✆</span>{t("customers.drawer.footer.sendSms")}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] tracking-wider text-slate-500 uppercase mr-1">{t("common.filter")}</span>
            {([
              { id: "alle",      label: `${t("customers.drawer.activity.filterAll")} (${aktivitet.length})`,            tone: "bg-slate-900 text-white" },
              { id: "notat",     label: `${t("customers.drawer.activity.filterNotes")} (${tellPerType.notat})`,        tone: typePillTone.notat },
              { id: "kommentar", label: `${t("customers.drawer.activity.filterComments")} (${tellPerType.kommentar})`, tone: typePillTone.kommentar },
              { id: "endring",   label: `${t("customers.drawer.activity.filterChanges")} (${tellPerType.endring})`,    tone: typePillTone.endring },
            ] as const).map((f) => (
              <button
                key={f.id}
                onClick={() => setTypeFilter(f.id)}
                className={`text-[11px] px-2.5 py-1 rounded-full border transition ${typeFilter === f.id ? `${f.tone} border-transparent font-semibold` : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                data-testid={`filter-type-${f.id}`}
              >
                {f.label}
              </button>
            ))}
            <select
              value={avsenderFilter}
              onChange={(e) => setAvsenderFilter(e.target.value)}
              className="ml-auto text-[11px] border border-slate-200 rounded-md px-2 py-1 bg-white text-slate-700"
              data-testid="filter-avsender"
            >
              <option value="alle">{t("customers.drawer.activity.allSenders")}</option>
              {avsendere.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </div>

          {filtrert.length === 0 ? (
            <div className="rounded-md border border-dashed border-slate-200 p-4 text-[12px] text-slate-500" data-testid="text-aktivitet-tom">
              {aktivitet.length === 0
                ? t("customers.drawer.activity.noActivity")
                : t("customers.drawer.activity.noMatchingFilter")}
            </div>
          ) : (
            <ol className="relative border-l border-slate-200 ml-2 space-y-3 pl-4">
              {filtrert.map((e, i) => (
                <li key={i} className="relative" data-testid={`aktivitet-${i}`}>
                  <span className={`absolute -left-[22px] top-0.5 w-4 h-4 rounded-full grid place-items-center text-[10px] ${typePillTone[e.type]}`}>{e.ikon}</span>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                        <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${typePillTone[e.type]}`}>{typeLabelI18n[e.type]}</span>
                        <span className="text-[11px] text-slate-500">{e.kontekst}</span>
                      </div>
                      <div className="text-sm text-slate-800 break-words">{e.tittel}</div>
                      {e.sub && <div className="text-[11px] text-slate-500 mt-0.5">{e.sub}</div>}
                      <div className="text-[11px] text-slate-500 mt-0.5">{e.av} — {e.ts ? formatTidShort(e.ts) : e.tid}</div>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
        )}

        {aktivFane === "helse" && <HelsePanel customerId={r.id} />}
        {aktivFane === "notater" && <NotaterPanel customerId={r.id} />}
        {aktivFane === "anbefalinger" && <AnbefalingerPanel customerId={r.id} />}

        {aktivFane === "dokumenter" && (
          <div className="flex-1 overflow-auto px-6 py-5 space-y-3" data-testid="panel-dokumenter">
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">
              {t("customers.drawer.documents.intro")}
            </div>
            {dokumenter === null ? (
              <div className="text-[12px] text-slate-500" data-testid="state-dokumenter-laster">{t("customers.drawer.documents.loading")}</div>
            ) : dokumenter.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-dokumenter-tom">
                {t("customers.drawer.documents.empty")}
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                {dokumenter.map((d) => (
                  <li key={d.id} className="px-3 py-2 flex items-start justify-between gap-2" data-testid={`row-dokument-${d.id}`}>
                    <div className="min-w-0">
                      <div className="text-sm text-slate-800 font-medium">{d.fileName ?? d.kind}</div>
                      <div className="text-[11px] text-slate-500">
                        {d.kind} · {t("customers.drawer.documents.uploaded")} {fmtTid(d.uploadedAt)}
                      </div>
                      {d.notes && <div className="text-[11px] text-slate-500 mt-0.5 italic">{d.notes}</div>}
                    </div>
                    <a href={d.fileUrl} target="_blank" rel="noopener noreferrer" className="text-[12px] text-blue-600 hover:underline shrink-0" data-testid={`link-dokument-${d.id}`}>
                      {t("common.open")}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {aktivFane === "vilkar" && (
          <div className="flex-1 overflow-auto px-6 py-5 space-y-3" data-testid="panel-vilkar">
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">
              {t("customers.drawer.terms.intro")}
            </div>
            {samtykker === null ? (
              <div className="text-[12px] text-slate-500" data-testid="state-vilkar-laster">{t("customers.drawer.terms.loading")}</div>
            ) : samtykker.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-vilkar-tom">
                {t("customers.drawer.terms.empty")}
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                {samtykker.map((s) => (
                  <li key={s.id} className="px-3 py-2.5" data-testid={`row-vilkar-${s.id}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm text-slate-800 font-medium">{t("customers.drawer.terms.version")} {s.version ?? s.termsVersionId.slice(0, 8)}</div>
                        <div className="text-[11px] text-slate-500">{t("customers.drawer.terms.accepted")} {fmtTid(s.acceptedAt)} · IP {s.ip ?? "—"}</div>
                      </div>
                    </div>
                    {s.text && (
                      <details className="mt-1.5">
                        <summary className="text-[11px] text-slate-600 cursor-pointer hover:underline">{t("customers.drawer.terms.showText")}</summary>
                        <pre className="text-[11px] text-slate-700 whitespace-pre-wrap bg-slate-50 p-2 rounded mt-1 max-h-40 overflow-auto">{s.text}</pre>
                      </details>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {aktivFane === "fingerprint" && (
          <div className="flex-1 overflow-auto px-6 py-5 space-y-3" data-testid="panel-fingerprint">
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">
              {t("customers.drawer.fingerprint.intro")}
            </div>
            {fingerprints === null ? (
              <div className="text-[12px] text-slate-500" data-testid="state-fingerprint-laster">{t("customers.drawer.fingerprint.loading")}</div>
            ) : fingerprints.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-fingerprint-tom">
                {t("customers.drawer.fingerprint.empty")}
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                {fingerprints.map((fp) => (
                  <li key={fp.hash} className="px-3 py-2 flex items-center justify-between" data-testid={`row-fingerprint-${fp.hash.slice(0, 8)}`}>
                    <div className="min-w-0">
                      <div className="text-[12px] font-mono text-slate-800 truncate">{fp.hash.slice(0, 24)}…</div>
                      <div className="text-[11px] text-slate-500">{t("customers.drawer.fingerprint.lastSeen")} {fmtTid(fp.lastSeen)}</div>
                    </div>
                    <span className={`text-[11px] px-2 py-0.5 rounded-full font-medium shrink-0 ${fp.count > 1 ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600"}`}>
                      ×{fp.count}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {aktivFane === "sporing" && (
          <div className="flex-1 overflow-auto px-6 py-5 space-y-4" data-testid="panel-sporing">
            <section>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("customers.drawer.tracking.identityGraph")}</div>
              <IdentitetsGraf kundeId={r.id} />
            </section>
            <section>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("customers.drawer.tracking.shipments")}</div>
              {shipments === null ? (
                <div className="text-[12px] text-slate-500" data-testid="state-sporing-laster">{t("customers.drawer.tracking.loading")}</div>
              ) : shipments.length === 0 ? (
                <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-sporing-tom">
                  {t("customers.drawer.tracking.empty")}
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                  {shipments.map((sh) => (
                    <li key={sh.id} className="px-3 py-2" data-testid={`row-shipment-${sh.id}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm text-slate-800">{sh.carrier ?? "—"} · <span className="font-mono">{sh.trackingNumber ?? t("customers.drawer.tracking.noTracking")}</span></div>
                          <div className="text-[11px] text-slate-500">
                            {t("customers.drawer.tracking.sent")} {fmtTid(sh.createdAt)}{sh.deliveredAt ? ` · ${t("customers.drawer.tracking.delivered")} ${fmtTid(sh.deliveredAt)}` : ""}
                          </div>
                        </div>
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 shrink-0">{sh.status ?? "—"}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}

        {aktivFane === "reskontro" && (
          <div className="flex-1 overflow-auto px-6 py-5 space-y-3" data-testid="panel-reskontro">
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">
              {t("customers.drawer.ledger.intro")}
            </div>
            {reskontro === null ? (
              <div className="text-[12px] text-slate-500" data-testid="state-reskontro-laster">{t("customers.drawer.ledger.loading")}</div>
            ) : reskontro.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-reskontro-tom">
                {t("customers.drawer.ledger.empty")}
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                {reskontro.map((row) => (
                  <li key={row.invoiceId} className="px-3 py-2 flex items-start justify-between gap-2" data-testid={`row-reskontro-${row.invoiceId}`}>
                    <div className="min-w-0">
                      <div className="text-sm text-slate-800 font-medium">{t("customers.drawer.ledger.invoice")} #{row.invoiceNumber ?? "?"}</div>
                      <div className="text-[11px] text-slate-500">
                        {t("customers.drawer.ledger.due")} {fmtTid(row.dueAt)} · {t("customers.drawer.ledger.status")} {row.status}
                        {row.paidAt ? ` · ${t("customers.drawer.ledger.paid")} ${fmtTid(row.paidAt)}` : ""}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-sm font-semibold tabular-nums">{formatCurrency(row.outstanding ?? 0, (row as { currency?: string | null }).currency)}</div>
                      <div className="text-[10px] text-slate-500">{t("customers.drawer.ledger.of")} {formatCurrency(row.amount ?? 0, (row as { currency?: string | null }).currency)}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {aktivFane === "reisekart" && (
          <div className="flex-1 overflow-auto px-6 py-5 space-y-4" data-testid="panel-reisekart">
            <div className="text-[11px] tracking-wider text-slate-500 uppercase">{t("customers.drawer.journeyMap.intro")}</div>
            {journeyMap === null ? (
              <div className="text-[12px] text-slate-500" data-testid="state-reisekart-laster">{t("customers.drawer.journeyMap.loading")}</div>
            ) : journeyMap.events.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-reisekart-tom">
                {t("customers.drawer.journeyMap.empty")}
              </div>
            ) : (
              <>
                <div className="flex flex-wrap gap-2 text-[11px]">
                  {Object.entries(journeyMap.laneCounts).filter(([, n]) => n > 0).map(([lane, n]) => (
                    <span key={lane} className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700" data-testid={`lane-count-${lane}`}>
                      {t(`customers.drawer.journeyMap.lane.${lane}`)}: {n}
                    </span>
                  ))}
                </div>
                <ol className="relative border-l border-slate-200 pl-4 space-y-2">
                  {journeyMap.events.slice(0, 200).map((ev) => {
                    const laneColor: Record<string, string> = {
                      order: "bg-emerald-500", communication: "bg-sky-500", survey: "bg-violet-500",
                      health: "bg-amber-500", touchpoint: "bg-slate-400", support: "bg-rose-500", subscription: "bg-indigo-500",
                    };
                    return (
                      <li key={ev.id} className="relative" data-testid={`journey-event-${ev.id}`}>
                        <span className={`absolute -left-[21px] top-1.5 w-2.5 h-2.5 rounded-full ${laneColor[ev.lane] ?? "bg-slate-400"}`} />
                        <div className="text-[11px] text-slate-500">{fmtTid(ev.occurredAt)} · {t(`customers.drawer.journeyMap.lane.${ev.lane}`)}</div>
                        <div className="text-sm text-slate-800">{ev.title}</div>
                        {ev.body && <div className="text-[12px] text-slate-600">{ev.body}</div>}
                      </li>
                    );
                  })}
                </ol>
              </>
            )}
          </div>
        )}

        {aktivFane === "innsikt" && (
          <div className="flex-1 overflow-auto px-6 py-5 space-y-4" data-testid="panel-innsikt">
            <div className="flex items-center justify-between">
              <div className="text-[11px] tracking-wider text-slate-500 uppercase">{t("customers.drawer.aiInsight.intro")}</div>
              <button
                onClick={regenererInnsikt}
                disabled={aiLaster}
                className="text-[12px] border border-slate-200 rounded-md px-2.5 py-1 hover:bg-slate-50 disabled:opacity-50"
                data-testid="btn-regenerer-innsikt"
              >
                {aiLaster ? t("customers.drawer.aiInsight.generating") : t("customers.drawer.aiInsight.regenerate")}
              </button>
            </div>
            {aiFeil && <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700" data-testid="text-innsikt-feil">{aiFeil}</div>}
            {aiInsight === null && <div className="text-[12px] text-slate-500" data-testid="state-innsikt-laster">{t("customers.drawer.aiInsight.loading")}</div>}
            {aiInsight === "missing" && (
              <div className="rounded-md border border-dashed border-slate-200 p-4 text-[13px] text-slate-500" data-testid="text-innsikt-tom">
                {t("customers.drawer.aiInsight.empty")}
              </div>
            )}
            {aiInsight && aiInsight !== "missing" && (
              <>
                <section className="rounded-md border border-slate-200 bg-white p-3">
                  <div className="text-[11px] text-slate-500 mb-1">{t("customers.drawer.aiInsight.summary")}</div>
                  <div className="text-sm text-slate-800 whitespace-pre-wrap" data-testid="text-innsikt-sammendrag">{aiInsight.summary}</div>
                </section>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {(["strengths", "risks", "opportunities"] as const).map((k) => (
                    <section key={k} className="rounded-md border border-slate-200 bg-white p-3">
                      <div className="text-[11px] text-slate-500 mb-1">{t(`customers.drawer.aiInsight.facet.${k}`)}</div>
                      <ul className="text-[12px] text-slate-700 space-y-1 list-disc pl-4">
                        {(aiInsight.facets[k] ?? []).map((it, i) => <li key={i}>{it}</li>)}
                        {(!aiInsight.facets[k] || aiInsight.facets[k]!.length === 0) && <li className="list-none text-slate-400">—</li>}
                      </ul>
                    </section>
                  ))}
                </div>
                {aiInsight.facets.recommendedTone && (
                  <div className="text-[12px] text-slate-600">
                    <span className="text-slate-500">{t("customers.drawer.aiInsight.facet.tone")}:</span>{" "}
                    <span className="font-medium text-slate-800">{aiInsight.facets.recommendedTone}</span>
                  </div>
                )}
                {aiInsight.nextActions.length > 0 && (
                  <section className="rounded-md border border-slate-200 bg-white p-3">
                    <div className="text-[11px] text-slate-500 mb-1">{t("customers.drawer.aiInsight.nextActions")}</div>
                    <ul className="text-[12px] text-slate-700 space-y-1.5">
                      {aiInsight.nextActions.map((a, i) => (
                        <li key={i} className="border-l-2 border-amber-300 pl-2" data-testid={`innsikt-action-${i}`}>
                          <div className="font-medium text-slate-800">{a.label}</div>
                          {a.rationale && <div className="text-slate-500">{a.rationale}</div>}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                <div className="text-[10px] text-slate-400">
                  {t("customers.drawer.aiInsight.generatedAt", { time: fmtTid(aiInsight.generatedAt) })}
                  {aiInsight.model ? ` · ${aiInsight.model}` : ""}
                </div>
              </>
            )}
          </div>
        )}

        {aktivFane === "abtest" && (
          <div className="flex-1 overflow-auto px-6 py-5 space-y-3" data-testid="panel-abtest">
            <div className="text-[11px] tracking-wider text-slate-500 uppercase">{t("customers.drawer.abReport.intro")}</div>
            {abReport === null ? (
              <div className="text-[12px] text-slate-500" data-testid="state-abtest-laster">{t("customers.drawer.abReport.loading")}</div>
            ) : abReport.tests.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-abtest-tom">
                {t("customers.drawer.abReport.empty")}
              </div>
            ) : (
              <ul className="space-y-2">
                {abReport.tests.map((t2) => (
                  <li key={t2.testId} className="rounded-md border border-slate-200 bg-white p-3" data-testid={`abtest-${t2.testId}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-800 truncate">{t2.name}</div>
                        <div className="text-[11px] text-slate-500">{t2.page ?? "—"} · {t2.status}</div>
                      </div>
                      {t2.winnerVariant && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-medium shrink-0">
                          {t("customers.drawer.abReport.winner")}: {t2.winnerVariant}
                        </span>
                      )}
                    </div>
                    <ul className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {t2.variants.map((v) => (
                        <li key={v.variant} className={`flex items-center justify-between text-[12px] px-2 py-1 rounded ${t2.winnerVariant === v.variant ? "bg-emerald-50" : "bg-slate-50"}`}>
                          <span className="font-mono text-slate-700">{v.variant}</span>
                          <span className="tabular-nums text-slate-600">
                            {v.impressions} → {v.conversions} ({(v.conversionRate * 100).toFixed(1)}%)
                          </span>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {aktivFane === "historikk" && (
          <div className="flex-1 overflow-auto px-6 py-5" data-testid="panel-kunde-historikk">
            <EntityActivityHistory
              entityType="customer"
              entityId={r.id}
              testIdPrefix="kunde-historikk"
            />
          </div>
        )}

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60 flex-wrap">
          {eksportFeil && (
            <div className="text-[11px] text-rose-700 mr-auto self-center" data-testid="text-eksport-feil">{eksportFeil}</div>
          )}
          <button
            onClick={eksporterSaksmappe}
            disabled={eksportLaster}
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 disabled:opacity-50"
            data-testid="btn-eksport-saksmappe"
          >
            {eksportLaster ? t("customers.drawer.footer.exporting") : t("customers.drawer.footer.exportCase")}
          </button>
          <button onClick={() => setSendModal("sms")} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-send-sms">{t("customers.drawer.footer.sendSms")}</button>
          <button onClick={() => setSendModal("email")} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-send-epost">{t("customers.drawer.footer.sendEmail")}</button>
          <button onClick={() => setMergeOpen(true)} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-merge-duplikater">{t("customers.drawer.footer.mergeDuplicates")}</button>
          <button onClick={onClose} className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-lukk-footer">{t("common.close")}</button>
        </div>
        {sendModal && <InlineMessageModal customerId={r.id} channel={sendModal} onClose={() => setSendModal(null)} />}
        {mergeOpen && <MergeDialog primaryId={r.id} onClose={() => setMergeOpen(false)} />}
      </div>
    </div>
  );
}

export default function Kunde360Drawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <Kunde360DrawerOverlay onClose={() => {}} />
    </div>
  );
}
