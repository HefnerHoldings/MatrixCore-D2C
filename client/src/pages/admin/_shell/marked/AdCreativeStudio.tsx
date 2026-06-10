import { useCallback, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation, useSearch } from "wouter";
import { NerveShell, KpiCard, AiInsightRow, Card, Bars, StatusPill, ACCENTS, markedNav } from "../shared/_shell";
import { AdVariantDetaljDrawerOverlay, AdVariantRecord } from "./AdVariantDetaljDrawer";
import { AbTestOppsetterOverlay } from "../innhold/AbTestOppsetter";
import { useOverlayParam } from "../shared/useOverlayParam";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import { formatNok, useAdCampaigns, useAdCreatives, useAdVariants, useCreativeProjects, type AdVariant, type AdCampaign, type AdCreative } from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.pink;

const PLACEHOLDER_GRADIENTS = [
  "from-amber-200 to-orange-400",
  "from-yellow-200 to-amber-400",
  "from-rose-200 to-pink-400",
  "from-fuchsia-200 to-purple-400",
  "from-pink-200 to-rose-400",
  "from-orange-200 to-red-400",
  "from-lime-200 to-emerald-400",
  "from-cyan-200 to-blue-400",
  "from-stone-200 to-stone-400",
];

const PLATFORM_TAG: Record<string, string> = {
  meta:      "bg-blue-100 text-blue-700",
  facebook:  "bg-blue-100 text-blue-700",
  instagram: "bg-pink-100 text-pink-700",
  google:    "bg-amber-100 text-amber-700",
  tiktok:    "bg-stone-200 text-stone-800",
  email:     "bg-emerald-100 text-emerald-700",
};

const STATUS_PILL: Record<string, { tone: "ok" | "warn" | "neutral" | "crit"; label: string }> = {
  active:   { tone: "ok",      label: "Aktiv" },
  draft:    { tone: "warn",    label: "Utkast" },
  paused:   { tone: "neutral", label: "Pauset" },
  archived: { tone: "neutral", label: "Arkivert" },
  approved: { tone: "ok",      label: "Godkjent" },
  review:   { tone: "warn",    label: "Til vurdering" },
  in_progress: { tone: "warn", label: "Under arbeid" },
};

export default function AdCreativeStudio() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const variants = useAdVariants();
  const creatives = useAdCreatives();
  const campaigns = useAdCampaigns();
  const projects = useCreativeProjects();

  // Task #2112 — Wire Godkjenn/Forkast på variant-kort til ekte status-mutasjon.
  // PUT /api/admin/ads/variants/:id setter status (approved/archived). Etter
  // suksess invaliderer vi variant-listen så kortet får ny status-pille.
  const variantStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: "approved" | "archived" }) =>
      apiRequest(`/api/admin/ads/variants/${id}`, {
        method: "PUT",
        body: JSON.stringify({ status }),
      }),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/variants"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/creatives"] });
      toast({
        title: vars.status === "approved" ? "Variant godkjent" : "Variant forkastet",
      });
    },
    onError: (e: Error) =>
      toast({ title: "Kunne ikke oppdatere variant", description: e.message, variant: "destructive" }),
  });

  const campaignById = useMemo(() => {
    const m = new Map<string, AdCampaign>();
    (campaigns.data ?? []).forEach((c) => m.set(c.id, c));
    return m;
  }, [campaigns.data]);
  const creativeById = useMemo(() => {
    const m = new Map<string, AdCreative>();
    (creatives.data ?? []).forEach((c) => m.set(c.id, c));
    return m;
  }, [creatives.data]);

  // Task #1049 — Når studio åpnes med ?dna=null filtrerer vi variantene til
  // kun de som mangler creative_dna-kobling. Wouter v3 sin useLocation()
  // returnerer kun pathname, så vi bruker useSearch() for query-stringen.
  const [location, setLocation] = useLocation();
  const search = useSearch();
  const dnaFilter = useMemo(() => {
    return new URLSearchParams(search).get("dna");
  }, [search]);

  // mode=ids returnerer komplett liste over uncovered variantId-er (ingen
  // limit), slik at filteret i studio dekker hele datasettet.
  const uncovered = useQuery<{ variantIds: string[]; count: number }>({
    queryKey: ["/api/creative-intelligence/uncovered-variants", "studio-filter"],
    queryFn: () =>
      apiRequest<{ variantIds: string[]; count: number }>(
        "/api/creative-intelligence/uncovered-variants?mode=ids",
      ),
    enabled: dnaFilter === "null",
  });

  const uncoveredSet = useMemo(() => {
    if (dnaFilter !== "null" || !uncovered.data) return null;
    return new Set(uncovered.data.variantIds);
  }, [dnaFilter, uncovered.data]);

  const sorted = useMemo(() => {
    const base = [...(variants.data ?? [])].sort((a, b) => (b.roas ?? 0) - (a.roas ?? 0));
    if (uncoveredSet) return base.filter((v) => uncoveredSet.has(v.id));
    return base;
  }, [variants.data, uncoveredSet]);

  const clearDnaFilter = useCallback(() => {
    const params = new URLSearchParams(search);
    params.delete("dna");
    const remaining = params.toString();
    setLocation(location + (remaining ? `?${remaining}` : ""));
  }, [location, search, setLocation]);

  const buildVariant = useCallback((v: AdVariant, idx: number): AdVariantRecord => {
    const cre = creativeById.get(v.creativeId);
    const camp = campaignById.get(v.campaignId);
    const raw = (camp?.platform ?? "").toLowerCase();
    const plattform: AdVariantRecord["plattform"] = raw.includes("google") ? "Google" : raw.includes("tiktok") ? "TikTok" : "Meta";
    return {
      id: v.id,
      plattform,
      grad: PLACEHOLDER_GRADIENTS[idx % PLACEHOLDER_GRADIENTS.length],
      overlay: v.headline ?? cre?.headline ?? cre?.name ?? "Ad-variant",
      headline: v.headline ?? cre?.headline ?? cre?.name ?? "—",
      beskrivelse: v.primaryText ?? cre?.primaryText ?? cre?.description ?? "Ingen beskrivelse",
      cta: v.callToAction ?? cre?.callToAction ?? "SHOP_NOW",
      score: v.roas ?? 0,
    };
  }, [creativeById, campaignById]);

  const resolveVariant = useCallback((id: string): AdVariantRecord | null => {
    const list = variants.data ?? [];
    const idx = list.findIndex((v) => v.id === id);
    if (idx < 0) return null;
    return buildVariant(list[idx], idx);
  }, [variants.data, buildVariant]);
  const [valgtVariant, setValgtVariant] = useOverlayParam<AdVariantRecord>("variant", resolveVariant);
  const [visAbTest, setVisAbTest] = useState(false);

  const totals = useMemo(() => {
    const list = variants.data ?? [];
    const ai = list.filter((v) => creativeById.get(v.creativeId)?.aiGenerated).length;
    const aktive = list.filter((v) => v.status === "active").length;
    const totalSpend = list.reduce((s, v) => s + (v.spend ?? 0), 0);
    const snittRoas = list.length > 0 ? list.reduce((s, v) => s + (v.roas ?? 0), 0) / list.length : 0;
    return { ai, aktive, totalSpend, snittRoas, totalt: list.length };
  }, [variants.data, creativeById]);

  const isLoading = variants.isLoading || creatives.isLoading || campaigns.isLoading;
  const isError = variants.isError || creatives.isError || campaigns.isError;
  const isReady = variants.isSuccess && creatives.isSuccess && campaigns.isSuccess;

  const visning = sorted.slice(0, 9);

  const platformerCount = useMemo(() => {
    const m = new Map<string, number>();
    (variants.data ?? []).forEach((v) => {
      const camp = campaignById.get(v.campaignId);
      const p = camp?.platform ?? "Ukjent";
      m.set(p, (m.get(p) ?? 0) + 1);
    });
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]).slice(0, 4);
  }, [variants.data, campaignById]);

  return (
    <>
    <NerveShell
      activeHub="marked"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Markedsføring", "Ad-creative-studio"]}
      pageTitle="Ad-creative-studio"
      pageSubtitle="AI-genererte annonse-forslag — fra brief til oppload"
      nav={markedNav("studio")}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-import-brief">⊕ Importer brief</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-brief">✎ Ny brief</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Ad-creative-studio</div>
        {dnaFilter === "null" && (
          <div
            className="mt-2 inline-flex items-center gap-2 px-2.5 py-1 border border-amber-200 bg-amber-50 text-amber-800 text-[11px]"
            data-testid="banner-dna-filter"
          >
            <span>
              Filter aktivt: viser{" "}
              <span className="font-semibold" data-testid="text-dna-filter-count">
                {uncovered.isLoading ? "…" : sorted.length}
              </span>{" "}
              varianter uten DNA-kobling
            </span>
            <button
              onClick={clearDnaFilter}
              className="underline hover:no-underline"
              data-testid="btn-clear-dna-filter"
            >
              Fjern filter
            </button>
          </div>
        )}
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-studio-summary">
          {isLoading && "Laster varianter …"}
          {isError && "Kunne ikke hente kreative-data."}
          {isReady && (
            <>
              {totals.totalt} varianter totalt · {totals.ai} AI-generert · snitt-ROAS {totals.snittRoas.toFixed(1)}x.
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="VARIANTER TOTALT"
          value={isReady ? String(totals.totalt) : isError ? "—" : "…"}
          sub={isReady ? `${totals.aktive} aktive` : "henter …"}
          delta={isError ? "feil" : "live"} deltaTone={isError ? "down" : "up"} icon="✎" />
        <KpiCard accent={accent} label="AI-GENERERT"
          value={isReady ? String(totals.ai) : isError ? "—" : "…"}
          sub={isReady ? `${totals.totalt > 0 ? Math.round((totals.ai / totals.totalt) * 100) : 0} % av total` : "henter …"}
          delta={isError ? "feil" : "live"} deltaTone="up" icon="◇" />
        <KpiCard accent={accent} label="SNITT-ROAS"
          value={isReady ? `${totals.snittRoas.toFixed(1)}x` : isError ? "—" : "…"}
          sub={"alle varianter"}
          delta={isError ? "feil" : "live"} deltaTone="up" icon="↗" />
        <KpiCard accent={accent} label="TOTAL SPEND"
          value={isReady ? `kr ${formatNok(totals.totalSpend)}` : isError ? "—" : "…"}
          sub={isReady && projects.isSuccess ? `${projects.data.length} aktive prosjekter` : "henter …"}
          delta={isError ? "feil" : "live"} deltaTone="neutral" icon="$" />
      </div>

      {isReady ? (
        <AiInsightRow
          items={[
            { tone: totals.snittRoas >= 3 ? "mulighet" : "advarsel", label: "ROAS", text: t("adCreativeStudio.snittRoas", { totalssnittRoastoFix: totals.snittRoas.toFixed(1) }), sub: visning[0] && (visning[0].roas ?? 0) > 0 ? t("adCreativeStudio.besteVariant", { name: visning[0].headline ?? creativeById.get(visning[0].creativeId)?.name ?? "—", roas: (visning[0].roas ?? 0).toFixed(1) }) : t("adCreativeStudio.ikkeNokRoasData") },
            { tone: totals.ai > 0 ? "mulighet" : "kritisk", label: "AI-ANDEL", text: t("adCreativeStudio.totalsAi", { ai: totals.ai, totalt: totals.totalt }), sub: totals.ai > 0 ? "Sammenlign AI-CTR mot manuelt produserte varianter for å validere." : "Ingen AI-genererte varianter — vurder ny batch." },
          ]}
        />
      ) : (
        <div className="text-[12px] text-slate-500" data-testid="text-studio-insights-pending">
          {isError ? "Insights ikke tilgjengelig — variant-data feilet." : "Insights venter på data …"}
        </div>
      )}

      <div className="grid grid-cols-12 gap-4">
        <Card title="Brief-bygger" subtitle="Sett opp en kreativ-brief og generer varianter" className="col-span-4">
          <div className="space-y-4">
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase block mb-1">{"Kampanje"}</label>
              <select className="w-full text-[12px] border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-pink-500" data-testid="select-campaign">
                {campaigns.isSuccess && campaigns.data.length > 0 ? (
                  campaigns.data.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)
                ) : (
                  <option>{campaigns.isLoading ? "Laster …" : "Ingen kampanjer"}</option>
                )}
              </select>
            </div>
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase block mb-1">{"Mål"}</label>
              <select className="w-full text-[12px] border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-pink-500" data-testid="select-goal">
                <option>Konvertering</option>
                <option>Trafikk</option>
                <option>{"Bevisstgjøring"}</option>
              </select>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-[10px] tracking-wider text-slate-500 uppercase">Tone</label>
                <span className="text-[10px] text-slate-500">Profesjonell → Leken</span>
              </div>
              <input
                type="range"
                min="0"
                max="100"
                defaultValue="62"
                className="w-full accent-pink-600"
                data-testid="slider-tone"
              />
            </div>
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase block mb-1">Brief (valgfritt)</label>
              <textarea
                rows={3}
                placeholder="Skriv brief …"
                className="w-full text-[12px] border border-slate-200 rounded-md px-3 py-2 resize-none focus:outline-none focus:ring-1 focus:ring-pink-500"
                data-testid="textarea-brief"
              />
            </div>
            <button className={`w-full text-sm ${accent.bg} text-white rounded-md py-2.5 font-semibold`} data-testid="btn-generate-variants">
              ✎ Generer varianter
            </button>
            <div className="text-[10px] text-slate-500 text-center">Estimert kostnad ~ kr 12 per variant</div>
          </div>
        </Card>

        <Card
          title="Varianter — sortert etter ROAS"
          subtitle={isReady ? `${visning.length} av ${totals.totalt} vist` : "Henter …"}
          className="col-span-8"
          action={
            <div className="flex gap-2">
              <button className="text-[11px] border border-slate-200 rounded-md px-2 py-1 hover:bg-slate-50" data-testid="btn-regenerate">↻ Regenerer</button>
              <button className={`text-[11px] ${accent.text} hover:underline`} data-testid="btn-show-all-variants">Se alle →</button>
            </div>
          }
        >
          {isLoading && <div className="text-[12px] text-slate-500 py-12 text-center" data-testid="text-variants-loading">Henter varianter …</div>}
          {isError && <div className="text-[12px] text-rose-600 py-12 text-center" data-testid="text-variants-error">Kunne ikke hente varianter.</div>}
          {isReady && (
            visning.length === 0 ? (
              <div className="text-[12px] text-slate-500 py-12 text-center" data-testid="text-variants-empty">{"Ingen varianter ennå — start en brief for å generere."}</div>
            ) : (
              <div className="grid grid-cols-3 gap-3">
                {visning.map((v, i) => {
                  const cre = creativeById.get(v.creativeId);
                  const camp = campaignById.get(v.campaignId);
                  const platform = camp?.platform ?? "—";
                  const overlayText = v.headline ?? cre?.headline ?? cre?.name ?? "Variant";
                  return (
                    <div
                      key={v.id}
                      className="border border-slate-200 rounded-md overflow-hidden bg-white cursor-pointer hover:shadow-md hover:border-slate-300 transition"
                      onClick={() => setValgtVariant(buildVariant(v, i), v.id)}
                      data-testid={`card-variant-${i}`}
                    >
                      <div className={`relative aspect-video grid place-items-center ${v.imageUrl || cre?.imageUrl ? "" : `bg-gradient-to-br ${PLACEHOLDER_GRADIENTS[i % PLACEHOLDER_GRADIENTS.length]}`}`}>
                        {(v.imageUrl || cre?.imageUrl) && (
                          <img src={v.imageUrl || cre?.imageUrl || ""} alt="" className="absolute inset-0 w-full h-full object-cover" />
                        )}
                        <span className={`absolute top-2 left-2 text-[9px] font-mono tracking-wider px-1.5 py-0.5 rounded ${PLATFORM_TAG[platform.toLowerCase()] ?? "bg-slate-100 text-slate-700"}`}>{platform}</span>
                        <span className="absolute top-2 right-2 text-[9px] font-mono tracking-wider px-1.5 py-0.5 rounded bg-white/85 text-slate-700">ROAS {(v.roas ?? 0).toFixed(1)}x</span>
                        {!(v.imageUrl || cre?.imageUrl) && <div className="px-3 text-center text-white text-[12px] font-semibold drop-shadow leading-tight">{overlayText}</div>}
                      </div>
                      <div className="p-3">
                        <div className="text-[12px] font-semibold text-slate-800 leading-snug truncate">{overlayText}</div>
                        <div className="text-[10px] text-slate-500 mt-1 leading-snug line-clamp-2">{v.primaryText ?? cre?.primaryText ?? cre?.description ?? "—"}</div>
                        <div className="mt-2 flex items-center justify-between">
                          <button className={`text-[10px] ${accent.soft} ${accent.text} font-semibold rounded px-2 py-1`} data-testid={`btn-cta-${i}`}>{v.callToAction ?? cre?.callToAction ?? "—"}</button>
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] text-slate-500 tabular-nums">CTR {(v.ctr ?? 0).toFixed(1)} %</span>
                          </div>
                        </div>
                        <div className="flex gap-1 mt-3">
                          <button
                            onClick={(e) => { e.stopPropagation(); variantStatusMutation.mutate({ id: v.id, status: "approved" }); }}
                            disabled={variantStatusMutation.isPending}
                            className="flex-1 text-[10px] bg-emerald-50 text-emerald-700 rounded px-2 py-1 hover:bg-emerald-100 disabled:opacity-50"
                            data-testid={`btn-approve-${i}`}
                          >✓ Godkjenn</button>
                          <button onClick={(e) => { e.stopPropagation(); setVisAbTest(true); }} className="flex-1 text-[10px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50" data-testid={`btn-abtest-${i}`}>◐ A/B</button>
                          <button
                            onClick={(e) => { e.stopPropagation(); variantStatusMutation.mutate({ id: v.id, status: "archived" }); }}
                            disabled={variantStatusMutation.isPending}
                            className="flex-1 text-[10px] border border-slate-200 text-slate-500 rounded px-2 py-1 hover:bg-slate-50 disabled:opacity-50"
                            data-testid={`btn-discard-${i}`}
                          >Forkast</button>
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
        <Card
          title="Aktive prosjekter"
          subtitle={projects.isSuccess ? `${projects.data.length} prosjekter` : "Henter …"}
          className="col-span-7"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-all-projects">Se alle →</button>}
        >
          {projects.isLoading && <div className="text-[12px] text-slate-500 py-8 text-center">Henter prosjekter …</div>}
          {projects.isError && <div className="text-[12px] text-rose-600 py-8 text-center" data-testid="text-projects-error">Kunne ikke hente prosjekter.</div>}
          {projects.isSuccess && (
            projects.data.length === 0 ? (
              <div className="text-[12px] text-slate-500 py-8 text-center" data-testid="text-projects-empty">{"Ingen prosjekter registrert ennå."}</div>
            ) : (
              <table className="w-full text-[11px]">
                <thead>
                  <tr className="text-left text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                    <th className="py-2 font-medium">Navn</th>
                    <th className="py-2 font-medium">Status</th>
                    <th className="py-2 font-medium text-right">Opprettet</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {projects.data.slice(0, 8).map((p, i) => {
                    const meta = STATUS_PILL[p.status] ?? { tone: "neutral" as const, label: p.status };
                    return (
                      <tr key={p.id} data-testid={`row-project-${i}`}>
                        <td className="py-2.5 font-medium text-slate-800">{p.name}</td>
                        <td className="py-2.5"><StatusPill tone={meta.tone}>{meta.label}</StatusPill></td>
                        <td className="py-2.5 text-right tabular-nums text-slate-500">{new Date(p.createdAt).toLocaleDateString("nb-NO")}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )
          )}
        </Card>

        <Card
          title="Plattform-fordeling"
          subtitle="Varianter per plattform"
          className="col-span-5"
        >
          {isLoading && <div className="text-[12px] text-slate-500 py-8 text-center">Henter …</div>}
          {isError && <div className="text-[12px] text-rose-600 py-8 text-center">Feil ved henting.</div>}
          {isReady && (
            platformerCount.length === 0 ? (
              <div className="text-[12px] text-slate-500 py-8 text-center" data-testid="text-platforms-empty">Ingen varianter knyttet til plattform.</div>
            ) : (
              <Bars
                data={platformerCount.map(([, n]) => n)}
                color={accent.hex}
                labels={platformerCount.map(([p]) => p)}
                height={160}
                highlight={0}
              />
            )
          )}
        </Card>
      </div>
    </NerveShell>
    {valgtVariant && <AdVariantDetaljDrawerOverlay record={valgtVariant} onClose={() => setValgtVariant(null)} />}
    {visAbTest && <AbTestOppsetterOverlay onClose={() => setVisAbTest(false)} />}
    </>
  );
}
