// Drift-konsoll → Feature Flags. Lar drift skru av/på funksjoner per
// front, segment og prosent uten kode-deploy. UI-en er flat: en tabell +
// en redigeringsmodal. "Test eval" lar deg verifisere at en regel slår
// inn for et gitt subjekt-id.
import { useMemo, useState } from "react";
import { ACCENTS, NerveShell, Card, StatusPill, matrixcoreNav } from "./_shell";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import { AdminEmptyState } from "./_states";
import { useTranslation } from "react-i18next";

const accent = ACCENTS.amber;

interface FeatureFlagRow {
  id: string;
  key: string;
  frontId: string | null;
  segment: string | null;
  rolloutPercent: number;
  enabled: boolean;
  description: string | null;
  updatedAt: string;
}

interface DraftRow {
  id?: string;
  key: string;
  frontId: string;
  segment: string;
  rolloutPercent: number;
  enabled: boolean;
  description: string;
}

const EMPTY_DRAFT: DraftRow = { key: "", frontId: "", segment: "", rolloutPercent: 100, enabled: true, description: "" };

export default function FeatureFlags() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const flagsQ = useQuery({
    queryKey: ["/api/admin/feature-flags"],
    queryFn: () => fetchJson<{ rows: FeatureFlagRow[] }>("/api/admin/feature-flags"),
  });

  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<DraftRow | null>(null);
  const [evalKey, setEvalKey] = useState("");
  const [evalSubject, setEvalSubject] = useState("");
  const [evalResult, setEvalResult] = useState<string | null>(null);

  const rows = flagsQ.data?.rows ?? [];
  const filtered = useMemo(() => {
    if (!search.trim()) return rows;
    const q = search.toLowerCase();
    return rows.filter((r) => r.key.toLowerCase().includes(q) || (r.description ?? "").toLowerCase().includes(q));
  }, [rows, search]);

  const grouped = useMemo(() => {
    const map = new Map<string, FeatureFlagRow[]>();
    for (const r of filtered) {
      if (!map.has(r.key)) map.set(r.key, []);
      map.get(r.key)!.push(r);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [filtered]);

  const totalEnabled = rows.filter((r) => r.enabled).length;
  const partialRollout = rows.filter((r) => r.enabled && r.rolloutPercent < 100).length;
  const distinctKeys = new Set(rows.map((r) => r.key)).size;

  const saveMutation = useMutation({
    mutationFn: async (d: DraftRow) => {
      const body = {
        key: d.key.trim(),
        frontId: d.frontId.trim() || null,
        segment: d.segment.trim() || null,
        rolloutPercent: Math.max(0, Math.min(100, Math.round(d.rolloutPercent))),
        enabled: d.enabled,
        description: d.description.trim() || null,
      };
      if (d.id) {
        const res = await apiRequest("PATCH", `/api/admin/feature-flags/${d.id}`, body);
        return res.json();
      }
      const res = await apiRequest("POST", "/api/admin/feature-flags", body);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/feature-flags"] });
      setDraft(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/admin/feature-flags/${id}`);
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/feature-flags"] }),
  });

  const evalMutation = useMutation({
    mutationFn: async () => {
      const params = new URLSearchParams({ key: evalKey });
      if (evalSubject) params.set("subjectId", evalSubject);
      return fetchJson<{ key: string; enabled: boolean }>(`/api/admin/feature-flags/eval?${params.toString()}`);
    },
    onSuccess: (r) => setEvalResult(r.enabled ? t("featureFlags:paaForDetteSubjektet") : "AV for dette subjektet"),
    onError: (e: Error) => setEvalResult( t("featureFlags:feilEmessage", { emessage: e.message })),
  });

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Drift-konsoll"
      pageCrumbs={["matrixCORE", "Drift-konsoll", "Feature flags"]}
      pageTitle={t("security.featureFlags.title")}
      pageSubtitle={t("security.featureFlags.subtitle")}
      nav={matrixcoreNav("feature-flags")}
      accent={accent}
      activeHub="matrixcore"
      headerActions={
        <button
          onClick={() => setDraft(EMPTY_DRAFT)}
          className="text-sm bg-slate-900 text-white px-3 py-1.5 rounded-md hover:bg-slate-700"
          data-testid="btn-ny-flagg"
        >
          + Ny flagg-regel
        </button>
      }
    >
      <div className="grid grid-cols-12 gap-4">
        <Card title="Aktive regler" className="col-span-3">
          <div className="text-3xl font-semibold tabular-nums" data-testid="kpi-active">{totalEnabled}</div>
          <div className="text-[12px] text-slate-500 mt-1">av {rows.length} totalt</div>
        </Card>
        <Card title={t("featureFlags:distinkteNoekler")} className="col-span-3">
          <div className="text-3xl font-semibold tabular-nums" data-testid="kpi-keys">{distinctKeys}</div>
          <div className="text-[12px] text-slate-500 mt-1">unike feature-keys i bruk</div>
        </Card>
        <Card title="Partielt utrullet" className="col-span-3">
          <div className="text-3xl font-semibold tabular-nums" data-testid="kpi-partial">{partialRollout}</div>
          <div className="text-[12px] text-slate-500 mt-1">regler med rollout &lt; 100 %</div>
        </Card>
        <Card title="Test eval" className="col-span-3">
          <div className="space-y-1.5">
            <input
              value={evalKey}
              onChange={(e) => setEvalKey(e.target.value)}
              placeholder="key f.eks. checkout.express"
              className="w-full text-[12px] border border-slate-200 rounded px-2 py-1"
              data-testid="input-eval-key"
            />
            <input
              value={evalSubject}
              onChange={(e) => setEvalSubject(e.target.value)}
              placeholder="subject-id (kunde)"
              className="w-full text-[12px] border border-slate-200 rounded px-2 py-1"
              data-testid="input-eval-subject"
            />
            <button
              onClick={() => evalMutation.mutate()}
              disabled={!evalKey.trim()}
              className="w-full text-[12px] bg-amber-600 text-white py-1 rounded hover:bg-amber-700 disabled:opacity-50"
              data-testid="btn-eval"
            >Sjekk</button>
            {evalResult && <div className="text-[11px] text-slate-700" data-testid="text-eval-result">{evalResult}</div>}
          </div>
        </Card>
      </div>

      <div className="mt-5">
        <Card
          title="Alle flagg-regler"
          subtitle={t("featureFlags:mestSpesifikkeRegelVinnerFront")}
          action={
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("featureFlags:soekEtterNoekkelEllerBeskrivelse")}
              className="text-sm border border-slate-200 rounded-md px-3 py-1.5 w-72"
              data-testid="input-search"
            />
          }
        >
          {flagsQ.isLoading && <div className="text-sm text-slate-500" data-testid="text-loading">Laster …</div>}
          {flagsQ.isError && <div className="text-sm text-rose-700" data-testid="text-error">{t("featureFlags:klarteIkkeAaHenteFlagg")}</div>}
          {!flagsQ.isLoading && grouped.length === 0 && (
            <AdminEmptyState />
          )}
          <div className="space-y-4">
            {grouped.map(([key, list]) => (
              <div key={key} className="border border-slate-200 rounded-lg overflow-hidden" data-testid={`group-flag-${key}`}>
                <div className="bg-slate-50 px-4 py-2 border-b border-slate-200 flex items-center justify-between">
                  <div>
                    <div className="text-sm font-semibold text-slate-900 font-mono">{key}</div>
                    <div className="text-[11px] text-slate-500">{list[0]?.description ?? "Ingen beskrivelse"}</div>
                  </div>
                  <div className="text-[11px] text-slate-500">{list.length} regel(er)</div>
                </div>
                <table className="w-full text-sm">
                  <thead className="bg-white border-b border-slate-100 text-[11px] text-slate-500 uppercase tracking-wider">
                    <tr>
                      <th className="text-left px-3 py-2">Front</th>
                      <th className="text-left px-3 py-2">Segment</th>
                      <th className="text-left px-3 py-2">Status</th>
                      <th className="text-right px-3 py-2">Rollout</th>
                      <th className="text-right px-3 py-2">Handlinger</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((r) => (
                      <tr key={r.id} className="border-b border-slate-50 last:border-0" data-testid={`row-flag-${r.id}`}>
                        <td className="px-3 py-2 font-mono text-[12px] text-slate-700">{r.frontId ?? "— global —"}</td>
                        <td className="px-3 py-2 text-[12px] text-slate-700">{r.segment ?? "alle"}</td>
                        <td className="px-3 py-2">
                          <StatusPill tone={r.enabled ? "ok" : "neutral"}>{r.enabled ? t("featureFlags:paa") : "AV"}</StatusPill>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.rolloutPercent} %</td>
                        <td className="px-3 py-2 text-right">
                          <button
                            onClick={() => setDraft({
                              id: r.id,
                              key: r.key,
                              frontId: r.frontId ?? "",
                              segment: r.segment ?? "",
                              rolloutPercent: r.rolloutPercent,
                              enabled: r.enabled,
                              description: r.description ?? "",
                            })}
                            className="text-[12px] text-blue-600 hover:underline mr-3"
                            data-testid={`btn-edit-${r.id}`}
                          >Endre</button>
                          <button
                            onClick={() => { if (confirm(`Slette regel for ${r.key}?`)) deleteMutation.mutate(r.id); }}
                            className="text-[12px] text-rose-600 hover:underline"
                            data-testid={`btn-delete-${r.id}`}
                          >{t("featureFlags:slett")}<//button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {draft && (
        <FlagDraftModal
          draft={draft}
          onChange={setDraft}
          onClose={() => setDraft(null)}
          onSave={() => saveMutation.mutate(draft)}
          isSaving={saveMutation.isPending}
          error={saveMutation.error instanceof Error ? saveMutation.error.message : null}
        />
      )}
    </NerveShell>
  );
}

function FlagDraftModal({ draft, onChange, onClose, onSave, isSaving, error }: {
  draft: DraftRow;
  onChange: (d: DraftRow) => void;
  onClose: () => void;
  onSave: () => void;
  isSaving: boolean;
  error: string | null;
}) {
  return (
    <div className="fixed inset-0 z-50 bg-black/40 grid place-items-center p-6" data-testid="modal-flag">
      <div className="bg-white rounded-lg shadow-2xl w-full max-w-xl border border-slate-200">
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-200">
          <div className="text-base font-semibold text-slate-900">{draft.id ? "Endre flagg-regel" : "Ny flagg-regel"}</div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800" data-testid="btn-lukk-modal">Lukk</button>
        </div>
        <div className="p-5 space-y-3">
          <Field label={t("featureFlags:noekkel")}>
            <input
              value={draft.key}
              onChange={(e) => onChange({ ...draft, key: e.target.value })}
              placeholder="checkout.express_pay"
              className="w-full text-sm border border-slate-200 rounded px-3 py-2 font-mono"
              data-testid="input-key"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Front-ID (tom = global)">
              <input
                value={draft.frontId}
                onChange={(e) => onChange({ ...draft, frontId: e.target.value })}
                className="w-full text-sm border border-slate-200 rounded px-3 py-2 font-mono"
                data-testid="input-front-id"
              />
            </Field>
            <Field label={t("featureFlags:segmentTomAlle")}>
              <input
                value={draft.segment}
                onChange={(e) => onChange({ ...draft, segment: e.target.value })}
                placeholder="champions, beta-test"
                className="w-full text-sm border border-slate-200 rounded px-3 py-2"
                data-testid="input-segment"
              />
            </Field>
          </div>
          <Field label={`Rollout-% — ${draft.rolloutPercent} %`}>
            <input
              type="range"
              min={0}
              max={100}
              value={draft.rolloutPercent}
              onChange={(e) => onChange({ ...draft, rolloutPercent: parseInt(e.target.value, 10) })}
              className="w-full accent-amber-600"
              data-testid="slider-rollout"
            />
          </Field>
          <Field label="Beskrivelse">
            <textarea
              value={draft.description}
              onChange={(e) => onChange({ ...draft, description: e.target.value })}
              rows={2}
              className="w-full text-sm border border-slate-200 rounded px-3 py-2"
              data-testid="input-description"
            />
          </Field>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={draft.enabled}
              onChange={(e) => onChange({ ...draft, enabled: e.target.checked })}
              data-testid="check-enabled"
            />
            Regelen er aktivert
          </label>
          {error && <div className="text-[12px] text-rose-700 bg-rose-50 border border-rose-100 rounded px-3 py-2" data-testid="text-modal-error">{error}</div>}
        </div>
        <div className="px-5 py-3 border-t border-slate-200 flex justify-end gap-2">
          <button onClick={onClose} className="text-sm text-slate-600 px-3 py-1.5 rounded hover:bg-slate-100" data-testid="btn-cancel">{t("featureFlags:avbryt")}<//button>
          <button
            onClick={onSave}
            disabled={!draft.key.trim() || isSaving}
            className="text-sm bg-amber-600 text-white px-3 py-1.5 rounded hover:bg-amber-700 disabled:opacity-50"
            data-testid="btn-save"
          >{isSaving ? t("featureFlags:lagrer") : t("featureFlags:lagre")}</button>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="text-[11px] tracking-wider text-slate-500 uppercase">{label}</label>
      <div className="mt-1">{children}</div>
    </div>
  );
}
