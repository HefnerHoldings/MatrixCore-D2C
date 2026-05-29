// Task #385 — Detalj-drawer for interne abonnementer.
//
// Åpnes via URL-param `?abo=<id>` (samme mønster som OrdreDetaljDrawer).
// Viser status, plan, pris, hendelseslogg og ordrer, og lar saksbehandleren
// kjøre alle 8 abonnement-handlingene mot ekte endepunkter.

import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { useToast } from "@/hooks/use-toast";
import { useEscClose } from "@/pages/admin/_shell/shared/_shell";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  formatNok,
  useInternalSubscription,
  useSubscriptionPlans,
  usePauseSubscriptionDetail,
  useResumeSubscriptionDetail,
  useSkipNextSubscriptionDetail,
  useCancelSubscriptionDetail,
  useChangeSubscriptionPlan,
  useSwapSubscriptionPlan,
  fetchSwapPlanPreview,
  useCancellationResponsesForCustomer,
  useCancellationResponseForSubscription,
  type SwapPreviewResponse,
  type SwapTiming,
  useSetNextBilling,
  useOverrideNextPrice,
  usePspStatus,
  usePspInvoices,
  usePspPause,
  usePspResume,
  usePspApplyDiscount,
  fetchPspPaymentUpdateLink,
  type PspSubscriptionSummary,
  type PspInvoice,
  type InternalSubscriptionDetail,
  type SubscriptionPlanDetail,
  type SubscriptionPlanPhaseLite,
  type LoyaltyTierLite,
  type SubscriptionEventRow,
  type SubscriptionOrderRow,
  type SubscriptionDunningInfo,
  type CancellationFreeTextItem,
} from "@/hooks/useAdminApi";

type AbonnementDetaljDrawerProps = {
  id: string;
  customerName?: string;
  onClose: () => void;
};

function statusToneClass(status: string): string {
  switch (status) {
    case "active":         return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "paused":         return "bg-amber-50 text-amber-700 border-amber-200";
    case "on-hold":        return "bg-rose-50 text-rose-700 border-rose-200";
    case "pending-cancel": return "bg-orange-50 text-orange-700 border-orange-200";
    case "cancelled":
    case "expired":        return "bg-slate-100 text-slate-600 border-slate-200";
    default:               return "bg-slate-100 text-slate-600 border-slate-200";
  }
}

function statusLabel(status: string, t: TFunction): string {
  switch (status) {
    case "active":         return t("abonnement.statusLabels.active", "Aktiv");
    case "paused":         return t("abonnement.statusLabels.paused", "Pauset");
    case "on-hold":        return t("abonnement.statusLabels.onHold", "Fakturahold");
    case "pending-cancel": return t("abonnement.statusLabels.pendingCancel", "Avventer oppsigelse");
    case "cancelled":      return t("abonnement.statusLabels.cancelled", "Kansellert");
    case "expired":        return t("abonnement.statusLabels.expired", "Utløpt");
    case "completed":      return t("abonnement.statusLabels.completed", "Fullført");
    default:               return status;
  }
}

function periodLabel(unit: string | null | undefined, value: number | null | undefined, t: TFunction): string {
  if (!unit) return "—";
  const u =
    unit === "day" ? t("abonnement.periodLabels.day", "dag") :
    unit === "week" ? t("abonnement.periodLabels.week", "uke") :
    unit === "month" ? t("abonnement.periodLabels.month", "mnd") :
    unit === "year" ? t("abonnement.periodLabels.year", "år") : unit;
  if (value && value > 1) return `${value} ${u}`;
  return u;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString("nb-NO", { day: "numeric", month: "short", year: "numeric" });
  } catch { return "—"; }
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    const d = new Date(iso);
    return `${d.toLocaleDateString("nb-NO", { day: "numeric", month: "short", year: "numeric" })} ${d.toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" })}`;
  } catch { return "—"; }
}

function oreToKr(ore: number | null | undefined): string {
  if (ore == null) return "—";
  return `${formatNok(Math.round(ore / 100))} kr`;
}

function isoForInput(iso: string | null | undefined): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    // YYYY-MM-DD for <input type="date">
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  } catch { return ""; }
}

// ----- Hendelseslogg -----

const EVENT_META: Record<string, { label: string; icon: string; color: string }> = {
  paused:               { label: "Pauset",                  icon: "⏸",  color: "bg-amber-100 text-amber-700" },
  resumed:              { label: "Gjenopptatt",             icon: "▶",  color: "bg-emerald-100 text-emerald-700" },
  skipped_cycle:        { label: "Hoppet over fornying",    icon: "⤴",  color: "bg-blue-100 text-blue-700" },
  cancelled:            { label: "Kansellert",              icon: "✖",  color: "bg-rose-100 text-rose-700" },
  cancel_at_period_end: { label: "Sagt opp v/periodeslutt", icon: "⏳",  color: "bg-orange-100 text-orange-700" },
  plan_changed:         { label: "Plan-bytte",              icon: "↺",  color: "bg-violet-100 text-violet-700" },
  plan_swapped:         { label: "Plan-swap (pro-rata)",    icon: "⇄",  color: "bg-violet-100 text-violet-700" },
  next_billing_set:     { label: "Fornyings-dato endret",   icon: "📅", color: "bg-indigo-100 text-indigo-700" },
  price_overridden:     { label: "Pris-overstyring",        icon: "₪",  color: "bg-fuchsia-100 text-fuchsia-700" },
  renewal_created:      { label: "Fornying opprettet",      icon: "✓",  color: "bg-emerald-100 text-emerald-700" },
};

function eventMeta(kind: string): { label: string; icon: string; color: string } {
  return EVENT_META[kind] ?? { label: kind, icon: "•", color: "bg-slate-100 text-slate-700" };
}

function eventDescription(ev: SubscriptionEventRow): string | null {
  const p = ev.payload || {};
  if (ev.kind === "paused") {
    const until = (p.until as string | null) ?? null;
    return until ? `Frem til ${formatDate(until)}` : "Ubestemt pause";
  }
  if (ev.kind === "skipped_cycle") {
    const to = (p.toDate as string | null) ?? null;
    return to ? `Ny fornyings-dato: ${formatDate(to)}` : null;
  }
  if (ev.kind === "next_billing_set") {
    const to = (p.toDate as string | null) ?? null;
    return to ? `Satt til ${formatDate(to)}` : null;
  }
  if (ev.kind === "price_overridden") {
    const amount = p.amount as number | null;
    return amount != null ? `Engangspris: ${oreToKr(amount)}` : null;
  }
  if (ev.kind === "plan_changed") {
    const from = p.fromPlanId as string | null;
    const to = p.toPlanId as string | null;
    if (from && to) return `${from.slice(0, 6)} → ${to.slice(0, 6)}`;
    return null;
  }
  if (ev.kind === "cancel_at_period_end" || ev.kind === "cancelled") {
    const ape = p.atPeriodEnd as boolean | null;
    if (ev.kind === "cancelled" && ape === false) return "Umiddelbart";
    return null;
  }
  if (ev.kind === "renewal_created") {
    const cycle = p.cycleNumber as number | null;
    const value = p.orderValue as number | null;
    const parts: string[] = [];
    if (cycle != null) parts.push(`Syklus #${cycle}`);
    if (value != null) parts.push(oreToKr(value));
    return parts.length > 0 ? parts.join(" — ") : null;
  }
  return null;
}

// ----- Aktiv fase -----
function pickActivePhase(phases: SubscriptionPlanPhaseLite[] | undefined, currentCycle: number): SubscriptionPlanPhaseLite | null {
  if (!phases || phases.length === 0) return null;
  const sorted = [...phases].sort((a, b) => a.sequence - b.sequence);
  const targetCycle = Math.max(currentCycle + 1, 1);
  let consumed = 0;
  for (const phase of sorted) {
    if (phase.cycles == null) return phase;
    const next = consumed + phase.cycles;
    if (targetCycle <= next) return phase;
    consumed = next;
  }
  return sorted[sorted.length - 1] ?? null;
}

function pickActiveTier(tiers: LoyaltyTierLite[] | undefined, totalRenewals: number): LoyaltyTierLite | null {
  if (!tiers || tiers.length === 0) return null;
  const sorted = [...tiers].sort((a, b) => b.threshold - a.threshold);
  for (const t of sorted) {
    if (totalRenewals >= t.threshold) return t;
  }
  return null;
}

function phaseLabel(p: SubscriptionPlanPhaseLite | null, t: TFunction): string {
  if (!p) return "—";
  const base = p.label || (p.kind === "welcome" ? t("abonnement.phaseKindLabels.welcome", "Velkomst") : p.kind === "steady" ? t("abonnement.phaseKindLabels.steadyState", "Steady state") : p.kind);
  if (p.priceMode === "absolute") return `${base} · ${oreToKr(p.value)}`;
  if (p.priceMode === "discount_pct") return `${base} · ${p.value}% rabatt`;
  if (p.priceMode === "discount_amount") return `${base} · −${oreToKr(p.value)}`;
  return base;
}

function tierLabel(tier: LoyaltyTierLite | null, t: TFunction): string {
  if (!tier) return t("abonnement.tierLabel.noTier", "Ingen lojalitetsnivå nådd");
  const name = tier.name || `Nivå ${tier.sequence}`;
  if (tier.discountMode === "discount_pct") return `${name} · ${tier.value}% rabatt`;
  if (tier.discountMode === "discount_amount") return `${name} · −${oreToKr(tier.value)}`;
  return name;
}

// ===== Modaler =====

function computeCycleUntil(unit: string | null | undefined, value: number | null | undefined, cycles: number): Date {
  const now = new Date();
  const v = Math.max(1, (value ?? 1) | 0) * cycles;
  switch (unit ?? "month") {
    case "day": now.setUTCDate(now.getUTCDate() + v); break;
    case "week": now.setUTCDate(now.getUTCDate() + v * 7); break;
    case "year": now.setUTCFullYear(now.getUTCFullYear() + v); break;
    default: now.setUTCMonth(now.getUTCMonth() + v); break;
  }
  return now;
}

function PauseModal({
  open, onClose, onConfirm, busy, cycleFrequencyUnit, cycleFrequencyValue,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: (until: string | null) => void;
  busy: boolean;
  cycleFrequencyUnit?: string | null;
  cycleFrequencyValue?: number | null;
}) {
  const [mode, setMode] = useState<"indefinite" | "cycles" | "until">("indefinite");
  const [date, setDate] = useState<string>("");
  const [cycles, setCycles] = useState<number>(1);

  const { t } = useTranslation();
  useEffect(() => { if (open) { setMode("indefinite"); setDate(""); setCycles(1); } }, [open]);

  function resolveUntil(): string | null {
    if (mode === "until") return date ? new Date(`${date}T00:00:00.000Z`).toISOString() : null;
    if (mode === "cycles") return computeCycleUntil(cycleFrequencyUnit, cycleFrequencyValue, cycles).toISOString();
    return null;
  }

  const isDisabled = busy
    || (mode === "until" && !date)
    || (mode === "cycles" && (cycles < 1 || cycles > 10));

  if (!open) return null;
  return (
    <AlertDialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <AlertDialogContent data-testid="modal-pause">
        <AlertDialogHeader>
          <AlertDialogTitle>{t("abonnement.modals.pause.title", "Pause abonnement")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("abonnement.modals.pause.description", "Velg om abonnementet skal pauses ubestemt, et antall sykler (1–10) eller frem til en bestemt dato. Renewal-jobben vil hoppe over kunden i denne perioden.")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" checked={mode === "indefinite"} onChange={() => setMode("indefinite")} data-testid="radio-pause-indefinite" />
            {t("abonnement.modals.pause.optionIndefinite", "Ubestemt — manuell gjenopptaking kreves")}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" checked={mode === "cycles"} onChange={() => setMode("cycles")} data-testid="radio-pause-cycles" />
            {t("abonnement.modals.pause.optionCycles", "Antall fakturasykler (1–10)")}
          </label>
          {mode === "cycles" && (
            <div className="flex items-center gap-2 pl-6">
              <input
                type="number"
                min={1}
                max={10}
                value={cycles}
                onChange={(e) => setCycles(Math.min(10, Math.max(1, Number(e.target.value) | 0)))}
                className="text-sm border border-slate-200 rounded-md px-3 py-1.5 w-24"
                data-testid="input-pause-cycles"
              />
              <span className="text-sm text-slate-500">
                {t("abonnement.modals.pause.cyclesLabel", "sykler")}
                {cycleFrequencyUnit && cycleFrequencyValue != null && cycles >= 1 && cycles <= 10
                  ? ` — frem til ${formatDate(computeCycleUntil(cycleFrequencyUnit, cycleFrequencyValue, cycles).toISOString())}`
                  : ""}
              </span>
            </div>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" checked={mode === "until"} onChange={() => setMode("until")} data-testid="radio-pause-until" />
            {t("abonnement.modals.pause.optionUntil", "Frem til dato")}
          </label>
          {mode === "until" && (
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="text-sm border border-slate-200 rounded-md px-3 py-1.5 w-full"
              data-testid="input-pause-until"
            />
          )}
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="btn-cancel-pause">{t("common.cancel", "Avbryt")}</AlertDialogCancel>
          <AlertDialogAction
            disabled={isDisabled}
            onClick={() => onConfirm(resolveUntil())}
            data-testid="btn-confirm-pause"
          >
            {busy ? t("common.saving", "Lagrer…") : t("abonnement.modals.pause.confirm", "Pause abonnement")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function CancelModal({
  open, onClose, onConfirm, busy,
}: { open: boolean; onClose: () => void; onConfirm: (atPeriodEnd: boolean) => void; busy: boolean }) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<"period_end" | "immediate">("period_end");
  useEffect(() => { if (open) setMode("period_end"); }, [open]);

  if (!open) return null;
  return (
    <AlertDialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <AlertDialogContent data-testid="modal-cancel">
        <AlertDialogHeader>
          <AlertDialogTitle>{t("abonnement.modals.cancel.title", "Si opp abonnement")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("abonnement.modals.cancel.description", "Velg om kunden skal miste tilgang umiddelbart, eller løpe ut perioden de allerede har betalt for.")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" checked={mode === "period_end"} onChange={() => setMode("period_end")} data-testid="radio-cancel-period-end" />
            {t("abonnement.modals.cancel.optionPeriodEnd", "Ved periodeslutt — abonnementet løper ut neste fornying")}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" checked={mode === "immediate"} onChange={() => setMode("immediate")} data-testid="radio-cancel-immediate" />
            {t("abonnement.modals.cancel.optionImmediate", "Umiddelbart — markeres som kansellert nå")}
          </label>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="btn-cancel-cancel">{t("common.cancel", "Avbryt")}</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy}
            className="bg-rose-600 hover:bg-rose-700 focus:ring-rose-500"
            onClick={() => onConfirm(mode === "period_end")}
            data-testid="btn-confirm-cancel"
          >
            {busy ? t("abonnement.modals.cancel.cancelling", "Sier opp…") : t("abonnement.modals.cancel.confirm", "Bekreft oppsigelse")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function SkipModal({
  open, onClose, onConfirm, busy, currentNext,
}: { open: boolean; onClose: () => void; onConfirm: () => void; busy: boolean; currentNext: string | null }) {
  const { t } = useTranslation();
  if (!open) return null;
  return (
    <AlertDialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <AlertDialogContent data-testid="modal-skip">
        <AlertDialogHeader>
          <AlertDialogTitle>{t("abonnement.modals.skip.title", "Hopp over neste fornying")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("abonnement.modals.skip.description", "Neste fornying ({{date}}) blir hoppet over og ny fornyings-dato beregnes ut fra syklus-konfigurasjonen.", { date: formatDate(currentNext) })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="btn-cancel-skip">{t("common.cancel", "Avbryt")}</AlertDialogCancel>
          <AlertDialogAction disabled={busy} onClick={onConfirm} data-testid="btn-confirm-skip">
            {busy ? t("abonnement.modals.skip.skipping", "Hopper over…") : t("common.confirm", "Bekreft")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ChangePlanModal({
  open, onClose, onConfirm, busy, currentPlanId, plans,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: (planId: string) => void;
  busy: boolean;
  currentPlanId: string | null;
  plans: { id: string; name: string; basePriceOre: number; cycleFrequencyUnit: string; cycleFrequencyValue: number; status?: string | null }[];
}) {
  // `subscription_plans.status` er en streng-enum (default "active"), ikke et bool-flagg.
  // Vi behandler manglende status som aktiv (bakoverkompatibelt) men dropper alt
  // annet enn "active" så ingen kan bytte til en arkivert/utløpt plan.
  const candidates = useMemo(
    () => plans.filter((p) => (p.status ?? "active") === "active" && p.id !== currentPlanId),
    [plans, currentPlanId],
  );
  const { t } = useTranslation();
  const [selected, setSelected] = useState<string>("");
  useEffect(() => { if (open) setSelected(candidates[0]?.id ?? ""); }, [open, candidates]);

  if (!open) return null;
  return (
    <AlertDialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <AlertDialogContent data-testid="modal-change-plan">
        <AlertDialogHeader>
          <AlertDialogTitle>{t("abonnement.modals.changePlan.title", "Bytt abonnements-plan")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("abonnement.modals.changePlan.description", "Velg ny plan. Syklus, mengde per leveranse og pris oppdateres til den nye planen, og syklus-telleren nullstilles.")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {candidates.length === 0 ? (
          <div className="text-sm text-slate-500" data-testid="text-no-plans">{t("abonnement.modals.changePlan.noPlans", "Ingen andre aktive planer å bytte til.")}</div>
        ) : (
          <select
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 w-full"
            data-testid="select-new-plan"
          >
            {candidates.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {oreToKr(p.basePriceOre)} / {periodLabel(p.cycleFrequencyUnit, p.cycleFrequencyValue, t)}
              </option>
            ))}
          </select>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="btn-cancel-change-plan">{t("common.cancel", "Avbryt")}</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy || !selected}
            onClick={() => onConfirm(selected)}
            data-testid="btn-confirm-change-plan"
          >
            {busy ? t("abonnement.modals.changePlan.switching", "Bytter…") : t("abonnement.modals.changePlan.confirm", "Bytt plan")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// Swap-plan modal: pro-rata preview + immediate/at-next-renewal toggle.
function SwapPlanModal({
  open, onClose, onConfirm, busy, currentPlanId, subscriptionId, plans,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: (planId: string, timing: SwapTiming) => void;
  busy: boolean;
  currentPlanId: string | null;
  subscriptionId: string;
  plans: { id: string; name: string; basePriceOre: number; cycleFrequencyUnit: string; cycleFrequencyValue: number; status?: string | null }[];
}) {
  const candidates = useMemo(
    () => plans.filter((p) => (p.status ?? "active") === "active" && p.id !== currentPlanId),
    [plans, currentPlanId],
  );
  const [selected, setSelected] = useState<string>("");
  const [timing, setTiming] = useState<SwapTiming>("at_next_renewal");
  const [preview, setPreview] = useState<SwapPreviewResponse | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);

  useEffect(() => {
    if (open) {
      setSelected(candidates[0]?.id ?? "");
      setTiming("at_next_renewal");
      setPreview(null);
      setPreviewError(null);
    }
  }, [open, candidates]);

  useEffect(() => {
    if (!open || !selected) { setPreview(null); return; }
    let cancelled = false;
    setPreviewing(true);
    setPreviewError(null);
    fetchSwapPlanPreview(subscriptionId, selected)
      .then((p) => { if (!cancelled) setPreview(p); })
      .catch((err: Error) => { if (!cancelled) setPreviewError(err.message); })
      .finally(() => { if (!cancelled) setPreviewing(false); });
    return () => { cancelled = true; };
  }, [open, selected, subscriptionId]);

  const { t } = useTranslation();
  if (!open) return null;
  return (
    <AlertDialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <AlertDialogContent data-testid="modal-swap-plan">
        <AlertDialogHeader>
          <AlertDialogTitle>{t("abonnement.modals.swapPlan.title", "Bytt plan med pro-rata")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("abonnement.modals.swapPlan.description", "Velg ny plan og tidspunkt. Pro-rata-forhåndsvisningen viser ubrukt kreditt fra inneværende periode og hva kunden vil bli belastet ved neste fornying.")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {candidates.length === 0 ? (
          <div className="text-sm text-slate-500" data-testid="text-no-swap-plans">{t("abonnement.modals.changePlan.noPlans", "Ingen andre aktive planer å bytte til.")}</div>
        ) : (
          <div className="space-y-3">
            <div>
              <label className="text-[11px] uppercase tracking-wider text-slate-500 block mb-1">{t("abonnement.modals.swapPlan.newPlanLabel", "Ny plan")}</label>
              <select
                value={selected}
                onChange={(e) => setSelected(e.target.value)}
                className="text-sm border border-slate-200 rounded-md px-3 py-1.5 w-full"
                data-testid="select-swap-plan"
              >
                {candidates.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {oreToKr(p.basePriceOre)} / {periodLabel(p.cycleFrequencyUnit, p.cycleFrequencyValue, t)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[11px] uppercase tracking-wider text-slate-500 block mb-1">{t("abonnement.modals.swapPlan.timingLabel", "Tidspunkt")}</label>
              <div className="space-y-1.5">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    checked={timing === "at_next_renewal"}
                    onChange={() => setTiming("at_next_renewal")}
                    data-testid="radio-swap-next-renewal"
                  />
                  {t("abonnement.modals.swapPlan.optionNextRenewal", "Fra neste fornying — beholder dato, oppdaterer plan/pris")}
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    checked={timing === "immediate"}
                    onChange={() => setTiming("immediate")}
                    data-testid="radio-swap-immediate"
                  />
                  {t("abonnement.modals.swapPlan.optionImmediate", "Umiddelbart — bruker ubrukt kreditt og resetter neste fornying")}
                </label>
              </div>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50/60 p-3 text-[12px]" data-testid="text-swap-preview">
              <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">{t("abonnement.modals.swapPlan.proRataLabel", "Pro-rata")}</div>
              {previewing && <div className="text-slate-500">{t("abonnement.modals.swapPlan.calculating", "Beregner…")}</div>}
              {previewError && <div className="text-rose-600">{t("abonnement.modals.swapPlan.previewError", "Kunne ikke hente forhåndsvisning:")} {previewError}</div>}
              {preview && !previewing && (
                <div className="space-y-1 tabular-nums">
                  <div className="flex justify-between"><span className="text-slate-500">{t("abonnement.modals.swapPlan.daysRemaining", "Dager igjen i syklus")}</span><span>{preview.proration.daysRemaining} / {preview.proration.cycleDays}</span></div>
                  <div className="flex justify-between"><span className="text-slate-500">{t("abonnement.modals.swapPlan.unusedCredit", "Ubrukt kreditt")}</span><span data-testid="text-swap-credit">{oreToKr(preview.proration.unusedCreditOre)}</span></div>
                  <div className="flex justify-between"><span className="text-slate-500">{t("abonnement.modals.swapPlan.newPlanCost", "Ny plan")}</span><span>{oreToKr(preview.proration.newChargeOre)}</span></div>
                  <div className="flex justify-between font-semibold border-t border-slate-200 pt-1 mt-1"><span className="text-slate-700">{timing === "immediate" ? t("abonnement.modals.swapPlan.chargedNextImmediate", "Belastes ved neste fornying") : t("abonnement.modals.swapPlan.chargedNextNormal", "Belastes ved neste fornying (vanlig pris)")}</span><span data-testid="text-swap-net">{oreToKr(timing === "immediate" ? preview.proration.netChargeOre : preview.proration.newChargeOre)}</span></div>
                  {preview.proration.forfeitedCreditOre > 0 && timing === "immediate" && (
                    <div className="text-[11px] text-amber-700 mt-1">{t("abonnement.modals.swapPlan.forfeitedCredit", "Kreditten ({{amount}}) overstiger ny plan-pris og bortfaller.", { amount: oreToKr(preview.proration.forfeitedCreditOre) })}</div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="btn-cancel-swap-plan">{t("common.cancel", "Avbryt")}</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy || !selected || candidates.length === 0}
            onClick={() => onConfirm(selected, timing)}
            data-testid="btn-confirm-swap-plan"
          >
            {busy ? t("abonnement.modals.changePlan.switching", "Bytter…") : t("abonnement.modals.swapPlan.confirm", "Bekreft bytte")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function SetNextBillingModal({
  open, onClose, onConfirm, busy, current,
}: { open: boolean; onClose: () => void; onConfirm: (iso: string) => void; busy: boolean; current: string | null }) {
  const { t } = useTranslation();
  const [date, setDate] = useState<string>("");
  useEffect(() => { if (open) setDate(isoForInput(current)); }, [open, current]);

  if (!open) return null;
  return (
    <AlertDialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <AlertDialogContent data-testid="modal-set-next-billing">
        <AlertDialogHeader>
          <AlertDialogTitle>{t("abonnement.modals.nextBilling.title", "Endre neste fornyings-dato")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("abonnement.modals.nextBilling.description", "Velg ny dato for neste fornying. Renewal-jobben kjører på den valgte datoen.")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="text-sm border border-slate-200 rounded-md px-3 py-1.5 w-full"
          data-testid="input-next-billing"
        />
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="btn-cancel-next-billing">{t("common.cancel", "Avbryt")}</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy || !date}
            onClick={() => onConfirm(new Date(`${date}T00:00:00.000Z`).toISOString())}
            data-testid="btn-confirm-next-billing"
          >
            {busy ? t("common.saving", "Lagrer…") : t("abonnement.modals.nextBilling.confirm", "Lagre dato")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function OverridePriceModal({
  open, onClose, onConfirm, busy, basePrice,
}: { open: boolean; onClose: () => void; onConfirm: (ore: number) => void; busy: boolean; basePrice: number | null }) {
  const [kr, setKr] = useState<string>("");
  useEffect(() => { if (open) setKr(basePrice != null ? String(Math.round(basePrice / 100)) : ""); }, [open, basePrice]);
  const ore = useMemo(() => {
    const n = Number(kr);
    if (!Number.isFinite(n) || n < 0) return null;
    return Math.round(n * 100);
  }, [kr]);

  const { t } = useTranslation();
  if (!open) return null;
  return (
    <AlertDialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <AlertDialogContent data-testid="modal-override-price">
        <AlertDialogHeader>
          <AlertDialogTitle>{t("abonnement.modals.overridePrice.title", "Sett engangspris for neste fornying")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("abonnement.modals.overridePrice.description", "Beløpet i kroner brukes ved neste renewal og nullstilles automatisk etterpå. Lagres som øre i databasen.")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-2">
          <label className="text-[11px] uppercase tracking-wider text-slate-500">{t("abonnement.modals.overridePrice.priceLabel", "Pris i kr")}</label>
          <input
            type="number"
            min={0}
            step={1}
            value={kr}
            onChange={(e) => setKr(e.target.value)}
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 w-full tabular-nums"
            data-testid="input-override-price"
          />
          <div className="text-[11px] text-slate-500" data-testid="text-override-preview">
            {t("abonnement.modals.overridePrice.storedAs", "Lagres som")} <span className="font-mono">{ore != null ? `${ore} øre` : "—"}</span>
          </div>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="btn-cancel-override">{t("common.cancel", "Avbryt")}</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy || ore == null}
            onClick={() => ore != null && onConfirm(ore)}
            data-testid="btn-confirm-override"
          >
            {busy ? t("common.saving", "Lagrer…") : t("abonnement.modals.overridePrice.confirm", "Sett pris")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// ===== Drawer =====

function ActionButton({
  children, onClick, disabled, tone = "default", testId,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  tone?: "default" | "danger" | "primary";
  testId: string;
}) {
  const cls =
    tone === "danger" ? "border-rose-200 text-rose-700 hover:bg-rose-50"
    : tone === "primary" ? "border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-100"
    : "border-slate-200 text-slate-700 hover:bg-slate-50";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`text-[12px] px-2.5 py-1.5 border rounded-md transition disabled:opacity-40 disabled:cursor-not-allowed ${cls}`}
      data-testid={testId}
    >
      {children}
    </button>
  );
}

function StatRow({ label, value, testId }: { label: string; value: React.ReactNode; testId: string }) {
  return (
    <div className="flex items-center justify-between text-sm py-1">
      <span className="text-slate-500">{label}</span>
      <span className="font-medium text-slate-800 text-right" data-testid={testId}>{value}</span>
    </div>
  );
}

// ===== Task #3152 — PSP-panel =====

function pspStatusBadge(status: string): string {
  switch (status) {
    case "active":    return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "paused":    return "bg-amber-50 text-amber-700 border-amber-200";
    case "canceled":
    case "cancelled": return "bg-slate-100 text-slate-600 border-slate-200";
    case "past_due":  return "bg-rose-50 text-rose-700 border-rose-200";
    default:          return "bg-slate-100 text-slate-600 border-slate-200";
  }
}

function PspApplyDiscountModal({
  open, onClose, onConfirm, busy,
}: { open: boolean; onClose: () => void; onConfirm: (coupon: string) => void; busy: boolean }) {
  const [coupon, setCoupon] = useState("");
  useEffect(() => { if (open) setCoupon(""); }, [open]);
  if (!open) return null;
  return (
    <AlertDialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <AlertDialogContent data-testid="modal-psp-discount">
        <AlertDialogHeader>
          <AlertDialogTitle>Legg til PSP-rabatt</AlertDialogTitle>
          <AlertDialogDescription>
            Skriv inn en Stripe coupon-kode eller promotion code som skal knyttes til abonnementet direkte hos PSP.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <input
          type="text"
          value={coupon}
          onChange={(e) => setCoupon(e.target.value)}
          placeholder="f.eks. SUMMER20 eller promo_…"
          className="text-sm border border-slate-200 rounded-md px-3 py-1.5 w-full"
          data-testid="input-psp-coupon"
        />
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="btn-cancel-psp-discount">Avbryt</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy || !coupon.trim()}
            onClick={() => onConfirm(coupon.trim())}
            data-testid="btn-confirm-psp-discount"
          >
            {busy ? "Legger til…" : "Legg til rabatt"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function PspPanel({ subscriptionId, psp }: { subscriptionId: string; psp: string | null | undefined }) {
  const { toast } = useToast();
  const pspName = (psp ?? "none").toUpperCase();
  const isNoPsp = !psp || psp === "none";

  // Capability map: only Stripe supports all operations.
  // Vipps supports getSubscription only. Klarna supports nothing.
  const isStripe = psp === "stripe";
  const actionsSupported = isStripe;
  const invoicesSupported = isStripe;
  const paymentUpdateLinkSupported = isStripe;

  // Hooks are disabled when there is no PSP, or when the PSP doesn't support an operation.
  // This avoids firing requests we know will return "unsupported".
  const statusId = isNoPsp ? null : subscriptionId;
  const invoicesId = invoicesSupported ? subscriptionId : null;
  const pspStatusQ = usePspStatus(statusId);
  const pspInvoicesQ = usePspInvoices(invoicesId);
  const pspPauseM = usePspPause();
  const pspResumeM = usePspResume();
  const pspDiscountM = usePspApplyDiscount();

  const [discountOpen, setDiscountOpen] = useState(false);
  const [linkLoading, setLinkLoading] = useState(false);
  const [paymentUpdateUrl, setPaymentUpdateUrl] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);

  // GET routes always return HTTP 200; ok=false means error/unsupported.
  const statusData = pspStatusQ.data;
  const summary: PspSubscriptionSummary | null =
    statusData && statusData.ok ? (statusData as { ok: true; summary: PspSubscriptionSummary }).summary : null;
  const statusNotOk = statusData && !statusData.ok
    ? (statusData as { ok: false; error: string; unsupported?: boolean })
    : null;

  const invoicesData = pspInvoicesQ.data;
  const invoices: PspInvoice[] = invoicesData && invoicesData.ok
    ? (invoicesData as { ok: true; invoices: PspInvoice[] }).invoices
    : [];
  const invoicesNotOk = invoicesData && !invoicesData.ok
    ? (invoicesData as { ok: false; error: string; unsupported?: boolean })
    : null;

  // Action buttons are blocked while status is loading or if there's a status error.
  // actionsSupported comes from the capability map, not from runtime API responses.
  const actionsBlocked = pspStatusQ.isLoading || !!statusNotOk;
  const busy = pspPauseM.isPending || pspResumeM.isPending;

  async function handlePspPause() {
    try {
      await pspPauseM.mutateAsync({ id: subscriptionId });
      toast({ title: "PSP-abonnement pauset" });
    } catch (err) {
      toast({ title: "Handlingen feilet", description: err instanceof Error ? err.message : "Ukjent feil", variant: "destructive" });
    }
  }

  async function handlePspResume() {
    try {
      await pspResumeM.mutateAsync({ id: subscriptionId });
      toast({ title: "PSP-abonnement gjenopptatt" });
    } catch (err) {
      toast({ title: "Handlingen feilet", description: err instanceof Error ? err.message : "Ukjent feil", variant: "destructive" });
    }
  }

  async function handleApplyDiscount(coupon: string) {
    try {
      await pspDiscountM.mutateAsync({ id: subscriptionId, coupon });
      toast({ title: `Rabatt «${coupon}» lagt til` });
      setDiscountOpen(false);
    } catch (err) {
      toast({ title: "Handlingen feilet", description: err instanceof Error ? err.message : "Ukjent feil", variant: "destructive" });
    }
  }

  async function handlePaymentUpdateLink() {
    setLinkLoading(true);
    setPaymentUpdateUrl(null);
    setLinkCopied(false);
    try {
      const result = await fetchPspPaymentUpdateLink(subscriptionId);
      if (result.ok && result.url) {
        setPaymentUpdateUrl(result.url);
      } else {
        const r = result as unknown as { ok: false; error: string; unsupported?: boolean };
        toast({ title: r.unsupported ? "Ikke støttet for denne PSP-en" : "Klarte ikke hente lenke", description: r.error, variant: "destructive" });
      }
    } catch (err) {
      toast({ title: "Handlingen feilet", description: err instanceof Error ? err.message : "Ukjent feil", variant: "destructive" });
    } finally {
      setLinkLoading(false);
    }
  }

  async function handleCopyPaymentLink() {
    if (!paymentUpdateUrl) return;
    try {
      await navigator.clipboard.writeText(paymentUpdateUrl);
      setLinkCopied(true);
      toast({ title: "Lenke kopiert", description: "Betalingslenken er klar til å limes inn." });
      setTimeout(() => setLinkCopied(false), 3000);
    } catch {
      toast({ title: "Kopiering feilet", description: "Kunne ikke kopiere til utklippstavlen.", variant: "destructive" });
    }
  }

  return (
    <section data-testid="section-psp-panel">
      <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2 flex items-center gap-2">
        <span>PSP-administrasjon</span>
        {!isNoPsp && (
          <span className="text-[10px] font-mono bg-slate-100 text-slate-600 border border-slate-200 px-1.5 py-0.5 rounded">
            {pspName}
          </span>
        )}
      </div>

      {isNoPsp ? (
        <div
          className="text-[12px] text-slate-500 bg-slate-50 border border-slate-200 rounded-md px-3 py-2"
          data-testid="text-psp-no-config"
        >
          Dette abonnementet har ingen PSP-konfig — PSP-handlinger er ikke tilgjengelige.
        </div>
      ) : (
        <div className="space-y-3">
          {/* Live status */}
          <div className="rounded-md border border-slate-200 p-3 bg-slate-50/40">
            <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-2">Live PSP-status</div>
            {pspStatusQ.isLoading && (
              <div className="text-[12px] text-slate-500" data-testid="text-psp-status-loading">Henter fra PSP…</div>
            )}
            {statusNotOk && (
              <div
                className={`text-[12px] rounded px-2 py-1 border ${statusNotOk.unsupported ? "bg-amber-50 text-amber-700 border-amber-200" : "bg-rose-50 text-rose-600 border-rose-200"}`}
                data-testid="text-psp-status-error"
              >
                {statusNotOk.unsupported ? `Hent-status støttes ikke for ${pspName}` : statusNotOk.error}
              </div>
            )}
            {summary && (
              <div className="grid grid-cols-2 gap-x-6 gap-y-0.5">
                <div className="flex items-center justify-between text-sm py-1">
                  <span className="text-slate-500 text-[12px]">Status</span>
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${pspStatusBadge(summary.status)}`}
                    data-testid="badge-psp-status"
                  >
                    {summary.status}
                  </span>
                </div>
                <div className="flex items-center justify-between text-sm py-1">
                  <span className="text-slate-500 text-[12px]">Avbrytes v/periode</span>
                  <span className="font-medium text-slate-800 text-[12px]" data-testid="text-psp-cancel-at-period-end">
                    {summary.cancelAtPeriodEnd ? "Ja" : "Nei"}
                  </span>
                </div>
                {summary.currentPeriodStart && (
                  <div className="flex items-center justify-between text-sm py-1">
                    <span className="text-slate-500 text-[12px]">Periode start</span>
                    <span className="font-medium text-slate-800 text-[12px]" data-testid="text-psp-period-start">
                      {formatDate(summary.currentPeriodStart)}
                    </span>
                  </div>
                )}
                {summary.currentPeriodEnd && (
                  <div className="flex items-center justify-between text-sm py-1">
                    <span className="text-slate-500 text-[12px]">Periode slutt</span>
                    <span className="font-medium text-slate-800 text-[12px]" data-testid="text-psp-period-end">
                      {formatDate(summary.currentPeriodEnd)}
                    </span>
                  </div>
                )}
                <div className="col-span-2 flex items-center justify-between text-sm py-1">
                  <span className="text-slate-500 text-[12px]">Provider-ID</span>
                  <span className="font-mono text-[10px] text-slate-500 truncate max-w-[200px]" data-testid="text-psp-provider-id">
                    {summary.providerSubscriptionId}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* PSP-handlinger */}
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-1.5">PSP-handlinger</div>
            {!actionsSupported ? (
              <div
                className="text-[12px] text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-3 py-1.5"
                data-testid="text-psp-actions-unsupported"
              >
                Pause / resume / rabatt støttes ikke for {pspName}
              </div>
            ) : (
              <div className="flex flex-wrap gap-2" data-testid="psp-actions-toolbar">
                <ActionButton
                  onClick={handlePspPause}
                  disabled={busy || actionsBlocked || summary?.status === "paused"}
                  testId="btn-psp-pause"
                >
                  ⏸ Pause hos PSP
                </ActionButton>
                <ActionButton
                  tone="primary"
                  onClick={handlePspResume}
                  disabled={busy || actionsBlocked || (summary ? summary.status !== "paused" : true)}
                  testId="btn-psp-resume"
                >
                  ▶ Gjenoppta hos PSP
                </ActionButton>
                <ActionButton
                  onClick={() => setDiscountOpen(true)}
                  disabled={busy || actionsBlocked}
                  testId="btn-psp-discount"
                >
                  % Legg til rabatt…
                </ActionButton>
                {paymentUpdateLinkSupported && (
                  <>
                    <ActionButton
                      onClick={handlePaymentUpdateLink}
                      disabled={linkLoading}
                      testId="btn-psp-payment-update-link"
                    >
                      {linkLoading ? "Henter lenke…" : "Oppdater betalingsmetode"}
                    </ActionButton>
                    {paymentUpdateUrl && (
                      <>
                        <ActionButton
                          tone="primary"
                          onClick={() => window.open(paymentUpdateUrl, "_blank", "noopener,noreferrer")}
                          testId="btn-psp-payment-update-open"
                        >
                          Åpne ↗
                        </ActionButton>
                        <ActionButton
                          onClick={handleCopyPaymentLink}
                          testId="btn-psp-payment-update-copy"
                        >
                          {linkCopied ? "Kopiert!" : "Kopier lenke"}
                        </ActionButton>
                      </>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* Betalingslenke-forhåndsvisning */}
          {paymentUpdateUrl && (
            <div
              className="flex items-center gap-2 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-[12px]"
              data-testid="psp-payment-update-url-preview"
            >
              <span className="text-blue-500 shrink-0">Lenke:</span>
              <span
                className="font-mono text-blue-800 truncate max-w-[320px] cursor-default"
                title={paymentUpdateUrl}
                data-testid="text-psp-payment-update-url"
              >
                {paymentUpdateUrl}
              </span>
            </div>
          )}

          {/* Faktura-historikk */}
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-1.5">PSP-fakturaer</div>
            {!invoicesSupported ? (
              <div
                className="text-[12px] text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-3 py-1.5"
                data-testid="text-psp-invoices-unsupported"
              >
                Faktura-historikk støttes ikke for {pspName}
              </div>
            ) : (
            <>
            {pspInvoicesQ.isLoading && (
              <div className="text-[12px] text-slate-500" data-testid="text-psp-invoices-loading">Henter fakturaer…</div>
            )}
            {invoicesNotOk && (
              <div
                className="text-[12px] rounded-md px-3 py-1.5 border bg-rose-50 text-rose-600 border-rose-200"
                data-testid="text-psp-invoices-error"
              >
                {invoicesNotOk.error}
              </div>
            )}
            {!pspInvoicesQ.isLoading && !invoicesNotOk && invoices.length === 0 && (
              <div className="text-[12px] text-slate-500 bg-slate-50 border border-slate-200 rounded-md px-3 py-2" data-testid="text-psp-invoices-empty">
                Ingen PSP-fakturaer funnet.
              </div>
            )}
            {invoices.length > 0 && (
              <div className="border border-slate-200 rounded-md overflow-hidden" data-testid="list-psp-invoices">
                <table className="w-full text-sm">
                  <thead className="text-[10px] tracking-wider text-slate-500 uppercase bg-slate-50">
                    <tr>
                      <th className="text-left px-3 py-2">ID</th>
                      <th className="text-left">Status</th>
                      <th className="text-right">Beløp</th>
                      <th className="text-right pr-3">Dato</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoices.map((inv) => (
                      <tr key={inv.providerInvoiceId} className="border-t border-slate-100" data-testid={`row-psp-invoice-${inv.providerInvoiceId}`}>
                        <td className="px-3 py-1.5">
                          {inv.hostedUrl ? (
                            <a
                              href={inv.hostedUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-mono text-[10px] text-blue-600 hover:underline"
                              data-testid={`link-psp-invoice-${inv.providerInvoiceId}`}
                            >
                              {inv.providerInvoiceId.slice(0, 14)}…
                            </a>
                          ) : (
                            <span className="font-mono text-[10px] text-slate-500">{inv.providerInvoiceId.slice(0, 14)}…</span>
                          )}
                        </td>
                        <td>
                          <span className={`text-[10px] px-2 py-0.5 rounded-full ${inv.status === "paid" ? "bg-emerald-50 text-emerald-700" : inv.status === "open" ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-600"}`}>
                            {inv.status}
                          </span>
                        </td>
                        <td className="text-right tabular-nums text-[12px]">
                          {(inv.amount / 100).toLocaleString("nb-NO", { style: "currency", currency: inv.currency || "NOK" })}
                        </td>
                        <td className="text-right pr-3 text-[11px] text-slate-500">
                          {formatDate(inv.paidAt ?? inv.dueDate)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            </>
            )}
          </div>
        </div>
      )}

      <PspApplyDiscountModal
        open={discountOpen}
        onClose={() => setDiscountOpen(false)}
        onConfirm={handleApplyDiscount}
        busy={pspDiscountM.isPending}
      />
    </section>
  );
}

function customerName(sub: InternalSubscriptionDetail, fallback?: string): string {
  if (fallback) return fallback;
  if (sub.phone) return sub.phone;
  return "Abonnement";
}

function orderStatusBadge(status: string | null): string {
  if (!status) return "bg-slate-100 text-slate-600";
  if (status === "completed" || status === "paid") return "bg-emerald-50 text-emerald-700";
  if (status === "pending") return "bg-blue-50 text-blue-700";
  if (status === "failed" || status === "cancelled" || status === "refunded") return "bg-rose-50 text-rose-700";
  return "bg-slate-100 text-slate-600";
}

export function AbonnementDetaljDrawer({ id, customerName: customerNameProp, onClose }: AbonnementDetaljDrawerProps) {
  useEscClose(onClose);
  const { toast } = useToast();
  const detailQ = useInternalSubscription(id);
  const plansQ = useSubscriptionPlans();

  const pauseM = usePauseSubscriptionDetail();
  const resumeM = useResumeSubscriptionDetail();
  const skipM = useSkipNextSubscriptionDetail();
  const cancelM = useCancelSubscriptionDetail();
  const changePlanM = useChangeSubscriptionPlan();
  const swapPlanM = useSwapSubscriptionPlan();
  const setNextBillingM = useSetNextBilling();
  const overridePriceM = useOverrideNextPrice();

  const [pauseOpen, setPauseOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [skipOpen, setSkipOpen] = useState(false);
  const [changeOpen, setChangeOpen] = useState(false);
  const [swapOpen, setSwapOpen] = useState(false);
  const [nextBillingOpen, setNextBillingOpen] = useState(false);
  const [overrideOpen, setOverrideOpen] = useState(false);

  const data = detailQ.data;
  const sub = data?.subscription;
  const plan = data?.plan ?? null;
  const events = data?.events ?? [];
  const orders = data?.orders ?? [];
  const dunning: SubscriptionDunningInfo | null = data?.dunning ?? null;

  const activePhase = useMemo(
    () => (plan ? pickActivePhase(plan.phases, sub?.currentCycleNumber ?? 0) : null),
    [plan, sub?.currentCycleNumber],
  );
  const activeTier = useMemo(
    () => (plan ? pickActiveTier(plan.loyaltyTiers, sub?.totalRenewals ?? 0) : null),
    [plan, sub?.totalRenewals],
  );

  const { t } = useTranslation();

  const mrrLabel = useMemo(() => {
    if (!sub?.recurringAmount) return "—";
    return `${oreToKr(sub.recurringAmount)} / ${periodLabel(sub.cycleFrequencyUnit, sub.cycleFrequencyValue, t)}`;
  }, [sub?.recurringAmount, sub?.cycleFrequencyUnit, sub?.cycleFrequencyValue, t]);

  const isPaused = sub?.status === "paused";
  const isCancelled = sub?.status === "cancelled" || sub?.status === "expired";
  const cancelAtPeriodEndAlready = sub?.cancelAtPeriodEnd ?? false;

  // Toast wrapper that re-throws nothing — server returns 4xx with JSON,
  // which apiRequest converts to a thrown Error already.
  const runMutation = async <T,>(label: string, fn: () => Promise<T>) => {
    try {
      await fn();
      toast({ title: label });
    } catch (err) {
      const message = err instanceof Error ? err.message : t("common.unknownError", "Ukjent feil");
      toast({ title: t("common.actionFailed", "Handlingen feilet"), description: message, variant: "destructive" });
    }
  };

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-abo-detalj">
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
        onClick={onClose}
        data-testid="backdrop-abo-detalj"
      />
      <div
        className="absolute right-0 top-0 bottom-0 w-[680px] bg-white shadow-2xl border-l border-slate-200 flex flex-col"
        data-testid="drawer-abo-detalj"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <div className="text-base font-semibold text-slate-900 truncate" data-testid="text-customer-name">
                  {sub ? customerName(sub, customerNameProp) : (customerNameProp || "Abonnement")}
                </div>
                {sub && (
                  <span
                    className={`text-[11px] font-medium px-2 py-0.5 border rounded-full ${statusToneClass(sub.status)}`}
                    data-testid="badge-status"
                  >
                    {statusLabel(sub.status, t)}
                    {cancelAtPeriodEndAlready ? <span className="ml-1 text-[9px] opacity-70">· slutt v/period</span> : null}
                  </span>
                )}
              </div>
              <div className="text-[12px] text-slate-500 mt-1 flex items-center gap-2 flex-wrap">
                <span data-testid="text-plan-name">{plan?.name ?? "—"}</span>
                <span className="text-slate-300">·</span>
                <span data-testid="text-mrr">{mrrLabel}</span>
                <span className="text-slate-300">·</span>
                <span className="font-mono text-[11px] text-slate-400" data-testid="text-abo-id">{id.slice(0, 8)}</span>
              </div>
            </div>
            <button
              onClick={onClose}
              className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100"
              data-testid="btn-lukk-drawer"
            >
              {t("common.close", "Lukk")}
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          {detailQ.isLoading && (
            <div className="text-sm text-slate-500 py-10 text-center" data-testid="state-detail-loading">
              {t("abonnement.drawer.loading", "Henter abonnement…")}
            </div>
          )}
          {detailQ.isError && (
            <div className="text-sm text-rose-600 bg-rose-50 border border-rose-200 rounded-md p-3" data-testid="state-detail-error">
              {t("abonnement.drawer.errorPrefix", "Kunne ikke hente abonnement:")} {(detailQ.error as Error).message}
            </div>
          )}

          {sub && (
            <>
              {/* Handlings-knapper */}
              <section>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("abonnement.drawer.actionsSection", "Handlinger")}</div>
                <div className="flex flex-wrap gap-2" data-testid="actions-toolbar">
                  {isPaused ? (
                    <ActionButton
                      tone="primary"
                      onClick={() => runMutation(t("abonnement.drawer.toast.resumed", "Abonnement gjenopptatt"), () => resumeM.mutateAsync({ id }))}
                      disabled={resumeM.isPending}
                      testId="btn-action-resume"
                    >
                      ▶ {t("abonnement.drawer.actions.resume", "Gjenoppta")}
                    </ActionButton>
                  ) : (
                    <ActionButton
                      onClick={() => setPauseOpen(true)}
                      disabled={isCancelled}
                      testId="btn-action-pause"
                    >
                      ⏸ {t("abonnement.drawer.actions.pause", "Pause…")}
                    </ActionButton>
                  )}
                  <ActionButton
                    onClick={() => setSkipOpen(true)}
                    disabled={isCancelled || isPaused}
                    testId="btn-action-skip"
                  >
                    ⤴ {t("abonnement.drawer.actions.skip", "Hopp over neste fornying…")}
                  </ActionButton>
                  <ActionButton
                    onClick={() => setChangeOpen(true)}
                    disabled={isCancelled}
                    testId="btn-action-change-plan"
                  >
                    ↺ {t("abonnement.drawer.actions.changePlan", "Bytt plan…")}
                  </ActionButton>
                  <ActionButton
                    onClick={() => setSwapOpen(true)}
                    disabled={isCancelled}
                    testId="btn-action-swap-plan"
                  >
                    ⇄ {t("abonnement.drawer.actions.swapPlan", "Swap (pro-rata)…")}
                  </ActionButton>
                  <ActionButton
                    onClick={() => setNextBillingOpen(true)}
                    disabled={isCancelled}
                    testId="btn-action-next-billing"
                  >
                    📅 {t("abonnement.drawer.actions.nextBilling", "Endre fornyings-dato…")}
                  </ActionButton>
                  <ActionButton
                    onClick={() => setOverrideOpen(true)}
                    disabled={isCancelled}
                    testId="btn-action-override-price"
                  >
                    ₪ {t("abonnement.drawer.actions.overridePrice", "Sett engangspris…")}
                  </ActionButton>
                  <ActionButton
                    tone="danger"
                    onClick={() => setCancelOpen(true)}
                    disabled={isCancelled || cancelAtPeriodEndAlready}
                    testId="btn-action-cancel"
                  >
                    ✖ {t("abonnement.drawer.actions.cancel", "Si opp…")}
                  </ActionButton>
                </div>
              </section>

              {/* Status-kort */}
              <section className="rounded-md border border-slate-200 p-4 bg-slate-50/40">
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("abonnement.drawer.statusSection", "Status")}</div>
                <div className="grid grid-cols-2 gap-x-6">
                  <StatRow label={t("abonnement.drawer.stats.activeSince", "Aktiv siden")} value={formatDate(sub.startDate)} testId="text-stat-start" />
                  <StatRow label={t("abonnement.drawer.stats.nextBilling", "Neste fornying")} value={formatDate(sub.nextBillingAt)} testId="text-stat-next-billing" />
                  <StatRow label={t("abonnement.drawer.stats.periodEnd", "Periode-slutt")} value={formatDate(sub.endDate)} testId="text-stat-end" />
                  <StatRow label={t("abonnement.drawer.stats.pausedUntil", "Pauset frem til")} value={formatDate(sub.pausedUntil)} testId="text-stat-paused-until" />
                  <StatRow
                    label={t("abonnement.drawer.stats.cancelAtPeriodEnd", "Sagt opp v/periodeslutt")}
                    value={cancelAtPeriodEndAlready ? t("common.yes", "Ja") : t("common.no", "Nei")}
                    testId="text-stat-cancel-at-period-end"
                  />
                  <StatRow label={t("abonnement.drawer.stats.totalRenewals", "Antall fornyinger")} value={String(sub.totalRenewals ?? 0)} testId="text-stat-total-renewals" />
                </div>
              </section>

              {/* Plan-info */}
              <section className="rounded-md border border-slate-200 p-4">
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("abonnement.drawer.planSection", "Plan")}</div>
                <div className="grid grid-cols-2 gap-x-6">
                  <StatRow label={t("abonnement.drawer.plan.name", "Navn")} value={plan?.name ?? "—"} testId="text-plan-display-name" />
                  <StatRow
                    label={t("abonnement.drawer.plan.frequency", "Frekvens")}
                    value={plan ? `${t("abonnement.drawer.plan.frequencyEvery", "Hver")} ${periodLabel(plan.cycleFrequencyUnit, plan.cycleFrequencyValue, t)}` : "—"}
                    testId="text-plan-frequency"
                  />
                  <StatRow
                    label={t("abonnement.drawer.plan.activePhase", "Gjeldende fase")}
                    value={phaseLabel(activePhase, t)}
                    testId="text-plan-active-phase"
                  />
                  <StatRow
                    label={t("abonnement.drawer.plan.loyaltyTier", "Lojalitetsnivå")}
                    value={tierLabel(activeTier, t)}
                    testId="text-plan-active-tier"
                  />
                  <StatRow
                    label={t("abonnement.drawer.plan.cycleNumber", "Syklus #")}
                    value={String((sub.currentCycleNumber ?? 0) + 1)}
                    testId="text-plan-cycle"
                  />
                  <StatRow
                    label={t("abonnement.drawer.plan.quantityPerDelivery", "Mengde / leveranse")}
                    value={String(sub.quantityPerDelivery ?? plan?.quantityPerDelivery ?? 1)}
                    testId="text-plan-quantity"
                  />
                </div>
              </section>

              {/* Pris-kort */}
              <section className="rounded-md border border-slate-200 p-4">
                <div className="flex items-start justify-between mb-2">
                  <div className="text-[11px] tracking-wider text-slate-500 uppercase">{t("abonnement.drawer.priceSection", "Pris")}</div>
                  <button
                    type="button"
                    onClick={() => setOverrideOpen(true)}
                    disabled={isCancelled}
                    className="text-[11px] text-blue-600 hover:underline disabled:opacity-40"
                    data-testid="btn-set-override-inline"
                  >
                    {t("abonnement.drawer.actions.overridePrice", "Sett engangspris")} →
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-x-6">
                  <StatRow
                    label={t("abonnement.drawer.price.basePlan", "Grunnpris (plan)")}
                    value={oreToKr(plan?.basePriceOre ?? null)}
                    testId="text-price-base"
                  />
                  <StatRow
                    label={t("abonnement.drawer.price.phaseDiscount", "Rabatt fra fase")}
                    value={
                      activePhase
                        ? activePhase.priceMode === "discount_pct"
                          ? `${activePhase.value}%`
                          : activePhase.priceMode === "discount_amount"
                            ? `−${oreToKr(activePhase.value)}`
                            : activePhase.priceMode === "absolute"
                              ? `${t("abonnement.drawer.price.fixedPrice", "Fast pris")} ${oreToKr(activePhase.value)}`
                              : "—"
                        : "—"
                    }
                    testId="text-price-phase-discount"
                  />
                  <StatRow
                    label={t("abonnement.drawer.price.override", "Pris-overstyring (neste)")}
                    value={
                      sub.nextPriceOverride != null
                        ? <span className="text-fuchsia-700 font-semibold">{oreToKr(sub.nextPriceOverride)}</span>
                        : "—"
                    }
                    testId="text-price-override"
                  />
                  <StatRow
                    label={t("abonnement.drawer.price.storedMrr", "Lagret MRR")}
                    value={oreToKr(sub.recurringAmount)}
                    testId="text-price-mrr"
                  />
                </div>
              </section>

              {/* Dunning-status */}
              {dunning && (
                <section
                  className={`rounded-md border p-4 ${dunning.currentStage === "hard_cancel" ? "border-rose-200 bg-rose-50/40" : "border-amber-200 bg-amber-50/40"}`}
                  data-testid="section-dunning"
                >
                  <div className="flex items-center justify-between mb-2">
                    <div className={`text-[11px] tracking-wider uppercase font-medium ${dunning.currentStage === "hard_cancel" ? "text-rose-700" : "text-amber-700"}`}>
                      {t("abonnement.drawer.dunningSection", "Dunning / betalingssvikt")}
                    </div>
                    {dunning.declineType && (
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${dunning.declineType === "hard" ? "bg-rose-100 text-rose-700 border-rose-200" : "bg-amber-100 text-amber-700 border-amber-200"}`}
                        data-testid="badge-decline-type"
                      >
                        {dunning.declineType === "hard" ? t("abonnement.drawer.dunning.hard", "Hard decline") : t("abonnement.drawer.dunning.soft", "Soft decline")}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-x-6">
                    <StatRow
                      label={t("abonnement.drawer.dunning.stage", "Stage")}
                      value={
                        <span className={`font-mono ${dunning.currentStage === "hard_cancel" ? "text-rose-700" : "text-amber-700"}`} data-testid="text-dunning-stage">
                          {dunning.currentStage}
                        </span>
                      }
                      testId="row-dunning-stage"
                    />
                    <StatRow
                      label={t("abonnement.drawer.dunning.attempts", "Forsøk")}
                      value={dunning.attempts}
                      testId="text-dunning-attempts"
                    />
                    {dunning.declineCode && (
                      <StatRow
                        label={t("abonnement.drawer.dunning.declineCode", "Avvisningskode")}
                        value={<span className="font-mono text-[12px]" data-testid="text-decline-code">{dunning.declineCode}</span>}
                        testId="row-decline-code"
                      />
                    )}
                    {dunning.nextAttemptAt && (
                      <StatRow
                        label={t("abonnement.drawer.dunning.nextAttempt", "Neste forsøk")}
                        value={formatDateTime(dunning.nextAttemptAt)}
                        testId="text-dunning-next-attempt"
                      />
                    )}
                    {dunning.lastFailureReason && (
                      <div className="col-span-2 mt-1">
                        <div className="text-[11px] text-slate-500 mb-0.5">{t("abonnement.drawer.dunning.failureReason", "Siste feilmelding")}</div>
                        <div className="text-[12px] text-slate-700 font-mono bg-white border border-slate-200 rounded px-2 py-1 break-all" data-testid="text-dunning-reason">
                          {dunning.lastFailureReason}
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-2" data-testid="text-dunning-entered">
                    {t("abonnement.drawer.dunning.enteredAt", "Dunning startet")} {formatDateTime(dunning.enteredAt)}
                  </div>
                </section>
              )}

              {/* PSP-administrasjon */}
              <PspPanel subscriptionId={id} psp={sub.psp} />

              {/* Hendelseslogg */}
              <section>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("abonnement.drawer.eventsSection", "Hendelseslogg")}</div>
                <div className="border border-slate-200 rounded-md max-h-60 overflow-auto" data-testid="list-events">
                  {events.length === 0 ? (
                    <div className="text-[12px] text-slate-500 px-3 py-4 text-center" data-testid="state-events-empty">
                      {t("abonnement.drawer.eventsEmpty", "Ingen hendelser ennå.")}
                    </div>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {events.map((ev) => {
                        const meta = eventMeta(ev.kind);
                        const desc = eventDescription(ev);
                        return (
                          <li key={ev.id} className="px-3 py-2 flex items-start gap-3" data-testid={`event-${ev.id}`}>
                            <div className={`w-7 h-7 rounded-full grid place-items-center text-[12px] ${meta.color}`}>{meta.icon}</div>
                            <div className="flex-1 min-w-0">
                              <div className="text-[13px] text-slate-800 font-medium">{meta.label}</div>
                              {desc && <div className="text-[11px] text-slate-500 truncate">{desc}</div>}
                              <div className="text-[10px] text-slate-400 mt-0.5">
                                {formatDateTime(ev.createdAt)}{ev.actor ? ` · ${ev.actor}` : ""}
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </section>

              {/* Ordrer */}
              {/* Task #3165 — kansellerings-survey-svar for dette abonnementet */}
              <CancellationSurveySection subscriptionId={id} customerId={sub?.customerId ?? null} />

              <section>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("abonnement.drawer.ordersSection", "Ordrer (siste 20)")}</div>
                <div className="border border-slate-200 rounded-md overflow-hidden" data-testid="list-orders">
                  {orders.length === 0 ? (
                    <div className="text-[12px] text-slate-500 px-3 py-4 text-center" data-testid="state-orders-empty">
                      {t("abonnement.drawer.ordersEmpty", "Ingen ordrer ennå.")}
                    </div>
                  ) : (
                    <table className="w-full text-sm">
                      <thead className="text-[10px] tracking-wider text-slate-500 uppercase bg-slate-50">
                        <tr>
                          <th className="text-left px-3 py-2">{t("abonnement.drawer.orders.colOrder", "Ordre")}</th>
                          <th className="text-left">{t("abonnement.drawer.orders.colType", "Type")}</th>
                          <th className="text-left">{t("abonnement.drawer.orders.colStatus", "Status")}</th>
                          <th className="text-right pr-3">{t("abonnement.drawer.orders.colAmount", "Beløp")}</th>
                          <th className="text-right pr-3">{t("abonnement.drawer.orders.colDate", "Dato")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {orders.slice(-20).reverse().map((o: SubscriptionOrderRow) => (
                          <tr key={o.id} className="border-t border-slate-100" data-testid={`row-order-${o.id}`}>
                            <td className="px-3 py-1.5 font-mono text-[11px] text-slate-600">{o.id.slice(0, 8)}</td>
                            <td className="text-[11px] text-slate-500">
                              {o.sourceKind === "renewal" ? t("abonnement.drawer.orders.typeRenewal", "Fornying") : o.sourceKind || t("abonnement.drawer.orders.typeOrder", "Bestilling")}
                            </td>
                            <td>
                              <span className={`text-[10px] px-2 py-0.5 rounded-full ${orderStatusBadge(o.status)}`}>
                                {o.status ?? "—"}
                              </span>
                            </td>
                            <td className="text-right pr-3 tabular-nums">{oreToKr(o.orderValue)}</td>
                            <td className="text-right pr-3 text-[11px] text-slate-500">{formatDate(o.createdAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </section>
            </>
          )}
        </div>
      </div>

      {/* Modaler */}
      {sub && (
        <>
          <PauseModal
            open={pauseOpen}
            onClose={() => setPauseOpen(false)}
            busy={pauseM.isPending}
            cycleFrequencyUnit={sub.cycleFrequencyUnit}
            cycleFrequencyValue={sub.cycleFrequencyValue}
            onConfirm={async (until) => {
              await runMutation(
                until ? `Pauset frem til ${formatDate(until)}` : "Abonnement pauset",
                () => pauseM.mutateAsync({ id, until }),
              );
              setPauseOpen(false);
            }}
          />
          <CancelModal
            open={cancelOpen}
            onClose={() => setCancelOpen(false)}
            busy={cancelM.isPending}
            onConfirm={async (atPeriodEnd) => {
              await runMutation(
                atPeriodEnd ? "Sagt opp ved periodeslutt" : "Abonnement kansellert",
                () => cancelM.mutateAsync({ id, atPeriodEnd }),
              );
              setCancelOpen(false);
            }}
          />
          <SkipModal
            open={skipOpen}
            onClose={() => setSkipOpen(false)}
            busy={skipM.isPending}
            currentNext={sub.nextBillingAt}
            onConfirm={async () => {
              await runMutation("Hoppet over neste fornying", () => skipM.mutateAsync({ id }));
              setSkipOpen(false);
            }}
          />
          <ChangePlanModal
            open={changeOpen}
            onClose={() => setChangeOpen(false)}
            busy={changePlanM.isPending}
            currentPlanId={sub.planId}
            plans={plansQ.data ?? []}
            onConfirm={async (newPlanId) => {
              await runMutation("Plan byttet", () => changePlanM.mutateAsync({ id, newPlanId }));
              setChangeOpen(false);
            }}
          />
          <SwapPlanModal
            open={swapOpen}
            onClose={() => setSwapOpen(false)}
            busy={swapPlanM.isPending}
            currentPlanId={sub.planId}
            subscriptionId={id}
            plans={plansQ.data ?? []}
            onConfirm={async (newPlanId, timing) => {
              await runMutation(
                timing === "immediate" ? "Plan byttet umiddelbart" : "Plan byttet fra neste fornying",
                () => swapPlanM.mutateAsync({ id, newPlanId, timing }),
              );
              setSwapOpen(false);
            }}
          />
          <SetNextBillingModal
            open={nextBillingOpen}
            onClose={() => setNextBillingOpen(false)}
            busy={setNextBillingM.isPending}
            current={sub.nextBillingAt}
            onConfirm={async (iso) => {
              await runMutation("Neste fornyings-dato oppdatert", () => setNextBillingM.mutateAsync({ id, date: iso }));
              setNextBillingOpen(false);
            }}
          />
          <OverridePriceModal
            open={overrideOpen}
            onClose={() => setOverrideOpen(false)}
            busy={overridePriceM.isPending}
            basePrice={plan?.basePriceOre ?? sub.recurringAmount ?? null}
            onConfirm={async (ore) => {
              await runMutation(`Engangspris satt til ${oreToKr(ore)}`, () => overridePriceM.mutateAsync({ id, amount: ore }));
              setOverrideOpen(false);
            }}
          />
        </>
      )}
    </div>
  );
}

const REASON_LABEL: Record<string, string> = {
  price: "Pris",
  not_a_fit: "Passer ikke",
  not_using: "Bruker det ikke",
  missing_feature: "Mangler funksjon",
  support_experience: "Støtte",
  found_alternative: "Fant alternativ",
};

const SAVED_BY_LABEL: Record<string, string> = {
  pause: "pauset abonnement",
  skip_next: "hoppet over neste",
  none: "",
};

function SurveyResponseCard({ r }: { r: CancellationFreeTextItem }) {
  return (
    <div className="px-3 py-3 space-y-1.5" data-testid={`row-cancel-survey-${r.id}`}>
      <div className="flex items-center justify-between">
        <span
          className="inline-flex items-center text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-100"
          data-testid="badge-cancel-reason"
        >
          {REASON_LABEL[r.reason] ?? r.reason}
        </span>
        <span className="text-[10px] text-slate-400" data-testid="text-cancel-survey-date">
          {new Date(r.createdAt).toLocaleDateString("nb-NO", { day: "numeric", month: "short", year: "numeric" })}
        </span>
      </div>
      {r.freeText && (
        <p className="text-[12px] text-slate-700 leading-relaxed" data-testid="text-cancel-freetext">
          {r.freeText}
        </p>
      )}
      {r.savedBy && r.savedBy !== "none" && (
        <span className="text-[10px] text-emerald-600 block" data-testid="text-cancel-savedby">
          Beholdt via: {SAVED_BY_LABEL[r.savedBy] ?? r.savedBy}
        </span>
      )}
    </div>
  );
}

// Task #3165 — bruker subscriptionId som primær oppslag (1:1 med kansellering).
// Faller tilbake til customerId-oppslag for abonnementer uten direkte treff.
function CancellationSurveySection({
  subscriptionId,
  customerId,
}: {
  subscriptionId: string;
  customerId: string | null;
}) {
  const bySubQ = useCancellationResponseForSubscription(subscriptionId);
  const byCustomerQ = useCancellationResponsesForCustomer(
    bySubQ.isSuccess && !bySubQ.data?.response ? customerId : null,
  );

  const isLoading = bySubQ.isLoading || byCustomerQ.isLoading;

  const responses: CancellationFreeTextItem[] = bySubQ.data?.response
    ? [bySubQ.data.response]
    : (byCustomerQ.data?.responses ?? []);

  if (isLoading) return null;
  if (responses.length === 0) return null;

  return (
    <section data-testid="section-cancellation-survey">
      <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Kansellerings-svar</div>
      <div className="border border-slate-200 rounded-md divide-y divide-slate-100 overflow-hidden">
        {responses.map((r) => (
          <SurveyResponseCard key={r.id} r={r} />
        ))}
      </div>
    </section>
  );
}

export default AbonnementDetaljDrawer;
