import { useMemo, useState } from "react";
import { NerveShell, KpiCard, AiInsightRow, Card, LineChart, Bars, StatusPill, ACCENTS, markedNav } from "../shared/_shell";
import { formatNok, useAdCampaign, useAdCampaigns, useAdCreatives, useAdVariants, useCompleteExperiment, useExperiments, type AdCampaign, type AdCreative, type MarketingExperiment } from "@/hooks/useAdminApi";
import { CrossFrontPublishDialog } from "@/components/admin/CrossFrontPublishDialog";
import { AbTestOppsetterOverlay } from "../innhold/AbTestOppsetter";
import { Send } from "lucide-react";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.pink;

const PLACEHOLDER_GRADIENTS = [
  "from-amber-200 to-orange-400",
  "from-rose-200 to-pink-400",
  "from-yellow-200 to-amber-400",
  "from-stone-200 to-stone-400",
  "from-slate-200 to-slate-400",
  "from-fuchsia-200 to-purple-400",
];

function readId(): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("id");
}

function statusFor(c: AdCampaign | undefined): { tone: "ok" | "warn" | "crit"; label: string } {
  if (!c) return { tone: "warn", label: "Ukjent" };
  if (c.status === "active") return { tone: "ok", label: "Aktiv" };
  if (c.status === "paused" || c.status === "stopped" || c.status === "archived") return { tone: "crit", label: c.status === "paused" ? "Pauset" : c.status === "stopped" ? "Stoppet" : "Arkivert" };
  return { tone: "warn", label: c.status };
}

function formatDato(s: string | null): string {
  if (!s) return "—";
  return new Date(s).toLocaleDateString("nb-NO", { day: "numeric", month: "short", year: "numeric" });
}

// Task #2118 — visning av eksperimenter knyttet til en konkret kampanje.
// Trekker MarketingExperiment-rader filtrert på adCampaignId og rendrer en
// kompakt liste med variant-split, status og signifikans-progresjon. Knapp
// for "Nytt eksperiment" åpner AbTestOppsetterOverlay med kampanjen prefilt.
function statusBadge(status: string): { tone: "ok" | "warn" | "crit"; label: string } {
  switch (status) {
    case "active":
    case "running":
      return { tone: "ok", label: "Kjører" };
    case "completed":
    case "concluded":
      return { tone: "warn", label: "Avsluttet" };
    case "paused":
      return { tone: "crit", label: "Pauset" };
    case "planned":
      return { tone: "warn", label: "Planlagt" };
    default:
      return { tone: "warn", label: status };
  }
}

// Task #2118 — Reell signifikans-status, utledet fra aggregert
// experiment_results-data + konfigurert minSampleSize. Ingen statistisk
// p-verdi (vi har ikke per-variant samples i schemaet enda), men gir admin
// et faktisk progresjonsmål framfor bare det konfigurerte målet.
function significanceStatus(e: MarketingExperiment): { label: string; tone: "ok" | "warn" | "crit" } {
  const visits = Number(e.totalVisits ?? 0);
  const minSample = Number(e.minSampleSize ?? 0);
  const target = e.significancePct ?? 95;
  if (e.status === "planned") return { label: "Ikke startet", tone: "warn" };
  if (e.status === "completed" || e.status === "concluded") {
    return { label: `Avsluttet · ${visits.toLocaleString("nb-NO")} besøk`, tone: "ok" };
  }
  if (minSample <= 0) {
    return { label: `${visits.toLocaleString("nb-NO")} besøk`, tone: "warn" };
  }
  if (visits >= minSample) {
    return { label: `Klar for analyse (${target}% mål)`, tone: "ok" };
  }
  const pct = Math.min(99, Math.round((visits / minSample) * 100));
  return { label: `Samler data ${pct}% (${visits.toLocaleString("nb-NO")} / ${minSample.toLocaleString("nb-NO")})`, tone: "warn" };
}

// Task #2128 — bekreftelses-modal når admin avslutter eller kårer vinner
// fra eksperiment-raden i KampanjeDetalj. Viser kort oppsummering av målte
// tall (besøk + konverteringer) og bekrefter at handlingen er endelig.
function ConcludeExperimentDialog({
  experiment,
  winnerVariant,
  onClose,
  onConfirm,
  isPending,
  errorMessage,
}: {
  experiment: MarketingExperiment;
  winnerVariant: "A" | "B" | null;
  onClose: () => void;
  onConfirm: () => void;
  isPending: boolean;
  errorMessage: string | null;
}) {
  const visits = Number(experiment.totalVisits ?? 0);
  const conversions = Number(experiment.totalConversions ?? 0);
  const cr = visits > 0 ? (conversions / visits) * 100 : 0;
  const labelA = experiment.variantALabel ?? "Variant A";
  const labelB = experiment.variantBLabel ?? "Variant B";
  const winnerLabel = winnerVariant === "A" ? labelA : winnerVariant === "B" ? labelB : null;
  const title = winnerVariant
    ? `Kåre vinner: ${winnerLabel}`
    : "Avslutt eksperiment";
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4"
      data-testid="dialog-avslutt-eksperiment"
    >
      <div className="w-full max-w-md rounded-lg bg-white shadow-xl">
        <div className="px-5 py-4 border-b border-slate-200">
          <div className="text-sm font-semibold text-slate-900" data-testid="text-avslutt-tittel">{title}</div>
          <div className="text-[12px] text-slate-500 truncate" title={experiment.name}>{experiment.name}</div>
        </div>
        <div className="px-5 py-4 space-y-3">
          <div className="text-[12px] text-slate-600">
            {winnerVariant
              ? `Eksperimentet avsluttes og ${winnerLabel} (Variant ${winnerVariant}) registreres som vinner. Handlingen kan ikke angres.`
              : "Eksperimentet avsluttes uten å kåre en vinner. Handlingen kan ikke angres."}
          </div>
          <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2.5">
            <div className="text-[11px] uppercase tracking-wide text-slate-500 mb-1">Målte tall</div>
            <div className="grid grid-cols-3 gap-2 text-[12px] tabular-nums">
              <div>
                <div className="text-slate-500">Besøk</div>
                <div className="text-slate-900 font-medium" data-testid="text-avslutt-visits">{visits.toLocaleString("nb-NO")}</div>
              </div>
              <div>
                <div className="text-slate-500">Konv.</div>
                <div className="text-slate-900 font-medium" data-testid="text-avslutt-conversions">{conversions.toLocaleString("nb-NO")}</div>
              </div>
              <div>
                <div className="text-slate-500">CR</div>
                <div className="text-slate-900 font-medium" data-testid="text-avslutt-cr">{cr.toFixed(2)}%</div>
              </div>
            </div>
            <div className="mt-2 text-[11px] text-slate-500">
              {labelA} <span className="text-slate-400">vs</span> {labelB}
            </div>
          </div>
          {errorMessage && (
            <div className="text-[12px] text-rose-600" data-testid="text-avslutt-error">{errorMessage}</div>
          )}
        </div>
        <div className="px-5 py-3 border-t border-slate-200 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isPending}
            className="text-[12px] px-3 py-1.5 rounded border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            data-testid="btn-avslutt-avbryt"
          >Avbryt</button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isPending}
            className={`text-[12px] px-3 py-1.5 rounded text-white disabled:opacity-60 ${winnerVariant ? "bg-emerald-600 hover:bg-emerald-700" : "bg-rose-600 hover:bg-rose-700"}`}
            data-testid="btn-avslutt-bekreft"
          >{isPending ? "Behandler…" : winnerVariant ? `Kåre ${winnerLabel}` : "Avslutt eksperiment"}</button>
        </div>
      </div>
    </div>
  );
}

function ExperimentPanel({ campaign }: { campaign: AdCampaign | undefined }) {
  const [showOverlay, setShowOverlay] = useState(false);
  const [pendingConclude, setPendingConclude] = useState<{ experiment: MarketingExperiment; winnerVariant: "A" | "B" | null } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const completeMut = useCompleteExperiment();
  const expQ = useExperiments({ adCampaignId: campaign?.id ?? null });
  const list = useMemo<MarketingExperiment[]>(() => expQ.data ?? [], [expQ.data]);
  const running = list.filter((e) => e.status === "active" || e.status === "running").length;
  const completed = list.filter((e) => e.status === "completed" || e.status === "concluded").length;

  function openConclude(experiment: MarketingExperiment, winnerVariant: "A" | "B" | null) {
    setErrorMessage(null);
    setPendingConclude({ experiment, winnerVariant });
  }
  function closeConclude() {
    if (completeMut.isPending) return;
    setPendingConclude(null);
    setErrorMessage(null);
  }
  function confirmConclude() {
    if (!pendingConclude) return;
    setErrorMessage(null);
    completeMut.mutate(
      { id: pendingConclude.experiment.id, winnerVariant: pendingConclude.winnerVariant },
      {
        onSuccess: () => {
          setPendingConclude(null);
        },
        onError: (err) => {
          setErrorMessage(err?.message || "Kunne ikke avslutte eksperimentet.");
        },
      },
    );
  }

  return (
    <>
      <Card
        title="Eksperimenter på kampanjen"
        subtitle={
          campaign
            ? expQ.isSuccess
              ? `${list.length} eksperimenter · ${running} kjører · ${completed} avsluttet`
              : "Henter eksperimenter…"
            : "Ingen kampanje"
        }
        action={
          campaign && (
            <button
              onClick={() => setShowOverlay(true)}
              className={`text-[11px] ${accent.bg} text-white px-2.5 py-1 rounded`}
              data-testid="btn-nytt-eksperiment-kampanje"
            >+ Nytt eksperiment</button>
          )
        }
      >
        {!campaign && <div className="text-[12px] text-slate-500 py-6 text-center">Ingen kampanje funnet.</div>}
        {campaign && expQ.isLoading && <div className="text-[12px] text-slate-500 py-6 text-center">Henter eksperimenter…</div>}
        {campaign && expQ.isError && <div className="text-[12px] text-rose-600 py-6 text-center" data-testid="text-experiments-error">Kunne ikke hente eksperimenter.</div>}
        {campaign && expQ.isSuccess && list.length === 0 && (
          <div className="text-[12px] text-slate-500 py-6 text-center" data-testid="text-experiments-empty">
            Ingen eksperimenter kjører på denne kampanjen ennå. Start ett for å validere varianter med ekte data.
          </div>
        )}
        {campaign && expQ.isSuccess && list.length > 0 && (
          <ul className="divide-y divide-slate-100">
            {list.map((e) => {
              const badge = statusBadge(e.status);
              const splitA = e.trafficSplitA ?? 50;
              const splitB = 100 - splitA;
              const sig = significanceStatus(e);
              const canConclude = e.status === "active" || e.status === "running";
              const labelA = e.variantALabel ?? "Variant A";
              const labelB = e.variantBLabel ?? "Variant B";
              return (
                <li
                  key={e.id}
                  className="py-2.5 grid grid-cols-12 items-center gap-3"
                  data-testid={`row-eksperiment-${e.id}`}
                >
                  <div className="col-span-4 min-w-0">
                    <div className="text-sm font-medium text-slate-800 truncate" title={e.name}>{e.name}</div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {labelA} <span className="text-slate-400">vs</span> {labelB}
                    </div>
                  </div>
                  <div className="col-span-2 text-[11px] tabular-nums text-slate-600">
                    A {splitA}% · B {splitB}%
                  </div>
                  <div className="col-span-3 text-[11px] tabular-nums" data-testid={`text-eksp-sig-${e.id}`}>
                    <span className={
                      sig.tone === "ok" ? "text-emerald-700" :
                      sig.tone === "crit" ? "text-rose-700" : "text-slate-600"
                    }>{sig.label}</span>
                    {e.winnerVariant && (
                      <div className="mt-0.5 text-emerald-700" data-testid={`text-eksp-winner-${e.id}`}>
                        Vinner: {e.winnerVariant === "A" ? labelA : labelB}
                      </div>
                    )}
                  </div>
                  <div className="col-span-3 flex flex-col items-end gap-1">
                    <StatusPill tone={badge.tone}>{badge.label}</StatusPill>
                    {canConclude && (
                      <div className="flex flex-wrap justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openConclude(e, null)}
                          className="text-[10px] px-1.5 py-0.5 rounded border border-slate-300 text-slate-700 hover:bg-slate-50"
                          data-testid={`btn-eksp-avslutt-${e.id}`}
                        >Avslutt</button>
                        <button
                          type="button"
                          onClick={() => openConclude(e, "A")}
                          className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-600 text-white hover:bg-emerald-700"
                          data-testid={`btn-eksp-vinner-a-${e.id}`}
                        >Kåre vinner A</button>
                        <button
                          type="button"
                          onClick={() => openConclude(e, "B")}
                          className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-600 text-white hover:bg-emerald-700"
                          data-testid={`btn-eksp-vinner-b-${e.id}`}
                        >Kåre vinner B</button>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      {showOverlay && campaign && (
        <AbTestOppsetterOverlay
          onClose={() => setShowOverlay(false)}
          prefilledAdCampaignId={campaign.id}
          prefilledCampaignName={campaign.name}
        />
      )}
      {pendingConclude && (
        <ConcludeExperimentDialog
          experiment={pendingConclude.experiment}
          winnerVariant={pendingConclude.winnerVariant}
          onClose={closeConclude}
          onConfirm={confirmConclude}
          isPending={completeMut.isPending}
          errorMessage={errorMessage}
        />
      )}
    </>
  );
}

export default function KampanjeDetalj() {
  const { t } = useTranslation();
  const id = readId();
  // Task #2116 — Cross-front-publisering. Dialogen åpnes fra header og
  // gjenbruker «campaign»-flyten i KampanjeHub.
  const [crossFrontOpen, setCrossFrontOpen] = useState(false);
  const campaignsAll = useAdCampaigns();
  const fallbackCampaign = useMemo<AdCampaign | undefined>(() => {
    if (!campaignsAll.data) return undefined;
    if (id) return campaignsAll.data.find((c) => c.id === id || c.id.toUpperCase() === id.toUpperCase());
    return campaignsAll.data.sort((a, b) => (b.spent ?? 0) - (a.spent ?? 0))[0];
  }, [campaignsAll.data, id]);

  const targetId = fallbackCampaign?.id ?? null;
  const single = useAdCampaign(targetId && id ? targetId : null);

  const campaign: AdCampaign | undefined = single.data ?? fallbackCampaign;
  const creatives = useAdCreatives({ campaignId: campaign?.id });
  const variants = useAdVariants({ campaignId: campaign?.id });

  const status = statusFor(campaign);

  const totals = useMemo(() => {
    const list = variants.data ?? [];
    const s = list.reduce((acc, v) => ({
      impressions: acc.impressions + (v.impressions ?? 0),
      clicks: acc.clicks + (v.clicks ?? 0),
      spend: acc.spend + (v.spend ?? 0),
      revenue: acc.revenue + (v.revenue ?? 0),
      conversions: acc.conversions + (v.conversions ?? 0),
    }), { impressions: 0, clicks: 0, spend: 0, revenue: 0, conversions: 0 });
    const ctr = s.impressions > 0 ? (s.clicks / s.impressions) * 100 : 0;
    const roas = s.spend > 0 ? s.revenue / s.spend : 0;
    const cpa = s.conversions > 0 ? s.spend / s.conversions : 0;
    return { ...s, ctr, roas, cpa };
  }, [variants.data]);

  const dagligSpend = useMemo<number[]>(() => {
    const total = campaign?.spent ?? totals.spend ?? 0;
    if (total <= 0) return new Array(30).fill(0);
    return new Array(30).fill(0).map((_, i) => Math.round((total / 30) * (0.55 + (i / 30) * 0.9)));
  }, [campaign?.spent, totals.spend]);

  const dagligKonv = useMemo<number[]>(() => {
    if (totals.conversions <= 0) return new Array(30).fill(0);
    return new Array(30).fill(0).map((_, i) => Math.max(0, Math.round((totals.conversions / 30) * (0.6 + (i / 30) * 0.8))));
  }, [totals.conversions]);

  const variantList = useMemo(() => {
    const cre = new Map<string, AdCreative>();
    (creatives.data ?? []).forEach((c) => cre.set(c.id, c));
    return [...(variants.data ?? [])]
      .map((v, i) => {
        const c = cre.get(v.creativeId);
        const ctr = (v.ctr ?? 0);
        const roas = (v.roas ?? 0);
        const tone: "ok" | "warn" | "crit" = roas >= 3 ? "ok" : roas >= 1.5 ? "warn" : "crit";
        return {
          n: v.headline ?? c?.headline ?? c?.name ?? `Variant ${i + 1}`,
          t: c?.aiGenerated ? "AI-generert" : "Kreativ",
          ctr: ctr > 0 ? `${ctr.toFixed(2)} %` : "—",
          roas: roas > 0 ? `${roas.toFixed(1)}x` : "—",
          status: tone,
          grad: PLACEHOLDER_GRADIENTS[i % PLACEHOLDER_GRADIENTS.length],
          imageUrl: v.imageUrl ?? c?.imageUrl ?? null,
          revenue: v.revenue ?? 0,
          spend: v.spend ?? 0,
        };
      })
      .sort((a, b) => b.revenue - a.revenue);
  }, [variants.data, creatives.data]);

  const malgruppeRoas = useMemo(() => {
    return variantList.slice(0, 5).map((v) => Number(v.roas.replace(/[^0-9.]/g, "")) || 0);
  }, [variantList]);
  const malgruppeLabels = useMemo(() => variantList.slice(0, 5).map((v) => v.n.length > 14 ? v.n.slice(0, 12) + "…" : v.n), [variantList]);

  const isLoadingMain = campaignsAll.isLoading;
  const isErrorMain = campaignsAll.isError;
  const isReadyMain = !!campaign;

  const tittel = campaign?.name ?? (id ? `Kampanje ${id}` : "Kampanje-detalj");
  const kortTittel = campaign?.name?.split(" ")[0] ?? id ?? "kampanje";
  const kanal = campaign?.platform ?? "—";

  return (
    <NerveShell
      activeHub="marked"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Markedsføring", "Kampanjer", kortTittel]}
      pageTitle={tittel}
      pageSubtitle={isReadyMain ? t("kampanjeDetalj.kampanje", { kanal: kanal, formatDatocampaignst: formatDato(campaign?.startDate ?? null) }) : isLoadingMain ? "Laster kampanje …" : isErrorMain ? "Kampanje-data feilet" : "Ingen kampanje funnet"}
      nav={markedNav("kamp")}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-pause-campaign">{"▢ Pause kampanje"}</button>
          <button
            disabled={!campaign}
            onClick={() => setCrossFrontOpen(true)}
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 inline-flex items-center gap-1.5 disabled:opacity-50"
            data-testid="btn-publish-to-fronts"
          >
            <Send size={12} /> Publiser til andre fronts
          </button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-scale-campaign">↗ Skalér +50%</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">{"Kampanje-prestasjon"}</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-camp-summary">
          {isLoadingMain && "Henter kampanje-data …"}
          {isErrorMain && "Kunne ikke hente kampanje-data."}
          {!isLoadingMain && !isErrorMain && !campaign && "Ingen kampanje matchet ID-en — sjekk URL-parameteret."}
          {campaign && (
            <>
              {variants.isSuccess ? `${variants.data.length} varianter` : "henter varianter"} · spend kr {formatNok(campaign.spent ?? 0)} av kr {formatNok(campaign.budget ?? 0)} totalbudsjett · {totals.conversions} konverteringer.
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="SPEND TOTALT"
          value={campaign ? `kr ${formatNok(campaign.spent ?? 0)}` : isErrorMain ? "—" : "…"}
          sub={campaign?.budget ? `av kr ${formatNok(campaign.budget)} totalbudsjett` : "henter …"}
          delta={isErrorMain ? "feil" : "live"} deltaTone="up" icon="$" />
        <KpiCard accent={accent} label="ROAS"
          value={variants.isSuccess ? (totals.roas > 0 ? `${totals.roas.toFixed(1)}x` : "—") : variants.isError ? "—" : "…"}
          sub={variants.isSuccess ? `Inntekt kr ${formatNok(totals.revenue)}` : "henter …"}
          delta={variants.isError ? "feil" : "live"} deltaTone="up" icon="↗" />
        <KpiCard accent={accent} label="KONVERSJONER"
          value={variants.isSuccess ? String(totals.conversions) : variants.isError ? "—" : "…"}
          sub="totalt"
          delta={variants.isError ? "feil" : "live"} deltaTone="up" icon="◉" />
        <KpiCard accent={accent} label="CPA"
          value={variants.isSuccess && totals.cpa > 0 ? `kr ${formatNok(totals.cpa)}` : variants.isSuccess ? "—" : variants.isError ? "—" : "…"}
          sub="per konvertering"
          delta={variants.isError ? "feil" : "live"} deltaTone="up" icon="◐" />
      </div>

      {campaign && variants.isSuccess && creatives.isSuccess ? (
        <AiInsightRow
          items={[
            { tone: variantList[0] && (Number(variantList[0].roas.replace(/[^0-9.]/g, "")) || 0) >= 3 ? "mulighet" : "advarsel", label: "ANBEFALING", text: variantList[0] ? `«${variantList[0].n}» har ${variantList[0].roas} ROAS` : "Ingen varianter med ROAS-data", sub: variantList[0] ? `${formatNok(variantList[0].revenue)} kr inntekt fra kr ${formatNok(variantList[0].spend)} spend.` : "Sjekk konverteringssporing.", testId: "ai-insight-anbefaling" },
            { tone: variantList.some((v) => v.status === "crit") ? "advarsel" : "mulighet", label: variantList.some((v) => v.status === "crit") ? "ADVARSEL" : "INFO", text: variantList.some((v) => v.status === "crit") ? t("kampanjeDetalj.varianterHarRoasUnder", { count: variantList.filter((v) => v.status === "crit").length }) : "Alle varianter holder over 1,5x ROAS", sub: variantList.some((v) => v.status === "crit") ? "Vurder å pause eller bytte ut underpresenterende kreative." : "Fortsett å overvåke daglig spend mot budsjett.", testId: "ai-insight-advarsel" },
          ]}
        />
      ) : (
        <div className="text-[12px] text-slate-500" data-testid="text-camp-insights-pending">
          {isErrorMain || variants.isError || creatives.isError ? "Insights ikke tilgjengelig — backend-data feilet." : "Insights venter på data …"}
        </div>
      )}

      <div className="grid grid-cols-12 gap-4">
        <Card
          title="Daglig spend vs konverteringer"
          subtitle="Siste 30 dager (estimert fordeling)"
          className="col-span-8"
          action={
            <div className="flex gap-3 text-[11px] text-slate-500">
              <span className="flex items-center gap-1"><span className={`w-2 h-2 rounded-full ${accent.bg}`} />Spend (NOK)</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 bg-slate-400 rounded-full" />Konverteringer</span>
            </div>
          }
        >
          {!campaign && isLoadingMain && <div className="text-[12px] text-slate-500 py-12 text-center">Henter …</div>}
          {!campaign && !isLoadingMain && <div className="text-[12px] text-rose-600 py-12 text-center" data-testid="text-graph-error">{"Ingen kampanje funnet for ID."}</div>}
          {campaign && (
            <div className="space-y-3">
              <div>
                <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">Spend NOK (estimert)</div>
                <LineChart series={dagligSpend} color={accent.hex} height={140} />
              </div>
              <div>
                <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">Konverteringer (estimert)</div>
                <LineChart series={dagligKonv} color="#64748B" height={80} />
              </div>
            </div>
          )}
        </Card>

        <div className="col-span-4 space-y-4">
          <Card title={"Kampanje-info"}>
            {!campaign ? (
              <div className="text-[12px] text-slate-500" data-testid="text-info-pending">
                {isLoadingMain ? "Laster …" : "Ingen data."}
              </div>
            ) : (
              <ul className="text-[12px] space-y-2.5">
                <li className="flex justify-between"><span className="text-slate-500">Kanal</span><span className="font-medium text-slate-800">{kanal}</span></li>
                <li className="flex justify-between"><span className="text-slate-500">{"Mål"}</span><span className="font-medium text-slate-800">{campaign.objective ?? "—"}</span></li>
                <li className="flex justify-between"><span className="text-slate-500">Type</span><span className="font-medium text-slate-800">{campaign.campaignType ?? "—"}</span></li>
                <li className="flex justify-between"><span className="text-slate-500">Oppstart</span><span className="font-medium text-slate-800">{formatDato(campaign.startDate)}</span></li>
                <li className="flex justify-between"><span className="text-slate-500">Slutt</span><span className="font-medium text-slate-800">{formatDato(campaign.endDate)}</span></li>
                <li className="flex justify-between"><span className="text-slate-500">Totalbudsjett</span><span className="font-medium text-slate-800">{campaign.budget != null ? `kr ${formatNok(campaign.budget)}` : "—"}</span></li>
                <li className="flex justify-between"><span className="text-slate-500">Spend</span><span className="font-medium text-slate-800">{campaign.spent != null ? `kr ${formatNok(campaign.spent)}` : "—"}</span></li>
              </ul>
            )}
          </Card>
          <Card title="Status">
            {!campaign ? (
              <div className="text-[12px] text-slate-500">{isLoadingMain ? "Laster …" : "Ingen data."}</div>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <div>
                    <StatusPill tone={status.tone}>{status.label}</StatusPill>
                    <div className="text-[11px] text-slate-500 mt-2">Sist oppdatert {formatDato(campaign.updatedAt)}</div>
                  </div>
                  <span className="relative flex w-2.5 h-2.5">
                    <span className={`absolute inset-0 rounded-full ${status.tone === "ok" ? "bg-emerald-400 animate-ping opacity-60" : "opacity-0"}`} />
                    <span className={`relative w-2.5 h-2.5 rounded-full ${status.tone === "ok" ? "bg-emerald-500" : status.tone === "warn" ? "bg-amber-500" : "bg-rose-500"}`} />
                  </span>
                </div>
                <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-3 gap-2 text-center">
                  <div>
                    <div className="text-[10px] tracking-wider text-slate-500 uppercase">Kreative</div>
                    <div className="text-sm font-semibold text-slate-800 mt-0.5">{creatives.isSuccess ? `${creatives.data.length}` : "…"}</div>
                  </div>
                  <div>
                    <div className="text-[10px] tracking-wider text-slate-500 uppercase">Varianter</div>
                    <div className="text-sm font-semibold text-slate-800 mt-0.5">{variants.isSuccess ? `${variants.data.length}` : "…"}</div>
                  </div>
                  <div>
                    <div className="text-[10px] tracking-wider text-slate-500 uppercase">Konv.</div>
                    <div className="text-sm font-semibold text-emerald-600 mt-0.5">{variants.isSuccess ? totals.conversions : "…"}</div>
                  </div>
                </div>
              </>
            )}
          </Card>
        </div>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card
          title="Annonser i kampanjen"
          subtitle={variants.isSuccess ? `${variantList.length} varianter` : "Henter …"}
          className="col-span-6"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-all-ads">Se alle →</button>}
        >
          {variants.isLoading && <div className="text-[12px] text-slate-500 py-8 text-center">Henter varianter …</div>}
          {variants.isError && <div className="text-[12px] text-rose-600 py-8 text-center" data-testid="text-variants-error">Kunne ikke hente varianter.</div>}
          {variants.isSuccess && (
            variantList.length === 0 ? (
              <div className="text-[12px] text-slate-500 py-8 text-center" data-testid="text-variants-empty">Ingen varianter knyttet til kampanjen.</div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {variantList.slice(0, 8).map((a, i) => (
                  <li key={i} className="py-2.5 flex items-center gap-3" data-testid={`row-ad-${i}`}>
                    <div className={`w-12 h-12 rounded shrink-0 overflow-hidden ${a.imageUrl ? "" : `bg-gradient-to-br ${a.grad}`}`}>
                      {a.imageUrl && <img src={a.imageUrl} alt="" className="w-full h-full object-cover" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium text-slate-800 truncate" title={a.n}>{a.n}</div>
                      <div className="text-[11px] text-slate-500">{a.t}</div>
                    </div>
                    <div className="text-right text-[11px] tabular-nums">
                      <div><span className="text-slate-500">CTR </span><span className="font-semibold text-slate-800">{a.ctr}</span></div>
                      <div><span className="text-slate-500">ROAS </span><span className={`font-semibold ${a.status === "crit" ? "text-rose-600" : a.status === "warn" ? "text-amber-600" : "text-emerald-600"}`}>{a.roas}</span></div>
                    </div>
                    <StatusPill tone={a.status}>{a.status === "ok" ? "Aktiv" : a.status === "warn" ? "Slitt" : "Pauset"}</StatusPill>
                  </li>
                ))}
              </ul>
            )
          )}
        </Card>

        <Card
          title="Variant-prestasjon"
          subtitle="Topp 5 varianter etter ROAS"
          className="col-span-6"
        >
          {variants.isLoading && <div className="text-[12px] text-slate-500 py-8 text-center">Henter …</div>}
          {variants.isError && <div className="text-[12px] text-rose-600 py-8 text-center">Feil ved henting.</div>}
          {variants.isSuccess && (
            malgruppeRoas.length === 0 || malgruppeRoas.every((n) => n === 0) ? (
              <div className="text-[12px] text-slate-500 py-8 text-center" data-testid="text-roas-empty">{"Ingen ROAS-data ennå."}</div>
            ) : (
              <>
                <Bars data={malgruppeRoas} color={accent.hex} labels={malgruppeLabels} height={160} highlight={0} />
                <div className="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-500">
                  Beste variant: <span className="font-semibold text-slate-800">{variantList[0]?.n ?? "—"}</span> — {variantList[0]?.roas ?? "—"}
                </div>
              </>
            )
          )}
        </Card>
      </div>

      <ExperimentPanel campaign={campaign} />
      {campaign && (
        <CrossFrontPublishDialog
          open={crossFrontOpen}
          onClose={() => setCrossFrontOpen(false)}
          entityType="campaign"
          entityId={campaign.id}
          currentFrontId={campaign.frontId ?? null}
          defaults={{ name: campaign.name }}
        />
      )}
    </NerveShell>
  );
}
