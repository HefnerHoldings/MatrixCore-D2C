// Task #385 — Detalj-drawer for interne abonnementer.
//
// Åpnes via URL-param `?abo=<id>` (samme mønster som OrdreDetaljDrawer).
// Viser status, plan, pris, hendelseslogg og ordrer, og lar saksbehandleren
// kjøre alle 8 abonnement-handlingene mot ekte endepunkter.

import { useEffect, useMemo, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { useEscClose } from "@/pages/admin/_shell/_shell";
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
  type SwapPreviewResponse,
  type SwapTiming,
  useSetNextBilling,
  useOverrideNextPrice,
  type InternalSubscriptionDetail,
  type SubscriptionPlanDetail,
  type SubscriptionPlanPhaseLite,
  type LoyaltyTierLite,
  type SubscriptionEventRow,
  type SubscriptionOrderRow,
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

function statusLabel(status: string): string {
  switch (status) {
    case "active":         return "Aktiv";
    case "paused":         return "Pauset";
    case "on-hold":        return "Fakturahold";
    case "pending-cancel": return "Avventer oppsigelse";
    case "cancelled":      return "Kansellert";
    case "expired":        return "Utløpt";
    case "completed":      return "Fullført";
    default:               return status;
  }
}

function periodLabel(unit: string | null | undefined, value: number | null | undefined): string {
  if (!unit) return "—";
  const u =
    unit === "day" ? "dag" :
    unit === "week" ? "uke" :
    unit === "month" ? "mnd" :
    unit === "year" ? "år" : unit;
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

function phaseLabel(p: SubscriptionPlanPhaseLite | null): string {
  if (!p) return "—";
  const base = p.label || (p.kind === "welcome" ? "Velkomst" : p.kind === "steady" ? "Steady state" : p.kind);
  if (p.priceMode === "absolute") return `${base} · ${oreToKr(p.value)}`;
  if (p.priceMode === "discount_pct") return `${base} · ${p.value}% rabatt`;
  if (p.priceMode === "discount_amount") return `${base} · −${oreToKr(p.value)}`;
  return base;
}

function tierLabel(t: LoyaltyTierLite | null): string {
  if (!t) return "Ingen lojalitetsnivå nådd";
  const name = t.name || `Nivå ${t.sequence}`;
  if (t.discountMode === "discount_pct") return `${name} · ${t.value}% rabatt`;
  if (t.discountMode === "discount_amount") return `${name} · −${oreToKr(t.value)}`;
  return name;
}

// ===== Modaler =====

function PauseModal({
  open, onClose, onConfirm, busy,
}: { open: boolean; onClose: () => void; onConfirm: (until: string | null) => void; busy: boolean }) {
  const [mode, setMode] = useState<"indefinite" | "until">("indefinite");
  const [date, setDate] = useState<string>("");

  useEffect(() => { if (open) { setMode("indefinite"); setDate(""); } }, [open]);

  if (!open) return null;
  return (
    <AlertDialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <AlertDialogContent data-testid="modal-pause">
        <AlertDialogHeader>
          <AlertDialogTitle>Pause abonnement</AlertDialogTitle>
          <AlertDialogDescription>
            Velg om abonnementet skal pauses ubestemt eller frem til en bestemt dato. Renewal-jobben vil hoppe over kunden i denne perioden.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" checked={mode === "indefinite"} onChange={() => setMode("indefinite")} data-testid="radio-pause-indefinite" />
            Ubestemt — manuell gjenopptaking kreves
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" checked={mode === "until"} onChange={() => setMode("until")} data-testid="radio-pause-until" />
            Frem til dato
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
          <AlertDialogCancel data-testid="btn-cancel-pause">Avbryt</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy || (mode === "until" && !date)}
            onClick={() => onConfirm(mode === "until" ? new Date(`${date}T00:00:00.000Z`).toISOString() : null)}
            data-testid="btn-confirm-pause"
          >
            {busy ? "Pauser…" : "Pause abonnement"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function CancelModal({
  open, onClose, onConfirm, busy,
}: { open: boolean; onClose: () => void; onConfirm: (atPeriodEnd: boolean) => void; busy: boolean }) {
  const [mode, setMode] = useState<"period_end" | "immediate">("period_end");
  useEffect(() => { if (open) setMode("period_end"); }, [open]);

  if (!open) return null;
  return (
    <AlertDialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <AlertDialogContent data-testid="modal-cancel">
        <AlertDialogHeader>
          <AlertDialogTitle>Si opp abonnement</AlertDialogTitle>
          <AlertDialogDescription>
            Velg om kunden skal miste tilgang umiddelbart, eller løpe ut perioden de allerede har betalt for.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" checked={mode === "period_end"} onChange={() => setMode("period_end")} data-testid="radio-cancel-period-end" />
            Ved periodeslutt — abonnementet løper ut neste fornying
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" checked={mode === "immediate"} onChange={() => setMode("immediate")} data-testid="radio-cancel-immediate" />
            Umiddelbart — markeres som kansellert nå
          </label>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="btn-cancel-cancel">Avbryt</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy}
            className="bg-rose-600 hover:bg-rose-700 focus:ring-rose-500"
            onClick={() => onConfirm(mode === "period_end")}
            data-testid="btn-confirm-cancel"
          >
            {busy ? "Sier opp…" : "Bekreft oppsigelse"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function SkipModal({
  open, onClose, onConfirm, busy, currentNext,
}: { open: boolean; onClose: () => void; onConfirm: () => void; busy: boolean; currentNext: string | null }) {
  if (!open) return null;
  return (
    <AlertDialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <AlertDialogContent data-testid="modal-skip">
        <AlertDialogHeader>
          <AlertDialogTitle>Hopp over neste fornying</AlertDialogTitle>
          <AlertDialogDescription>
            Neste fornying ({formatDate(currentNext)}) blir hoppet over og ny fornyings-dato beregnes ut fra syklus-konfigurasjonen.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="btn-cancel-skip">Avbryt</AlertDialogCancel>
          <AlertDialogAction disabled={busy} onClick={onConfirm} data-testid="btn-confirm-skip">
            {busy ? "Hopper over…" : "Bekreft"}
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
  plans: { id: string; name: string; basePrice: number; cycleFrequencyUnit: string; cycleFrequencyValue: number; status?: string | null }[];
}) {
  // `subscription_plans.status` er en streng-enum (default "active"), ikke et bool-flagg.
  // Vi behandler manglende status som aktiv (bakoverkompatibelt) men dropper alt
  // annet enn "active" så ingen kan bytte til en arkivert/utløpt plan.
  const candidates = useMemo(
    () => plans.filter((p) => (p.status ?? "active") === "active" && p.id !== currentPlanId),
    [plans, currentPlanId],
  );
  const [selected, setSelected] = useState<string>("");
  useEffect(() => { if (open) setSelected(candidates[0]?.id ?? ""); }, [open, candidates]);

  if (!open) return null;
  return (
    <AlertDialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <AlertDialogContent data-testid="modal-change-plan">
        <AlertDialogHeader>
          <AlertDialogTitle>Bytt abonnements-plan</AlertDialogTitle>
          <AlertDialogDescription>
            Velg ny plan. Syklus, mengde per leveranse og pris oppdateres til den nye planen, og syklus-telleren nullstilles.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {candidates.length === 0 ? (
          <div className="text-sm text-slate-500" data-testid="text-no-plans">Ingen andre aktive planer å bytte til.</div>
        ) : (
          <select
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 w-full"
            data-testid="select-new-plan"
          >
            {candidates.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {oreToKr(p.basePrice)} / {periodLabel(p.cycleFrequencyUnit, p.cycleFrequencyValue)}
              </option>
            ))}
          </select>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="btn-cancel-change-plan">Avbryt</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy || !selected}
            onClick={() => onConfirm(selected)}
            data-testid="btn-confirm-change-plan"
          >
            {busy ? "Bytter…" : "Bytt plan"}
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
  plans: { id: string; name: string; basePrice: number; cycleFrequencyUnit: string; cycleFrequencyValue: number; status?: string | null }[];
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

  if (!open) return null;
  return (
    <AlertDialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <AlertDialogContent data-testid="modal-swap-plan">
        <AlertDialogHeader>
          <AlertDialogTitle>Bytt plan med pro-rata</AlertDialogTitle>
          <AlertDialogDescription>
            Velg ny plan og tidspunkt. Pro-rata-forhåndsvisningen viser ubrukt kreditt fra inneværende periode og hva kunden vil bli belastet ved neste fornying.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {candidates.length === 0 ? (
          <div className="text-sm text-slate-500" data-testid="text-no-swap-plans">Ingen andre aktive planer å bytte til.</div>
        ) : (
          <div className="space-y-3">
            <div>
              <label className="text-[11px] uppercase tracking-wider text-slate-500 block mb-1">Ny plan</label>
              <select
                value={selected}
                onChange={(e) => setSelected(e.target.value)}
                className="text-sm border border-slate-200 rounded-md px-3 py-1.5 w-full"
                data-testid="select-swap-plan"
              >
                {candidates.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {oreToKr(p.basePrice)} / {periodLabel(p.cycleFrequencyUnit, p.cycleFrequencyValue)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[11px] uppercase tracking-wider text-slate-500 block mb-1">Tidspunkt</label>
              <div className="space-y-1.5">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    checked={timing === "at_next_renewal"}
                    onChange={() => setTiming("at_next_renewal")}
                    data-testid="radio-swap-next-renewal"
                  />
                  Fra neste fornying — beholder dato, oppdaterer plan/pris
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    checked={timing === "immediate"}
                    onChange={() => setTiming("immediate")}
                    data-testid="radio-swap-immediate"
                  />
                  Umiddelbart — bruker ubrukt kreditt og resetter neste fornying
                </label>
              </div>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50/60 p-3 text-[12px]" data-testid="text-swap-preview">
              <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">Pro-rata</div>
              {previewing && <div className="text-slate-500">Beregner…</div>}
              {previewError && <div className="text-rose-600">Kunne ikke hente forhåndsvisning: {previewError}</div>}
              {preview && !previewing && (
                <div className="space-y-1 tabular-nums">
                  <div className="flex justify-between"><span className="text-slate-500">Dager igjen i syklus</span><span>{preview.proration.daysRemaining} / {preview.proration.cycleDays}</span></div>
                  <div className="flex justify-between"><span className="text-slate-500">Ubrukt kreditt</span><span data-testid="text-swap-credit">{oreToKr(preview.proration.unusedCreditOre)}</span></div>
                  <div className="flex justify-between"><span className="text-slate-500">Ny plan</span><span>{oreToKr(preview.proration.newChargeOre)}</span></div>
                  <div className="flex justify-between font-semibold border-t border-slate-200 pt-1 mt-1"><span className="text-slate-700">{timing === "immediate" ? "Belastes ved neste fornying" : "Belastes ved neste fornying (vanlig pris)"}</span><span data-testid="text-swap-net">{oreToKr(timing === "immediate" ? preview.proration.netChargeOre : preview.proration.newChargeOre)}</span></div>
                  {preview.proration.forfeitedCreditOre > 0 && timing === "immediate" && (
                    <div className="text-[11px] text-amber-700 mt-1">Kreditten ({oreToKr(preview.proration.forfeitedCreditOre)}) overstiger ny plan-pris og bortfaller.</div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="btn-cancel-swap-plan">Avbryt</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy || !selected || candidates.length === 0}
            onClick={() => onConfirm(selected, timing)}
            data-testid="btn-confirm-swap-plan"
          >
            {busy ? "Bytter…" : "Bekreft bytte"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function SetNextBillingModal({
  open, onClose, onConfirm, busy, current,
}: { open: boolean; onClose: () => void; onConfirm: (iso: string) => void; busy: boolean; current: string | null }) {
  const [date, setDate] = useState<string>("");
  useEffect(() => { if (open) setDate(isoForInput(current)); }, [open, current]);

  if (!open) return null;
  return (
    <AlertDialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <AlertDialogContent data-testid="modal-set-next-billing">
        <AlertDialogHeader>
          <AlertDialogTitle>Endre neste fornyings-dato</AlertDialogTitle>
          <AlertDialogDescription>
            Velg ny dato for neste fornying. Renewal-jobben kjører på den valgte datoen.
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
          <AlertDialogCancel data-testid="btn-cancel-next-billing">Avbryt</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy || !date}
            onClick={() => onConfirm(new Date(`${date}T00:00:00.000Z`).toISOString())}
            data-testid="btn-confirm-next-billing"
          >
            {busy ? "Lagrer…" : "Lagre dato"}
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

  if (!open) return null;
  return (
    <AlertDialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <AlertDialogContent data-testid="modal-override-price">
        <AlertDialogHeader>
          <AlertDialogTitle>Sett engangspris for neste fornying</AlertDialogTitle>
          <AlertDialogDescription>
            Beløpet i kroner brukes ved neste renewal og nullstilles automatisk etterpå. Lagres som øre i databasen.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-2">
          <label className="text-[11px] uppercase tracking-wider text-slate-500">Pris i kr</label>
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
            Lagres som <span className="font-mono">{ore != null ? `${ore} øre` : "—"}</span>
          </div>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="btn-cancel-override">Avbryt</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy || ore == null}
            onClick={() => ore != null && onConfirm(ore)}
            data-testid="btn-confirm-override"
          >
            {busy ? "Lagrer…" : "Sett pris"}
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

  const activePhase = useMemo(
    () => (plan ? pickActivePhase(plan.phases, sub?.currentCycleNumber ?? 0) : null),
    [plan, sub?.currentCycleNumber],
  );
  const activeTier = useMemo(
    () => (plan ? pickActiveTier(plan.loyaltyTiers, sub?.totalRenewals ?? 0) : null),
    [plan, sub?.totalRenewals],
  );

  const mrrLabel = useMemo(() => {
    if (!sub?.recurringAmount) return "—";
    return `${oreToKr(sub.recurringAmount)} / ${periodLabel(sub.cycleFrequencyUnit, sub.cycleFrequencyValue)}`;
  }, [sub?.recurringAmount, sub?.cycleFrequencyUnit, sub?.cycleFrequencyValue]);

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
      const message = err instanceof Error ? err.message : "Ukjent feil";
      toast({ title: "Handlingen feilet", description: message, variant: "destructive" });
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
                    {statusLabel(sub.status)}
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
              Lukk
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          {detailQ.isLoading && (
            <div className="text-sm text-slate-500 py-10 text-center" data-testid="state-detail-loading">
              Henter abonnement…
            </div>
          )}
          {detailQ.isError && (
            <div className="text-sm text-rose-600 bg-rose-50 border border-rose-200 rounded-md p-3" data-testid="state-detail-error">
              Kunne ikke hente abonnement: {(detailQ.error as Error).message}
            </div>
          )}

          {sub && (
            <>
              {/* Handlings-knapper */}
              <section>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Handlinger</div>
                <div className="flex flex-wrap gap-2" data-testid="actions-toolbar">
                  {isPaused ? (
                    <ActionButton
                      tone="primary"
                      onClick={() => runMutation("Abonnement gjenopptatt", () => resumeM.mutateAsync({ id }))}
                      disabled={resumeM.isPending}
                      testId="btn-action-resume"
                    >
                      ▶ Gjenoppta
                    </ActionButton>
                  ) : (
                    <ActionButton
                      onClick={() => setPauseOpen(true)}
                      disabled={isCancelled}
                      testId="btn-action-pause"
                    >
                      ⏸ Pause…
                    </ActionButton>
                  )}
                  <ActionButton
                    onClick={() => setSkipOpen(true)}
                    disabled={isCancelled || isPaused}
                    testId="btn-action-skip"
                  >
                    ⤴ Hopp over neste fornying…
                  </ActionButton>
                  <ActionButton
                    onClick={() => setChangeOpen(true)}
                    disabled={isCancelled}
                    testId="btn-action-change-plan"
                  >
                    ↺ Bytt plan…
                  </ActionButton>
                  <ActionButton
                    onClick={() => setSwapOpen(true)}
                    disabled={isCancelled}
                    testId="btn-action-swap-plan"
                  >
                    ⇄ Swap (pro-rata)…
                  </ActionButton>
                  <ActionButton
                    onClick={() => setNextBillingOpen(true)}
                    disabled={isCancelled}
                    testId="btn-action-next-billing"
                  >
                    📅 Endre fornyings-dato…
                  </ActionButton>
                  <ActionButton
                    onClick={() => setOverrideOpen(true)}
                    disabled={isCancelled}
                    testId="btn-action-override-price"
                  >
                    ₪ Sett engangspris…
                  </ActionButton>
                  <ActionButton
                    tone="danger"
                    onClick={() => setCancelOpen(true)}
                    disabled={isCancelled || cancelAtPeriodEndAlready}
                    testId="btn-action-cancel"
                  >
                    ✖ Si opp…
                  </ActionButton>
                </div>
              </section>

              {/* Status-kort */}
              <section className="rounded-md border border-slate-200 p-4 bg-slate-50/40">
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Status</div>
                <div className="grid grid-cols-2 gap-x-6">
                  <StatRow label="Aktiv siden" value={formatDate(sub.startDate)} testId="text-stat-start" />
                  <StatRow label="Neste fornying" value={formatDate(sub.nextBillingAt)} testId="text-stat-next-billing" />
                  <StatRow label="Periode-slutt" value={formatDate(sub.endDate)} testId="text-stat-end" />
                  <StatRow label="Pauset frem til" value={formatDate(sub.pausedUntil)} testId="text-stat-paused-until" />
                  <StatRow
                    label="Sagt opp v/periodeslutt"
                    value={cancelAtPeriodEndAlready ? "Ja" : "Nei"}
                    testId="text-stat-cancel-at-period-end"
                  />
                  <StatRow label="Antall fornyinger" value={String(sub.totalRenewals ?? 0)} testId="text-stat-total-renewals" />
                </div>
              </section>

              {/* Plan-info */}
              <section className="rounded-md border border-slate-200 p-4">
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Plan</div>
                <div className="grid grid-cols-2 gap-x-6">
                  <StatRow label="Navn" value={plan?.name ?? "—"} testId="text-plan-display-name" />
                  <StatRow
                    label="Frekvens"
                    value={plan ? `Hver ${periodLabel(plan.cycleFrequencyUnit, plan.cycleFrequencyValue)}` : "—"}
                    testId="text-plan-frequency"
                  />
                  <StatRow
                    label="Gjeldende fase"
                    value={phaseLabel(activePhase)}
                    testId="text-plan-active-phase"
                  />
                  <StatRow
                    label="Lojalitetsnivå"
                    value={tierLabel(activeTier)}
                    testId="text-plan-active-tier"
                  />
                  <StatRow
                    label="Syklus #"
                    value={String((sub.currentCycleNumber ?? 0) + 1)}
                    testId="text-plan-cycle"
                  />
                  <StatRow
                    label="Mengde / leveranse"
                    value={String(sub.quantityPerDelivery ?? plan?.quantityPerDelivery ?? 1)}
                    testId="text-plan-quantity"
                  />
                </div>
              </section>

              {/* Pris-kort */}
              <section className="rounded-md border border-slate-200 p-4">
                <div className="flex items-start justify-between mb-2">
                  <div className="text-[11px] tracking-wider text-slate-500 uppercase">Pris</div>
                  <button
                    type="button"
                    onClick={() => setOverrideOpen(true)}
                    disabled={isCancelled}
                    className="text-[11px] text-blue-600 hover:underline disabled:opacity-40"
                    data-testid="btn-set-override-inline"
                  >
                    Sett engangspris →
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-x-6">
                  <StatRow
                    label="Grunnpris (plan)"
                    value={oreToKr(plan?.basePrice ?? null)}
                    testId="text-price-base"
                  />
                  <StatRow
                    label="Rabatt fra fase"
                    value={
                      activePhase
                        ? activePhase.priceMode === "discount_pct"
                          ? `${activePhase.value}%`
                          : activePhase.priceMode === "discount_amount"
                            ? `−${oreToKr(activePhase.value)}`
                            : activePhase.priceMode === "absolute"
                              ? `Fast pris ${oreToKr(activePhase.value)}`
                              : "—"
                        : "—"
                    }
                    testId="text-price-phase-discount"
                  />
                  <StatRow
                    label="Pris-overstyring (neste)"
                    value={
                      sub.nextPriceOverride != null
                        ? <span className="text-fuchsia-700 font-semibold">{oreToKr(sub.nextPriceOverride)}</span>
                        : "—"
                    }
                    testId="text-price-override"
                  />
                  <StatRow
                    label="Lagret MRR"
                    value={oreToKr(sub.recurringAmount)}
                    testId="text-price-mrr"
                  />
                </div>
              </section>

              {/* Hendelseslogg */}
              <section>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Hendelseslogg</div>
                <div className="border border-slate-200 rounded-md max-h-60 overflow-auto" data-testid="list-events">
                  {events.length === 0 ? (
                    <div className="text-[12px] text-slate-500 px-3 py-4 text-center" data-testid="state-events-empty">
                      Ingen hendelser ennå.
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
              <section>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Ordrer (siste 20)</div>
                <div className="border border-slate-200 rounded-md overflow-hidden" data-testid="list-orders">
                  {orders.length === 0 ? (
                    <div className="text-[12px] text-slate-500 px-3 py-4 text-center" data-testid="state-orders-empty">
                      Ingen ordrer ennå.
                    </div>
                  ) : (
                    <table className="w-full text-sm">
                      <thead className="text-[10px] tracking-wider text-slate-500 uppercase bg-slate-50">
                        <tr>
                          <th className="text-left px-3 py-2">Ordre</th>
                          <th className="text-left">Type</th>
                          <th className="text-left">Status</th>
                          <th className="text-right pr-3">Beløp</th>
                          <th className="text-right pr-3">Dato</th>
                        </tr>
                      </thead>
                      <tbody>
                        {orders.slice(-20).reverse().map((o: SubscriptionOrderRow) => (
                          <tr key={o.id} className="border-t border-slate-100" data-testid={`row-order-${o.id}`}>
                            <td className="px-3 py-1.5 font-mono text-[11px] text-slate-600">{o.id.slice(0, 8)}</td>
                            <td className="text-[11px] text-slate-500">
                              {o.sourceKind === "renewal" ? "Fornying" : o.sourceKind || "Bestilling"}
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
            basePrice={plan?.basePrice ?? sub.recurringAmount ?? null}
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

export default AbonnementDetaljDrawer;
