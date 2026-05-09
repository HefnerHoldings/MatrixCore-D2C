// Admin UI for editing internal subscription plans (Task #386).
//
// Lets operators create / update / delete `subscription_plans` together with
// their ordered `subscription_plan_phases` and `loyalty_tiers` — all in one
// PATCH/POST roundtrip per the existing admin API. Without this page the
// only way to seed plans is via SQL or `curl`, which is unsafe in production.
//
// Layout: master/detail. Plan list to the left (with active-subscription
// counts), full editor drawer to the right when a row is selected or a new
// plan is being drafted.

import { useEffect, useMemo, useState } from "react";
import { NerveShell, nettbutikkNav, ACCENTS, Card, KpiCard } from "./_shell";
import { HubTabs, ABO_HUB_TABS } from "./HubTabs";
import { useToast } from "@/hooks/use-toast";
import {
  useSubscriptionPlans,
  useSubscriptionPlan,
  useUpsertSubscriptionPlan,
  useDeleteSubscriptionPlan,
  useSubscriptionPlanVersions,
  useCreateSubscriptionPlanVersion,
  type SubscriptionPlanRow,
  type SubscriptionPlanPhaseInput,
  type LoyaltyTierInput,
  type UpsertSubscriptionPlanInput,
  type SubscriptionPlanVersionRow,
} from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.blue;
// Task #966 — Abo-planer er nå en fane i Abonnement-hub-en.
const nav = nettbutikkNav("abo");

// ---------- Form state ----------

type PhaseRow = SubscriptionPlanPhaseInput & { _key: string };
type TierRow = LoyaltyTierInput & { _key: string };

interface FormState {
  name: string;
  slug: string;
  description: string;
  productName: string;
  productSlug: string;
  basePriceKr: string; // kroner with optional decimals — convert til øre på lagring
  status: "active" | "inactive" | "archived";
  cycleFrequencyUnit: "day" | "week" | "month" | "year";
  cycleFrequencyValue: string;
  quantityPerDelivery: string;
  phases: PhaseRow[];
  loyaltyTiers: TierRow[];
}

const FREQ_LABEL: Record<string, string> = {
  day: "dag",
  week: "uke",
  month: "måned",
  year: "år",
};

const PRICE_MODES = [
  { value: "fixed", label: "Fast pris (øre)" },
  { value: "percent_off", label: "% rabatt" },
  { value: "amount_off", label: "Beløp av (øre)" },
  { value: "free", label: "Gratis" },
];

function newKey(): string {
  return Math.random().toString(36).slice(2, 10);
}

function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const EMPTY_FORM: FormState = {
  name: "",
  slug: "",
  description: "",
  productName: "",
  productSlug: "",
  basePriceKr: "0",
  status: "active",
  cycleFrequencyUnit: "month",
  cycleFrequencyValue: "1",
  quantityPerDelivery: "1",
  phases: [
    { _key: newKey(), sequence: 1, kind: "intro", cycles: 1, priceMode: "free", value: 0, label: "Gratis prøve" },
    { _key: newKey(), sequence: 2, kind: "standard", cycles: null, priceMode: "fixed", value: 0, label: "Standardpris" },
  ],
  loyaltyTiers: [],
};

function planToForm(plan: SubscriptionPlanRow): FormState {
  return {
    name: plan.name,
    slug: plan.slug,
    description: plan.description ?? "",
    productName: plan.productName,
    productSlug: plan.productSlug ?? "",
    basePriceKr: (plan.basePriceOre / 100).toString(),
    status: (["active", "inactive", "archived"].includes(plan.status) ? plan.status : "active") as FormState["status"],
    cycleFrequencyUnit: (["day", "week", "month", "year"].includes(plan.cycleFrequencyUnit) ? plan.cycleFrequencyUnit : "month") as FormState["cycleFrequencyUnit"],
    cycleFrequencyValue: String(plan.cycleFrequencyValue ?? 1),
    quantityPerDelivery: String(plan.quantityPerDelivery ?? 1),
    phases: [...plan.phases]
      .sort((a, b) => a.sequence - b.sequence)
      .map((p) => ({
        _key: newKey(),
        sequence: p.sequence,
        kind: p.kind,
        cycles: p.cycles,
        priceMode: p.priceMode,
        value: p.value,
        label: p.label,
      })),
    loyaltyTiers: [...plan.loyaltyTiers]
      .sort((a, b) => a.sequence - b.sequence)
      .map((t) => ({
        _key: newKey(),
        sequence: t.sequence,
        name: t.name,
        thresholdKind: t.thresholdKind,
        threshold: t.threshold,
        discountMode: t.discountMode,
        value: t.value,
      })),
  };
}

function formatKrFromOre(ore: number): string {
  const kr = ore / 100;
  return kr.toLocaleString("nb-NO", { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + " kr";
}

function describePhase(phase: PhaseRow | { priceMode: string; value: number; cycles: number | null }): string {
  const cycles = phase.cycles == null ? "alle videre sykluser" : `${phase.cycles} syklus${phase.cycles === 1 ? "" : "er"}`;
  switch (phase.priceMode) {
    case "free": return `Gratis i ${cycles}`;
    case "fixed": return `${formatKrFromOre(phase.value)} i ${cycles}`;
    case "percent_off": return `−${phase.value} % i ${cycles}`;
    case "amount_off": return `−${formatKrFromOre(phase.value)} i ${cycles}`;
    default: return `${phase.priceMode} ${phase.value} (${cycles})`;
  }
}

function statusTone(status: string): string {
  switch (status) {
    case "active": return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "inactive": return "bg-slate-50 text-slate-600 border-slate-200";
    case "archived": return "bg-amber-50 text-amber-700 border-amber-200";
    default: return "bg-slate-50 text-slate-600 border-slate-200";
  }
}

// ---------- Validation ----------

function validateForm(f: FormState): string | null {
  if (!f.name.trim()) return "Navn er påkrevd.";
  if (!f.slug.trim()) return "Slug er påkrevd.";
  if (!f.productName.trim()) return "Produktnavn er påkrevd.";
  if (f.phases.length === 0) return "Planen må ha minst én pris-fase.";
  const seqSet = new Set<number>();
  for (const p of f.phases) {
    if (!Number.isFinite(p.sequence) || p.sequence < 1) return "Fase-rekkefølge må være et heltall ≥ 1.";
    if (seqSet.has(p.sequence)) return `To faser har samme rekkefølge: ${p.sequence}.`;
    seqSet.add(p.sequence);
    if (p.priceMode === "percent_off" && (p.value < 0 || p.value > 100)) {
      return "Prosent-rabatt må være mellom 0 og 100.";
    }
    if (p.cycles != null && p.cycles < 1) return "Antall sykluser må være ≥ 1 (eller tomt for ∞).";
  }
  const tierSeq = new Set<number>();
  for (const tier of f.loyaltyTiers) {
    if (!Number.isFinite(tier.sequence) || tier.sequence < 1) return "Lojalitets-rekkefølge må være ≥ 1.";
    if (tierSeq.has(tier.sequence)) return `To lojalitetsnivåer har samme rekkefølge: ${tier.sequence}.`;
    tierSeq.add(tier.sequence);
    if (tier.threshold < 0) return "Minimum-sykluser kan ikke være negativ.";
    if (tier.discountMode === "percent_off" && (tier.value < 0 || tier.value > 100)) {
      return "Lojalitets-prosent må være mellom 0 og 100.";
    }
  }
  const basePrice = Math.round(parseFloat(f.basePriceKr.replace(",", ".") || "0") * 100);
  if (!Number.isFinite(basePrice) || basePrice < 0) return "Grunnpris må være et positivt tall.";
  return null;
}

function formToInput(f: FormState, id?: string): UpsertSubscriptionPlanInput {
  const basePriceOre = Math.round(parseFloat(f.basePriceKr.replace(",", ".") || "0") * 100);
  return {
    id,
    name: f.name.trim(),
    slug: f.slug.trim(),
    description: f.description.trim() || null,
    productName: f.productName.trim(),
    productSlug: f.productSlug.trim() || null,
    basePriceOre,
    status: f.status,
    cycleFrequencyUnit: f.cycleFrequencyUnit,
    cycleFrequencyValue: Math.max(1, parseInt(f.cycleFrequencyValue || "1", 10) || 1),
    quantityPerDelivery: Math.max(1, parseInt(f.quantityPerDelivery || "1", 10) || 1),
    phases: f.phases.map((p) => ({
      sequence: p.sequence,
      kind: p.kind,
      cycles: p.cycles,
      priceMode: p.priceMode,
      value: p.value,
      label: p.label?.trim() || null,
    })),
    loyaltyTiers: f.loyaltyTiers.map((t) => ({
      sequence: t.sequence,
      name: t.name?.trim() || null,
      thresholdKind: t.thresholdKind,
      threshold: t.threshold,
      discountMode: t.discountMode,
      value: t.value,
    })),
  };
}

// ---------- Page ----------

export default function Abonnementsplaner() {
  const { t } = useTranslation();
  const { toast } = useToast();

  const plansQ = useSubscriptionPlans();
  const plans = plansQ.data ?? [];

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);

  // Auto-åpne ny-plan-skjema når URL-en bærer `?nyplan=1` (Abo-motor lenker
  // hit fra "+ Ny abo-plan"-knappen i header-en). Vi rydder bort flagget fra
  // adresselinjen etterpå slik at oppdatering/back-knapp ikke gjenåpner.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("nyplan") === "1") {
      setCreating(true);
      setSelectedId(null);
      params.delete("nyplan");
      const next = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}${window.location.hash}`;
      window.history.replaceState({}, "", next);
    }
  }, []);

  // Hent full detalj når en eksisterende plan er valgt slik at vi alltid
  // jobber med den siste serverversjonen (faser/tiers kan endres elsewhere).
  const detailQ = useSubscriptionPlan(creating ? null : selectedId);
  const selectedDetail = detailQ.data ?? plans.find((p) => p.id === selectedId) ?? null;

  useEffect(() => {
    if (creating) {
      setForm(EMPTY_FORM);
    } else if (selectedDetail) {
      setForm(planToForm(selectedDetail));
    } else {
      setForm(EMPTY_FORM);
    }
    // selectedDetail kan endre identitet ved refetch — bruk id som anker.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, creating, selectedDetail?.id, selectedDetail?.updatedAt]);

  const upsert = useUpsertSubscriptionPlan();
  const remove = useDeleteSubscriptionPlan();

  // Inline active-toggle direkte i listevisningen — speccet som "aktiv
  // (boolean toggle)". Vi mapper boolean → status (active ↔ inactive) og
  // sender en partial PATCH for å unngå å overskrive faser/tiers.
  const toggleActive = (plan: SubscriptionPlanRow, nextActive: boolean) => {
    const nextStatus = nextActive ? "active" : "inactive";
    if (plan.status === nextStatus) return;
    upsert.mutate(
      {
        id: plan.id,
        name: plan.name,
        slug: plan.slug,
        description: plan.description,
        productName: plan.productName,
        productSlug: plan.productSlug,
        basePriceOre: plan.basePriceOre,
        status: nextStatus,
        cycleFrequencyUnit: plan.cycleFrequencyUnit,
        cycleFrequencyValue: plan.cycleFrequencyValue,
        quantityPerDelivery: plan.quantityPerDelivery,
        // Send eksisterende faser/tiers tilbake uendret slik at PATCH-en
        // ikke nuller dem (backend erstatter alltid hele settet).
        phases: plan.phases.map((p) => ({
          sequence: p.sequence,
          kind: p.kind,
          cycles: p.cycles,
          priceMode: p.priceMode,
          value: p.value,
          label: p.label,
        })),
        loyaltyTiers: plan.loyaltyTiers.map((t) => ({
          sequence: t.sequence,
          name: t.name,
          thresholdKind: t.thresholdKind,
          threshold: t.threshold,
          discountMode: t.discountMode,
          value: t.value,
        })),
      },
      {
        onSuccess: () => toast({ title: nextActive ? "Plan aktivert" : "Plan deaktivert", description: plan.name }),
        onError: (err) => toast({ title: "Endring feilet", description: err.message, variant: "destructive" }),
      },
    );
  };

  const totalActive = plans.reduce((sum, p) => sum + (p.activeSubscriptionsCount ?? 0), 0);
  const totalPlans = plans.length;
  const activePlans = plans.filter((p) => p.status === "active").length;
  const totalPhases = plans.reduce((sum, p) => sum + (p.phases?.length ?? 0), 0);

  const handleSave = () => {
    const error = validateForm(form);
    if (error) {
      toast({ title: "Kan ikke lagre", description: error, variant: "destructive" });
      return;
    }
    const input = formToInput(form, creating ? undefined : selectedId ?? undefined);
    upsert.mutate(input, {
      onSuccess: (saved) => {
        toast({ title: creating ? "Plan opprettet" : "Plan oppdatert", description: saved.name });
        setCreating(false);
        setSelectedId(saved.id);
      },
      onError: (err) => {
        toast({ title: "Lagring feilet", description: err.message, variant: "destructive" });
      },
    });
  };

  const handleDelete = () => {
    if (!selectedDetail) return;
    const activeCount = selectedDetail.activeSubscriptionsCount ?? 0;
    if (activeCount > 0) {
      toast({
        title: "Kan ikke slette plan",
        description: t("abonnementsplaner.activeCountAktiveAbonnementBrukerDenne", { activeCount: activeCount }),
        variant: "destructive",
      });
      return;
    }
    if (!window.confirm(`Slette planen «${selectedDetail.name}»? Dette kan ikke angres.`)) return;
    remove.mutate(selectedDetail.id, {
      onSuccess: () => {
        toast({ title: "Plan slettet", description: selectedDetail.name });
        setSelectedId(null);
      },
      onError: (err) => {
        toast({ title: "Sletting feilet", description: err.message, variant: "destructive" });
      },
    });
  };

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Abonnementer", "Abo-planer"]}
      pageTitle="Abonnementsplaner"
      pageSubtitle={"Definer planer, pris-faser og lojalitetsnivåer for interne abonnementer"}
      nav={nav}
      accent={accent}
      headerActions={
        <button
          className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`}
          data-testid="button-new-plan"
          onClick={() => { setCreating(true); setSelectedId(null); }}
        >
          + Ny plan
        </button>
      }
    >
      <HubTabs activeId="abo-planer" tabs={ABO_HUB_TABS} />
      <div className="grid grid-cols-4 gap-3 mb-4">
        <KpiCard label="Antall planer" value={String(totalPlans)} accent={accent} testId="kpi-total-plans" />
        <KpiCard label={"Aktive planer"} value={String(activePlans)} accent={accent} testId="kpi-active-plans" />
        <KpiCard label="Pris-faser totalt" value={String(totalPhases)} accent={accent} testId="kpi-total-phases" />
        <KpiCard label={"Aktive abonnement"} value={String(totalActive)} accent={accent} testId="kpi-total-active-subs" />
      </div>

      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-5">
          <Card title="Planer" subtitle={"Velg en plan for å redigere"}>
            {plansQ.isLoading ? (
              <div className="text-sm text-slate-500" data-testid="text-loading-plans">Laster…</div>
            ) : plans.length === 0 ? (
              <div
                className="text-sm text-slate-500 px-3 py-4 border border-dashed border-slate-200 rounded"
                data-testid="text-no-plans"
              >
                {"Ingen abonnementsplaner enda. Klikk «+ Ny plan» for å opprette den første."}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm" data-testid="table-plans">
                  <thead>
                    <tr className="text-[11px] uppercase text-slate-500 border-b border-slate-200">
                      <th className="text-left py-2 px-2">Navn</th>
                      <th className="text-left py-2 px-2">Frekvens</th>
                      <th className="text-right py-2 px-2">Grunnpris</th>
                      <th className="text-right py-2 px-2">Faser</th>
                      <th className="text-right py-2 px-2">Aktive abos</th>
                      <th className="text-left py-2 px-2">Aktiv</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plans.map((p) => {
                      const isSel = selectedId === p.id && !creating;
                      return (
                        <tr
                          key={p.id}
                          className={`border-b border-slate-100 cursor-pointer hover:bg-slate-50 ${isSel ? "bg-slate-100" : ""}`}
                          onClick={() => { setCreating(false); setSelectedId(p.id); }}
                          data-testid={`row-plan-${p.id}`}
                        >
                          <td className="py-2 px-2">
                            <div className="font-medium text-slate-900" data-testid={`text-plan-name-${p.id}`}>{p.name}</div>
                            <div className="text-xs text-slate-500">/{p.slug}</div>
                          </td>
                          <td className="py-2 px-2 text-slate-700" data-testid={`text-plan-freq-${p.id}`}>
                            {p.cycleFrequencyValue} {FREQ_LABEL[p.cycleFrequencyUnit] ?? p.cycleFrequencyUnit}
                          </td>
                          <td className="py-2 px-2 text-right text-slate-700" data-testid={`text-plan-price-${p.id}`}>
                            {formatKrFromOre(p.basePriceOre)}
                          </td>
                          <td className="py-2 px-2 text-right text-slate-700" data-testid={`text-plan-phases-${p.id}`}>
                            {p.phases?.length ?? 0}
                          </td>
                          <td className="py-2 px-2 text-right text-slate-700" data-testid={`text-plan-active-${p.id}`}>
                            {p.activeSubscriptionsCount ?? 0}
                          </td>
                          <td className="py-2 px-2" onClick={(e) => e.stopPropagation()}>
                            <label className="inline-flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                className="h-4 w-4 accent-blue-600"
                                checked={p.status === "active"}
                                disabled={upsert.isPending}
                                onChange={(e) => toggleActive(p, e.target.checked)}
                                data-testid={`toggle-plan-active-${p.id}`}
                              />
                              <span
                                className={`text-[11px] px-2 py-0.5 rounded border ${statusTone(p.status)}`}
                                data-testid={`status-plan-${p.id}`}
                              >{p.status}</span>
                            </label>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        <div className="col-span-7">
          {!creating && !selectedDetail ? (
            <Card title="Detaljer" subtitle={"Velg en plan, eller opprett en ny"}>
              <div className="text-sm text-slate-500" data-testid="text-empty-detail">Ingen plan valgt.</div>
            </Card>
          ) : (
            <>
              <PlanEditor
                key={creating ? "new" : selectedDetail?.id}
                creating={creating}
                activeSubscriptionsCount={selectedDetail?.activeSubscriptionsCount ?? 0}
                form={form}
                setForm={setForm}
                isSaving={upsert.isPending}
                isDeleting={remove.isPending}
                onSave={handleSave}
                onDelete={handleDelete}
                onCancel={() => { setCreating(false); }}
              />
              {!creating && selectedDetail && (
                <PlanVersionHistoryCard
                  planId={selectedDetail.id}
                  livePlan={selectedDetail}
                  activeSubscriptionsCount={selectedDetail.activeSubscriptionsCount ?? 0}
                />
              )}
            </>
          )}
        </div>
      </div>
    </NerveShell>
  );
}

// ---------- Versjons-historikk (Task #1866) ----------

function PlanVersionHistoryCard({
  planId,
  livePlan,
  activeSubscriptionsCount,
}: {
  planId: string;
  livePlan: SubscriptionPlanRow;
  activeSubscriptionsCount: number;
}) {
  const { toast } = useToast();
  const versionsQ = useSubscriptionPlanVersions(planId);
  const createVersion = useCreateSubscriptionPlanVersion(planId);
  const [showModal, setShowModal] = useState(false);
  const [notes, setNotes] = useState("");
  const [migrate, setMigrate] = useState(false);

  const versions: SubscriptionPlanVersionRow[] = versionsQ.data ?? [];
  const latest = versions[0];
  const livePriceOre = livePlan.basePriceOre;
  // Live-planen avviker fra siste snapshot ⇒ "Lagre som ny versjon" anbefales.
  const drift = latest && latest.basePriceOre !== livePriceOre;

  const handleCreate = () => {
    createVersion.mutate(
      { notes: notes.trim() || undefined, migrateExistingSubs: migrate },
      {
        onSuccess: ({ version, migratedCount }) => {
          toast({
            title: `Versjon v${version.versionNumber} opprettet`,
            description: migrate
              ? `${migratedCount} aktive abonnement migrert til ny versjon.`
              : `Eksisterende abonnement beholder sin gamle versjon (grandfathered).`,
          });
          setShowModal(false);
          setNotes("");
          setMigrate(false);
        },
        onError: (err) => toast({ title: "Versjons-opprettelse feilet", description: err.message, variant: "destructive" }),
      },
    );
  };

  return (
    <Card
      title="Versjons-historikk"
      subtitle="Hver versjon er en frosset snapshot av grunnpris, faser og lojalitetsnivåer. Abonnement med plan_version_id beholder sin pris ved fornying."
      action={
        <button
          type="button"
          className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`}
          data-testid="button-create-plan-version"
          onClick={() => setShowModal(true)}
        >
          Lagre som ny versjon
        </button>
      }
    >
      {drift && (
        <div className="mb-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="text-version-drift-hint">
          Live-prisen ({(livePriceOre / 100).toLocaleString("nb-NO")} kr) avviker fra siste versjon v{latest.versionNumber} ({(latest.basePriceOre / 100).toLocaleString("nb-NO")} kr). Lagre en ny versjon for å fryse endringen.
        </div>
      )}
      {versionsQ.isLoading ? (
        <div className="text-sm text-slate-500" data-testid="text-versions-loading">Laster versjoner…</div>
      ) : versions.length === 0 ? (
        <div className="text-sm text-slate-500" data-testid="text-no-versions">Ingen versjoner ennå.</div>
      ) : (
        <table className="w-full text-sm" data-testid="table-plan-versions">
          <thead>
            <tr className="text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
              <th className="text-left py-2 px-2">Versjon</th>
              <th className="text-right py-2 px-2">Grunnpris</th>
              <th className="text-right py-2 px-2">Faser</th>
              <th className="text-right py-2 px-2">Aktive abo</th>
              <th className="text-left py-2 px-2">Opprettet</th>
              <th className="text-left py-2 px-2">Notat</th>
            </tr>
          </thead>
          <tbody>
            {versions.map((v) => (
              <tr key={v.id} className="border-b border-slate-100" data-testid={`row-plan-version-${v.versionNumber}`}>
                <td className="py-2 px-2 font-medium text-slate-900">v{v.versionNumber}</td>
                <td className="py-2 px-2 text-right text-slate-700">{(v.basePriceOre / 100).toLocaleString("nb-NO")} kr</td>
                <td className="py-2 px-2 text-right text-slate-700">{v.phases.length}</td>
                <td className="py-2 px-2 text-right text-slate-700">{v.activeSubscriptionsCount ?? 0}</td>
                <td className="py-2 px-2 text-slate-600 text-xs">{new Date(v.createdAt).toLocaleString("nb-NO")}</td>
                <td className="py-2 px-2 text-slate-600 text-xs">{v.notes ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" data-testid="modal-create-version">
          <div className="bg-white rounded-lg shadow-lg w-full max-w-md p-5">
            <h3 className="text-lg font-semibold text-slate-900 mb-2">Lagre ny versjon</h3>
            <p className="text-sm text-slate-600 mb-3">
              Fryser nåværende grunnpris ({(livePriceOre / 100).toLocaleString("nb-NO")} kr), faser og lojalitetsnivåer som v{(latest?.versionNumber ?? 0) + 1}.
            </p>
            <label className="block text-xs text-slate-500 uppercase tracking-wider mb-1">Notat (valgfri)</label>
            <textarea
              className="w-full text-sm border border-slate-300 rounded-md px-2 py-1.5 mb-3"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Hvorfor opprettet du denne versjonen?"
              data-testid="textarea-version-notes"
            />
            <div className="border border-slate-200 rounded-md p-3 mb-4 bg-slate-50">
              <div className="text-sm font-medium text-slate-800 mb-1">
                Hva skal skje med {activeSubscriptionsCount} aktive abonnement?
              </div>
              <label className="flex items-start gap-2 text-sm text-slate-700 mb-1.5">
                <input
                  type="radio"
                  name="migrate-mode"
                  checked={!migrate}
                  onChange={() => setMigrate(false)}
                  className="mt-0.5"
                  data-testid="radio-keep-grandfathered"
                />
                <span>
                  <strong>Behold på gammel versjon</strong> (grandfathering) — eksisterende kunder fornyes til gammel pris ved neste fornying.
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input
                  type="radio"
                  name="migrate-mode"
                  checked={migrate}
                  onChange={() => setMigrate(true)}
                  className="mt-0.5"
                  data-testid="radio-migrate-existing"
                />
                <span>
                  <strong>Migrer alle til ny versjon</strong> — alle {activeSubscriptionsCount} aktive abo bumpes til den nye prisen ved neste fornying.
                </span>
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="text-sm border border-slate-300 rounded-md px-3 py-1.5"
                onClick={() => { setShowModal(false); setNotes(""); setMigrate(false); }}
                disabled={createVersion.isPending}
                data-testid="button-cancel-create-version"
              >
                Avbryt
              </button>
              <button
                type="button"
                className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50`}
                onClick={handleCreate}
                disabled={createVersion.isPending}
                data-testid="button-confirm-create-version"
              >
                {createVersion.isPending ? "Lagrer…" : "Lagre versjon"}
              </button>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}

// ---------- Editor ----------

function PlanEditor({
  creating,
  activeSubscriptionsCount,
  form,
  setForm,
  isSaving,
  isDeleting,
  onSave,
  onDelete,
  onCancel,
}: {
  creating: boolean;
  activeSubscriptionsCount: number;
  form: FormState;
  setForm: (next: FormState | ((prev: FormState) => FormState)) => void;
  isSaving: boolean;
  isDeleting: boolean;
  onSave: () => void;
  onDelete: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const updatePhase = (key: string, patch: Partial<PhaseRow>) => {
    setForm((prev) => ({
      ...prev,
      phases: prev.phases.map((p) => (p._key === key ? { ...p, ...patch } : p)),
    }));
  };

  const addPhase = () => {
    setForm((prev) => {
      const nextSeq = (prev.phases.reduce((m, p) => Math.max(m, p.sequence), 0) || 0) + 1;
      return {
        ...prev,
        phases: [
          ...prev.phases,
          { _key: newKey(), sequence: nextSeq, kind: "standard", cycles: null, priceMode: "fixed", value: 0, label: null },
        ],
      };
    });
  };

  const removePhase = (key: string) => {
    setForm((prev) => ({ ...prev, phases: prev.phases.filter((p) => p._key !== key) }));
  };

  const movePhase = (key: string, dir: -1 | 1) => {
    setForm((prev) => {
      const sorted = [...prev.phases].sort((a, b) => a.sequence - b.sequence);
      const idx = sorted.findIndex((p) => p._key === key);
      if (idx < 0) return prev;
      const swap = idx + dir;
      if (swap < 0 || swap >= sorted.length) return prev;
      const a = sorted[idx];
      const b = sorted[swap];
      const aSeq = a.sequence;
      a.sequence = b.sequence;
      b.sequence = aSeq;
      // Renormaliser sekvensen til 1..N for å hindre samme tall.
      const renorm = sorted
        .sort((x, y) => x.sequence - y.sequence)
        .map((p, i) => ({ ...p, sequence: i + 1 }));
      return { ...prev, phases: renorm };
    });
  };

  const addTier = () => {
    setForm((prev) => {
      const nextSeq = (prev.loyaltyTiers.reduce((m, t) => Math.max(m, t.sequence), 0) || 0) + 1;
      return {
        ...prev,
        loyaltyTiers: [
          ...prev.loyaltyTiers,
          { _key: newKey(), sequence: nextSeq, name: null, thresholdKind: "renewals", threshold: 6, discountMode: "percent_off", value: 5 },
        ],
      };
    });
  };

  const updateTier = (key: string, patch: Partial<TierRow>) => {
    setForm((prev) => ({
      ...prev,
      loyaltyTiers: prev.loyaltyTiers.map((t) => (t._key === key ? { ...t, ...patch } : t)),
    }));
  };

  const removeTier = (key: string) => {
    setForm((prev) => ({ ...prev, loyaltyTiers: prev.loyaltyTiers.filter((t) => t._key !== key) }));
  };

  const sortedPhases = useMemo(() => [...form.phases].sort((a, b) => a.sequence - b.sequence), [form.phases]);

  // Forhåndsvis hva kunden faktisk betaler i de første 12 syklusene.
  // Speiler logikken i `pickActivePhase` + `applyPhasePrice` i
  // `server/services/subscription-pricing.ts` slik at admin ser samme tall
  // som renewal-motoren vil bruke. Faser konsumeres i sekvensorden:
  // første fase dekker cycles 1..N, neste tar de neste N osv. En fase med
  // `cycles == null` er catch-all og dekker alle videre sykluser.
  const paymentPlanPreview = useMemo(() => {
    const basePriceOre = Math.round(parseFloat((form.basePriceKr || "0").replace(",", ".")) * 100);
    const previewCount = 12;
    const rows: Array<{
      cycle: number;
      priceOre: number;
      phaseLabel: string;
      isInfinite: boolean;
    }> = [];

    if (sortedPhases.length === 0 || !Number.isFinite(basePriceOre)) {
      return { rows, basePriceOre, hasInfiniteTail: false };
    }

    const computePhasePrice = (phase: PhaseRow): number => {
      switch (phase.priceMode) {
        case "free": return 0;
        case "fixed": return Math.max(0, phase.value | 0);
        case "percent_off": {
          const off = Math.round((basePriceOre * Math.max(0, Math.min(100, phase.value))) / 100);
          return Math.max(0, basePriceOre - off);
        }
        case "amount_off": return Math.max(0, basePriceOre - Math.max(0, phase.value | 0));
        default: return basePriceOre;
      }
    };

    let consumed = 0;
    let phaseIdx = 0;
    let infiniteFromCycle: number | null = null;

    for (let cycle = 1; cycle <= previewCount; cycle++) {
      // Avansér til den fasen som dekker denne syklusen.
      while (
        phaseIdx < sortedPhases.length - 1 &&
        sortedPhases[phaseIdx].cycles != null &&
        cycle > consumed + (sortedPhases[phaseIdx].cycles as number)
      ) {
        consumed += sortedPhases[phaseIdx].cycles as number;
        phaseIdx++;
      }
      const phase = sortedPhases[phaseIdx];
      const isInfinite = phase.cycles == null;
      if (isInfinite && infiniteFromCycle == null) infiniteFromCycle = cycle;
      rows.push({
        cycle,
        priceOre: computePhasePrice(phase),
        phaseLabel: phase.label?.trim() || `Fase ${phase.sequence} (${phase.kind})`,
        isInfinite,
      });
    }

    return { rows, basePriceOre, hasInfiniteTail: infiniteFromCycle != null };
  }, [sortedPhases, form.basePriceKr]);

  return (
    <div className="space-y-4">
      <Card
        title={creating ? "Ny plan" : `Rediger plan: ${form.name || "(uten navn)"}`}
        subtitle={creating ? "Definer grunninfo, pris-faser og lojalitetsnivåer" : t("abonnementsplaner.activeSubscriptionsCAktiveAbonnementBrukerDenne", { activeSubscriptionsC: activeSubscriptionsCount })}
        action={
          <div className="flex gap-2">
            <button
              type="button"
              className="text-sm border border-slate-300 rounded-md px-3 py-1.5 hover:bg-slate-50"
              data-testid="button-cancel-edit"
              onClick={onCancel}
              disabled={isSaving || isDeleting}
            >
              Lukk
            </button>
            <button
              type="button"
              className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50`}
              data-testid="button-save-plan"
              onClick={onSave}
              disabled={isSaving}
            >
              {isSaving ? "Lagrer…" : creating ? "Opprett plan" : "Lagre endringer"}
            </button>
          </div>
        }
      >
        {/* ---------- Grunninfo ---------- */}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Navn" required>
            <input
              type="text"
              className="w-full text-sm border border-slate-300 rounded-md px-2 py-1.5"
              value={form.name}
              onChange={(e) => {
                const value = e.target.value;
                setForm((prev) => ({
                  ...prev,
                  name: value,
                  // Auto-foreslå slug ved opprettelse hvis bruker ikke har skrevet egen.
                  slug: creating && !prev.slug ? slugify(value) : prev.slug,
                }));
              }}
              data-testid="input-plan-name"
            />
          </Field>
          <Field label="Slug" required hint={"Brukes i URL og API. Kun små bokstaver / tall / bindestrek."}>
            <input
              type="text"
              className="w-full text-sm border border-slate-300 rounded-md px-2 py-1.5 font-mono"
              value={form.slug}
              onChange={(e) => update("slug", slugify(e.target.value))}
              data-testid="input-plan-slug"
            />
          </Field>
          <Field label="Produktnavn" required>
            <input
              type="text"
              className="w-full text-sm border border-slate-300 rounded-md px-2 py-1.5"
              value={form.productName}
              onChange={(e) => update("productName", e.target.value)}
              data-testid="input-plan-product-name"
            />
          </Field>
          <Field label="Produkt-slug" hint="Valgfri kobling til produktkatalogen.">
            <input
              type="text"
              className="w-full text-sm border border-slate-300 rounded-md px-2 py-1.5 font-mono"
              value={form.productSlug}
              onChange={(e) => update("productSlug", e.target.value)}
              data-testid="input-plan-product-slug"
            />
          </Field>
          <Field label="Beskrivelse" full>
            <textarea
              className="w-full text-sm border border-slate-300 rounded-md px-2 py-1.5"
              rows={2}
              value={form.description}
              onChange={(e) => update("description", e.target.value)}
              data-testid="input-plan-description"
            />
          </Field>
          <Field label="Grunnpris (kr)" required hint={"Lagres som øre i databasen."}>
            <input
              type="number"
              min={0}
              step="0.01"
              className="w-full text-sm border border-slate-300 rounded-md px-2 py-1.5"
              value={form.basePriceKr}
              onChange={(e) => update("basePriceKr", e.target.value)}
              data-testid="input-plan-base-price"
            />
          </Field>
          <Field label="Aktiv" hint={"Slå av for å skjule planen for nye abos uten å arkivere den."}>
            <div className="flex items-center gap-3 pt-1">
              <label className="inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-blue-600"
                  checked={form.status === "active"}
                  onChange={(e) => update("status", e.target.checked ? "active" : "inactive")}
                  data-testid="toggle-plan-active"
                />
                <span className="ml-2 text-sm text-slate-700">{form.status === "active" ? "Planen er aktiv" : "Planen er ikke aktiv"}</span>
              </label>
              <select
                className="text-xs border border-slate-300 rounded-md px-2 py-1 ml-auto"
                value={form.status}
                onChange={(e) => update("status", e.target.value as FormState["status"])}
                data-testid="select-plan-status"
                title="Avansert status"
              >
                <option value="active">aktiv</option>
                <option value="inactive">inaktiv</option>
                <option value="archived">arkivert</option>
              </select>
            </div>
          </Field>
          <Field label="Frekvens-enhet">
            <select
              className="w-full text-sm border border-slate-300 rounded-md px-2 py-1.5"
              value={form.cycleFrequencyUnit}
              onChange={(e) => update("cycleFrequencyUnit", e.target.value as FormState["cycleFrequencyUnit"])}
              data-testid="select-plan-cycle-unit"
            >
              <option value="day">Dag</option>
              <option value="week">Uke</option>
              <option value="month">{"Måned"}</option>
              <option value="year">{"År"}</option>
            </select>
          </Field>
          <Field label="Frekvens-verdi" hint="Hvor mange enheter mellom hver fornying.">
            <input
              type="number"
              min={1}
              step={1}
              className="w-full text-sm border border-slate-300 rounded-md px-2 py-1.5"
              value={form.cycleFrequencyValue}
              onChange={(e) => update("cycleFrequencyValue", e.target.value)}
              data-testid="input-plan-cycle-value"
            />
          </Field>
          <Field label="Antall pr leveranse">
            <input
              type="number"
              min={1}
              step={1}
              className="w-full text-sm border border-slate-300 rounded-md px-2 py-1.5"
              value={form.quantityPerDelivery}
              onChange={(e) => update("quantityPerDelivery", e.target.value)}
              data-testid="input-plan-qty"
            />
          </Field>
        </div>
      </Card>

      {/* ---------- Pris-faser ---------- */}
      <Card
        title="Pris-faser"
        subtitle={"Sekvensiell prising — første fase brukes på første ordre, så går abonnementet videre nedover listen."}
        action={
          <button
            type="button"
            className="text-sm border border-slate-300 rounded-md px-3 py-1.5 hover:bg-slate-50"
            data-testid="button-add-phase"
            onClick={addPhase}
          >
            + Legg til fase
          </button>
        }
      >
        {sortedPhases.length === 0 ? (
          <div className="text-sm text-slate-500 px-3 py-4 border border-dashed border-slate-200 rounded" data-testid="text-no-phases">
            {"Ingen faser. Legg til minst én — den siste bør vanligvis være «full pris i alle videre sykluser»."}
          </div>
        ) : (
          <div className="space-y-2">
            {sortedPhases.map((p, idx) => (
              <div
                key={p._key}
                className="border border-slate-200 rounded-md p-3 bg-white"
                data-testid={`row-phase-${p._key}`}
              >
                <div className="grid grid-cols-12 gap-2 items-end">
                  <div className="col-span-1">
                    <div className="text-[11px] text-slate-500 mb-0.5">#</div>
                    <div className="flex items-center gap-1">
                      <span className="font-mono text-sm" data-testid={`text-phase-seq-${p._key}`}>{p.sequence}</span>
                      <div className="flex flex-col">
                        <button
                          type="button"
                          className="text-[10px] text-slate-500 hover:text-slate-900 disabled:opacity-30 leading-none"
                          onClick={() => movePhase(p._key, -1)}
                          disabled={idx === 0}
                          data-testid={`button-phase-up-${p._key}`}
                        >▲</button>
                        <button
                          type="button"
                          className="text-[10px] text-slate-500 hover:text-slate-900 disabled:opacity-30 leading-none"
                          onClick={() => movePhase(p._key, 1)}
                          disabled={idx === sortedPhases.length - 1}
                          data-testid={`button-phase-down-${p._key}`}
                        >▼</button>
                      </div>
                    </div>
                  </div>
                  <div className="col-span-2">
                    <div className="text-[11px] text-slate-500 mb-0.5">Type (kind)</div>
                    <input
                      type="text"
                      className="w-full text-sm border border-slate-300 rounded px-2 py-1"
                      value={p.kind}
                      onChange={(e) => updatePhase(p._key, { kind: e.target.value })}
                      data-testid={`input-phase-kind-${p._key}`}
                    />
                  </div>
                  <div className="col-span-2">
                    <div className="text-[11px] text-slate-500 mb-0.5">Sykluser</div>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      placeholder="∞"
                      className="w-full text-sm border border-slate-300 rounded px-2 py-1"
                      value={p.cycles ?? ""}
                      onChange={(e) => {
                        const v = e.target.value.trim();
                        updatePhase(p._key, { cycles: v === "" ? null : Math.max(1, parseInt(v, 10) || 1) });
                      }}
                      data-testid={`input-phase-cycles-${p._key}`}
                    />
                  </div>
                  <div className="col-span-3">
                    <div className="text-[11px] text-slate-500 mb-0.5">Pris-modus</div>
                    <select
                      className="w-full text-sm border border-slate-300 rounded px-2 py-1"
                      value={p.priceMode}
                      onChange={(e) => updatePhase(p._key, { priceMode: e.target.value })}
                      data-testid={`select-phase-mode-${p._key}`}
                    >
                      {PRICE_MODES.map((m) => (
                        <option key={m.value} value={m.value}>{m.label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-2">
                    <div className="text-[11px] text-slate-500 mb-0.5">Verdi</div>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      disabled={p.priceMode === "free"}
                      className="w-full text-sm border border-slate-300 rounded px-2 py-1 disabled:bg-slate-100"
                      value={p.value}
                      onChange={(e) => updatePhase(p._key, { value: parseInt(e.target.value, 10) || 0 })}
                      data-testid={`input-phase-value-${p._key}`}
                    />
                  </div>
                  <div className="col-span-2 flex justify-end gap-1">
                    <button
                      type="button"
                      className="text-[12px] text-rose-600 border border-rose-200 rounded px-2 py-1 hover:bg-rose-50"
                      onClick={() => removePhase(p._key)}
                      data-testid={`button-remove-phase-${p._key}`}
                    >{"Slett"}</button>
                  </div>
                </div>
                <div className="grid grid-cols-12 gap-2 mt-2">
                  <div className="col-span-9">
                    <div className="text-[11px] text-slate-500 mb-0.5">Etikett (valgfri)</div>
                    <input
                      type="text"
                      className="w-full text-sm border border-slate-300 rounded px-2 py-1"
                      placeholder="F.eks. «Velkomstpris»"
                      value={p.label ?? ""}
                      onChange={(e) => updatePhase(p._key, { label: e.target.value })}
                      data-testid={`input-phase-label-${p._key}`}
                    />
                  </div>
                  <div className="col-span-3 text-right">
                    <div className="text-[11px] text-slate-500 mb-0.5">{"Forhåndsvisning"}</div>
                    <div className="text-xs text-slate-700 italic" data-testid={`text-phase-preview-${p._key}`}>
                      {describePhase(p)}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Betalingsplan-forhåndsvisning — viser hva kunden faktisk betaler
            i de første 12 syklusene basert på grunnpris + faser. Oppdateres
            live når faser eller grunnpris endres. */}
        {sortedPhases.length > 0 && (
          <div className="mt-4 border-t border-slate-200 pt-3" data-testid="payment-plan-preview">
            <div className="flex items-baseline justify-between mb-2">
              <div>
                <div className="text-sm font-medium text-slate-900">Betalingsplan — første 12 sykluser</div>
                <div className="text-[11px] text-slate-500">
                  Beregnet ut fra grunnpris {formatKrFromOre(paymentPlanPreview.basePriceOre)} og fase-rekkefølgen over.
                </div>
              </div>
              {paymentPlanPreview.hasInfiniteTail && (
                <span className="text-[11px] text-slate-500 italic">∞ = denne fasen dekker alle videre sykluser</span>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs" data-testid="table-payment-plan">
                <thead>
                  <tr className="text-[10px] uppercase text-slate-500 border-b border-slate-200">
                    <th className="text-left py-1.5 px-2">Syklus</th>
                    <th className="text-left py-1.5 px-2">Aktiv fase</th>
                    <th className="text-right py-1.5 px-2">Pris</th>
                  </tr>
                </thead>
                <tbody>
                  {paymentPlanPreview.rows.map((r, idx) => {
                    const prev = idx > 0 ? paymentPlanPreview.rows[idx - 1] : null;
                    const phaseChanged = prev != null && prev.phaseLabel !== r.phaseLabel;
                    return (
                      <tr
                        key={r.cycle}
                        className={`border-b border-slate-100 ${phaseChanged ? "border-t-2 border-t-blue-200" : ""}`}
                        data-testid={`row-payment-cycle-${r.cycle}`}
                      >
                        <td className="py-1.5 px-2 font-mono text-slate-700">#{r.cycle}</td>
                        <td className="py-1.5 px-2 text-slate-700">
                          <span data-testid={`text-payment-phase-${r.cycle}`}>{r.phaseLabel}</span>
                          {r.isInfinite && (
                            <span className="ml-1.5 text-[10px] text-blue-600 font-mono" title="Denne fasen dekker alle videre sykluser">∞</span>
                          )}
                        </td>
                        <td
                          className="py-1.5 px-2 text-right font-mono text-slate-900"
                          data-testid={`text-payment-price-${r.cycle}`}
                        >
                          {formatKrFromOre(r.priceOre)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Card>

      {/* ---------- Lojalitetsnivåer ---------- */}
      <Card
        title={"Lojalitetsnivåer"}
        subtitle={"Belønner kunder som har holdt seg over tid. Aktiveres når kunden krysser terskelen."}
        action={
          <button
            type="button"
            className="text-sm border border-slate-300 rounded-md px-3 py-1.5 hover:bg-slate-50"
            data-testid="button-add-tier"
            onClick={addTier}
          >
            {"+ Legg til nivå"}
          </button>
        }
      >
        {form.loyaltyTiers.length === 0 ? (
          <div className="text-sm text-slate-500 px-3 py-4 border border-dashed border-slate-200 rounded" data-testid="text-no-tiers">
            {"Ingen lojalitetsnivåer. Helt valgfritt — planen fungerer uten."}
          </div>
        ) : (
          <div className="space-y-2">
            {form.loyaltyTiers
              .slice()
              .sort((a, b) => a.sequence - b.sequence)
              .map((t) => (
                <div
                  key={t._key}
                  className="border border-slate-200 rounded-md p-3 bg-white grid grid-cols-12 gap-2 items-end"
                  data-testid={`row-tier-${t._key}`}
                >
                  <div className="col-span-1">
                    <div className="text-[11px] text-slate-500 mb-0.5">#</div>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      className="w-full text-sm border border-slate-300 rounded px-2 py-1"
                      value={t.sequence}
                      onChange={(e) => updateTier(t._key, { sequence: Math.max(1, parseInt(e.target.value, 10) || 1) })}
                      data-testid={`input-tier-seq-${t._key}`}
                    />
                  </div>
                  <div className="col-span-3">
                    <div className="text-[11px] text-slate-500 mb-0.5">Etikett</div>
                    <input
                      type="text"
                      className="w-full text-sm border border-slate-300 rounded px-2 py-1"
                      placeholder={"Sølv / Gull / VIP"}
                      value={t.name ?? ""}
                      onChange={(e) => updateTier(t._key, { name: e.target.value })}
                      data-testid={`input-tier-name-${t._key}`}
                    />
                  </div>
                  <div className="col-span-2">
                    <div className="text-[11px] text-slate-500 mb-0.5">Terskel-type</div>
                    <select
                      className="w-full text-sm border border-slate-300 rounded px-2 py-1"
                      value={t.thresholdKind}
                      onChange={(e) => updateTier(t._key, { thresholdKind: e.target.value })}
                      data-testid={`select-tier-threshold-kind-${t._key}`}
                    >
                      <option value="renewals">Antall fornyinger</option>
                      <option value="cycles">Antall sykluser</option>
                      <option value="months">{"Måneder"}</option>
                    </select>
                  </div>
                  <div className="col-span-2">
                    <div className="text-[11px] text-slate-500 mb-0.5">Terskel</div>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      className="w-full text-sm border border-slate-300 rounded px-2 py-1"
                      value={t.threshold}
                      onChange={(e) => updateTier(t._key, { threshold: parseInt(e.target.value, 10) || 0 })}
                      data-testid={`input-tier-threshold-${t._key}`}
                    />
                  </div>
                  <div className="col-span-2">
                    <div className="text-[11px] text-slate-500 mb-0.5">Rabatt-modus</div>
                    <select
                      className="w-full text-sm border border-slate-300 rounded px-2 py-1"
                      value={t.discountMode}
                      onChange={(e) => updateTier(t._key, { discountMode: e.target.value })}
                      data-testid={`select-tier-mode-${t._key}`}
                    >
                      <option value="percent_off">% rabatt</option>
                      <option value="amount_off">{"Beløp av (øre)"}</option>
                      <option value="fixed">{"Fast pris (øre)"}</option>
                    </select>
                  </div>
                  <div className="col-span-1">
                    <div className="text-[11px] text-slate-500 mb-0.5">Verdi</div>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      className="w-full text-sm border border-slate-300 rounded px-2 py-1"
                      value={t.value}
                      onChange={(e) => updateTier(t._key, { value: parseInt(e.target.value, 10) || 0 })}
                      data-testid={`input-tier-value-${t._key}`}
                    />
                  </div>
                  <div className="col-span-1 flex justify-end">
                    <button
                      type="button"
                      className="text-[12px] text-rose-600 border border-rose-200 rounded px-2 py-1 hover:bg-rose-50"
                      onClick={() => removeTier(t._key)}
                      data-testid={`button-remove-tier-${t._key}`}
                    >{"Slett"}</button>
                  </div>
                </div>
              ))}
          </div>
        )}
      </Card>

      {/* ---------- Slett ---------- */}
      {!creating && (
        <Card title="Faresone" subtitle="Sletting er permanent og kan ikke angres.">
          <div className="flex items-center justify-between gap-3">
            <div className="text-sm text-slate-700" data-testid="text-delete-warning">
              {activeSubscriptionsCount > 0 ? (
                <span className="text-amber-700">
                  {t("abonnementsplaner.kanIkkeSlette", { count: activeSubscriptionsCount })}
                </span>
              ) : (
                <span>Ingen aktive abonnement bruker planen — den kan trygt slettes.</span>
              )}
            </div>
            <button
              type="button"
              className="text-sm bg-rose-600 text-white rounded-md px-3 py-1.5 disabled:opacity-50"
              onClick={onDelete}
              disabled={isDeleting || activeSubscriptionsCount > 0}
              data-testid="button-delete-plan"
            >
              {isDeleting ? "Sletter…" : "Slett plan"}
            </button>
          </div>
        </Card>
      )}
    </div>
  );
}

function Field({ label, children, hint, required, full }: { label: string; children: React.ReactNode; hint?: string; required?: boolean; full?: boolean }) {
  return (
    <div className={full ? "col-span-2" : ""}>
      <label className="text-[11px] uppercase tracking-wide text-slate-500 block mb-1">
        {label} {required && <span className="text-rose-500">*</span>}
      </label>
      {children}
      {hint && <div className="text-[11px] text-slate-400 mt-1">{hint}</div>}
    </div>
  );
}
