// Task #301 — Adferds-signaturer (admin).
//
// Viser alle signaturer (candidate / active / retired) med treff-statistikk
// og knapp for å bekrefte / pensjonere. Manuell promote-knapp tvinger
// promoteringsjobben å kjøre umiddelbart.
//
// Task #396 — Lagt til "Ventende promoteringer"-tab. Saksbehandleren får
// en samlet oversikt over kandidat-signaturer, kan ekspandere for å se
// siste 10 matches, og kan bulk-godkjenne/-avvise i ett rykk. Auto-promote
// kjøres først som dry-run slik at brukeren ser hva som vil skje.
import { useEffect, useMemo, useState } from "react";
import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS } from "./_shell";
import { HubTabs, SVINDEL_HUB_TABS } from "./HubTabs";
import {
  usePendingPromotionSignatures,
  useBulkLabelSignaturesMutation,
  usePromoteSignaturesMutation,
  type PendingPromotionSignature,
  type PromotionPreviewItem,
} from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.blue;
const nav = nettbutikkNav("svindel");

interface BehaviorSignature {
  id: string;
  signature_hash: string;
  status: "candidate" | "active" | "retired";
  observation_count: number | null;
  fraud_hit_count: number | null;
  precision: number | null;
  promoted_at: string | null;
  retired_at: string | null;
  fingerprint_hashes: string[] | null;
  ip_prefixes: string[] | null;
  contact_hashes: string[] | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

function fmtRel(d: string | null): string {
  if (!d) return "—";
  const diff = Date.now() - new Date(d).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return t("fraudSignatures:naa");
  if (min < 60) return `${min} min siden`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} t siden`;
  return `${Math.floor(hr / 24)} d siden`;
}

function fmtDateTime(d: string | null): string {
  if (!d) return "—";
  try {
    return new Date(d).toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" });
  } catch {
    return d;
  }
}

function statusChip(status: string): { text: string; cls: string } {
  if (status === "active") return { text: "Aktiv", cls: "bg-rose-50 text-rose-700 border-rose-200" };
  if (status === "candidate") return { text: "Kandidat", cls: "bg-amber-50 text-amber-700 border-amber-200" };
  return { text: "Pensjonert", cls: "bg-slate-50 text-slate-500 border-slate-200" };
}

function precisionBadge(precision: number | null): { text: string; cls: string } {
  if (precision == null) return { text: "—", cls: "bg-slate-50 text-slate-500 border-slate-200" };
  if (precision < 50) return { text: `${precision}%`, cls: "bg-rose-50 text-rose-700 border-rose-200" };
  if (precision <= 80) return { text: `${precision}%`, cls: "bg-amber-50 text-amber-700 border-amber-200" };
  return { text: `${precision}%`, cls: "bg-emerald-50 text-emerald-700 border-emerald-200" };
}

type TabKey = "pending" | "all";

export default function FraudSignatures() {
  const [tab, setTab] = useState<TabKey>("pending");

  // Eldre liste — beholdes i "Alle signaturer"-tab.
  const [signatures, setSignatures] = useState<BehaviorSignature[]>([]);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "candidate" | "retired">("all");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);
  const [promoting, setPromoting] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("limit", "200");
      if (statusFilter !== "all") params.set("status", statusFilter);
      const res = await fetch(`/api/admin/behavioral/signatures?${params.toString()}`, { credentials: "include" });
      if (res.ok) {
        const j = await res.json();
        setSignatures(j.signatures ?? []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  const stats = useMemo(() => {
    const active = signatures.filter((s) => s.status === "active").length;
    const candidate = signatures.filter((s) => s.status === "candidate").length;
    const retired = signatures.filter((s) => s.status === "retired").length;
    const totalHits = signatures.reduce((acc, s) => acc + (s.fraud_hit_count ?? 0), 0);
    return { active, candidate, retired, totalHits };
  }, [signatures]);

  const submitLabel = async (id: string, label: "confirmed_fraud" | "confirmed_safe" | "retire", reason?: string) => {
    setActing(id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/behavioral/signatures/${id}/label`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label, reason }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setFeedback({
        kind: "ok",
        msg: label === "confirmed_fraud" ? "Signatur aktivert." : label === "retire" ? "Signatur pensjonert." : "Signatur markert trygg.",
      });
      await load();
    } catch (e) {
      setFeedback({ kind: "err", msg: t("fraudSignatures:feilEinstanceoferroremes", { einstanceofErroremes: e instanceof Error ? e.message : String(e) }) });
    } finally {
      setActing(null);
    }
  };

  const runPromotion = async () => {
    setPromoting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/behavioral/signatures/promote", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = await res.json();
      setFeedback({ kind: "ok", msg: `Promoterte ${j.promoted}, pensjonerte ${j.retired}, ${j.candidates} kandidater.` });
      await load();
    } catch (e) {
      setFeedback({ kind: "err", msg: t("fraudSignatures:feilEinstanceoferroremes", { einstanceofErroremes: e instanceof Error ? e.message : String(e) }) });
    } finally {
      setPromoting(false);
    }
  };

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Svindel & risiko", "Signaturer"]}
      pageTitle="Adferds-signaturer"
      pageSubtitle={t("fraudSignatures:aktiveKandidaterOgPensjonerteMoenstre")}
      nav={nav}
      accent={accent}
    >
      <HubTabs activeId="fraud-signatures" tabs={SVINDEL_HUB_TABS} />
      <div className="space-y-4" data-testid="page-fraud-signatures">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <KpiCard accent={accent} label={t("fraudSignatures:aktiveSignaturer")} value={String(stats.active)} testId="kpi-sig-active" />
          <KpiCard accent={accent} label="Kandidater" value={String(stats.candidate)} testId="kpi-sig-candidate" />
          <KpiCard accent={accent} label="Pensjonerte" value={String(stats.retired)} testId="kpi-sig-retired" />
          <KpiCard accent={accent} label="Total svindel-treff" value={String(stats.totalHits)} testId="kpi-sig-hits" />
        </div>

        <div className="flex items-center gap-2" role="tablist" aria-label="Signatur-visning">
          {(["pending", "all"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`px-3 py-1.5 text-[13px] rounded border ${tab === t ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"}`}
              data-testid={`tab-signatures-${t}`}
            >
              {t === "pending" ? "Ventende promoteringer" : "Alle signaturer"}
            </button>
          ))}
        </div>

        {tab === "pending" && (
          <PendingPromotionsPanel onAfterAction={() => { void load(); }} />
        )}

        {tab === "all" && (
          <Card title="Adferds-signaturer">
            <div className="flex items-center gap-2 mb-3 flex-wrap">
              {(["all", "active", "candidate", "retired"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setStatusFilter(f)}
                  className={`px-3 py-1.5 text-[13px] rounded border ${statusFilter === f ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"}`}
                  data-testid={`filter-sig-${f}`}
                >
                  {f === "all" && "Alle"}
                  {f === "active" && "Aktive"}
                  {f === "candidate" && "Kandidater"}
                  {f === "retired" && "Pensjonert"}
                </button>
              ))}
              <button
                type="button"
                onClick={runPromotion}
                disabled={promoting}
                className="ml-auto px-3 py-1.5 text-[13px] rounded bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
                data-testid="button-run-promotion"
              >
                {promoting ? t("fraudSignatures:kjoerer") : t("fraudSignatures:kjoerPromoteringNaa")}
              </button>
              <div className="text-[12px] text-slate-500">{loading ? "Laster…" : `${signatures.length} signaturer`}</div>
            </div>

            {feedback && (
              <div
                className={`mb-3 px-3 py-2 rounded text-[13px] ${feedback.kind === "ok" ? "bg-emerald-50 text-emerald-800 border border-emerald-200" : "bg-rose-50 text-rose-800 border border-rose-200"}`}
                data-testid="feedback-signature-action"
              >
                {feedback.msg}
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead className="text-left text-slate-500">
                  <tr className="border-b border-slate-100">
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Signatur</th>
                    <th className="py-2 pr-3">Treff (svindel / observasjoner)</th>
                    <th className="py-2 pr-3">Presisjon</th>
                    <th className="py-2 pr-3">Komponenter</th>
                    <th className="py-2 pr-3">Sist oppdatert</th>
                    <th className="py-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {signatures.map((s) => {
                    const chip = statusChip(s.status);
                    const fpCount = (s.fingerprint_hashes ?? []).length;
                    const ipCount = (s.ip_prefixes ?? []).length;
                    const contactCount = (s.contact_hashes ?? []).length;
                    return (
                      <tr key={s.id} className="border-b border-slate-50 hover:bg-slate-50/50" data-testid={`row-signature-${s.id}`}>
                        <td className="py-2 pr-3">
                          <span className={`px-2 py-0.5 text-[11px] rounded border ${chip.cls}`} data-testid={`status-sig-${s.id}`}>
                            {chip.text}
                          </span>
                        </td>
                        <td className="py-2 pr-3 font-mono text-[11px] text-slate-700" data-testid={`text-sig-hash-${s.id}`}>
                          {s.signature_hash.slice(0, 16)}…
                        </td>
                        <td className="py-2 pr-3 text-slate-700">
                          <span className="font-medium">{s.fraud_hit_count ?? 0}</span>
                          <span className="text-slate-400"> / {s.observation_count ?? 0}</span>
                        </td>
                        <td className="py-2 pr-3 text-slate-700">{s.precision != null ? `${s.precision}%` : "—"}</td>
                        <td className="py-2 pr-3 text-[12px] text-slate-600">
                          {fpCount > 0 && <span className="mr-2">FP×{fpCount}</span>}
                          {ipCount > 0 && <span className="mr-2">IP×{ipCount}</span>}
                          {contactCount > 0 && <span>Kontakt×{contactCount}</span>}
                        </td>
                        <td className="py-2 pr-3 text-[12px] text-slate-500">{fmtRel(s.updated_at)}</td>
                        <td className="py-2 text-right space-x-1">
                          {s.status !== "active" && (
                            <button
                              type="button"
                              disabled={acting === s.id}
                              onClick={() => submitLabel(s.id, "confirmed_fraud")}
                              className="px-2 py-1 text-[12px] rounded bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50"
                              data-testid={`button-activate-${s.id}`}
                            >
                              {t("fraudSignatures:bekreftSvindel")}
                            </button>
                          )}
                          {s.status !== "retired" && (
                            <button
                              type="button"
                              disabled={acting === s.id}
                              onClick={() => submitLabel(s.id, "retire")}
                              className="px-2 py-1 text-[12px] rounded border border-slate-200 hover:bg-slate-50 disabled:opacity-50"
                              data-testid={`button-retire-${s.id}`}
                            >
                              Pensjoner
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {!loading && signatures.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-slate-500 text-[13px]" data-testid="empty-signatures">
                        Ingen signaturer matcher filteret.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>
    </NerveShell>
  );
}

// Task #396 — Tabell over kandidat-signaturer som er klare til vurdering.
function PendingPromotionsPanel({ onAfterAction }: { onAfterAction: () => void }) {
  const [minObservations, setMinObservations] = useState<number>(5);
  const { data, isLoading, refetch } = usePendingPromotionSignatures({ minObservations });
  const bulkLabel = useBulkLabelSignaturesMutation();
  const promote = usePromoteSignaturesMutation();

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [bulkModal, setBulkModal] = useState<null | { action: "confirm" | "retire"; reason: string }>(null);
  const [previewModal, setPreviewModal] = useState<null | { items: PromotionPreviewItem[]; promoted: number; retired: number; candidates: number }>(null);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);

  const signatures = data?.signatures ?? [];

  // Når lista lastes på nytt og noen valgte ikke lenger finnes — rydd opp.
  useEffect(() => {
    if (selected.size === 0) return;
    const validIds = new Set(signatures.map((s) => s.id));
    let changed = false;
    const next = new Set<string>();
    for (const id of Array.from(selected)) {
      if (validIds.has(id)) {
        next.add(id);
      } else {
        changed = true;
      }
    }
    if (changed) setSelected(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const allSelected = signatures.length > 0 && signatures.every((s) => selected.has(s.id));
  const someSelected = selected.size > 0;

  const toggleAll = () => {
    if (allSelected) {
      setSelected(new Set());
    } else {
      setSelected(new Set(signatures.map((s) => s.id)));
    }
  };

  const toggleOne = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleExpand = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const submitBulk = async () => {
    if (!bulkModal) return;
    if (bulkModal.reason.trim().length === 0) {
      setFeedback({ kind: "err", msg: t("fraudSignatures:begrunnelseErPaakrevd") });
      return;
    }
    const ids = Array.from(selected);
    try {
      const res = await bulkLabel.mutateAsync({ ids, action: bulkModal.action, reason: bulkModal.reason.trim() });
      setFeedback({
        kind: "ok",
        msg: bulkModal.action === "confirm"
          ? `Godkjente ${res.updated} signaturer (${res.requested} valgt).`
          : `Avviste ${res.updated} signaturer (${res.requested} valgt).`,
      });
      setBulkModal(null);
      setSelected(new Set());
      await refetch();
      onAfterAction();
    } catch (e) {
      setFeedback({ kind: "err", msg: t("fraudSignatures:feilEinstanceoferroremes", { einstanceofErroremes: e instanceof Error ? e.message : String(e) }) });
    }
  };

  const startAutoPromote = async () => {
    setFeedback(null);
    try {
      const res = await promote.mutateAsync({ dryRun: true });
      setPreviewModal({
        items: res.preview ?? [],
        promoted: res.promoted,
        retired: res.retired,
        candidates: res.candidates,
      });
    } catch (e) {
      setFeedback({ kind: "err", msg: t("fraudSignatures:feilUnderForhaandsvisningEinstanceoferroremes", { einstanceofErroremes: e instanceof Error ? e.message : String(e) }) });
    }
  };

  const confirmAutoPromote = async () => {
    try {
      const res = await promote.mutateAsync({ dryRun: false });
      setFeedback({ kind: "ok", msg: `Promoterte ${res.promoted}, pensjonerte ${res.retired}, ${res.candidates} kandidater behandlet.` });
      setPreviewModal(null);
      await refetch();
      onAfterAction();
    } catch (e) {
      setFeedback({ kind: "err", msg: t("fraudSignatures:feilEinstanceoferroremes", { einstanceofErroremes: e instanceof Error ? e.message : String(e) }) });
    }
  };

  return (
    <Card title="Ventende promoteringer">
      <div className="flex items-center gap-3 flex-wrap mb-3">
        <label className="text-[12px] text-slate-600 flex items-center gap-2">
          Min. observasjoner
          <input
            type="number"
            min={1}
            max={500}
            value={minObservations}
            onChange={(e) => setMinObservations(Math.max(1, Number(e.target.value) || 1))}
            className="w-16 px-2 py-1 text-[13px] border border-slate-200 rounded"
            data-testid="input-min-observations"
          />
        </label>
        <button
          type="button"
          onClick={() => { void refetch(); }}
          className="px-3 py-1.5 text-[13px] rounded border border-slate-200 hover:bg-slate-50"
          data-testid="button-refresh-pending"
        >
          Oppdater
        </button>
        <button
          type="button"
          onClick={startAutoPromote}
          disabled={promote.isPending}
          className="ml-auto px-3 py-1.5 text-[13px] rounded bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
          data-testid="button-auto-promote"
        >
          {promote.isPending ? t("fraudSignatures:kjoerer") : t("fraudSignatures:autoPromoteForhaandsvis")}
        </button>
        <div className="text-[12px] text-slate-500" data-testid="text-pending-count">
          {isLoading ? "Laster…" : `${signatures.length} kandidater`}
        </div>
      </div>

      {feedback && (
        <div
          className={`mb-3 px-3 py-2 rounded text-[13px] ${feedback.kind === "ok" ? "bg-emerald-50 text-emerald-800 border border-emerald-200" : "bg-rose-50 text-rose-800 border border-rose-200"}`}
          data-testid="feedback-pending-action"
        >
          {feedback.msg}
        </div>
      )}

      {someSelected && (
        <div
          className="mb-3 flex items-center gap-2 px-3 py-2 rounded border border-slate-200 bg-slate-50"
          data-testid="bar-bulk-actions"
        >
          <span className="text-[13px] text-slate-700">{selected.size} valgt</span>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => setBulkModal({ action: "confirm", reason: "" })}
              className="px-3 py-1 text-[12px] rounded bg-emerald-600 hover:bg-emerald-700 text-white"
              data-testid="button-bulk-confirm"
            >
              Godkjenn valgte ({selected.size})
            </button>
            <button
              type="button"
              onClick={() => setBulkModal({ action: "retire", reason: "" })}
              className="px-3 py-1 text-[12px] rounded bg-rose-600 hover:bg-rose-700 text-white"
              data-testid="button-bulk-retire"
            >
              Avvis valgte ({selected.size})
            </button>
            <button
              type="button"
              onClick={() => setSelected(new Set())}
              className="px-3 py-1 text-[12px] rounded border border-slate-200 hover:bg-white"
              data-testid="button-bulk-clear"
            >
              {t("fraudSignatures:toemValg")}
            </button>
          </div>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead className="text-left text-slate-500">
            <tr className="border-b border-slate-100">
              <th className="py-2 pr-2 w-8">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={toggleAll}
                  aria-label={t("fraudSignatures:velgAlle")}
                  data-testid="checkbox-select-all"
                />
              </th>
              <th className="py-2 pr-3">Signatur</th>
              <th className="py-2 pr-3">Observasjoner</th>
              <th className="py-2 pr-3">Svindel-treff</th>
              <th className="py-2 pr-3">Presisjon</th>
              <th className="py-2 pr-3">{t("fraudSignatures:foerstSett")}</th>
              <th className="py-2 pr-3">Sist sett</th>
              <th className="py-2"></th>
            </tr>
          </thead>
          <tbody>
            {signatures.map((s) => {
              const isExpanded = expanded.has(s.id);
              const isSelected = selected.has(s.id);
              const precision = s.computed_precision ?? s.precision;
              const badge = precisionBadge(precision);
              return (
                <PendingRow
                  key={s.id}
                  signature={s}
                  isSelected={isSelected}
                  isExpanded={isExpanded}
                  onToggleSelect={() => toggleOne(s.id)}
                  onToggleExpand={() => toggleExpand(s.id)}
                  badge={badge}
                />
              );
            })}
            {!isLoading && signatures.length === 0 && (
              <tr>
                <td colSpan={8} className="py-6 text-center text-slate-500 text-[13px]" data-testid="empty-pending">
                  Ingen kandidater krysser terskelen ({minObservations}+ observasjoner).
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {bulkModal && (
        <BulkActionModal
          action={bulkModal.action}
          count={selected.size}
          reason={bulkModal.reason}
          onChangeReason={(r) => setBulkModal({ ...bulkModal, reason: r })}
          onCancel={() => setBulkModal(null)}
          onConfirm={submitBulk}
          submitting={bulkLabel.isPending}
        />
      )}

      {previewModal && (
        <AutoPromotePreviewModal
          items={previewModal.items}
          promoted={previewModal.promoted}
          retired={previewModal.retired}
          candidates={previewModal.candidates}
          submitting={promote.isPending}
          onCancel={() => setPreviewModal(null)}
          onConfirm={confirmAutoPromote}
        />
      )}
    </Card>
  );
}

function PendingRow({ signature, isSelected, isExpanded, onToggleSelect, onToggleExpand, badge }: {
  signature: PendingPromotionSignature;
  isSelected: boolean;
  isExpanded: boolean;
  onToggleSelect: () => void;
  onToggleExpand: () => void;
  badge: { text: string; cls: string };
}) {
  const s = signature;
  return (
    <>
      <tr className="border-b border-slate-50 hover:bg-slate-50/50" data-testid={`row-pending-${s.id}`}>
        <td className="py-2 pr-2">
          <input
            type="checkbox"
            checked={isSelected}
            onChange={onToggleSelect}
            aria-label={ t("fraudSignatures:velgSignaturSsignatureHashslice", { ssignature_hashslice: s.signature_hash.slice(0, 8) })}
            data-testid={`checkbox-pending-${s.id}`}
          />
        </td>
        <td className="py-2 pr-3 font-mono text-[11px] text-slate-700" data-testid={`text-pending-hash-${s.id}`}>
          {s.signature_hash.slice(0, 16)}…
        </td>
        <td className="py-2 pr-3 text-slate-700" data-testid={`text-pending-obs-${s.id}`}>
          {s.observation_count ?? 0}
        </td>
        <td className="py-2 pr-3 text-slate-700" data-testid={`text-pending-hits-${s.id}`}>
          {s.fraud_hit_count ?? 0}
        </td>
        <td className="py-2 pr-3">
          <span className={`px-2 py-0.5 text-[11px] rounded border ${badge.cls}`} data-testid={`badge-pending-precision-${s.id}`}>
            {badge.text}
          </span>
        </td>
        <td className="py-2 pr-3 text-[12px] text-slate-500" data-testid={`text-pending-first-${s.id}`}>
          {fmtDateTime(s.first_seen_at)}
        </td>
        <td className="py-2 pr-3 text-[12px] text-slate-500" data-testid={`text-pending-last-${s.id}`}>
          {fmtDateTime(s.last_seen_at)}
        </td>
        <td className="py-2 text-right">
          <button
            type="button"
            onClick={onToggleExpand}
            className="px-2 py-1 text-[12px] rounded border border-slate-200 hover:bg-slate-50"
            data-testid={`button-show-matches-${s.id}`}
          >
            {isExpanded ? "Skjul matches" : "Vis matches"}
          </button>
        </td>
      </tr>
      {isExpanded && (
        <tr className="bg-slate-50/40" data-testid={`row-matches-${s.id}`}>
          <td colSpan={8} className="py-3 px-3">
            <div className="text-[12px] text-slate-600 mb-2">
              Siste {s.recent_matches.length} matches
              {s.fingerprint_hashes && s.fingerprint_hashes.length > 0 && (
                <span className="ml-3 text-slate-500">FP×{s.fingerprint_hashes.length}</span>
              )}
              {s.ip_prefixes && s.ip_prefixes.length > 0 && (
                <span className="ml-2 text-slate-500">IP×{s.ip_prefixes.length}</span>
              )}
              {s.contact_hashes && s.contact_hashes.length > 0 && (
                <span className="ml-2 text-slate-500">Kontakt×{s.contact_hashes.length}</span>
              )}
            </div>
            {s.recent_matches.length === 0 ? (
              <div className="text-[12px] text-slate-500" data-testid={`empty-matches-${s.id}`}>
                Ingen lagrede matches enda for denne kandidaten.
              </div>
            ) : (
              <table className="w-full text-[12px]">
                <thead className="text-left text-slate-500">
                  <tr>
                    <th className="py-1 pr-3">Tidspunkt</th>
                    <th className="py-1 pr-3">Visitor</th>
                    <th className="py-1 pr-3">Match</th>
                    <th className="py-1 pr-3">Score</th>
                    <th className="py-1 pr-3">Ordre</th>
                  </tr>
                </thead>
                <tbody>
                  {s.recent_matches.map((m, i) => (
                    <tr key={`${s.id}-match-${i}`} className="border-t border-slate-100" data-testid={`row-match-${s.id}-${i}`}>
                      <td className="py-1 pr-3 text-slate-600">{fmtDateTime(m.created_at)}</td>
                      <td className="py-1 pr-3 font-mono text-[11px] text-slate-700">{m.visitor_id ? m.visitor_id.slice(0, 12) : "—"}</td>
                      <td className="py-1 pr-3 text-slate-600">{m.match_kind ?? "—"}</td>
                      <td className="py-1 pr-3 text-slate-600">{m.match_score ?? "—"}</td>
                      <td className="py-1 pr-3 font-mono text-[11px] text-slate-700">{m.order_id ? m.order_id.slice(0, 8) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

function BulkActionModal({ action, count, reason, onChangeReason, onCancel, onConfirm, submitting }: {
  action: "confirm" | "retire";
  count: number;
  reason: string;
  onChangeReason: (r: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
  submitting: boolean;
}) {
  const title = action === "confirm" ? `Godkjenn ${count} signaturer` : `Avvis ${count} signaturer`;
  const body = action === "confirm"
    ? t("fraudSignatures:disseSignatureneFlyttesTilStatus")
    : "Disse signaturene pensjoneres og vil ikke lenger stoppe nye treff. Begrunnelsen logges i analyst_labels.";
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" data-testid="modal-bulk">
      <div className="bg-white rounded-lg shadow-xl max-w-md w-full p-5">
        <h3 className="text-[15px] font-semibold text-slate-900 mb-2" data-testid="text-bulk-title">{title}</h3>
        <p className="text-[13px] text-slate-600 mb-3">{body}</p>
        <label className="block text-[12px] text-slate-600 mb-1">Begrunnelse <span className="text-rose-600">*</span></label>
        <textarea
          value={reason}
          onChange={(e) => onChangeReason(e.target.value)}
          className="w-full min-h-[80px] px-2 py-1.5 text-[13px] border border-slate-200 rounded"
          placeholder="Forklar hvorfor signaturene godkjennes / avvises…"
          data-testid="input-bulk-reason"
        />
        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 text-[13px] rounded border border-slate-200 hover:bg-slate-50"
            data-testid="button-bulk-cancel"
          >
            {t("fraudSignatures:avbryt")}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={submitting || reason.trim().length === 0}
            className={`px-3 py-1.5 text-[13px] rounded text-white disabled:opacity-50 ${action === "confirm" ? "bg-emerald-600 hover:bg-emerald-700" : "bg-rose-600 hover:bg-rose-700"}`}
            data-testid="button-bulk-submit"
          >
            {submitting ? t("fraudSignatures:lagrer") : action === "confirm" ? t("fraudSignatures:bekreftGodkjenning") : t("fraudSignatures:bekreftAvvisning")}
          </button>
        </div>
      </div>
    </div>
  );
}

function AutoPromotePreviewModal({ items, promoted, retired, candidates, submitting, onCancel, onConfirm }: {
  items: PromotionPreviewItem[];
  promoted: number;
  retired: number;
  candidates: number;
  submitting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" data-testid="modal-promote-preview">
      <div className="bg-white rounded-lg shadow-xl max-w-2xl w-full p-5">
        <h3 className="text-[15px] font-semibold text-slate-900 mb-1" data-testid="text-preview-title">
          {t("fraudSignatures:forhaandsvisningAvAutoPromotering")}
        </h3>
        <p className="text-[13px] text-slate-600 mb-3">
          Jobben vil promotere <span className="font-semibold">{promoted}</span> signatur(er) til aktiv,
          pensjonere <span className="font-semibold">{retired}</span> og behandle totalt {candidates} kandidat(er).
        </p>
        <div className="max-h-[320px] overflow-y-auto border border-slate-100 rounded mb-4">
          {items.length === 0 ? (
            <div className="p-3 text-[13px] text-slate-500" data-testid="empty-preview">
              Ingen nye kandidater funnet — jobben vil ikke skrive noe nytt.
            </div>
          ) : (
            <table className="w-full text-[12px]">
              <thead className="text-left text-slate-500 bg-slate-50">
                <tr>
                  <th className="py-1.5 px-2">Signatur</th>
                  <th className="py-1.5 px-2">Visitors</th>
                  <th className="py-1.5 px-2">Treff</th>
                  <th className="py-1.5 px-2">Komponenter</th>
                  <th className="py-1.5 px-2">Projisert</th>
                </tr>
              </thead>
              <tbody>
                {items.map((p) => (
                  <tr key={p.signatureHash} className="border-t border-slate-100" data-testid={`row-preview-${p.signatureHash.slice(0, 8)}`}>
                    <td className="py-1.5 px-2 font-mono text-[11px] text-slate-700">{p.signatureHash.slice(0, 14)}…</td>
                    <td className="py-1.5 px-2 text-slate-700">{p.visitorIds.length}</td>
                    <td className="py-1.5 px-2 text-slate-700">{p.fraudHits}</td>
                    <td className="py-1.5 px-2 text-slate-600">
                      {p.fingerprintCount > 0 && <span className="mr-2">FP×{p.fingerprintCount}</span>}
                      {p.ipPrefixCount > 0 && <span className="mr-2">IP×{p.ipPrefixCount}</span>}
                      {p.contactCount > 0 && <span>K×{p.contactCount}</span>}
                    </td>
                    <td className="py-1.5 px-2">
                      {p.projectedStatus === "active" ? (
                        <span className="px-1.5 py-0.5 text-[10px] rounded border bg-rose-50 text-rose-700 border-rose-200">Aktiv</span>
                      ) : (
                        <span className="px-1.5 py-0.5 text-[10px] rounded border bg-amber-50 text-amber-700 border-amber-200">Kandidat</span>
                      )}
                      {p.alreadyExists && (
                        <span className="ml-1 text-[10px] text-slate-500">(eksisterer: {p.currentStatus})</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 text-[13px] rounded border border-slate-200 hover:bg-slate-50"
            data-testid="button-preview-cancel"
          >
            {t("fraudSignatures:avbryt")}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={submitting}
            className="px-3 py-1.5 text-[13px] rounded bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
            data-testid="button-preview-confirm"
          >
            {submitting ? t("fraudSignatures:kjoerer") : t("fraudSignatures:kjoerForEkte")}
          </button>
        </div>
      </div>
    </div>
  );
}
