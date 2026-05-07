// Admin UI for subscription campaigns (task #194). Each row is a sales offer
// that binds a landing page (or UTM campaign) to a subscription plan +
// optional starting phase. The page below lets operators create/edit
// campaigns, attach landing paths, fire a real test order through the order
// pipeline, and clean up by cancelling test subscriptions in one click.

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, ACCENTS, Card, KpiCard } from "./_shell";
import { HubTabs, ABO_HUB_TABS } from "./HubTabs";
import { apiRequest, formatKr } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import { LandingBlocksEditor } from "./LandingBlocksEditor";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.blue;
// Task #966 — Abo-kampanjer er nå en fane i Abonnement-hub-en. Sidebaren
// highlighter "Abonnementer" når brukeren er her.
const nav = nettbutikkNav("abo");

// ---------------- Types -----------------

interface PlanRow {
  id: string;
  slug: string;
  name: string;
  productName: string;
  basePrice: number;
  status: string;
  cycleFrequencyUnit: string;
  cycleFrequencyValue: number;
}

interface PlanPhase {
  id: string;
  sequence: number;
  kind: string;
  cycles: number | null;
  priceMode: string;
  value: number;
  label: string | null;
}

interface CampaignPage {
  id: string;
  campaignId: string;
  pagePath: string;
  isDefault: boolean;
  createdAt: string;
}

interface CampaignStats {
  campaignId: string;
  totalSubscriptions: number;
  activeSubscriptions: number;
  cancelledSubscriptions: number;
  pausedSubscriptions: number;
  firstOrderRevenue: number;
  renewalRevenue: number;
  firstOrderCount: number;
  renewalOrderCount: number;
  mrr: number;
}

interface SubscriptionCampaignRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  planId: string;
  startPhaseId: string | null;
  status: string;
  validFrom: string | null;
  validUntil: string | null;
  heroTitle: string | null;
  heroSubtitle: string | null;
  displayPriceText: string | null;
  displayCycleText: string | null;
  termsText: string | null;
  ctaLabel: string | null;
  utmCampaign: string | null;
  notes: string | null;
  // Task #623 — SEO-meta som dyttes ut via storefront `/landing/:slug`.
  metaTitle: string | null;
  metaDescription: string | null;
  ogImage: string | null;
  createdAt: string;
  updatedAt: string;
  pages: CampaignPage[];
  stats: CampaignStats | null;
}

// Task #623 — Form-state for landings-blokker. Vi holder dem som JSON
// i et tekstfelt for å unngå å bygge full WYSIWYG i denne iterasjonen.
// Admin redigerer direkte JSON som svarer til DB-strukturen (kind +
// props + valgfri styling/position).
interface LandingBlock {
  kind: string;
  position?: number;
  props?: Record<string, unknown> | null;
  styling?: Record<string, unknown> | null;
  // Task #1119 — Per-segment overstyring (returning/subscriber).
  propsBySegment?: {
    returning?: Record<string, unknown> | null;
    subscriber?: Record<string, unknown> | null;
  } | null;
}

interface FormState {
  name: string;
  slug: string;
  description: string;
  planId: string;
  startPhaseId: string;
  status: "active" | "inactive" | "scheduled" | "ended";
  validFrom: string;
  validUntil: string;
  heroTitle: string;
  heroSubtitle: string;
  displayPriceText: string;
  displayCycleText: string;
  termsText: string;
  ctaLabel: string;
  utmCampaign: string;
  notes: string;
  pagesText: string;
  metaTitle: string;
  metaDescription: string;
  ogImage: string;
}

const EMPTY_FORM: FormState = {
  name: "",
  slug: "",
  description: "",
  planId: "",
  startPhaseId: "",
  status: "active",
  validFrom: "",
  validUntil: "",
  heroTitle: "",
  heroSubtitle: "",
  displayPriceText: "",
  displayCycleText: "",
  termsText: "",
  ctaLabel: "",
  utmCampaign: "",
  notes: "",
  pagesText: "",
  metaTitle: "",
  metaDescription: "",
  ogImage: "",
};

// ---------------- Helpers -----------------

function toIsoDateInput(v: string | null): string {
  if (!v) return "";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return "";
  // <input type="date"> wants yyyy-mm-dd.
  return d.toISOString().slice(0, 10);
}

function fromDateInput(v: string): string | null {
  if (!v) return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}


function statusTone(status: string): string {
  switch (status) {
    case "active": return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "scheduled": return "bg-sky-50 text-sky-700 border-sky-200";
    case "inactive": return "bg-slate-50 text-slate-600 border-slate-200";
    case "ended": return "bg-amber-50 text-amber-700 border-amber-200";
    default: return "bg-slate-50 text-slate-600 border-slate-200";
  }
}

function summarizePhase(phase: PlanPhase | undefined, _basePriceKr: number): string {
  if (!phase) return "Standardpris (fase 1)";
  const cycles = phase.cycles == null ? "alle videre" : `${phase.cycles} sykluser`;
  switch (phase.priceMode) {
    case "fixed": return `${formatKr(phase.value)} (${cycles})`;
    case "percent_off": return `−${phase.value} % (${cycles})`;
    case "amount_off": return `−${formatKr(phase.value)} (${cycles})`;
    case "free": return `Gratis (${cycles})`;
    default: return `${phase.priceMode} ${phase.value} (${cycles})`;
  }
}

// ---------------- Page -----------------

export default function Abokampanjer() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const campaignsQ = useQuery<{ campaigns: SubscriptionCampaignRow[] }>({
    queryKey: ["admin", "subscription-campaigns"],
    queryFn: () => apiRequest("/api/admin/subscription-campaigns"),
  });

  const plansQ = useQuery<PlanRow[]>({
    queryKey: ["admin", "subscription-plans"],
    queryFn: () => apiRequest<PlanRow[]>("/api/admin/subscription-plans"),
  });

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);

  const phasesQ = useQuery<{ phases: PlanPhase[] }>({
    queryKey: ["admin", "subscription-plan-detail", form.planId],
    queryFn: async () => {
      const detail = await apiRequest<{ phases: PlanPhase[] }>(`/api/admin/subscription-plans/${form.planId}`);
      return { phases: detail.phases ?? [] };
    },
    enabled: Boolean(form.planId),
  });

  const campaigns = campaignsQ.data?.campaigns ?? [];
  const plans = plansQ.data ?? [];

  const selected = useMemo(
    () => campaigns.find(c => c.id === selectedId) ?? null,
    [campaigns, selectedId]
  );

  // Sync form when selection changes (or when entering create mode).
  useEffect(() => {
    if (creating) {
      setForm(EMPTY_FORM);
    } else if (selected) {
      setForm({
        name: selected.name,
        slug: selected.slug,
        description: selected.description ?? "",
        planId: selected.planId,
        startPhaseId: selected.startPhaseId ?? "",
        status: (["active", "inactive", "scheduled", "ended"].includes(selected.status) ? selected.status : "active") as FormState["status"],
        validFrom: toIsoDateInput(selected.validFrom),
        validUntil: toIsoDateInput(selected.validUntil),
        heroTitle: selected.heroTitle ?? "",
        heroSubtitle: selected.heroSubtitle ?? "",
        displayPriceText: selected.displayPriceText ?? "",
        displayCycleText: selected.displayCycleText ?? "",
        termsText: selected.termsText ?? "",
        ctaLabel: selected.ctaLabel ?? "",
        utmCampaign: selected.utmCampaign ?? "",
        notes: selected.notes ?? "",
        pagesText: selected.pages.map(p => p.pagePath).join("\n"),
        metaTitle: selected.metaTitle ?? "",
        metaDescription: selected.metaDescription ?? "",
        ogImage: selected.ogImage ?? "",
      });
    } else {
      setForm(EMPTY_FORM);
    }
  }, [selected, creating]);

  // Optimistic upsert: oppdaterer kampanjelisten umiddelbart, og ruller
  // tilbake til snapshot ved feil (typisk 409 fra slug-konflikter).
  // `onSettled` re-invaliderer alltid så server blir ny sannhets-kilde.
  const upsert = useMutation<
    { campaign: SubscriptionCampaignRow },
    unknown,
    void,
    { previous: { campaigns: SubscriptionCampaignRow[] } | undefined }
  >({
    mutationFn: async () => {
      const body = {
        name: form.name,
        slug: form.slug,
        description: form.description || null,
        planId: form.planId,
        startPhaseId: form.startPhaseId || null,
        status: form.status,
        validFrom: fromDateInput(form.validFrom),
        validUntil: fromDateInput(form.validUntil),
        heroTitle: form.heroTitle || null,
        heroSubtitle: form.heroSubtitle || null,
        displayPriceText: form.displayPriceText || null,
        displayCycleText: form.displayCycleText || null,
        termsText: form.termsText || null,
        ctaLabel: form.ctaLabel || null,
        utmCampaign: form.utmCampaign || null,
        notes: form.notes || null,
        pages: form.pagesText.split(/\n+/).map(s => s.trim()).filter(Boolean),
        metaTitle: form.metaTitle || null,
        metaDescription: form.metaDescription || null,
        ogImage: form.ogImage || null,
      };
      if (creating || !selected) {
        return apiRequest<{ campaign: SubscriptionCampaignRow }>(`/api/admin/subscription-campaigns`, {
          method: "POST",
          body: JSON.stringify(body),
        });
      }
      return apiRequest<{ campaign: SubscriptionCampaignRow }>(`/api/admin/subscription-campaigns/${selected.id}`, {
        method: "PUT",
        body: JSON.stringify(body),
      });
    },
    onMutate: async () => {
      // Stopp pågående refetcher så de ikke overskriver vår optimistiske
      // snapshot mellom mutate og settled.
      await queryClient.cancelQueries({ queryKey: ["admin", "subscription-campaigns"] });
      const previous = queryClient.getQueryData<{ campaigns: SubscriptionCampaignRow[] }>(["admin", "subscription-campaigns"]);
      if (previous && !creating && selected) {
        // Optimistisk: oppdater navn/status/slug på selektert rad slik at
        // listen reflekterer endringen umiddelbart.
        queryClient.setQueryData<{ campaigns: SubscriptionCampaignRow[] }>(["admin", "subscription-campaigns"], {
          campaigns: previous.campaigns.map((c) =>
            c.id === selected.id ? { ...c, name: form.name, slug: form.slug, status: form.status } : c,
          ),
        });
      }
      return { previous };
    },
    onError: (err, _vars, ctx) => {
      // Rull tilbake snapshot ved feil (409, 500, nettverksfeil, …).
      if (ctx?.previous) {
        queryClient.setQueryData(["admin", "subscription-campaigns"], ctx.previous);
      }
      toast({ title: "Lagring feilet", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    },
    onSuccess: (r) => {
      toast({ title: creating ? "Abo-kampanje opprettet" : t("abokampanjer:endringerLagret") });
      setCreating(false);
      setSelectedId(r.campaign.id);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "subscription-campaigns"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/sidebar-counts"] });
    },
  });

  // Optimistic delete: fjern raden umiddelbart, rull tilbake hvis serveren
  // svarer med feil. `onSettled` re-synkroniserer uansett resultat.
  const remove = useMutation<
    unknown,
    unknown,
    void,
    { previous: { campaigns: SubscriptionCampaignRow[] } | undefined; deletedId: string | null }
  >({
    mutationFn: () => apiRequest(`/api/admin/subscription-campaigns/${selected!.id}`, { method: "DELETE" }),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: ["admin", "subscription-campaigns"] });
      const previous = queryClient.getQueryData<{ campaigns: SubscriptionCampaignRow[] }>(["admin", "subscription-campaigns"]);
      const deletedId = selected?.id ?? null;
      if (previous && deletedId) {
        queryClient.setQueryData<{ campaigns: SubscriptionCampaignRow[] }>(["admin", "subscription-campaigns"], {
          campaigns: previous.campaigns.filter((c) => c.id !== deletedId),
        });
      }
      return { previous, deletedId };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(["admin", "subscription-campaigns"], ctx.previous);
      }
      toast({ title: "Sletting feilet", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    },
    onSuccess: () => {
      toast({ title: "Kampanjen ble slettet" });
      setSelectedId(null);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "subscription-campaigns"] });
    },
  });

  // cancelQueries før mutate for å stoppe race med pågående refetcher.
  const testOrder = useMutation({
    mutationFn: () => apiRequest<{ ok: boolean; orderId: string; subscriptionId: string | null }>(
      `/api/admin/subscription-campaigns/${selected!.id}/test-order`,
      { method: "POST", body: JSON.stringify({}) }
    ),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: ["admin", "subscription-campaigns"] });
      await queryClient.cancelQueries({ queryKey: ["/api/admin/sidebar-counts"] });
    },
    onSuccess: (r) => {
      toast({ title: "Test-bestilling opprettet", description: `Ordre ${r.orderId.slice(0, 8)} • abonnement ${r.subscriptionId ? r.subscriptionId.slice(0, 8) : "—"}` });
    },
    onError: (err) => toast({ title: t("abokampanjer:testBestillingFeilet"), description: err instanceof Error ? err.message : String(err), variant: "destructive" }),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "subscription-campaigns"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/sidebar-counts"] });
    },
  });

  const cancelTests = useMutation({
    mutationFn: () => apiRequest<{ ok: boolean; cancelled: number }>(
      `/api/admin/subscription-campaigns/${selected!.id}/cancel-test-subscriptions`,
      { method: "POST", body: JSON.stringify({}) }
    ),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: ["admin", "subscription-campaigns"] });
    },
    onSuccess: (r) => {
      toast({ title: `${r.cancelled} abonnement${r.cancelled === 1 ? "" : "er"} kansellert` });
    },
    onError: (err) => toast({ title: "Kansellering feilet", description: err instanceof Error ? err.message : String(err), variant: "destructive" }),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "subscription-campaigns"] });
    },
  });

  // ---- KPIs across all campaigns ----
  const totalActive = campaigns.reduce((sum, c) => sum + (c.stats?.activeSubscriptions ?? 0), 0);
  const totalMrr = campaigns.reduce((sum, c) => sum + (c.stats?.mrr ?? 0), 0);
  const totalFirstOrderRevenue = campaigns.reduce((sum, c) => sum + (c.stats?.firstOrderRevenue ?? 0), 0);
  const totalRenewalRevenue = campaigns.reduce((sum, c) => sum + (c.stats?.renewalRevenue ?? 0), 0);

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Abonnementer", "Abo-kampanjer"]}
      pageTitle={t("abokampanjer:aboKampanjer")}
      pageSubtitle={t("abokampanjer:salgAvAbonnementViaSkjema")}
      nav={nav}
      accent={accent}
      headerActions={
        <button
          className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`}
          data-testid="button-new-subscription-campaign"
          onClick={() => { setCreating(true); setSelectedId(null); }}
        >
          {t("abokampanjer:nyAboKampanje")}
        </button>
      }
    >
      <HubTabs activeId="abo-kampanjer" tabs={ABO_HUB_TABS} />
      <div className="grid grid-cols-4 gap-3 mb-4">
        <KpiCard
          label={t("abokampanjer:aktiveAbonnementerAlleAboKampanjer")}
          value={String(totalActive)}
          accent={accent}
          testId="kpi-total-active-subscriptions"
        />
        <KpiCard
          label="Estimert MRR"
          value={formatKr(totalMrr)}
          accent={accent}
          testId="kpi-total-mrr"
        />
        <KpiCard
          label={t("abokampanjer:foerstegangsOmsetning")}
          value={formatKr(totalFirstOrderRevenue)}
          accent={accent}
          testId="kpi-first-order-revenue"
        />
        <KpiCard
          label="Fornyelses-omsetning"
          value={formatKr(totalRenewalRevenue)}
          accent={accent}
          testId="kpi-renewal-revenue"
        />
      </div>

      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-5">
          <Card title={t("abokampanjer:kampanjer")} subtitle={t("abokampanjer:velgEnKampanjeForAa")}>
            {campaignsQ.isLoading ? (
              <div className="text-sm text-slate-500" data-testid="text-loading-campaigns">Laster…</div>
            ) : campaigns.length === 0 ? (
              <div className="text-sm text-slate-500 px-3 py-4 border border-dashed border-slate-200 rounded" data-testid="text-no-campaigns">
                {t("abokampanjer:ingenAboKampanjerEndaOpprett")}
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {campaigns.map((c) => (
                  <li
                    key={c.id}
                    className={`px-2 py-3 cursor-pointer hover:bg-slate-50 ${selectedId === c.id && !creating ? "bg-slate-100" : ""}`}
                    onClick={() => { setCreating(false); setSelectedId(c.id); }}
                    data-testid={`row-campaign-${c.id}`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 truncate" data-testid={`text-campaign-name-${c.id}`}>{c.name}</div>
                        <div className="text-xs text-slate-500 truncate">/{c.slug} • {c.pages.length} side{c.pages.length === 1 ? "" : "r"}</div>
                      </div>
                      <span
                        className={`text-[11px] px-2 py-0.5 rounded border ${statusTone(c.status)}`}
                        data-testid={`status-campaign-${c.id}`}
                      >{c.status}</span>
                    </div>
                    {c.stats && (
                      <div className="mt-1 grid grid-cols-3 gap-2 text-[11px] text-slate-500">
                        <span data-testid={`stat-active-${c.id}`}>Aktive: <strong className="text-slate-700">{c.stats.activeSubscriptions}</strong></span>
                        <span data-testid={`stat-first-order-${c.id}`}>{t("abokampanjer:foerstegangs")}: <strong className="text-slate-700">{formatKr(c.stats.firstOrderRevenue)}</strong></span>
                        <span data-testid={`stat-renewal-${c.id}`}>Fornyelse: <strong className="text-slate-700">{formatKr(c.stats.renewalRevenue)}</strong></span>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="col-span-7">
          {!creating && !selected ? (
            <Card title="Detaljer" subtitle={t("abokampanjer:velgEnKampanjeFraListen")}>
              <div className="text-sm text-slate-500" data-testid="text-empty-detail">Ingen valgt.</div>
            </Card>
          ) : (
            <CampaignForm
              key={creating ? "new" : selected?.id}
              creating={creating}
              selected={selected}
              plans={plans}
              phases={phasesQ.data?.phases ?? []}
              form={form}
              setForm={setForm}
              upsert={upsert}
              remove={remove}
              testOrder={testOrder}
              cancelTests={cancelTests}
              onCancelEdit={() => { setCreating(false); }}
            />
          )}
        </div>
      </div>
    </NerveShell>
  );
}

function CampaignForm({
  creating,
  selected,
  plans,
  phases,
  form,
  setForm,
  upsert,
  remove,
  testOrder,
  cancelTests,
  onCancelEdit,
}: {
  creating: boolean;
  selected: SubscriptionCampaignRow | null;
  plans: PlanRow[];
  phases: PlanPhase[];
  form: FormState;
  setForm: (next: FormState) => void;
  upsert: { mutate: () => void; isPending: boolean };
  remove: { mutate: () => void; isPending: boolean };
  testOrder: { mutate: () => void; isPending: boolean };
  cancelTests: { mutate: () => void; isPending: boolean };
  onCancelEdit: () => void;
}) {
  const set = (key: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    setForm({ ...form, [key]: e.target.value });
  };

  const planSummary = plans.find(p => p.id === form.planId);
  const phaseSummary = phases.find(p => p.id === form.startPhaseId);

  return (
    <Card
      title={creating ? "Ny abo-kampanje" : selected?.name ?? "Detaljer"}
      subtitle={creating ? "Lag en ny salgsregel for abonnement" : `/${selected?.slug ?? ""}`}
      action={
        !creating && selected ? (
          <div className="flex gap-2">
            <button
              className="text-xs border border-slate-200 rounded-md px-2 py-1 hover:bg-slate-50"
              data-testid="button-test-order"
              disabled={testOrder.isPending}
              onClick={() => testOrder.mutate()}
            >{testOrder.isPending ? "Sender…" : "▶ Test-bestilling"}</button>
            <button
              className="text-xs border border-amber-200 text-amber-700 rounded-md px-2 py-1 hover:bg-amber-50"
              data-testid="button-cancel-tests"
              disabled={cancelTests.isPending}
              onClick={() => cancelTests.mutate()}
            >{cancelTests.isPending ? "Kansellerer…" : "↶ Kanseller test-abos"}</button>
            <button
              className="text-xs border border-rose-200 text-rose-700 rounded-md px-2 py-1 hover:bg-rose-50"
              data-testid="button-delete-campaign"
              disabled={remove.isPending}
              onClick={() => {
                if (confirm("Slette denne abo-kampanjen?")) remove.mutate();
              }}
            >{t("abokampanjer:slett")}<//button>
          </div>
        ) : null
      }
    >
      {selected?.stats && !creating && (
        <div className="grid grid-cols-4 gap-2 mb-4 text-[12px]">
          <Metric label={t("abokampanjer:aktive")} value={String(selected.stats.activeSubscriptions)} testId="metric-active" />
          <Metric label="MRR" value={formatKr(selected.stats.mrr)} testId="metric-mrr" />
          <Metric label={t("abokampanjer:foerstegangsOmsetning")} value={formatKr(selected.stats.firstOrderRevenue)} testId="metric-first-order-revenue" />
          <Metric label="Fornyelses-omsetning" value={formatKr(selected.stats.renewalRevenue)} testId="metric-renewal-revenue" />
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Field label="Navn" required>
          <input
            value={form.name}
            onChange={set("name")}
            className="form-input"
            data-testid="input-name"
          />
        </Field>
        <Field label="Slug" required hint="Brukes i URL og som intern referanse">
          <input
            value={form.slug}
            onChange={set("slug")}
            className="form-input"
            data-testid="input-slug"
            placeholder="vinter-25"
          />
        </Field>
        <Field label="Status">
          <select value={form.status} onChange={set("status")} className="form-input" data-testid="select-status">
            <option value="active">Aktiv</option>
            <option value="scheduled">Planlagt</option>
            <option value="inactive">Inaktiv</option>
            <option value="ended">Avsluttet</option>
          </select>
        </Field>
        <Field label={t("abokampanjer:uTMKampanjeValgfri")} hint={t("abokampanjer:brukesSomFallBackNaar")}>
          <input value={form.utmCampaign} onChange={set("utmCampaign")} className="form-input" data-testid="input-utm-campaign" placeholder="vinter25_meta" />
        </Field>
        <Field label="Plan" required>
          <select
            value={form.planId}
            onChange={(e) => setForm({ ...form, planId: e.target.value, startPhaseId: "" })}
            className="form-input"
            data-testid="select-plan"
          >
            <option value="">{t("abokampanjer:velgPlan")}</option>
            {plans.map(p => (
              <option key={p.id} value={p.id}>{p.name} ({formatKr(p.basePrice)} / {p.cycleFrequencyValue} {p.cycleFrequencyUnit})</option>
            ))}
          </select>
          {planSummary && (
            <div className="text-[11px] text-slate-500 mt-1" data-testid="text-plan-summary">
              {planSummary.productName} • {formatKr(planSummary.basePrice)} / {planSummary.cycleFrequencyValue} {planSummary.cycleFrequencyUnit}
            </div>
          )}
        </Field>
        <Field label="Startfase (valgfri)" hint="Tom = bruk planens fase 1">
          <select
            value={form.startPhaseId}
            onChange={set("startPhaseId")}
            className="form-input"
            data-testid="select-start-phase"
            disabled={!form.planId}
          >
            <option value="">— ingen override —</option>
            {phases.map(p => (
              <option key={p.id} value={p.id}>#{p.sequence} {p.label || p.kind} — {summarizePhase(p, planSummary?.basePrice ?? 0)}</option>
            ))}
          </select>
          {phaseSummary && (
            <div className="text-[11px] text-slate-500 mt-1" data-testid="text-phase-summary">
              {summarizePhase(phaseSummary, planSummary?.basePrice ?? 0)}
            </div>
          )}
        </Field>
        <Field label="Gyldig fra (valgfri)">
          <input type="date" value={form.validFrom} onChange={set("validFrom")} className="form-input" data-testid="input-valid-from" />
        </Field>
        <Field label="Gyldig til (valgfri)">
          <input type="date" value={form.validUntil} onChange={set("validUntil")} className="form-input" data-testid="input-valid-until" />
        </Field>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <Field label="Hero-tittel (valgfri)">
          <input value={form.heroTitle} onChange={set("heroTitle")} className="form-input" data-testid="input-hero-title" />
        </Field>
        <Field label="Hero-undertittel (valgfri)">
          <input value={form.heroSubtitle} onChange={set("heroSubtitle")} className="form-input" data-testid="input-hero-subtitle" />
        </Field>
        <Field label="Vist pris (overstyrer)">
          <input value={form.displayPriceText} onChange={set("displayPriceText")} className="form-input" data-testid="input-display-price" placeholder="299 kr" />
        </Field>
        <Field label="Vist syklus (overstyrer)">
          <input value={form.displayCycleText} onChange={set("displayCycleText")} className="form-input" data-testid="input-display-cycle" placeholder={t("abokampanjer:hverMaaned")} />
        </Field>
        <Field label="CTA-tekst (valgfri)">
          <input value={form.ctaLabel} onChange={set("ctaLabel")} className="form-input" data-testid="input-cta-label" placeholder={t("abokampanjer:bestillNaa")} />
        </Field>
        <Field label={t("abokampanjer:vilkaarValgfri")}>
          <textarea value={form.termsText} onChange={set("termsText")} className="form-input" rows={2} data-testid="textarea-terms" />
        </Field>
      </div>

      <div className="mt-4">
        <Field label="Beskrivelse (intern, valgfri)">
          <textarea value={form.description} onChange={set("description")} className="form-input" rows={2} data-testid="textarea-description" />
        </Field>
      </div>

      <div className="mt-4">
        <Field label="Landingssider (en per linje)" hint={t("abokampanjer:eksBestillLpVinter25Paths")}>
          <textarea
            value={form.pagesText}
            onChange={set("pagesText")}
            className="form-input font-mono text-xs"
            rows={3}
            data-testid="textarea-pages"
            placeholder="/bestill"
          />
        </Field>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <Field label="SEO meta-tittel (valgfri)" hint={t("abokampanjer:brukesILtTitleGt")}>
          <input value={form.metaTitle} onChange={set("metaTitle")} className="form-input" data-testid="input-meta-title" />
        </Field>
        <Field label="OG image-URL (valgfri)" hint="Absolutt URL til delings-bilde (1200×630 anbefalt)">
          <input value={form.ogImage} onChange={set("ogImage")} className="form-input" data-testid="input-og-image" placeholder="https://…" />
        </Field>
        <div className="col-span-2">
          <Field label="SEO meta-beskrivelse (valgfri)" hint={t("abokampanjer:visesISoekeresultatOgDelings")}>
            <textarea value={form.metaDescription} onChange={set("metaDescription")} className="form-input" rows={2} data-testid="textarea-meta-description" />
          </Field>
        </div>
      </div>

      {selected && !creating && (
        <LandingBlocksEditor campaignId={selected.id} />
      )}

      <div className="mt-4">
        <Field label="Notater (intern, valgfri)">
          <textarea value={form.notes} onChange={set("notes")} className="form-input" rows={2} data-testid="textarea-notes" />
        </Field>
      </div>

      <div className="mt-5 flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
        {creating && (
          <button
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
            data-testid="button-cancel-edit"
            onClick={onCancelEdit}
          >{t("abokampanjer:avbryt")}<//button>
        )}
        <button
          className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50`}
          data-testid="button-save-campaign"
          disabled={upsert.isPending || !form.name || !form.slug || !form.planId}
          onClick={() => upsert.mutate()}
        >{upsert.isPending ? t("abokampanjer:lagrer") : creating ? "Opprett kampanje" : t("abokampanjer:lagreEndringer")}</button>
      </div>
    </Card>
  );
}

function Field({ label, required, hint, children }: { label: string; required?: boolean; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <div className="text-xs text-slate-500 mb-1">
        {label}{required ? <span className="text-rose-500"> *</span> : null}
      </div>
      {children}
      {hint ? <div className="text-[11px] text-slate-400 mt-1">{hint}</div> : null}
    </label>
  );
}

function Metric({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="border border-slate-100 rounded-md px-3 py-2 bg-slate-50/40" data-testid={testId}>
      <div className="text-[10px] uppercase tracking-wide text-slate-500">{label}</div>
      <div className="text-sm font-semibold text-slate-900 mt-0.5">{value}</div>
    </div>
  );
}

