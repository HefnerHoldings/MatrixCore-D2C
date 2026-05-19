// Task #M-3 — Admin UI for plan-maler (subscription_plan_templates) og
// multi-abo-rabatt-regler (multi_subscription_discount_rules).
//
// To faner:
//  - Maler: CRUD for delte mal-skjelletter som plan-instanser arver fra.
//    En mal er navngitt (f.eks. "Standard Tan"), har default
//    cycle-frekvens, kvantum, faser, lojalitets-trinn og
//    maxPauseDaysForLoyalty (180-default).
//  - Multi-rabatt: trapp av regler per front. Eks: "fra 2 abo => 5% av,
//    fra 3 => 10%". Regelen med hoeyest matchet terskel vinner.

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, ACCENTS, Card } from "../shared/_shell";
import { HubTabs, ABO_HUB_TABS } from "../shared/HubTabs";
import { useFronts, fetchJson, type FrontSummary } from "@/hooks/useAdminApi";
import { useToast } from "@/hooks/use-toast";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("abo");

// ===== Types =====

interface PlanTemplateRow {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  defaultCycleFrequencyUnit: "day" | "week" | "month" | "year";
  defaultCycleFrequencyValue: number;
  defaultQuantityPerDelivery: number;
  maxPauseDaysForLoyalty: number;
  status: "active" | "inactive" | "archived";
  createdAt: string;
}

interface MultiSubRule {
  id: string;
  frontId: string;
  minActiveSubs: number;
  discountMode: "percent_off" | "amount_off";
  value: number;
  label: string | null;
  status: "active" | "disabled";
}

// ===== Hooks =====

function usePlanTemplates() {
  return useQuery<PlanTemplateRow[]>({
    queryKey: ["/api/admin/subscription-plan-templates"],
    queryFn: () => fetchJson<PlanTemplateRow[]>("/api/admin/subscription-plan-templates"),
  });
}

function useUpsertTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: Partial<PlanTemplateRow> & { id?: string }) => {
      const { id, ...body } = input;
      const url = id
        ? `/api/admin/subscription-plan-templates/${id}`
        : `/api/admin/subscription-plan-templates`;
      const r = await fetch(url, {
        method: id ? "PATCH" : "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error(err.error ?? "Kunne ikke lagre mal");
      }
      return r.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/subscription-plan-templates"] });
    },
  });
}

function useDeleteTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const r = await fetch(`/api/admin/subscription-plan-templates/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error(err.error ?? "Kunne ikke slette mal");
      }
      return r.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/subscription-plan-templates"] });
    },
  });
}

function useMultiSubRules(frontId?: string, enabled: boolean = true) {
  const qs = frontId ? `?frontId=${encodeURIComponent(frontId)}` : "";
  return useQuery<MultiSubRule[]>({
    queryKey: ["/api/admin/multi-subscription-discount-rules", frontId ?? "all"],
    queryFn: () => fetchJson<MultiSubRule[]>(`/api/admin/multi-subscription-discount-rules${qs}`),
    enabled,
  });
}

function useUpsertMultiSubRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: Partial<MultiSubRule> & { id?: string }) => {
      const { id, ...body } = input;
      const url = id
        ? `/api/admin/multi-subscription-discount-rules/${id}`
        : `/api/admin/multi-subscription-discount-rules`;
      const r = await fetch(url, {
        method: id ? "PATCH" : "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error(err.error ?? "Kunne ikke lagre regel");
      }
      return r.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/multi-subscription-discount-rules"] });
    },
  });
}

function useDeleteMultiSubRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const r = await fetch(`/api/admin/multi-subscription-discount-rules/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error(err.error ?? "Kunne ikke slette regel");
      }
      return r.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/multi-subscription-discount-rules"] });
    },
  });
}

// ===== Components =====

function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function MalerFane() {
  const { toast } = useToast();
  const list = usePlanTemplates();
  const upsert = useUpsertTemplate();
  const del = useDeleteTemplate();

  const empty = {
    name: "",
    slug: "",
    description: "",
    defaultCycleFrequencyUnit: "month" as const,
    defaultCycleFrequencyValue: 1,
    defaultQuantityPerDelivery: 1,
    maxPauseDaysForLoyalty: 180,
    status: "active" as const,
  };
  const [draft, setDraft] = useState<typeof empty & { id?: string }>(empty);

  const submit = async () => {
    try {
      await upsert.mutateAsync({
        ...draft,
        slug: draft.slug || slugify(draft.name),
      });
      toast({ title: draft.id ? "Mal oppdatert" : "Mal opprettet" });
      setDraft(empty);
    } catch (e: any) {
      toast({ title: "Feil", description: e.message, variant: "destructive" });
    }
  };

  return (
    <div className="grid grid-cols-12 gap-4">
      <div className="col-span-7">
        <Card>
          <h3 className="text-sm font-semibold mb-3">Eksisterende maler</h3>
          {list.isLoading ? (
            <div className="text-sm text-slate-500" data-testid="text-loading-templates">Laster…</div>
          ) : (list.data ?? []).length === 0 ? (
            <div className="text-sm text-slate-500 py-4 px-3 border border-dashed border-slate-200 rounded">
              Ingen maler enda. Opprett din foerste til hoeyre.
            </div>
          ) : (
            <table className="w-full text-sm" data-testid="table-templates">
              <thead>
                <tr className="text-[11px] uppercase text-slate-500 border-b border-slate-200">
                  <th className="text-left py-2 px-2">Navn</th>
                  <th className="text-left py-2 px-2">Slug</th>
                  <th className="text-right py-2 px-2">Frekvens</th>
                  <th className="text-right py-2 px-2">Maks pause (dg)</th>
                  <th className="text-left py-2 px-2">Status</th>
                  <th className="text-right py-2 px-2"></th>
                </tr>
              </thead>
              <tbody>
                {(list.data ?? []).map((tpl) => (
                  <tr key={tpl.id} className="border-b border-slate-100" data-testid={`row-template-${tpl.id}`}>
                    <td className="py-2 px-2">{tpl.name}</td>
                    <td className="py-2 px-2 text-slate-500">{tpl.slug}</td>
                    <td className="py-2 px-2 text-right">{tpl.defaultCycleFrequencyValue} {tpl.defaultCycleFrequencyUnit}</td>
                    <td className="py-2 px-2 text-right">{tpl.maxPauseDaysForLoyalty}</td>
                    <td className="py-2 px-2">{tpl.status}</td>
                    <td className="py-2 px-2 text-right space-x-2">
                      <button
                        className="text-xs text-blue-600 hover:underline"
                        data-testid={`button-edit-template-${tpl.id}`}
                        onClick={() => setDraft({
                          id: tpl.id,
                          name: tpl.name,
                          slug: tpl.slug,
                          description: tpl.description ?? "",
                          defaultCycleFrequencyUnit: tpl.defaultCycleFrequencyUnit,
                          defaultCycleFrequencyValue: tpl.defaultCycleFrequencyValue,
                          defaultQuantityPerDelivery: tpl.defaultQuantityPerDelivery,
                          maxPauseDaysForLoyalty: tpl.maxPauseDaysForLoyalty,
                          status: tpl.status,
                        })}
                      >Rediger</button>
                      <button
                        className="text-xs text-red-600 hover:underline"
                        data-testid={`button-delete-template-${tpl.id}`}
                        onClick={async () => {
                          if (!confirm(`Slette "${tpl.name}"?`)) return;
                          try {
                            await del.mutateAsync(tpl.id);
                            toast({ title: "Mal slettet" });
                          } catch (e: any) {
                            toast({ title: "Feil", description: e.message, variant: "destructive" });
                          }
                        }}
                      >Slett</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>

      <div className="col-span-5">
        <Card>
          <h3 className="text-sm font-semibold mb-3">{draft.id ? "Rediger mal" : "Ny mal"}</h3>
          <div className="space-y-3">
            <label className="block">
              <span className="text-xs text-slate-600">Navn</span>
              <input
                className="w-full border border-slate-200 rounded px-2 py-1 text-sm"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                data-testid="input-template-name"
              />
            </label>
            <label className="block">
              <span className="text-xs text-slate-600">Slug (valgfri — auto fra navn)</span>
              <input
                className="w-full border border-slate-200 rounded px-2 py-1 text-sm"
                value={draft.slug}
                onChange={(e) => setDraft({ ...draft, slug: e.target.value })}
                data-testid="input-template-slug"
              />
            </label>
            <label className="block">
              <span className="text-xs text-slate-600">Beskrivelse</span>
              <textarea
                className="w-full border border-slate-200 rounded px-2 py-1 text-sm"
                rows={2}
                value={draft.description}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                data-testid="input-template-description"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-xs text-slate-600">Frekvens-verdi</span>
                <input
                  type="number"
                  min={1}
                  className="w-full border border-slate-200 rounded px-2 py-1 text-sm"
                  value={draft.defaultCycleFrequencyValue}
                  onChange={(e) => setDraft({ ...draft, defaultCycleFrequencyValue: Number(e.target.value) })}
                  data-testid="input-template-freq-value"
                />
              </label>
              <label className="block">
                <span className="text-xs text-slate-600">Frekvens-enhet</span>
                <select
                  className="w-full border border-slate-200 rounded px-2 py-1 text-sm"
                  value={draft.defaultCycleFrequencyUnit}
                  onChange={(e) => setDraft({ ...draft, defaultCycleFrequencyUnit: e.target.value as any })}
                  data-testid="select-template-freq-unit"
                >
                  <option value="day">dag</option>
                  <option value="week">uke</option>
                  <option value="month">maaned</option>
                  <option value="year">aar</option>
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-xs text-slate-600">Antall pr. levering</span>
                <input
                  type="number"
                  min={1}
                  className="w-full border border-slate-200 rounded px-2 py-1 text-sm"
                  value={draft.defaultQuantityPerDelivery}
                  onChange={(e) => setDraft({ ...draft, defaultQuantityPerDelivery: Number(e.target.value) })}
                  data-testid="input-template-qty"
                />
              </label>
              <label className="block">
                <span className="text-xs text-slate-600">Maks pause (dg) for streak</span>
                <input
                  type="number"
                  min={0}
                  className="w-full border border-slate-200 rounded px-2 py-1 text-sm"
                  value={draft.maxPauseDaysForLoyalty}
                  onChange={(e) => setDraft({ ...draft, maxPauseDaysForLoyalty: Number(e.target.value) })}
                  data-testid="input-template-max-pause"
                />
              </label>
            </div>
            <label className="block">
              <span className="text-xs text-slate-600">Status</span>
              <select
                className="w-full border border-slate-200 rounded px-2 py-1 text-sm"
                value={draft.status}
                onChange={(e) => setDraft({ ...draft, status: e.target.value as any })}
                data-testid="select-template-status"
              >
                <option value="active">aktiv</option>
                <option value="inactive">inaktiv</option>
                <option value="archived">arkivert</option>
              </select>
            </label>
            <div className="flex items-center gap-2 pt-2">
              <button
                className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50`}
                onClick={submit}
                disabled={upsert.isPending || !draft.name.trim()}
                data-testid="button-save-template"
              >{draft.id ? "Lagre endringer" : "Opprett mal"}</button>
              {draft.id && (
                <button
                  className="text-sm text-slate-600 hover:underline"
                  onClick={() => setDraft(empty)}
                  data-testid="button-cancel-template"
                >Avbryt</button>
              )}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}

function MultiRabattFane({ fronts }: { fronts: FrontSummary[] }) {
  const { toast } = useToast();
  const [frontFilter, setFrontFilter] = useState<string>(fronts[0]?.id ?? "");
  // Sett frontFilter naar fronts lastes asynkront (init-race).
  useEffect(() => {
    if (!frontFilter && fronts[0]?.id) {
      setFrontFilter(fronts[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fronts]);
  // Gate query: front-scopet admin krever frontId, ellers gir backend 400.
  const list = useMultiSubRules(frontFilter || undefined, !!frontFilter);
  const upsert = useUpsertMultiSubRule();
  const del = useDeleteMultiSubRule();

  const empty = {
    frontId: frontFilter,
    minActiveSubs: 2,
    discountMode: "percent_off" as const,
    value: 5,
    label: "",
    status: "active" as const,
  };
  const [draft, setDraft] = useState<typeof empty & { id?: string }>(empty);

  // Synk frontId i draft naar filter endres (om vi ikke er midt i edit)
  useEffect(() => {
    if (!draft.id && frontFilter && draft.frontId !== frontFilter) {
      setDraft((d) => ({ ...d, frontId: frontFilter }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frontFilter]);

  const submit = async () => {
    try {
      await upsert.mutateAsync({
        ...draft,
        label: draft.label?.trim() || null,
      });
      toast({ title: draft.id ? "Regel oppdatert" : "Regel opprettet" });
      setDraft({ ...empty, frontId: frontFilter });
    } catch (e: any) {
      toast({ title: "Feil", description: e.message, variant: "destructive" });
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex items-center gap-3">
          <span className="text-xs text-slate-600">Front:</span>
          <select
            className="border border-slate-200 rounded px-2 py-1 text-sm"
            value={frontFilter}
            onChange={(e) => setFrontFilter(e.target.value)}
            data-testid="select-multi-sub-front-filter"
          >
            {fronts.map((f) => (
              <option key={f.id} value={f.id}>{f.name}</option>
            ))}
          </select>
        </div>
      </Card>

      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-7">
          <Card>
            <h3 className="text-sm font-semibold mb-3">Trapp av regler</h3>
            {list.isLoading ? (
              <div className="text-sm text-slate-500">Laster…</div>
            ) : (list.data ?? []).length === 0 ? (
              <div className="text-sm text-slate-500 py-4 px-3 border border-dashed border-slate-200 rounded">
                Ingen regler for denne fronten enda.
              </div>
            ) : (
              <table className="w-full text-sm" data-testid="table-multi-sub-rules">
                <thead>
                  <tr className="text-[11px] uppercase text-slate-500 border-b border-slate-200">
                    <th className="text-left py-2 px-2">Fra antall abo</th>
                    <th className="text-left py-2 px-2">Type</th>
                    <th className="text-right py-2 px-2">Verdi</th>
                    <th className="text-left py-2 px-2">Etikett</th>
                    <th className="text-left py-2 px-2">Status</th>
                    <th className="text-right py-2 px-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {(list.data ?? []).map((rule) => (
                    <tr key={rule.id} className="border-b border-slate-100" data-testid={`row-multi-sub-rule-${rule.id}`}>
                      <td className="py-2 px-2">{rule.minActiveSubs}+</td>
                      <td className="py-2 px-2">{rule.discountMode === "percent_off" ? "%-rabatt" : "Beloep av"}</td>
                      <td className="py-2 px-2 text-right">
                        {rule.discountMode === "percent_off" ? `${rule.value}%` : `${(rule.value/100).toFixed(2)} kr`}
                      </td>
                      <td className="py-2 px-2 text-slate-500">{rule.label ?? "—"}</td>
                      <td className="py-2 px-2">{rule.status}</td>
                      <td className="py-2 px-2 text-right space-x-2">
                        <button
                          className="text-xs text-blue-600 hover:underline"
                          data-testid={`button-edit-multi-sub-${rule.id}`}
                          onClick={() => setDraft({
                            id: rule.id,
                            frontId: rule.frontId,
                            minActiveSubs: rule.minActiveSubs,
                            discountMode: rule.discountMode,
                            value: rule.value,
                            label: rule.label ?? "",
                            status: rule.status,
                          })}
                        >Rediger</button>
                        <button
                          className="text-xs text-red-600 hover:underline"
                          data-testid={`button-delete-multi-sub-${rule.id}`}
                          onClick={async () => {
                            if (!confirm(`Slette regelen for ${rule.minActiveSubs}+ abo?`)) return;
                            try {
                              await del.mutateAsync(rule.id);
                              toast({ title: "Regel slettet" });
                            } catch (e: any) {
                              toast({ title: "Feil", description: e.message, variant: "destructive" });
                            }
                          }}
                        >Slett</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>

        <div className="col-span-5">
          <Card>
            <h3 className="text-sm font-semibold mb-3">{draft.id ? "Rediger regel" : "Ny regel"}</h3>
            <div className="space-y-3">
              <label className="block">
                <span className="text-xs text-slate-600">{"Fra antall aktive abo (>= 2)"}</span>
                <input
                  type="number"
                  min={2}
                  className="w-full border border-slate-200 rounded px-2 py-1 text-sm"
                  value={draft.minActiveSubs}
                  onChange={(e) => setDraft({ ...draft, minActiveSubs: Number(e.target.value) })}
                  data-testid="input-rule-min-subs"
                />
              </label>
              <label className="block">
                <span className="text-xs text-slate-600">Type</span>
                <select
                  className="w-full border border-slate-200 rounded px-2 py-1 text-sm"
                  value={draft.discountMode}
                  onChange={(e) => setDraft({ ...draft, discountMode: e.target.value as any })}
                  data-testid="select-rule-mode"
                >
                  <option value="percent_off">% rabatt</option>
                  <option value="amount_off">Beloep av (oere)</option>
                </select>
              </label>
              <label className="block">
                <span className="text-xs text-slate-600">
                  Verdi {draft.discountMode === "percent_off" ? "(%)" : "(oere)"}
                </span>
                <input
                  type="number"
                  min={0}
                  max={draft.discountMode === "percent_off" ? 100 : undefined}
                  className="w-full border border-slate-200 rounded px-2 py-1 text-sm"
                  value={draft.value}
                  onChange={(e) => setDraft({ ...draft, value: Number(e.target.value) })}
                  data-testid="input-rule-value"
                />
              </label>
              <label className="block">
                <span className="text-xs text-slate-600">Etikett (valgfri — vises i pris-breakdown)</span>
                <input
                  className="w-full border border-slate-200 rounded px-2 py-1 text-sm"
                  value={draft.label}
                  onChange={(e) => setDraft({ ...draft, label: e.target.value })}
                  data-testid="input-rule-label"
                />
              </label>
              <label className="block">
                <span className="text-xs text-slate-600">Status</span>
                <select
                  className="w-full border border-slate-200 rounded px-2 py-1 text-sm"
                  value={draft.status}
                  onChange={(e) => setDraft({ ...draft, status: e.target.value as any })}
                  data-testid="select-rule-status"
                >
                  <option value="active">aktiv</option>
                  <option value="disabled">deaktivert</option>
                </select>
              </label>
              <div className="flex items-center gap-2 pt-2">
                <button
                  className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50`}
                  onClick={submit}
                  disabled={upsert.isPending || !draft.frontId}
                  data-testid="button-save-rule"
                >{draft.id ? "Lagre endringer" : "Opprett regel"}</button>
                {draft.id && (
                  <button
                    className="text-sm text-slate-600 hover:underline"
                    onClick={() => setDraft({ ...empty, frontId: frontFilter })}
                    data-testid="button-cancel-rule"
                  >Avbryt</button>
                )}
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

// ===== Page =====

export default function Abomaler() {
  const fronts = useFronts();
  const [tab, setTab] = useState<"maler" | "multi">("maler");

  // Utvid abo-hub-tabs lokalt med lenke til denne siden — vi bytter ikke
  // andre HubTabs-konsumenter siden sentral endring i HubTabs.tsx skjer
  // i en egen mini-edit nedenfor (under).
  return (
    <NerveShell
      pageTitle="Maler & multi-rabatt"
      activeNavId="abo"
      nav={nav}
      accent={accent}
    >
      <HubTabs activeId="abo-maler" tabs={ABO_HUB_TABS} />

      <div className="flex items-center gap-2 mb-4 border-b border-slate-200">
        <button
          className={`px-3 py-1.5 text-sm ${tab === "maler" ? `border-b-2 border-blue-600 font-semibold` : "text-slate-500"}`}
          onClick={() => setTab("maler")}
          data-testid="tab-maler"
        >Plan-maler</button>
        <button
          className={`px-3 py-1.5 text-sm ${tab === "multi" ? `border-b-2 border-blue-600 font-semibold` : "text-slate-500"}`}
          onClick={() => setTab("multi")}
          data-testid="tab-multi-rabatt"
        >Multi-abo-rabatt</button>
      </div>

      {tab === "maler" ? (
        <MalerFane />
      ) : (
        <MultiRabattFane fronts={fronts.data ?? []} />
      )}
    </NerveShell>
  );
}
