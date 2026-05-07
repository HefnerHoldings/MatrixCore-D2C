// Task #324 — "Hvorfor?"-popover for composite-scoren. Brukes både fra
// OrderDetailDialog og Review-køen. Henter `last_score_breakdown` lazy
// fra /api/admin/behavioral/profiles første gang popoveren åpnes.
import { useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Loader2, Fingerprint, ShieldAlert } from "lucide-react";

import { useTranslation } from "react-i18next";
interface RuleHit {
  rule: string;
  weight: number;
  detail?: string;
}

interface ScoreBreakdown {
  rules?: number;
  supervised?: number;
  anomaly?: number;
  signatures?: number;
  weights?: { rules: number; supervised: number; anomaly: number; signatures: number };
  ruleHits?: RuleHit[];
  signatureMatchIds?: string[];
  manualOverride?: "confirmed_fraud" | "confirmed_safe" | null;
  supervisedMeta?: { modelVersion: number | null; trainedAt: string | null };
}

interface BehaviorProfileRow {
  visitor_id: string;
  last_composite_score: number | null;
  last_score_breakdown: ScoreBreakdown | null;
  manual_label: string | null;
}

interface ProfilesResponse {
  profiles: BehaviorProfileRow[];
}

// Norsk navn for regel-id-er fra ruleEvaluator.ts (fallback: id selv).
const RULE_LABELS: Record<string, string> = {
  honeypot_filled: "Honeypot-felt fylt ut",
  webdriver_detected: "Automatisert nettleser",
  submit_too_fast: "Submit gikk for raskt",
  submit_retry_storm: t("behaviorScoreWhyPopover:mangeSubmitForsoek"),
  many_paste_events: "Lim-inn av data",
  zero_corrections: "Ingen tastefeil",
  linear_mouse_path: "Mistenkelig rett musbevegelse",
  dwell_too_short: "For kort tasteholdtid",
  flight_too_short: "For kort tasteflytid",
  no_session_metrics: "Ingen adferdsdata",
};

function ruleLabel(rule: string): string {
  return RULE_LABELS[rule] ?? rule.replace(/_/g, " ");
}

interface DisplaySignal {
  key: string;
  label: string;
  weight: number;
  detail?: string;
  kind: "rule" | "signature" | "supervised";
}

function buildSignals(breakdown: ScoreBreakdown): DisplaySignal[] {
  // "+N" per signal = bidrag til den endelige composite-scoren, slik at
  // tallene fra ulike lag (regler/signaturer/supervised) er sammenliknbare.
  const w = breakdown.weights ?? { rules: 0.4, supervised: 0.35, anomaly: 0.1, signatures: 0.15 };
  const signals: DisplaySignal[] = [];

  // Rule-hit-vekter summerer til rules-laget (capped). Fordel lagets reelle
  // bidrag forholdsmessig så vi aldri "lover" mer enn laget faktisk ga.
  const hits = breakdown.ruleHits ?? [];
  const rawHitTotal = hits.reduce((acc, h) => acc + Math.max(0, h.weight), 0);
  const rulesLayerContribution = (breakdown.rules ?? 0) * w.rules;
  for (const hit of hits) {
    const share = rawHitTotal > 0 ? hit.weight / rawHitTotal : 0;
    signals.push({
      key: `rule:${hit.rule}`,
      label: ruleLabel(hit.rule),
      weight: Math.round(share * rulesLayerContribution),
      detail: hit.detail,
      kind: "rule",
    });
  }

  const sigIds = breakdown.signatureMatchIds ?? [];
  if (sigIds.length > 0) {
    signals.push({
      key: "signatures",
      label: t("behaviorScoreWhyPopover:treffPaaSigidsLengthKjent", { sigIdslength1er: sigIds.length === 1 ? "" : "er" }),
      weight: Math.round((breakdown.signatures ?? 0) * w.signatures),
      detail: sigIds.slice(0, 2).map((s) => s.slice(0, 10) + "…").join(", "),
      kind: "signature",
    });
  }

  const supervisedScore = breakdown.supervised ?? 0;
  if (supervisedScore >= 30) {
    signals.push({
      key: "supervised",
      label: t("behaviorScoreWhyPopover:mLModellenFlaggetMoensteret"),
      weight: Math.round(supervisedScore * w.supervised),
      detail: `Supervisert score ${supervisedScore}/100`,
      kind: "supervised",
    });
  }

  return signals
    .filter((s) => s.weight > 0)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 5);
}

interface BehaviorScoreWhyPopoverProps {
  visitorId: string;
  score?: number | null;
  tenantId?: string;
  /** Custom triggerinnhold (selve chippen). */
  children: React.ReactNode;
  /** Test-id-prefiks for å gjøre popover-elementer unike per ordre. */
  testIdSuffix?: string;
}

export function BehaviorScoreWhyPopover({
  visitorId,
  score,
  tenantId,
  children,
  testIdSuffix,
}: BehaviorScoreWhyPopoverProps) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [breakdown, setBreakdown] = useState<ScoreBreakdown | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  const idSuffix = testIdSuffix ?? visitorId.slice(0, 8);

  const fetchBreakdown = async () => {
    if (loadedFor === visitorId) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ visitorId, limit: "1" });
      if (tenantId) params.set("tenantId", tenantId);
      const res = await fetch(`/api/admin/behavioral/profiles?${params.toString()}`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error( t("behaviorScoreWhyPopover:feilResstatus", { resstatus: res.status }));
      const json = (await res.json()) as ProfilesResponse;
      const profile = json.profiles?.[0];
      if (!profile) {
        // Ikke cache "ikke funnet" — la neste åpning prøve på nytt i tilfelle
        // profilen ble persistert i mellomtiden (scheduler kjører kontinuerlig).
        setBreakdown(null);
        setError(t("behaviorScoreWhyPopover:fantIngenAdferdsProfilFor"));
      } else {
        setBreakdown(profile.last_score_breakdown ?? null);
        setLoadedFor(visitorId);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Kunne ikke hente forklaring");
    } finally {
      setLoading(false);
    }
  };

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) void fetchBreakdown();
  };

  const signals = breakdown ? buildSignals(breakdown) : [];

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={6}
        className="w-80 p-0 text-stone-800"
        data-testid={`popover-why-${idSuffix}`}
      >
        <div className="px-4 py-3 border-b border-stone-200 flex items-center gap-2">
          <ShieldAlert size={14} className="text-[#D4AF37]" />
          <div className="text-[12px] font-semibold uppercase tracking-wider">
            Hvorfor denne scoren?
          </div>
          {score !== null && score !== undefined && (
            <span
              className="ml-auto text-[12px] font-medium tabular-nums text-stone-700"
              data-testid={`popover-score-${idSuffix}`}
            >
              {score}/100
            </span>
          )}
        </div>

        <div className="px-4 py-3 space-y-2">
          {loading && (
            <div className="flex items-center gap-2 text-[12px] text-stone-500" data-testid={`popover-loading-${idSuffix}`}>
              <Loader2 size={14} className="animate-spin" /> Henter forklaring…
            </div>
          )}

          {!loading && error && (
            <div className="text-[12px] text-rose-700" data-testid={`popover-error-${idSuffix}`}>
              {error}
            </div>
          )}

          {!loading && !error && breakdown && breakdown.manualOverride && (
            <div
              className={`text-[12px] px-2 py-1.5 rounded border ${
                breakdown.manualOverride === "confirmed_fraud"
                  ? "bg-rose-50 border-rose-200 text-rose-700"
                  : "bg-emerald-50 border-emerald-200 text-emerald-700"
              }`}
              data-testid={`popover-manual-override-${idSuffix}`}
            >
              {breakdown.manualOverride === "confirmed_fraud"
                ? "Manuelt bekreftet som svindel — overstyrer scoren."
                : "Manuelt bekreftet som trygg — overstyrer scoren."}
            </div>
          )}

          {!loading && !error && signals.length > 0 && (
            <div className="text-[11px] text-stone-500 -mt-1">
              {t("behaviorScoreWhyPopover:tallTilHoeyre")}
            </div>
          )}

          {!loading && !error && signals.length > 0 && (
            <ul className="space-y-2" data-testid={`popover-signals-${idSuffix}`}>
              {signals.map((s, i) => (
                <li
                  key={s.key}
                  className="flex items-start gap-2 text-[12px]"
                  data-testid={`popover-signal-${idSuffix}-${i}`}
                >
                  <span
                    className={`mt-[2px] inline-flex items-center justify-center w-1.5 h-1.5 rounded-full ${
                      s.kind === "signature"
                        ? "bg-amber-500"
                        : s.kind === "supervised"
                        ? "bg-violet-500"
                        : "bg-rose-500"
                    }`}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-medium text-stone-800 truncate">{s.label}</span>
                      <span className="text-[11px] tabular-nums text-amber-700 shrink-0">
                        +{s.weight}
                      </span>
                    </div>
                    {s.detail && (
                      <div className="text-[11px] text-stone-500 truncate" title={s.detail}>
                        {s.detail}
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          {!loading && !error && breakdown && signals.length === 0 && (
            <div className="text-[12px] text-stone-500" data-testid={`popover-empty-${idSuffix}`}>
              Ingen enkelt-signaler dro scoren opp — bidragene var jevnt fordelt.
            </div>
          )}

          {!loading && !error && breakdown && (
            <div className="pt-2 mt-2 border-t border-stone-100 text-[11px] text-stone-500 flex items-center gap-1">
              <Fingerprint size={11} />
              <span className="font-mono truncate" title={visitorId}>
                {visitorId.slice(0, 16)}…
              </span>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
