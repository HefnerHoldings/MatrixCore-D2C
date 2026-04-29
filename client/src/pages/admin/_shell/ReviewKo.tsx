import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { NerveShell, nettbutikkNav, KpiCard, Card, StatusPill, ACCENTS } from "./_shell";
import { formatNok } from "@/hooks/useAdminApi";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("review");

interface ReviewOrder {
  id: string;
  total: number;
  currency: string;
  status: string;
  trackingGateStatus: string | null;
  fraudScore: number | null;
  fraudFlags: string | null;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  email: string | null;
  shippingCity: string | null;
  shippingPostcode: string | null;
  createdAt: string | null;
  paymentMethod: string | null;
  // Task #301 — adferdsmotor (composite-score + signaturer som slo til).
  // Hentes direkte fra `orders.composite_fraud_score` /
  // `orders.signature_match_ids` (drizzle-felter, lagt til av
  // checkout-pipeline). Kan være null hvis ordren ble laget før
  // adferdsmotoren ble slått på.
  compositeFraudScore: number | null;
  signatureMatchIds: string[] | null;
  visitorId: string | null;
}

function fmtRel(d: string | null): string {
  if (!d) return "—";
  const diff = Date.now() - new Date(d).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 60) return `${min} min siden`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} t siden`;
  return `${Math.floor(hr / 24)} dager siden`;
}

function flagList(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    if (Array.isArray(v)) return v.map(String);
    if (typeof v === "object" && v !== null) return Object.keys(v);
  } catch {
    /* ignore */
  }
  return raw.split(/[,;]/).map((s) => s.trim()).filter(Boolean);
}

function scoreColor(s: number | null): string {
  const n = s ?? 0;
  if (n >= 85) return "text-rose-700 bg-rose-50";
  if (n >= 70) return "text-amber-700 bg-amber-50";
  return "text-emerald-700 bg-emerald-50";
}

// Task #301 — samme farger som /admin/fraud/profiles for at saksbehandlere
// raskt skal kjenne igjen score-skalaen mellom ordre-køen og adferds-siden.
function compositeScoreColor(s: number | null): string {
  if (s === null || s === undefined) return "text-slate-500 bg-slate-50 border-slate-200";
  if (s >= 85) return "text-rose-700 bg-rose-50 border-rose-200";
  if (s >= 60) return "text-amber-700 bg-amber-50 border-amber-200";
  if (s >= 30) return "text-yellow-700 bg-yellow-50 border-yellow-200";
  return "text-emerald-700 bg-emerald-50 border-emerald-200";
}

export default function ReviewKo() {
  const [rows, setRows] = useState<ReviewOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);
  const [acting, setActing] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [selected, setSelected] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/review/queue", { credentials: "include" });
      if (res.ok) {
        const j = await res.json();
        setRows(j.orders ?? []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const stats = useMemo(() => {
    const total = rows.length;
    const high = rows.filter((r) => (r.fraudScore ?? 0) >= 85).length;
    const sumOre = rows.reduce((s, r) => s + (r.total ?? 0), 0);
    return { total, high, sumOre };
  }, [rows]);

  const approve = async (id: string) => {
    setActing(id);
    try {
      const res = await fetch(`/api/admin/review/orders/${id}/approve`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) throw new Error(await res.text().catch(() => "Feil"));
      setFeedback({ kind: "ok", msg: "Ordre godkjent" });
      await load();
    } catch (e) {
      setFeedback({ kind: "err", msg: e instanceof Error ? e.message : "Kunne ikke godkjenne" });
    } finally {
      setActing(null);
    }
  };

  const reject = async (id: string) => {
    if (!rejectReason.trim()) {
      setFeedback({ kind: "err", msg: "Oppgi en grunn for avvisning" });
      return;
    }
    setActing(id);
    try {
      const res = await fetch(`/api/admin/review/orders/${id}/reject`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: rejectReason }),
      });
      if (!res.ok) throw new Error(await res.text().catch(() => "Feil"));
      setFeedback({ kind: "ok", msg: "Ordre avvist og kansellert" });
      setRejectReason("");
      setSelected(null);
      await load();
    } catch (e) {
      setFeedback({ kind: "err", msg: e instanceof Error ? e.message : "Kunne ikke avvise" });
    } finally {
      setActing(null);
    }
  };

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Review-kø"]}
      pageTitle="Review-kø"
      pageSubtitle="Manuell sjekk for ordre med svindel-score 60-90 — godkjenn eller avvis innen 24 t."
      nav={nav}
      accent={accent}
    >
      <div className="grid grid-cols-3 gap-4">
        <KpiCard label="I kø" value={String(stats.total)} sub="venter manuell sjekk" accent={ACCENTS.blue} testId="kpi-kø" />
        <KpiCard label="Høy risiko" value={String(stats.high)} sub="score ≥ 85" accent={ACCENTS.pink} testId="kpi-høy" />
        <KpiCard label="Total verdi" value={formatNok(stats.sumOre / 100)} sub="ventende beløp" accent={ACCENTS.violet} testId="kpi-verdi" />
      </div>

      {feedback && (
        <div
          className={`mt-4 text-[12px] px-3 py-2 border rounded ${feedback.kind === "ok" ? "bg-emerald-50 border-emerald-200 text-emerald-800" : "bg-rose-50 border-rose-200 text-rose-800"}`}
          data-testId={`feedback-${feedback.kind}`}
        >
          {feedback.msg}
        </div>
      )}

      <Card title="Ordre til manuell vurdering" subtitle="Sortert eldst først — handle raskt." className="mt-4">
        {loading ? (
          <div className="text-[12px] text-slate-500 px-3 py-6" data-testId="state-laster">Laster review-kø…</div>
        ) : rows.length === 0 ? (
          <div className="text-[12px] text-slate-500 px-3 py-6" data-testId="state-tom">
            Ingen ordrer venter på review akkurat nå. ✓
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {rows.map((o) => {
              const flags = flagList(o.fraudFlags);
              const navn = `${o.firstName ?? ""} ${o.lastName ?? ""}`.trim() || o.phone || "—";
              return (
                <li key={o.id} className="px-1 py-3" data-testId={`row-review-${o.id}`}>
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-mono text-slate-800" data-testId={`text-ordre-${o.id}`}>{o.id.slice(0, 12)}…</span>
                        <span className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${scoreColor(o.fraudScore)}`} data-testId={`badge-score-${o.id}`}>
                          Score {o.fraudScore ?? "—"}
                        </span>
                        <StatusPill tone="warn">Pending</StatusPill>
                        <span className="text-[11px] text-slate-500">{fmtRel(o.createdAt)}</span>
                      </div>
                      <div className="text-[13px] text-slate-700 mt-1">
                        {navn} · {o.shippingPostcode ? `${o.shippingPostcode} ${o.shippingCity ?? ""}` : "ingen adresse"} · {o.paymentMethod ?? "—"}
                      </div>
                      {/* Task #301 — Adferd-kolonne: composite-score + signatur-treff. */}
                      <div className="flex flex-wrap items-center gap-2 mt-1.5" data-testId={`adferd-${o.id}`}>
                        <span className="text-[10px] uppercase tracking-wider text-slate-500">Adferd</span>
                        <span
                          className={`text-[11px] px-1.5 py-0.5 rounded border font-medium tabular-nums ${compositeScoreColor(o.compositeFraudScore)}`}
                          data-testId={`badge-composite-${o.id}`}
                          title={
                            o.compositeFraudScore !== null && o.compositeFraudScore !== undefined
                              ? `Composite-score ${o.compositeFraudScore}/100 fra adferdsmotoren`
                              : "Composite-score er ikke beregnet for denne ordren"
                          }
                        >
                          {o.compositeFraudScore !== null && o.compositeFraudScore !== undefined ? o.compositeFraudScore : "—"}
                        </span>
                        {(o.signatureMatchIds?.length ?? 0) > 0 ? (
                          <Link
                            href={`/admin/fraud/signatures?highlight=${encodeURIComponent(o.signatureMatchIds![0])}`}
                            className="text-[11px] px-1.5 py-0.5 rounded border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                            data-testId={`link-signatures-${o.id}`}
                          >
                            ※ {o.signatureMatchIds!.length} signatur{o.signatureMatchIds!.length === 1 ? "" : "er"}
                          </Link>
                        ) : (
                          <span className="text-[11px] text-slate-400">ingen signatur-treff</span>
                        )}
                        {o.visitorId && (
                          <Link
                            href={`/admin/fraud/profiles?visitor=${encodeURIComponent(o.visitorId)}`}
                            className="text-[11px] text-slate-600 hover:text-slate-900 hover:underline"
                            data-testId={`link-behavior-profile-${o.id}`}
                          >
                            Profil →
                          </Link>
                        )}
                      </div>
                      {flags.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1.5">
                          {flags.slice(0, 6).map((f) => (
                            <span key={f} className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">{f}</span>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-2 shrink-0">
                      <div className="text-sm font-semibold tabular-nums">{formatNok((o.total ?? 0) / 100)}</div>
                      <div className="flex gap-1.5">
                        <button
                          onClick={() => approve(o.id)}
                          disabled={acting === o.id}
                          className="text-[12px] bg-emerald-600 text-white rounded-md px-2.5 py-1 hover:bg-emerald-700 disabled:opacity-50"
                          data-testId={`button-approve-${o.id}`}
                        >
                          ✓ Godkjenn
                        </button>
                        <button
                          onClick={() => setSelected(selected === o.id ? null : o.id)}
                          disabled={acting === o.id}
                          className="text-[12px] bg-rose-600 text-white rounded-md px-2.5 py-1 hover:bg-rose-700 disabled:opacity-50"
                          data-testId={`button-reject-${o.id}`}
                        >
                          ✗ Avvis
                        </button>
                      </div>
                    </div>
                  </div>
                  {selected === o.id && (
                    <div className="mt-3 p-3 border border-rose-200 bg-rose-50/50 rounded-md" data-testId={`form-reject-${o.id}`}>
                      <label className="text-[11px] text-slate-600 block mb-1">Begrunnelse (lagres i audit-loggen)</label>
                      <textarea
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        rows={2}
                        className="w-full text-sm border border-slate-200 rounded px-2 py-1.5"
                        placeholder="F.eks. «adresse-mismatch + ny e-post»"
                        data-testId={`textarea-reason-${o.id}`}
                      />
                      <div className="flex justify-end mt-2 gap-1.5">
                        <button onClick={() => { setSelected(null); setRejectReason(""); }} className="text-[12px] border border-slate-200 rounded px-2 py-1" data-testId={`button-cancel-reject-${o.id}`}>
                          Avbryt
                        </button>
                        <button onClick={() => reject(o.id)} className="text-[12px] bg-rose-700 text-white rounded px-2.5 py-1 hover:bg-rose-800" data-testId={`button-confirm-reject-${o.id}`}>
                          Bekreft avvisning
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </NerveShell>
  );
}
