import { useCallback, useMemo, useState } from "react";
import { NerveShell, KpiCard, AiInsightRow, Card, Bars, StatusPill, ACCENTS, markedNav } from "../shared/_shell";
import { KampanjeDetaljDrawerOverlay, KampanjeRecord } from "./KampanjeDetaljDrawer";
import { useOverlayParam } from "../shared/useOverlayParam";
import { formatNok, useAdCampaigns, useAdCreatives, useAdVariants, usePublishAdCreative, usePauseAdCreative, useResumeAdCreative, useRefreshAdCreativeStatus, useAdReviewHistory, type AdCreative, type AdVariant, type AdCampaign } from "@/hooks/useAdminApi";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { AdminEmptyState } from "../shared/_states";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.pink;

const PLATFORM_TAG: Record<string, string> = {
  meta:      "bg-blue-100 text-blue-700",
  facebook:  "bg-blue-100 text-blue-700",
  instagram: "bg-pink-100 text-pink-700",
  google:    "bg-amber-100 text-amber-700",
  tiktok:    "bg-stone-200 text-stone-800",
  email:     "bg-emerald-100 text-emerald-700",
  sms:       "bg-violet-100 text-violet-700",
};

const FORMAT_TAG: Record<string, string> = {
  image:    "bg-amber-100 text-amber-700",
  carousel: "bg-rose-100 text-rose-700",
  video:    "bg-violet-100 text-violet-700",
  story:    "bg-pink-100 text-pink-700",
};

const PLACEHOLDER_GRADIENTS = [
  "from-amber-200 to-orange-400",
  "from-rose-200 to-pink-400",
  "from-yellow-200 to-amber-400",
  "from-fuchsia-200 to-purple-400",
  "from-pink-200 to-rose-400",
  "from-orange-200 to-red-400",
  "from-lime-200 to-emerald-400",
  "from-cyan-200 to-blue-400",
];

function gradientFor(idx: number) {
  return PLACEHOLDER_GRADIENTS[idx % PLACEHOLDER_GRADIENTS.length];
}

function statusFromVariant(v: AdVariant | undefined): { tone: "ok" | "warn" | "crit"; label: string } {
  if (!v) return { tone: "warn", label: "Ingen ytelse" };
  if (v.status === "paused" || v.status === "stopped") return { tone: "crit", label: "Pauset" };
  const ctr = v.ctr ?? 0;
  if (ctr < 1 && (v.impressions ?? 0) > 1000) return { tone: "warn", label: "Slitt" };
  return { tone: "ok", label: "Aktiv" };
}

function platformTag(p: string) {
  return PLATFORM_TAG[(p || "").toLowerCase()] ?? "bg-slate-100 text-slate-700";
}

export default function Annonser() {
  const { t } = useTranslation();
  const creatives = useAdCreatives();
  const variants = useAdVariants();
  const campaigns = useAdCampaigns();

  const campaignById = useMemo(() => {
    const map = new Map<string, AdCampaign>();
    (campaigns.data ?? []).forEach((c) => map.set(c.id, c));
    return map;
  }, [campaigns.data]);

  const variantsByCreative = useMemo(() => {
    const map = new Map<string, AdVariant[]>();
    (variants.data ?? []).forEach((v) => {
      const arr = map.get(v.creativeId) ?? [];
      arr.push(v);
      map.set(v.creativeId, arr);
    });
    return map;
  }, [variants.data]);

  const enriched = useMemo(() => {
    return (creatives.data ?? []).map((c) => {
      const list = variantsByCreative.get(c.id) ?? [];
      const totals = list.reduce(
        (acc, v) => ({
          impressions: acc.impressions + (v.impressions ?? 0),
          clicks: acc.clicks + (v.clicks ?? 0),
          spend: acc.spend + (v.spend ?? 0),
          revenue: acc.revenue + (v.revenue ?? 0),
          conversions: acc.conversions + (v.conversions ?? 0),
        }),
        { impressions: 0, clicks: 0, spend: 0, revenue: 0, conversions: 0 },
      );
      const ctr = totals.impressions > 0 ? (totals.clicks / totals.impressions) * 100 : 0;
      const roas = totals.spend > 0 ? totals.revenue / totals.spend : 0;
      const tone = statusFromVariant(list[0]);
      return { creative: c, totals, ctr, roas, list, tone };
    });
  }, [creatives.data, variantsByCreative]);

  const sliterende = useMemo(() => enriched.filter((e) => e.tone.tone === "warn" || (e.ctr > 0 && e.ctr < 1.5)).slice(0, 5), [enriched]);
  const toppRoas = useMemo(() => [...enriched].filter((e) => e.roas > 0).sort((a, b) => b.roas - a.roas).slice(0, 8), [enriched]);

  const [filterFormat, setFilterFormat] = useState<string>("Alle");
  const [filterKanal, setFilterKanal] = useState<string>("Alle");

  const filtrert = useMemo(() => {
    return enriched.filter((e) => {
      const camp = campaignById.get(e.creative.campaignId);
      const kanal = camp?.platform ?? "—";
      if (filterKanal !== "Alle" && kanal !== filterKanal) return false;
      if (filterFormat !== "Alle" && (camp?.campaignType ?? "—") !== filterFormat) return false;
      return true;
    });
  }, [enriched, campaignById, filterFormat, filterKanal]);

  const tilgjPlatformer = useMemo(() => Array.from(new Set((campaigns.data ?? []).map((c) => c.platform))).filter(Boolean), [campaigns.data]);
  const tilgjFormater = useMemo(() => Array.from(new Set((campaigns.data ?? []).map((c) => c.campaignType ?? "—"))).filter(Boolean), [campaigns.data]);

  const totals = useMemo(() => {
    const all = enriched.flatMap((e) => e.list);
    const s = all.reduce((acc, v) => ({
      impressions: acc.impressions + (v.impressions ?? 0),
      clicks: acc.clicks + (v.clicks ?? 0),
      spend: acc.spend + (v.spend ?? 0),
      revenue: acc.revenue + (v.revenue ?? 0),
    }), { impressions: 0, clicks: 0, spend: 0, revenue: 0 });
    return {
      ...s,
      ctr: s.impressions > 0 ? (s.clicks / s.impressions) * 100 : 0,
      kostnadPerCreative: enriched.length > 0 ? s.spend / enriched.length : 0,
      sliterAntall: sliterende.length,
    };
  }, [enriched, sliterende]);

  const resolveKampanje = useCallback((id: string): KampanjeRecord | null => {
    const c = campaignById.get(id);
    if (!c) return null;
    return { kode: c.id, navn: c.name, kanal: c.platform };
  }, [campaignById]);
  const [valgtKampanje, setValgtKampanje] = useOverlayParam<KampanjeRecord>("kampanje", resolveKampanje);

  const isLoading = creatives.isLoading || variants.isLoading || campaigns.isLoading;
  const isError = creatives.isError || variants.isError || campaigns.isError;
  const isReady = creatives.isSuccess && variants.isSuccess && campaigns.isSuccess;

  return (
    <>
    <NerveShell
      activeHub="marked"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Markedsføring", "Annonser"]}
      pageTitle="Annonser"
      pageSubtitle={"Annonse-bibliotek på tvers av plattformer"}
      nav={markedNav("ann")}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-upload-creative">↥ Last opp annonse</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-ai-generate-batch">◇ AI-generer batch</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Annonser — alle aktive</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-ads-summary">
          {isLoading && "Laster annonser …"}
          {isError && "Kunne ikke hente annonse-data."}
          {isReady && (
            <>
              {t("annonser.enrichedLength", { count: enriched.length, platforms: tilgjPlatformer.length })}
              {t("annonser.snittCtr", { ctr: totals.ctr.toFixed(2) })}
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label={"AKTIVE KREATIVE"}
          value={isReady ? String(enriched.length) : isError ? "—" : "…"}
          sub={isReady ? `${tilgjPlatformer.length} plattformer` : "henter …"}
          delta={isError ? "feil" : "live"} deltaTone={isError ? "down" : "up"} icon="★" />
        <KpiCard accent={accent} label="SLITER (CTR < 1,5 %)"
          value={isReady ? String(totals.sliterAntall) : isError ? "—" : "…"}
          sub={"trenger ny variant"}
          delta={isError ? "feil" : "live"} deltaTone={totals.sliterAntall > 0 ? "down" : "up"} icon="!" />
        <KpiCard accent={accent} label="GJ.SNITT-CTR"
          value={isReady ? `${totals.ctr.toFixed(2)} %` : isError ? "—" : "…"}
          sub={isReady ? `${formatNok(totals.impressions)} visninger` : "henter …"}
          delta={isError ? "feil" : "live"} deltaTone="neutral" icon="◎" />
        <KpiCard accent={accent} label="SPEND-PER-CREATIVE"
          value={isReady ? `kr ${formatNok(totals.kostnadPerCreative)}` : isError ? "—" : "…"}
          sub={isReady ? `total kr ${formatNok(totals.spend)}` : "henter …"}
          delta={isError ? "feil" : "live"} deltaTone="up" icon="$" />
      </div>

      {isReady ? (
        <AiInsightRow
          items={[
            { tone: totals.sliterAntall > 0 ? "advarsel" : "mulighet", label: totals.sliterAntall > 0 ? "ADVARSEL" : "INFO", text: totals.sliterAntall > 0 ? t("annonser.sliterAntall", { count: totals.sliterAntall }) : "Ingen annonser med kritisk lav CTR akkurat nå", sub: totals.sliterAntall > 0 ? "Generer nye varianter via AI-creative-studio." : "Fortsett å overvåke frekvens og frekvens-tretthet." },
            { tone: toppRoas[0] ? "mulighet" : "kritisk", label: "ANBEFALING", text: toppRoas[0] ? t("annonser.toppRoas", { name: toppRoas[0].creative.name, roas: toppRoas[0].roas.toFixed(1) }) : "Ingen ROAS-data registrert ennå", sub: toppRoas[0] ? t("annonser.toppRoasTotals", { revenue: formatNok(toppRoas[0].totals.revenue), spend: formatNok(toppRoas[0].totals.spend) }) : "Sørg for at konverterings-pixel er aktiv." },
          ]}
        />
      ) : (
        <div className="text-[12px] text-slate-500" data-testid="text-ads-insights-pending">
          {isError ? "Insights ikke tilgjengelig — annonse-data feilet." : "Insights venter på annonse-data …"}
        </div>
      )}

      <div className="grid grid-cols-12 gap-4">
      <Card
        title="Annonse-bibliotek"
        subtitle={isReady ? `${filtrert.length} av ${enriched.length} vist` : "Henter …"}
        className="col-span-12"
        action={
          <div className="flex items-center gap-2">
            <div className="relative">
              <input
                type="text"
                placeholder={"Søk annonser…"}
                className="text-[12px] border border-slate-200 rounded-md pl-7 pr-3 py-1.5 w-48 focus:outline-none focus:ring-1 focus:ring-pink-500"
                data-testid="input-search-creatives"
              />
              <span className="absolute left-2 top-1.5 text-slate-400 text-[11px]">⌕</span>
            </div>
          </div>
        }
      >
        {isReady && (
          <div className="flex flex-wrap gap-3 mb-4">
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] tracking-wider text-slate-500 uppercase mr-1">Format</span>
              {(["Alle", ...tilgjFormater] as string[]).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilterFormat(f)}
                  className={`text-[11px] px-2.5 py-1 rounded-full border ${filterFormat === f ? `${accent.soft} ${accent.text} border-transparent font-semibold` : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                  data-testid={`chip-format-${f.toLowerCase()}`}
                >
                  {f}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] tracking-wider text-slate-500 uppercase mr-1">Kanal</span>
              {(["Alle", ...tilgjPlatformer] as string[]).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilterKanal(f)}
                  className={`text-[11px] px-2.5 py-1 rounded-full border ${filterKanal === f ? `${accent.soft} ${accent.text} border-transparent font-semibold` : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                  data-testid={`chip-kanal-${f.toLowerCase()}`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>
        )}

        {isLoading && <div className="text-[12px] text-slate-500 py-12 text-center" data-testid="text-creatives-loading">Henter kreative …</div>}
        {isError && <div className="text-[12px] text-rose-600 py-12 text-center" data-testid="text-creatives-error">Kunne ikke hente kreative.</div>}
        {isReady && (
          filtrert.length === 0 ? (
            <AdminEmptyState />
          ) : (
            <div className="grid grid-cols-4 gap-3">
              {filtrert.map((e, i) => {
                const c: AdCreative = e.creative;
                const camp = campaignById.get(c.campaignId);
                const tone = e.tone;
                const kanal = camp?.platform ?? "—";
                const format = camp?.campaignType ?? "—";
                return (
                  <div key={c.id} className="border border-slate-200 rounded-md overflow-hidden bg-white" data-testid={`card-creative-${i}`}>
                    <div className={`relative aspect-video ${c.imageUrl ? "" : `bg-gradient-to-br ${gradientFor(i)}`}`}>
                      {c.imageUrl ? (
                        <img src={c.imageUrl} alt={c.name} className="absolute inset-0 w-full h-full object-cover" />
                      ) : null}
                      <span className={`absolute top-2 left-2 text-[9px] font-mono tracking-wider px-1.5 py-0.5 rounded ${FORMAT_TAG[(format || "").toLowerCase()] ?? "bg-slate-100 text-slate-700"}`}>{format}</span>
                      <span className={`absolute top-2 right-2 text-[9px] font-mono tracking-wider px-1.5 py-0.5 rounded ${platformTag(kanal)}`}>{kanal}</span>
                    </div>
                    <div className="p-3">
                      <div className="text-[12px] font-semibold text-slate-800 truncate" title={c.name}>{c.name}</div>
                      <button
                        type="button"
                        onClick={() => camp && setValgtKampanje({ kode: camp.id, navn: camp.name, kanal: camp.platform }, camp.id)}
                        className={`text-[10px] ${accent.text} truncate block hover:underline`}
                        data-testid={`link-campaign-${i}`}
                      >
                        {camp?.name ?? "Ukjent kampanje"} →
                      </button>
                      <div className="flex items-center justify-between mt-2">
                        <StatusPill tone={tone.tone}>{tone.label}</StatusPill>
                        <span className="text-[10px] text-slate-500">Vis <span className="font-semibold text-slate-700 tabular-nums">{formatNok(e.totals.impressions)}</span></span>
                      </div>
                      <div className="flex items-center justify-between mt-1.5 text-[11px]">
                        <span><span className="text-slate-500">ROAS </span><span className={`font-semibold tabular-nums ${e.roas <= 1 ? "text-rose-600" : e.roas < 3 ? "text-amber-600" : "text-emerald-600"}`}>{e.roas > 0 ? `${e.roas.toFixed(1)}x` : "—"}</span></span>
                        <span><span className="text-slate-500">CTR </span><span className="font-semibold tabular-nums text-slate-800">{e.ctr > 0 ? `${e.ctr.toFixed(2)} %` : "—"}</span></span>
                      </div>
                      <PublishBlock creative={c} index={i} />
                      <PauseResumeRow creative={c} index={i} />
                      <div className="flex gap-1.5 mt-2">
                        <button className={`flex-1 text-[10px] ${accent.bg} text-white rounded px-2 py-1`} data-testid={`btn-scale-${i}`}>↗ Skalér</button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        )}
      </Card>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Topp-annonser ROAS" subtitle="Sortert etter avkastning" className="col-span-7">
          {isLoading && <div className="text-[12px] text-slate-500 py-8 text-center">Henter …</div>}
          {isError && <div className="text-[12px] text-rose-600 py-8 text-center">Feil ved henting.</div>}
          {isReady && (
            toppRoas.length === 0 ? (
              <div className="text-[12px] text-slate-500 py-8 text-center" data-testid="text-toppads-empty">{"Ingen ROAS-data ennå."}</div>
            ) : (
              <>
                <Bars
                  data={toppRoas.map((e) => Number(e.roas.toFixed(2)))}
                  color={accent.hex}
                  labels={toppRoas.map((e) => e.creative.name.length > 14 ? e.creative.name.slice(0, 12) + "…" : e.creative.name)}
                  height={180}
                  highlight={0}
                />
                <div className="flex justify-between text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">
                  <div>Beste: <span className="font-semibold text-slate-800">{toppRoas[0].creative.name}</span> — {toppRoas[0].roas.toFixed(1)}x</div>
                  <div>Snitt topp {toppRoas.length}: <span className="font-semibold text-slate-800">{(toppRoas.reduce((s, e) => s + e.roas, 0) / toppRoas.length).toFixed(1)}x</span></div>
                </div>
              </>
            )
          )}
        </Card>

        <Card
          title={"Sliter — bør byttes"}
          subtitle="Lav CTR eller pauset"
          className="col-span-5"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-replace-all">Bytt alle →</button>}
        >
          {isLoading && <div className="text-[12px] text-slate-500 py-8 text-center">Henter …</div>}
          {isError && <div className="text-[12px] text-rose-600 py-8 text-center">Feil ved henting.</div>}
          {isReady && (
            sliterende.length === 0 ? (
              <div className="text-[12px] text-slate-500 py-8 text-center" data-testid="text-trotte-empty">{"Ingen slitne annonser akkurat nå."}</div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {sliterende.map((e, i) => (
                  <li key={e.creative.id} className="py-2.5 flex items-center gap-3" data-testid={`row-trott-${i}`}>
                    <div className={`w-12 h-12 rounded shrink-0 overflow-hidden ${e.creative.imageUrl ? "" : `bg-gradient-to-br ${gradientFor(i)}`}`}>
                      {e.creative.imageUrl ? <img src={e.creative.imageUrl} alt="" className="w-full h-full object-cover" /> : null}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[12px] font-medium text-slate-800 truncate">{e.creative.name}</div>
                      <div className="text-[10px] text-slate-500">Vis <span className="font-semibold text-slate-700 tabular-nums">{formatNok(e.totals.impressions)}</span></div>
                    </div>
                    <div className="text-right text-[11px] tabular-nums">
                      <div className="text-slate-500">CTR: <span className="font-semibold text-slate-700">{e.ctr > 0 ? `${e.ctr.toFixed(2)} %` : "—"}</span></div>
                      <div className="text-rose-600">ROAS: <span className="font-semibold">{e.roas > 0 ? `${e.roas.toFixed(1)}x` : "—"}</span></div>
                    </div>
                  </li>
                ))}
              </ul>
            )
          )}
        </Card>
      </div>
    </NerveShell>
    {valgtKampanje && <KampanjeDetaljDrawerOverlay record={valgtKampanje} onClose={() => setValgtKampanje(null)} />}
    </>
  );
}

// Task #2130 — Klikkbar review-status-pill med popover-tidslinje.
// Pillen viser nåværende `publishStatus` med samme tone som før, men er
// nå pakket i en knapp som åpner en popover med audit-loggens
// `ad_creative.review_*`-overganger. Tidslinjen lastes lazy (først ved
// første åpning) for å unngå ekstra HTTP-kall for hver eneste
// annonse i grid'et.
const REVIEW_STATUS_LABELS: Record<string, { label: string; tone: string; icon: string }> = {
  active:         { label: "Aktiv",        tone: "text-emerald-700",                              icon: "●" },
  rejected:       { label: "Avvist",       tone: "text-rose-700",                                 icon: "⚠" },
  pending_review: { label: "Til review",   tone: "text-amber-700",                                icon: "⏳" },
  paused:         { label: "Pauset",       tone: "text-slate-600",                                icon: "⏸" },
  removed:        { label: "Fjernet",      tone: "text-slate-500",                                icon: "✕" },
  published:      { label: "Publisert",    tone: "text-emerald-700",                              icon: "◉" },
};

function formatHistoryAt(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString("nb-NO", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch {
    return iso;
  }
}

function ReviewStatusPill({ creative, index }: { creative: AdCreative; index: number }) {
  const [open, setOpen] = useState(false);
  const history = useAdReviewHistory(creative.id, open);
  const status = creative.publishStatus ?? "";
  const meta = REVIEW_STATUS_LABELS[status] ?? { label: status, tone: "text-slate-700", icon: "●" };
  const platformLabel = creative.externalPlatform?.toUpperCase() ?? "";
  const summary = (() => {
    switch (status) {
      case "active":         return `Aktiv på ${platformLabel} · ID ${creative.externalAdId}`;
      case "rejected":       return `Avvist på ${platformLabel}${creative.publishError ? ` · ${creative.publishError}` : ""}`;
      case "pending_review": return `Til review på ${platformLabel} · ID ${creative.externalAdId}`;
      case "paused":         return `Pauset på ${platformLabel} · ID ${creative.externalAdId}`;
      case "removed":        return `Fjernet på ${platformLabel}`;
      case "published":      return `Publisert ${platformLabel} · ID ${creative.externalAdId}`;
      default:               return `${meta.label} på ${platformLabel}`;
    }
  })();

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={`text-[10px] mb-1.5 ${meta.tone} truncate text-left w-full hover:underline`}
          title={status === "rejected" ? (creative.publishError ?? "Klikk for review-historikk") : "Klikk for review-historikk"}
          data-testid={`btn-review-history-${index}`}
        >
          {meta.icon} {summary}
        </button>
      </PopoverTrigger>
      <PopoverContent className="p-0 w-[340px]" align="start" data-testid={`popover-review-history-${index}`}>
        <div className="px-3 py-2 border-b border-slate-100">
          <div className="flex items-baseline justify-between gap-2">
            <div className="text-[11px] font-semibold text-slate-700">Review-historikk</div>
            <div className="text-[9px] uppercase tracking-wide text-slate-400">Nyeste først</div>
          </div>
          <div className="text-[10px] text-slate-500 truncate">{creative.name}</div>
        </div>
        <div className="max-h-[320px] overflow-y-auto">
          {history.isLoading ? (
            <div className="px-3 py-3 text-[11px] text-slate-500" data-testid={`text-review-history-loading-${index}`}>
              Laster …
            </div>
          ) : history.isError ? (
            <div className="px-3 py-3 text-[11px] text-rose-600" data-testid={`text-review-history-error-${index}`}>
              Klarte ikke å hente historikken.
            </div>
          ) : (history.data?.items ?? []).length === 0 ? (
            <div className="px-3 py-3 text-[11px] text-slate-500" data-testid={`text-review-history-empty-${index}`}>
              Ingen status-overganger logget ennå. Status-sync'en kjører hver 20. minutt.
            </div>
          ) : (
            <ol className="divide-y divide-slate-100">
              {(history.data?.items ?? []).map((it) => {
                const next = it.nextStatus ?? "";
                const m = REVIEW_STATUS_LABELS[next] ?? { label: next || "ukjent", tone: "text-slate-700", icon: "●" };
                return (
                  <li key={it.id} className="px-3 py-2" data-testid={`item-review-history-${index}-${it.id}`}>
                    <div className="flex items-baseline justify-between gap-2">
                      <div className={`text-[11px] font-medium ${m.tone}`}>
                        {m.icon} {m.label}
                        {it.previousStatus && (
                          <span className="ml-1 text-slate-400 font-normal">← {REVIEW_STATUS_LABELS[it.previousStatus]?.label ?? it.previousStatus}</span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-500 whitespace-nowrap">{formatHistoryAt(it.at)}</div>
                    </div>
                    {it.reviewMessage && (
                      <div className="mt-0.5 text-[10px] text-slate-600 break-words" data-testid={`text-review-message-${index}-${it.id}`}>
                        {it.reviewMessage}
                      </div>
                    )}
                    {!it.reviewMessage && it.rawStatus && (
                      <div className="mt-0.5 text-[10px] text-slate-400">Råstatus: {it.rawStatus}</div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

// Task #2113 — Inline-publisering av en intern kreativ til Meta/Google.
// Skjult bak en "Publiser"-knapp så standard-kortet ikke blir støyete.
// Når åpen viser den platform-velger + felt for ekstern kampanje-id og
// ad-set/ad-group-id, og rapporterer status (siste publisering / siste
// feil) inline. Alle feilmeldinger fra adapteren er allerede norske.
// Task #2131 — Manuell "Sjekk status nå"-knapp ved siden av status-pillen.
// Trigger en ad-hoc poll mot Meta/Google så redaktør slipper å vente på
// neste 20-min tikk etter å ha sendt inn en korrigert annonse.
function RefreshStatusButton({ creative, index }: { creative: AdCreative; index: number }) {
  const refresh = useRefreshAdCreativeStatus();
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const onClick = async () => {
    setFeedback(null);
    try {
      const result = await refresh.mutateAsync({ creativeId: creative.id });
      if (result.changed) {
        setFeedback({ ok: true, message: `Oppdatert: ${result.status}` });
      } else {
        setFeedback({ ok: true, message: "Ingen endring" });
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message.replace(/^\d+:\s*/, "") : "Kunne ikke hente status";
      setFeedback({ ok: false, message });
    }
  };

  return (
    <div className="inline-flex items-center gap-1.5">
      <button
        type="button"
        onClick={onClick}
        disabled={refresh.isPending}
        title="Sjekk publiserings-status mot Meta/Google nå"
        className="text-[10px] border border-slate-200 rounded px-1.5 py-0.5 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
        data-testid={`btn-refresh-status-${index}`}
      >
        {refresh.isPending ? "Sjekker …" : "↻ Sjekk nå"}
      </button>
      {feedback && (
        <span
          className={`text-[10px] truncate max-w-[160px] ${feedback.ok ? "text-slate-600" : "text-rose-600"}`}
          title={feedback.message}
          data-testid={`text-refresh-status-result-${index}`}
        >
          {feedback.message}
        </span>
      )}
    </div>
  );
}

function PublishBlock({ creative, index }: { creative: AdCreative; index: number }) {
  const [open, setOpen] = useState(false);
  const [platform, setPlatform] = useState<"meta" | "google">(
    (creative.externalPlatform === "google" ? "google" : "meta") as "meta" | "google",
  );
  const [externalCampaignId, setExternalCampaignId] = useState(creative.externalCampaignId ?? "");
  const [externalAdsetId, setExternalAdsetId] = useState("");
  const [lastResult, setLastResult] = useState<{ ok: boolean; message: string; url?: string | null } | null>(null);
  const publish = usePublishAdCreative();

  const onPublish = async () => {
    setLastResult(null);
    try {
      const result = await publish.mutateAsync({
        creativeId: creative.id,
        platform,
        externalCampaignId: externalCampaignId.trim(),
        externalAdsetId: externalAdsetId.trim() || undefined,
      });
      setLastResult({
        ok: true,
        message: `Publisert (${result.status}) — ID ${result.externalAdId}`,
        url: result.externalUrl,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Publisering feilet";
      setLastResult({ ok: false, message });
    }
  };

  return (
    <div className="mt-3 border-t border-slate-100 pt-2">
      {creative.externalAdId && creative.publishStatus ? (
        // Task #2124 — Review-status fra periodisk Meta/Google-poll.
        // "active"/"paused"/"pending_review"/"rejected"/"removed" kommer
        // fra `ad-publish-status-sync`-jobben; "published" er initial-
        // status fra publisering før første poll har rukket å kjøre.
        // Task #2130 — pillen er klikkbar og åpner en popover med hele
        // tidslinjen av status-overganger fra `audit_logs`.
        // Task #2131 — "Sjekk nå"-knapp ved siden av pillen for ad-hoc
        // re-poll når redaktør har sendt inn en korrigert annonse.
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <div className="flex-1 min-w-0">
            <ReviewStatusPill creative={creative} index={index} />
          </div>
          {creative.publishStatus !== "removed" && <RefreshStatusButton creative={creative} index={index} />}
        </div>
      ) : creative.publishStatus === "failed" && creative.publishError ? (
        <div className="text-[10px] text-rose-600 mb-1.5 truncate" title={creative.publishError} data-testid={`text-publish-error-${index}`}>
          ✕ {creative.publishError}
        </div>
      ) : null}

      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="w-full text-[10px] border border-pink-200 text-pink-700 rounded px-2 py-1 hover:bg-pink-50"
          data-testid={`btn-publish-open-${index}`}
        >
          ↗ Publiser til Meta/Google
        </button>
      ) : (
        <div className="space-y-1.5">
          <div className="flex gap-1.5">
            <select
              value={platform}
              onChange={(e) => setPlatform(e.target.value as "meta" | "google")}
              className="text-[11px] border border-slate-200 rounded px-1.5 py-1 flex-1"
              data-testid={`select-publish-platform-${index}`}
            >
              <option value="meta">Meta</option>
              <option value="google">Google Ads</option>
            </select>
          </div>
          <input
            type="text"
            placeholder="Ekstern kampanje-ID"
            value={externalCampaignId}
            onChange={(e) => setExternalCampaignId(e.target.value)}
            className="w-full text-[11px] border border-slate-200 rounded px-1.5 py-1"
            data-testid={`input-publish-campaign-${index}`}
          />
          <input
            type="text"
            placeholder={platform === "meta" ? "Ad-set-ID" : "Ad-group-ID"}
            value={externalAdsetId}
            onChange={(e) => setExternalAdsetId(e.target.value)}
            className="w-full text-[11px] border border-slate-200 rounded px-1.5 py-1"
            data-testid={`input-publish-adset-${index}`}
          />
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="flex-1 text-[10px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50"
              data-testid={`btn-publish-cancel-${index}`}
            >
              Avbryt
            </button>
            <button
              type="button"
              onClick={onPublish}
              disabled={publish.isPending || !externalCampaignId.trim()}
              className="flex-1 text-[10px] bg-pink-600 text-white rounded px-2 py-1 disabled:opacity-50"
              data-testid={`btn-publish-confirm-${index}`}
            >
              {publish.isPending ? "Publiserer …" : "Publiser"}
            </button>
          </div>
          {lastResult && (
            <div
              className={`text-[10px] ${lastResult.ok ? "text-emerald-700" : "text-rose-600"}`}
              data-testid={`text-publish-result-${index}`}
            >
              {lastResult.message}
              {lastResult.ok && lastResult.url && (
                <>
                  {" · "}
                  <a href={lastResult.url} target="_blank" rel="noreferrer" className="underline" data-testid={`link-published-ad-${index}`}>
                    Åpne i Ads Manager
                  </a>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Task #2125 — Pause / aktivér en publisert annonse direkte fra kortet.
// Knappen er disabled hvis kreativen ikke er publisert ennå (mangler
// ekstern annonse-id), og bytter merkelapp basert på `publishStatus`.
// Feilmeldinger fra plattform-API'en vises inline; suksess gir grønn
// status-tekst som forsvinner ved neste invalidering av lista.
function PauseResumeRow({ creative, index }: { creative: AdCreative; index: number }) {
  const pause = usePauseAdCreative();
  const resume = useResumeAdCreative();
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const isPublished = Boolean(creative.externalAdId && creative.externalPlatform);
  const isPaused = creative.publishStatus === "paused";
  const isPending = pause.isPending || resume.isPending;

  const runMutation = async () => {
    setFeedback(null);
    try {
      if (isPaused) {
        const result = await resume.mutateAsync({ creativeId: creative.id });
        setFeedback({ ok: true, message: `Aktivert (${result.status})` });
      } else {
        const result = await pause.mutateAsync({ creativeId: creative.id });
        setFeedback({ ok: true, message: `Pauset (${result.status})` });
      }
      setConfirmOpen(false);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : (isPaused ? "Aktivering feilet" : "Pause feilet");
      setFeedback({ ok: false, message });
      setConfirmOpen(false);
    }
  };

  const label = isPending
    ? (isPaused ? "Aktiverer …" : "Pauser …")
    : (isPaused ? "▶ Aktivér" : "▢ Pause");
  const title = !isPublished
    ? "Krever at kreativen er publisert til Meta eller Google"
    : (isPaused ? "Aktivér annonsen i Ads Manager" : "Pause annonsen i Ads Manager");

  const platformLabel = (creative.externalPlatform || "ukjent").toString();
  const externalIdLabel = creative.externalAdId || "—";

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => { setFeedback(null); setConfirmOpen(true); }}
        disabled={!isPublished || isPending}
        title={title}
        className="w-full text-[10px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
        data-testid={`btn-pause-${index}`}
      >
        {label}
      </button>
      {feedback && (
        <div
          className={`text-[10px] mt-1 ${feedback.ok ? "text-emerald-700" : "text-rose-600"}`}
          data-testid={`text-pause-result-${index}`}
        >
          {feedback.message}
        </div>
      )}
      {confirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          data-testid={`dialog-pause-confirm-${index}`}
          onClick={() => { if (!isPending) setConfirmOpen(false); }}
        >
          <div
            className="bg-white rounded-lg shadow-xl max-w-sm w-full p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-semibold text-slate-900">
              {isPaused ? "Aktivér annonse?" : "Pause annonse?"}
            </h3>
            <dl className="mt-3 text-[11px] text-slate-700 space-y-1">
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Kreativ</dt>
                <dd className="font-medium text-slate-900 text-right" data-testid={`text-pause-confirm-name-${index}`}>
                  {creative.name}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Plattform</dt>
                <dd className="font-medium text-slate-900 text-right capitalize" data-testid={`text-pause-confirm-platform-${index}`}>
                  {platformLabel}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Annonse-ID</dt>
                <dd className="font-mono text-slate-900 text-right break-all" data-testid={`text-pause-confirm-id-${index}`}>
                  {externalIdLabel}
                </dd>
              </div>
            </dl>
            <p className="mt-3 text-[11px] text-slate-600">
              {isPaused
                ? "Annonsen begynner å levere igjen umiddelbart."
                : "Annonsen slutter å levere umiddelbart i Ads Manager."}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                disabled={isPending}
                className="text-[11px] px-3 py-1.5 rounded border border-slate-200 hover:bg-slate-50 disabled:opacity-50"
                data-testid={`btn-pause-cancel-${index}`}
              >
                Avbryt
              </button>
              <button
                type="button"
                onClick={runMutation}
                disabled={isPending}
                className={`text-[11px] px-3 py-1.5 rounded text-white disabled:opacity-50 ${isPaused ? "bg-emerald-600 hover:bg-emerald-700" : "bg-rose-600 hover:bg-rose-700"}`}
                data-testid={`btn-pause-confirm-${index}`}
              >
                {isPending
                  ? (isPaused ? "Aktiverer …" : "Pauser …")
                  : (isPaused ? "Ja, aktivér" : "Ja, pause")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
