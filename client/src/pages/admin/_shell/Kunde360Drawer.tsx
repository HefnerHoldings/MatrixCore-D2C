import { useEffect, useMemo, useState } from "react";
import { useEscClose } from "./_shell";
import { useMockApiMutation, useMockApiResource } from "@/lib/useMockApi";
import { loadJSON, parseTidToTs, formatTidShort } from "./_hubPersistence";
import IdentitetsGraf from "./_IdentitetsGraf";
import { formatNok, useCustomerJourney, type JourneySession, type JourneySignal } from "@/hooks/useAdminApi";

// Task #227 (T7) — utvidet Kunde-360: 5 nye faner + identitets-graf + saksmappe-eksport.
// Reise-fanen ble lagt til etterpå (Task #1 sammendrag) for å vise ekte
// adferdsdata + fraud-signaler inline ved siden av samtaler/aktivitet.
type KundeFane = "detaljer" | "reise" | "aktivitet" | "dokumenter" | "vilkar" | "fingerprint" | "sporing" | "reskontro";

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

function relTid(d: string | null | undefined): string {
  if (!d) return "—";
  const t = new Date(d).getTime();
  if (!Number.isFinite(t)) return String(d);
  const diff = Date.now() - t;
  const min = Math.round(diff / 60_000);
  if (min < 1) return "akkurat nå";
  if (min < 60) return `${min} min siden`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} t siden`;
  const dager = Math.round(h / 24);
  if (dager < 30) return `${dager} d siden`;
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

function fraudTone(score: number | null | undefined): { bg: string; text: string; label: string } {
  const s = score ?? 0;
  if (s >= 70) return { bg: "bg-rose-50",   text: "text-rose-700",    label: "Høy risiko" };
  if (s >= 40) return { bg: "bg-amber-50",  text: "text-amber-700",   label: "Mellom risiko" };
  if (s > 0)   return { bg: "bg-emerald-50", text: "text-emerald-700", label: "Lav risiko" };
  return        { bg: "bg-slate-50",   text: "text-slate-600",   label: "Ingen score" };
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
  const [open, setOpen] = useState(false);
  const b = s.behavioral;
  const flags: string[] = [];
  if (b?.honeypotFilled) flags.push("honeypot");
  if (b?.webdriverDetected) flags.push("webdriver");
  for (const h of b?.headlessSignals ?? []) flags.push(h);
  const utmLabel = s.utmSource ? `${s.utmSource}${s.utmMedium ? `/${s.utmMedium}` : ""}` : (s.trafficType ?? "direkte");
  return (
    <li className="border border-slate-200 rounded-md bg-white" data-testid={`row-sesjon-${s.id.slice(0, 8)}`}>
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full text-left px-3 py-2 flex items-start gap-3 hover:bg-slate-50"
        data-testid={`btn-toggle-sesjon-${s.id.slice(0, 8)}`}
      >
        <div className="text-[10px] tabular-nums w-16 text-slate-500 mt-0.5">{relTid(s.firstSeen)}</div>
        <div className="flex-1 min-w-0">
          <div className="text-sm text-slate-800 truncate">
            {s.landingPage ?? "—"}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
            <span>{utmLabel}</span>
            <span>·</span>
            <span>{s.device ?? "?"} {s.browser ? `· ${s.browser}` : ""}</span>
            {b && <><span>·</span><span>{b.pageViewCount} sider</span></>}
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
              <div><span className="text-slate-500">Scroll-dybde:</span> <span className="tabular-nums">{b.scrollDepthMaxPct ?? "—"}%</span></div>
              <div><span className="text-slate-500">Til checkout:</span> <span className="tabular-nums">{durMs(b.timeToCheckoutMs)}</span></div>
              <div><span className="text-slate-500">Paste:</span> <span className="tabular-nums">{b.pasteEventCount}</span></div>
              <div><span className="text-slate-500">Korr.:</span> <span className="tabular-nums">{b.fieldCorrectionCount}</span></div>
              <div><span className="text-slate-500">Lin. mus:</span> <span className="tabular-nums">{b.mouseLinearityScore ?? "—"}</span></div>
              <div><span className="text-slate-500">Hendelser:</span> <span className="tabular-nums">{b.eventCount}</span></div>
              <div className="col-span-2"><span className="text-slate-500">Resulterte i ordre:</span> <span className="font-mono">{b.resultedInOrderId ? b.resultedInOrderId.slice(0, 8) : "nei"}</span></div>
            </div>
          )}
          {s.pageViews.length > 0 ? (
            <ol className="space-y-1 mt-2">
              {s.pageViews.map((pv) => (
                <li key={pv.id} className="text-[11px] text-slate-700 flex items-baseline gap-2">
                  <span className="text-slate-400 tabular-nums w-12 shrink-0">{relTid(pv.createdAt)}</span>
                  <span className="truncate flex-1" title={pv.url}>{pv.title || pv.url}</span>
                  <span className="text-slate-400 tabular-nums shrink-0">{durMs(pv.durationMs)}</span>
                </li>
              ))}
            </ol>
          ) : (
            <div className="text-[11px] text-slate-500 italic">Ingen sider registrert.</div>
          )}
        </div>
      )}
    </li>
  );
}

function ReiseSignal({ s }: { s: JourneySignal }) {
  return (
    <li className="border border-slate-100 rounded px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2" data-testid={`row-signal-${s.id.slice(0, 8)}`}>
      <span className="font-mono text-slate-700">{s.eventKind}</span>
      <span className="text-slate-500 tabular-nums">{relTid(s.occurredAt)}</span>
    </li>
  );
}

function ReisePanel({ customerId }: { customerId: string }) {
  const q = useCustomerJourney(customerId);
  const data = q.data;
  return (
    <div className="flex-1 overflow-auto px-6 py-5 space-y-5" data-testid="panel-reise">
      {q.isLoading && <div className="text-[12px] text-slate-500" data-testid="state-reise-laster">Henter kundereise…</div>}
      {q.isError && (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-3 text-sm text-rose-700" data-testid="state-reise-feil">
          Kunne ikke hente reise: {(q.error as Error).message}
        </div>
      )}
      {data && (
        <>
          {/* KPI-strip — gir et raskt overblikk over kundens digitale fotavtrykk */}
          <section>
            <div className="grid grid-cols-4 gap-2">
              <ReisePanelKpi label="ORDRE" value={String(data.summary.totalOrders)} sub={`kr ${formatNok(data.summary.totalRevenue)}`} />
              <ReisePanelKpi label="SESJONER" value={String(data.sessions.length)} sub={`${data.summary.visitorIdCount} besøker-id`} />
              <ReisePanelKpi label="TOUCHPOINTS" value={String(data.touchpoints.length)} sub={`siste 100`} />
              <ReisePanelKpi
                label="FRAUD-SCORE"
                value={data.fraud.profiles[0]?.lastCompositeScore !== undefined && data.fraud.profiles[0]?.lastCompositeScore !== null
                  ? String(Math.round(data.fraud.profiles[0]!.lastCompositeScore!))
                  : "—"}
                sub={fraudTone(data.fraud.profiles[0]?.lastCompositeScore).label}
              />
            </div>
          </section>

          {/* Fraud-signaler inline — viktig at kundeansvarlig ser dette uten å bytte fane */}
          {(data.fraud.profiles.length > 0 || data.fraud.recentSignals.length > 0) && (
            <section data-testid="section-reise-fraud">
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Fraud-signaler</div>
              {data.fraud.profiles.map((p) => {
                const tone = fraudTone(p.lastCompositeScore);
                return (
                  <div key={p.id} className={`rounded-md border border-slate-200 p-3 mb-2 ${tone.bg}`} data-testid={`card-fraud-${p.id.slice(0, 8)}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className={`text-sm font-semibold ${tone.text}`}>
                          {tone.label}{p.lastCompositeScore !== null ? ` — score ${Math.round(p.lastCompositeScore)}` : ""}
                        </div>
                        <div className="text-[11px] text-slate-600 mt-0.5">
                          {p.sessionCount} sesjoner · {p.orderCount} ordre · sist sett {relTid(p.lastSeenAt)}
                        </div>
                        {p.manualLabel && (
                          <div className="text-[11px] text-slate-700 mt-1">
                            Manuell: <span className="font-medium">{p.manualLabel}</span>
                            {p.labelReason && <span className="text-slate-500"> — {p.labelReason}</span>}
                          </div>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-500 font-mono shrink-0">{p.visitorId.slice(0, 12)}…</div>
                    </div>
                    {p.preferredFingerprintIds.length > 0 && (
                      <div className="text-[10px] text-slate-500 mt-2">
                        Fingerprints: <span className="font-mono">{p.preferredFingerprintIds.slice(0, 3).map((f) => f.slice(0, 8)).join(", ")}{p.preferredFingerprintIds.length > 3 ? "…" : ""}</span>
                      </div>
                    )}
                    {p.preferredIps.length > 0 && (
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        IP: <span className="font-mono">{p.preferredIps.slice(0, 3).join(", ")}{p.preferredIps.length > 3 ? "…" : ""}</span>
                      </div>
                    )}
                  </div>
                );
              })}
              {data.fraud.recentSignals.length > 0 && (
                <details className="mt-2">
                  <summary className="text-[11px] text-slate-600 cursor-pointer hover:underline">Vis siste {data.fraud.recentSignals.length} signaler</summary>
                  <ul className="space-y-1 mt-2">
                    {data.fraud.recentSignals.map((s) => <ReiseSignal key={s.id} s={s} />)}
                  </ul>
                </details>
              )}
            </section>
          )}

          {/* Sesjon-tidslinje */}
          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Sesjoner ({data.sessions.length})</div>
            {data.sessions.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-reise-sesjoner-tom">
                Ingen sporede sesjoner for denne kunden.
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
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Identitets-graf ({data.identity.nodes.length} noder, {data.identity.edges.length} kanter)</div>
              <ul className="border border-slate-200 rounded-md divide-y divide-slate-100">
                {data.identity.nodes.map((n) => (
                  <li key={n.id} className={`px-3 py-1.5 flex items-center justify-between text-[12px] ${n.isFlagged ? "bg-rose-50" : ""}`} data-testid={`row-identity-${n.id.slice(0, 8)}`}>
                    <span><span className="text-[10px] text-slate-500 uppercase mr-2">{n.kind}</span><span className="font-mono">{n.normalizedValue}</span></span>
                    {n.isFlagged && <span className="text-[10px] text-rose-700">⚑ flagget</span>}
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

export function Kunde360DrawerOverlay({ onClose, record }: { onClose: () => void; record?: KundeRecord }) {
  useEscClose(onClose);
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

  useEffect(() => {
    setDokumenter(null);
    setSamtykker(null);
    setFingerprints(null);
    setShipments(null);
    setReskontro(null);
    setEksportFeil(null);
  }, [r.id]);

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
        tittel: `Status «${o.status}» på ${o.id}`,
        sub: `Beløp ${o.belop}`,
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
                  Kunde-id: <span className="font-mono">{r.id}</span>{r.segment ? ` — ${r.segment}` : ""}
                </div>
              </div>
            </div>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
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
            </>
          ) : (
            <div className="grid grid-cols-4 gap-2 mt-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <SkeletonBlock key={i} className="h-12 w-full" />
              ))}
            </div>
          )}
        </div>

        <div className="px-6 pt-3 border-b border-slate-200 bg-white">
          <div className="flex gap-1">
            {([
              { id: "detaljer",    label: "Detaljer" },
              { id: "reise",       label: "Reise" },
              { id: "aktivitet",   label: `Aktivitet${aktivitet.length ? ` (${aktivitet.length})` : ""}` },
              { id: "dokumenter",  label: "Dokumenter" },
              { id: "vilkar",      label: "Vilkår" },
              { id: "fingerprint", label: "Fingerprint" },
              { id: "sporing",     label: "Sporing" },
              { id: "reskontro",   label: "Reskontro" },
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
              <div className="font-medium">Kunne ikke hente kunde-data</div>
              <div className="text-[12px] mt-1 opacity-90">{state.message}</div>
            </div>
          )}

          {state.status === "empty" && (
            <div className="rounded-md border border-dashed border-slate-200 p-4 text-[13px] text-slate-500" data-testid="state-tom">
              Vi har ikke historikk for kunde-id <span className="font-mono">{r.id}</span> ennå.
              KPI-er, ordrer og interaksjoner dukker opp her så snart kunden har aktivitet i systemet.
            </div>
          )}

          {detalj && (
            <>
              <section>
                <div className="flex items-center justify-between mb-2">
                  <div className="text-[11px] tracking-wider text-slate-500 uppercase">Siste {visteOrdrer.length} ordrer</div>
                  {detalj.totalAntallOrdrer > visteOrdrer.length && (
                    <button className="text-[11px] text-slate-600 hover:underline" data-testid="link-alle-ordrer">Se alle ({detalj.totalAntallOrdrer}) →</button>
                  )}
                </div>
                {visteOrdrer.length === 0 ? (
                  <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-ordrer-tom">
                    Ingen ordrer å vise for denne kunden ennå.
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
                  <div className="text-[11px] tracking-wider text-slate-500 uppercase">Siste interaksjoner</div>
                  {notatBekreft && (
                    <div className="text-[11px] text-emerald-700 flex items-center gap-1" data-testid="text-notat-lagret">
                      <span>✓</span> {notatBekreft}
                    </div>
                  )}
                </div>

                <div className="mb-3 rounded-md border border-slate-200 p-3 bg-slate-50/60" data-testid="form-legg-til-notat">
                  <label className="text-[11px] text-slate-500 block mb-1">Legg til internt notat</label>
                  <textarea
                    rows={2}
                    value={notatTekst}
                    onChange={(e) => setNotatTekst(e.target.value)}
                    placeholder="F.eks. «Ringt kunde — bekreftet ny adresse»."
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
                      {notatState.status === "saving" ? "Lagrer…" : "Legg til notat"}
                    </button>
                  </div>
                </div>

                {detalj.interaksjoner.length === 0 ? (
                  <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-interaksjoner-tom">
                    Ingen interaksjoner registrert.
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
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Adresser</div>
                <div className="rounded-md border border-slate-200 p-3 text-sm leading-snug text-slate-700" data-testid="text-adresse">
                  <div className="font-medium text-slate-900">Levering</div>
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
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] tracking-wider text-slate-500 uppercase mr-1">Filter</span>
            {([
              { id: "alle",      label: `Alle (${aktivitet.length})`,            tone: "bg-slate-900 text-white" },
              { id: "notat",     label: `Notater (${tellPerType.notat})`,        tone: typePillTone.notat },
              { id: "kommentar", label: `Kommentarer (${tellPerType.kommentar})`, tone: typePillTone.kommentar },
              { id: "endring",   label: `Endringer (${tellPerType.endring})`,    tone: typePillTone.endring },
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
              <option value="alle">Alle avsendere</option>
              {avsendere.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </div>

          {filtrert.length === 0 ? (
            <div className="rounded-md border border-dashed border-slate-200 p-4 text-[12px] text-slate-500" data-testid="text-aktivitet-tom">
              {aktivitet.length === 0
                ? "Ingen registrert aktivitet for denne kunden ennå."
                : "Ingen hendelser matcher valgte filtre."}
            </div>
          ) : (
            <ol className="relative border-l border-slate-200 ml-2 space-y-3 pl-4">
              {filtrert.map((e, i) => (
                <li key={i} className="relative" data-testid={`aktivitet-${i}`}>
                  <span className={`absolute -left-[22px] top-0.5 w-4 h-4 rounded-full grid place-items-center text-[10px] ${typePillTone[e.type]}`}>{e.ikon}</span>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                        <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${typePillTone[e.type]}`}>{typeLabel[e.type]}</span>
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

        {aktivFane === "dokumenter" && (
          <div className="flex-1 overflow-auto px-6 py-5 space-y-3" data-testid="panel-dokumenter">
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">
              Lagrede ID-bilder, kvitteringer og avtaler (oppbevares 10 år, jf. Bokføringsloven §13).
            </div>
            {dokumenter === null ? (
              <div className="text-[12px] text-slate-500" data-testid="state-dokumenter-laster">Laster dokumenter…</div>
            ) : dokumenter.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-dokumenter-tom">
                Ingen lagrede dokumenter for denne kunden.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                {dokumenter.map((d) => (
                  <li key={d.id} className="px-3 py-2 flex items-start justify-between gap-2" data-testid={`row-dokument-${d.id}`}>
                    <div className="min-w-0">
                      <div className="text-sm text-slate-800 font-medium">{d.fileName ?? d.kind}</div>
                      <div className="text-[11px] text-slate-500">
                        {d.kind} · lastet opp {fmtTid(d.uploadedAt)}
                      </div>
                      {d.notes && <div className="text-[11px] text-slate-500 mt-0.5 italic">{d.notes}</div>}
                    </div>
                    <a href={d.fileUrl} target="_blank" rel="noopener noreferrer" className="text-[12px] text-blue-600 hover:underline shrink-0" data-testid={`link-dokument-${d.id}`}>
                      Åpne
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
              Aksepterte vilkår-versjoner (snapshot lagret ved aksept).
            </div>
            {samtykker === null ? (
              <div className="text-[12px] text-slate-500" data-testid="state-vilkar-laster">Laster samtykker…</div>
            ) : samtykker.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-vilkar-tom">
                Ingen samtykker registrert for denne kunden.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                {samtykker.map((s) => (
                  <li key={s.id} className="px-3 py-2.5" data-testid={`row-vilkar-${s.id}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm text-slate-800 font-medium">Versjon {s.version ?? s.termsVersionId.slice(0, 8)}</div>
                        <div className="text-[11px] text-slate-500">Akseptert {fmtTid(s.acceptedAt)} · IP {s.ip ?? "—"}</div>
                      </div>
                    </div>
                    {s.text && (
                      <details className="mt-1.5">
                        <summary className="text-[11px] text-slate-600 cursor-pointer hover:underline">Vis tekst</summary>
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
              Ordre-fingerprints (hash av leveringsadresse + e-post + telefon).
            </div>
            {fingerprints === null ? (
              <div className="text-[12px] text-slate-500" data-testid="state-fingerprint-laster">Laster fingerprints…</div>
            ) : fingerprints.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-fingerprint-tom">
                Ingen fingerprints registrert.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                {fingerprints.map((fp) => (
                  <li key={fp.hash} className="px-3 py-2 flex items-center justify-between" data-testid={`row-fingerprint-${fp.hash.slice(0, 8)}`}>
                    <div className="min-w-0">
                      <div className="text-[12px] font-mono text-slate-800 truncate">{fp.hash.slice(0, 24)}…</div>
                      <div className="text-[11px] text-slate-500">Sett sist {fmtTid(fp.lastSeen)}</div>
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
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Identitets-graf</div>
              <IdentitetsGraf kundeId={r.id} />
            </section>
            <section>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Forsendelser</div>
              {shipments === null ? (
                <div className="text-[12px] text-slate-500" data-testid="state-sporing-laster">Laster forsendelser…</div>
              ) : shipments.length === 0 ? (
                <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-sporing-tom">
                  Ingen forsendelser registrert.
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                  {shipments.map((sh) => (
                    <li key={sh.id} className="px-3 py-2" data-testid={`row-shipment-${sh.id}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm text-slate-800">{sh.carrier ?? "—"} · <span className="font-mono">{sh.trackingNumber ?? "ingen tracking"}</span></div>
                          <div className="text-[11px] text-slate-500">
                            Sendt {fmtTid(sh.createdAt)}{sh.deliveredAt ? ` · levert ${fmtTid(sh.deliveredAt)}` : ""}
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
              Åpne og lukkede fakturaer for denne kunden.
            </div>
            {reskontro === null ? (
              <div className="text-[12px] text-slate-500" data-testid="state-reskontro-laster">Laster reskontro…</div>
            ) : reskontro.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-reskontro-tom">
                Ingen fakturaer registrert.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                {reskontro.map((row) => (
                  <li key={row.invoiceId} className="px-3 py-2 flex items-start justify-between gap-2" data-testid={`row-reskontro-${row.invoiceId}`}>
                    <div className="min-w-0">
                      <div className="text-sm text-slate-800 font-medium">Faktura #{row.invoiceNumber ?? "?"}</div>
                      <div className="text-[11px] text-slate-500">
                        Forfall {fmtTid(row.dueAt)} · status {row.status}
                        {row.paidAt ? ` · betalt ${fmtTid(row.paidAt)}` : ""}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-sm font-semibold tabular-nums">{formatNok((row.outstanding ?? 0) / 100)}</div>
                      <div className="text-[10px] text-slate-500">av {formatNok((row.amount ?? 0) / 100)}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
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
            {eksportLaster ? "Eksporterer…" : "Eksporter saksmappe ⇩"}
          </button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-send-epost">Send e-post ✉</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-merge-duplikater">Slå sammen duplikater</button>
          <button onClick={onClose} className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-lukk-footer">Lukk</button>
        </div>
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
