// Task #301 — Adferds-profiler (admin).
//
// Viser visitor-profiler med composite-score, breakdown og knapp for
// "Bekreft svindel" / "Bekreft trygg". Brukes av analytikere til å
// trene opp signaturmotoren — manuelle etiketter får signature-promote-
// jobben til å lære nye regler ved neste kjøring.
import { useEffect, useMemo, useState } from "react";
import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS } from "./_shell";
import { HubTabs, SVINDEL_HUB_TABS } from "./HubTabs";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.blue;
const nav = nettbutikkNav("svindel");

interface BehaviorProfile {
  id: string;
  visitor_id: string;
  customer_id: string | null;
  session_count: number | null;
  order_count: number | null;
  median_dwell_ms: number | null;
  median_flight_ms: number | null;
  paste_ratio: number | null;
  correction_ratio: number | null;
  mouse_linearity_median: number | null;
  last_composite_score: number | null;
  last_score_breakdown: {
    rules?: number;
    supervised?: number;
    anomaly?: number;
    signatures?: number;
    ruleHits?: { rule: string; weight: number; detail?: string }[];
    signatureMatchIds?: string[];
  } | null;
  last_score_at: string | null;
  manual_label: string | null;
  label_reason: string | null;
  labeled_by: string | null;
  labeled_at: string | null;
  first_seen_at: string;
  last_seen_at: string;
}

function fmtRel(d: string | null): string {
  if (!d) return "—";
  const diff = Date.now() - new Date(d).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return t("fraudProfiles:naa");
  if (min < 60) return `${min} min siden`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} t siden`;
  return `${Math.floor(hr / 24)} d siden`;
}

function scoreColor(s: number | null): string {
  const n = s ?? 0;
  if (n >= 85) return "text-rose-700 bg-rose-50 border-rose-200";
  if (n >= 60) return "text-amber-700 bg-amber-50 border-amber-200";
  if (n >= 30) return "text-yellow-700 bg-yellow-50 border-yellow-200";
  return "text-emerald-700 bg-emerald-50 border-emerald-200";
}

function labelChip(label: string | null): { text: string; cls: string } | null {
  if (label === "confirmed_fraud") return { text: "Bekreftet svindel", cls: "bg-rose-50 text-rose-700 border border-rose-200" };
  if (label === "confirmed_safe") return { text: "Bekreftet trygg", cls: "bg-emerald-50 text-emerald-700 border border-emerald-200" };
  return null;
}

interface ModelStatus {
  hasModel: boolean;
  version: number | null;
  trainedAt: string | null;
  rowCount: number | null;
  positiveCount: number | null;
  metrics: { precision: number; recall: number; f1: number; accuracy: number; holdoutSize: number } | null;
  labelCount: { fraud: number; safe: number; total: number };
  minLabelsRequired: number;
  pendingNewLabels: boolean;
}

function fmtAbs(d: string | null): string {
  if (!d) return "—";
  const dt = new Date(d);
  return dt.toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" });
}

function fmtPct(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return "—";
  return `${Math.round(n * 100)}%`;
}

// Task #310 — leser `?visitor=<visitorId>` fra URL slik at lenker fra
// ordre-detalj og review-kø kan filtrere profilene ned til den ene
// besøkende ordren stammer fra. Bruker window.location for å unngå å
// trekke inn en ekstra wouter-import for søkeparam-håndtering.
function readVisitorFilterFromUrl(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const v = params.get("visitor");
    return v && v.trim().length > 0 ? v.trim() : null;
  } catch {
    return null;
  }
}

export default function FraudProfiles() {
  const [profiles, setProfiles] = useState<BehaviorProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "fraud" | "safe" | "unlabeled" | "high">("all");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);
  const [selected, setSelected] = useState<BehaviorProfile | null>(null);
  const [model, setModel] = useState<ModelStatus | null>(null);
  const [training, setTraining] = useState(false);
  const [visitorFilter, setVisitorFilter] = useState<string | null>(() => readVisitorFilterFromUrl());

  const loadModel = async () => {
    try {
      const res = await fetch("/api/admin/behavioral/model", { credentials: "include" });
      if (res.ok) setModel(await res.json());
    } catch {
      // stille feil — modellbanneret skjules bare
    }
  };

  const trainNow = async () => {
    setTraining(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/behavioral/model/train", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        const reason = j?.reason ?? `HTTP ${res.status}`;
        setFeedback({ kind: "err", msg: `Trening hoppet over: ${reason}` });
      } else {
        setFeedback({ kind: "ok", msg: t("fraudProfiles:modellVJVersionTrent", { fmtPctjmetricsprecis: fmtPct(j.metrics?.precision) }) });
        await loadModel();
      }
    } catch (e) {
      setFeedback({ kind: "err", msg: t("fraudProfiles:feilEinstanceoferroremes", { einstanceofErroremes: e instanceof Error ? e.message : String(e) }) });
    } finally {
      setTraining(false);
    }
  };

  const load = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("limit", "100");
      if (filter === "high") params.set("minScore", "60");
      if (filter === "fraud") params.set("label", "confirmed_fraud");
      if (filter === "safe") params.set("label", "confirmed_safe");
      if (visitorFilter) params.set("visitorId", visitorFilter);
      const res = await fetch(`/api/admin/behavioral/profiles?${params.toString()}`, { credentials: "include" });
      if (res.ok) {
        const j = await res.json();
        let rows: BehaviorProfile[] = j.profiles ?? [];
        if (filter === "unlabeled") rows = rows.filter((r) => r.manual_label === null);
        setProfiles(rows);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, visitorFilter]);

  // Auto-åpne profilen når siden lastes via en visitor-lenke fra ordre/review-kø.
  useEffect(() => {
    if (!visitorFilter) return;
    const match = profiles.find((p) => p.visitor_id === visitorFilter);
    if (match && !selected) setSelected(match);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profiles, visitorFilter]);

  const clearVisitorFilter = () => {
    setVisitorFilter(null);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.delete("visitor");
      window.history.replaceState({}, "", url.toString());
    }
  };

  useEffect(() => {
    loadModel();
  }, []);

  const stats = useMemo(() => {
    const total = profiles.length;
    const high = profiles.filter((p) => (p.last_composite_score ?? 0) >= 60).length;
    const fraud = profiles.filter((p) => p.manual_label === "confirmed_fraud").length;
    const unlabeled = profiles.filter((p) => p.manual_label === null && (p.last_composite_score ?? 0) >= 50).length;
    return { total, high, fraud, unlabeled };
  }, [profiles]);

  const submitLabel = async (id: string, label: "confirmed_fraud" | "confirmed_safe" | "retire", reason?: string) => {
    setActing(id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/behavioral/profiles/${id}/label`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label, reason }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setFeedback({ kind: "ok", msg: label === "confirmed_fraud" ? "Markert som svindel." : label === "confirmed_safe" ? "Markert som trygg." : "Etikett fjernet." });
      await load();
      setSelected(null);
    } catch (e) {
      setFeedback({ kind: "err", msg: t("fraudProfiles:feilEinstanceoferroremes", { einstanceofErroremes: e instanceof Error ? e.message : String(e) }) });
    } finally {
      setActing(null);
    }
  };

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Svindel & risiko", "Adferds-profiler"]}
      pageTitle="Adferds-profiler"
      pageSubtitle={t("fraudProfiles:compositeScorePerBesoekendeBekreft")}
      nav={nav}
      accent={accent}
    >
      <HubTabs activeId="fraud-profiles" tabs={SVINDEL_HUB_TABS} />
      <div className="space-y-4" data-testid="page-fraud-profiles">
        {model && (
          <Card title="Supervisert modell">
            <div className="flex flex-wrap items-start gap-x-8 gap-y-3 text-[13px]" data-testid="card-model-status">
              {model.hasModel ? (
                <>
                  <div>
                    <div className="text-slate-500 text-[11px] uppercase tracking-wide">Versjon</div>
                    <div className="text-slate-900 font-medium" data-testid="text-model-version">v{model.version}</div>
                  </div>
                  <div>
                    <div className="text-slate-500 text-[11px] uppercase tracking-wide">Trent</div>
                    <div className="text-slate-700" data-testid="text-model-trained-at">{fmtAbs(model.trainedAt)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500 text-[11px] uppercase tracking-wide">Treningsdata</div>
                    <div className="text-slate-700" data-testid="text-model-row-count">
                      {model.rowCount ?? "—"} rader ({model.positiveCount ?? 0} svindel)
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 text-[11px] uppercase tracking-wide">Presisjon</div>
                    <div className="text-emerald-700 font-medium" data-testid="text-model-precision">
                      {fmtPct(model.metrics?.precision)}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Recall {fmtPct(model.metrics?.recall)} · F1 {fmtPct(model.metrics?.f1)}
                    </div>
                  </div>
                </>
              ) : (
                <div className="text-slate-600" data-testid="text-model-empty">
                  {t("fraudProfiles:ingenModellTrentEnnaa", { needed: Math.max(0, model.minLabelsRequired - model.labelCount.total), current: model.labelCount.total, required: model.minLabelsRequired })}
                </div>
              )}
              <div className="ml-auto flex items-center gap-2">
                {model.pendingNewLabels && model.hasModel && (
                  <span className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded" data-testid="badge-model-stale">
                    Nye etiketter venter
                  </span>
                )}
                <button
                  type="button"
                  onClick={trainNow}
                  disabled={training || model.labelCount.total < model.minLabelsRequired}
                  className="px-3 py-1.5 text-[13px] rounded border border-slate-200 hover:bg-slate-50 disabled:opacity-50"
                  data-testid="button-train-model"
                  title={model.labelCount.total < model.minLabelsRequired ? t("fraudProfiles:kreverEtiketter", { count: model.minLabelsRequired }) : t("fraudProfiles:trenModellenPaaNyttNaa")}
                >
                  {training ? "Trener…" : model.hasModel ? t("fraudProfiles:trenPaaNytt") : "Tren modell"}
                </button>
              </div>
            </div>
          </Card>
        )}

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <KpiCard accent={accent} label="Profiler totalt" value={String(stats.total)} testId="kpi-profiles-total" />
          <KpiCard accent={accent} label={t("fraudProfiles:hoeyRisiko60")} value={String(stats.high)} testId="kpi-profiles-high" />
          <KpiCard accent={accent} label="Bekreftet svindel" value={String(stats.fraud)} testId="kpi-profiles-fraud" />
          <KpiCard accent={accent} label="Trenger sjekk" value={String(stats.unlabeled)} testId="kpi-profiles-unlabeled" />
        </div>

        <Card title="Adferds-profiler">
          <div className="flex items-center gap-2 mb-3 flex-wrap">
            {(["all", "high", "unlabeled", "fraud", "safe"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`px-3 py-1.5 text-[13px] rounded border ${filter === f ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"}`}
                data-testid={`filter-profiles-${f}`}
              >
                {f === "all" && "Alle"}
                {f === "high" && t("fraudProfiles:hoeyRisiko")}
                {f === "unlabeled" && "Trenger sjekk"}
                {f === "fraud" && "Bekreftet svindel"}
                {f === "safe" && "Bekreftet trygg"}
              </button>
            ))}
            <div className="ml-auto text-[12px] text-slate-500">{loading ? "Laster…" : `${profiles.length} profiler`}</div>
          </div>

          {visitorFilter && (
            <div
              className="mb-3 px-3 py-2 rounded text-[13px] bg-blue-50 text-blue-800 border border-blue-200 flex items-center justify-between gap-3"
              data-testid="banner-visitor-filter"
            >
              <span>
                Filtrert til visitor <span className="font-mono text-[12px]">{visitorFilter.slice(0, 24)}…</span> fra ordre-dyplenke.
              </span>
              <button
                type="button"
                onClick={clearVisitorFilter}
                className="px-2 py-1 text-[12px] rounded border border-blue-300 hover:bg-blue-100"
                data-testid="button-clear-visitor-filter"
              >
                Fjern filter
              </button>
            </div>
          )}

          {feedback && (
            <div
              className={`mb-3 px-3 py-2 rounded text-[13px] ${feedback.kind === "ok" ? "bg-emerald-50 text-emerald-800 border border-emerald-200" : "bg-rose-50 text-rose-800 border border-rose-200"}`}
              data-testid="feedback-profile-action"
            >
              {feedback.msg}
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="text-left text-slate-500">
                <tr className="border-b border-slate-100">
                  <th className="py-2 pr-3">Score</th>
                  <th className="py-2 pr-3">Visitor</th>
                  <th className="py-2 pr-3">Sesjoner / Ordre</th>
                  <th className="py-2 pr-3">Adferd</th>
                  <th className="py-2 pr-3">Etikett</th>
                  <th className="py-2 pr-3">Sist sett</th>
                  <th className="py-2"></th>
                </tr>
              </thead>
              <tbody>
                {profiles.map((p) => {
                  const chip = labelChip(p.manual_label);
                  const score = p.last_composite_score ?? 0;
                  return (
                    <tr key={p.id} className="border-b border-slate-50 hover:bg-slate-50/50" data-testid={`row-profile-${p.id}`}>
                      <td className="py-2 pr-3">
                        <span className={`inline-flex items-center justify-center min-w-[42px] px-2 py-1 rounded border text-[12px] font-medium ${scoreColor(score)}`} data-testid={`text-score-${p.id}`}>
                          {score}
                        </span>
                      </td>
                      <td className="py-2 pr-3 font-mono text-[11px] text-slate-700" data-testid={`text-visitor-${p.id}`}>
                        {p.visitor_id.slice(0, 16)}…
                      </td>
                      <td className="py-2 pr-3 text-slate-600">
                        {(p.session_count ?? 0)} / {(p.order_count ?? 0)}
                      </td>
                      <td className="py-2 pr-3 text-[12px] text-slate-600">
                        {p.median_dwell_ms != null && <span className="mr-2">dwell {p.median_dwell_ms}ms</span>}
                        {p.paste_ratio != null && p.paste_ratio > 0 && <span className="mr-2">lim {p.paste_ratio}%</span>}
                        {p.mouse_linearity_median != null && <span>linearitet {p.mouse_linearity_median}</span>}
                      </td>
                      <td className="py-2 pr-3">
                        {chip ? (
                          <div className="flex flex-col gap-0.5">
                            <span className={`px-2 py-0.5 text-[11px] rounded inline-block w-fit ${chip.cls}`} data-testid={`label-chip-${p.id}`}>{chip.text}</span>
                            {/* Task #327 — vis begrunnelsen direkte i listen så
                                analytikere slipper å åpne detaljkortet for å
                                forstå hvorfor en profil ble merket. */}
                            {p.label_reason && (
                              <span
                                className="text-[11px] text-slate-500 italic max-w-[220px] truncate"
                                title={p.label_reason}
                                data-testid={`label-reason-${p.id}`}
                              >
                                «{p.label_reason}»
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400 text-[12px]">—</span>
                        )}
                      </td>
                      <td className="py-2 pr-3 text-[12px] text-slate-500">{fmtRel(p.last_seen_at)}</td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          onClick={() => setSelected(p)}
                          className="px-2 py-1 text-[12px] rounded border border-slate-200 hover:bg-slate-50"
                          data-testid={`button-open-profile-${p.id}`}
                        >
                          {t("fraudProfiles:aapne")}
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {!loading && profiles.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-slate-500 text-[13px]" data-testid="empty-profiles">
                      Ingen profiler matcher filteret.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        {selected && (
          <Card title={`Profil · ${selected.visitor_id.slice(0, 24)}…`}>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-[13px]">
              <div>
                <div className="text-slate-500 text-[12px] mb-1">Composite-score</div>
                <div className={`inline-flex items-center justify-center px-3 py-1.5 rounded border text-[14px] font-medium ${scoreColor(selected.last_composite_score ?? 0)}`} data-testid="text-detail-score">
                  {selected.last_composite_score ?? 0} / 100
                </div>
                <div className="text-[11px] text-slate-500 mt-2">
                  Beregnet {fmtRel(selected.last_score_at)}.
                </div>
              </div>
              <div>
                <div className="text-slate-500 text-[12px] mb-1">Lag-bidrag</div>
                <ul className="space-y-1 text-[12px]">
                  <li>Regler: <strong>{selected.last_score_breakdown?.rules ?? 0}</strong></li>
                  <li>Supervisert: <strong>{selected.last_score_breakdown?.supervised ?? 0}</strong></li>
                  <li>Anomali: <strong>{selected.last_score_breakdown?.anomaly ?? 0}</strong></li>
                  <li>Signaturer: <strong>{selected.last_score_breakdown?.signatures ?? 0}</strong></li>
                </ul>
              </div>
              <div>
                <div className="text-slate-500 text-[12px] mb-1">Adferd</div>
                <ul className="space-y-1 text-[12px] text-slate-700">
                  <li>Sesjoner: {selected.session_count ?? 0}</li>
                  <li>Ordre: {selected.order_count ?? 0}</li>
                  <li>Median dwell: {selected.median_dwell_ms ?? "—"} ms</li>
                  <li>Median flight: {selected.median_flight_ms ?? "—"} ms</li>
                  <li>Lim-ratio: {selected.paste_ratio ?? 0}%</li>
                  <li>Korreksjon-ratio: {selected.correction_ratio ?? 0}%</li>
                  <li>Mus-linearitet: {selected.mouse_linearity_median ?? "—"}</li>
                </ul>
              </div>
            </div>

            {(selected.last_score_breakdown?.ruleHits?.length ?? 0) > 0 && (
              <div className="mt-4">
                <div className="text-slate-500 text-[12px] mb-2">Regler som slo til</div>
                <div className="space-y-1">
                  {selected.last_score_breakdown!.ruleHits!.map((h, i) => (
                    <div key={i} className="flex items-start gap-2 text-[12px]" data-testid={`rule-hit-${i}`}>
                      <span className="font-mono text-slate-700 min-w-[180px]">{h.rule}</span>
                      <span className="text-amber-700 min-w-[40px]">+{h.weight}</span>
                      {h.detail && <span className="text-slate-600">{h.detail}</span>}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {(selected.last_score_breakdown?.signatureMatchIds?.length ?? 0) > 0 && (
              <div className="mt-4">
                <div className="text-slate-500 text-[12px] mb-2">Signatur-treff</div>
                <div className="flex flex-wrap gap-2">
                  {selected.last_score_breakdown!.signatureMatchIds!.map((sid) => (
                    <span key={sid} className="font-mono text-[11px] px-2 py-1 rounded bg-slate-100 text-slate-700" data-testid={`signature-match-${sid}`}>
                      {sid.slice(0, 12)}…
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Task #327 — vis aktiv etikett, hvem som satte den, når og
                begrunnelsen analytikeren skrev så review-historikken er
                lett å lese fra detaljkortet. */}
            {selected.manual_label && (
              <div className="mt-4 p-3 rounded border border-slate-200 bg-slate-50" data-testid="panel-current-label">
                <div className="flex items-center gap-2 mb-1">
                  {(() => {
                    const chip = labelChip(selected.manual_label);
                    return chip ? (
                      <span className={`px-2 py-0.5 text-[11px] rounded ${chip.cls}`} data-testid="text-detail-label">
                        {chip.text}
                      </span>
                    ) : null;
                  })()}
                  <span className="text-[11px] text-slate-500" data-testid="text-detail-label-meta">
                    {selected.labeled_by ? `av ${selected.labeled_by}` : ""}
                    {selected.labeled_at ? ` · ${fmtAbs(selected.labeled_at)}` : ""}
                  </span>
                </div>
                {selected.label_reason ? (
                  <div className="text-[12px] text-slate-700 italic" data-testid="text-detail-label-reason">
                    «{selected.label_reason}»
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-400 italic" data-testid="text-detail-label-no-reason">
                    Ingen begrunnelse oppgitt.
                  </div>
                )}
              </div>
            )}

            <div className="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={acting === selected.id}
                onClick={() => submitLabel(selected.id, "confirmed_fraud")}
                className="px-3 py-1.5 text-[13px] rounded bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50"
                data-testid="button-confirm-fraud"
              >
                {t("fraudProfiles:bekreftSvindel")}
              </button>
              <button
                type="button"
                disabled={acting === selected.id}
                onClick={() => submitLabel(selected.id, "confirmed_safe")}
                className="px-3 py-1.5 text-[13px] rounded bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50"
                data-testid="button-confirm-safe"
              >
                {t("fraudProfiles:bekreftTrygg")}
              </button>
              {selected.manual_label && (
                <button
                  type="button"
                  disabled={acting === selected.id}
                  onClick={() => submitLabel(selected.id, "retire")}
                  className="px-3 py-1.5 text-[13px] rounded border border-slate-200 hover:bg-slate-50"
                  data-testid="button-clear-label"
                >
                  Fjern etikett
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="ml-auto px-3 py-1.5 text-[13px] rounded border border-slate-200 hover:bg-slate-50"
                data-testid="button-close-profile"
              >
                Lukk
              </button>
            </div>
          </Card>
        )}
      </div>
    </NerveShell>
  );
}
