// Task #609 — Annonse-DNA-flata under MatrixCore → MERKEVARE.
// Task #2112 — Tidligere var siden et 38-linjers stub-kort som kun pakket
// `CreativeDnaSection`-tabellen. Nå viser den ekte creative-intelligence-
// data: variant-grupper aggregert per hook+tone, vinnende motiver fra
// playbooks, og en score-trend over snitt-ROAS. Tabellen og
// "genererte annonser"-panelet beholdes som detaljvisning under.
import i18n from "@/i18n";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { CreativeDnaSection } from "@/components/admin/KreativIntelligensTab";
import { HubTabs, AI_SENTER_HUB_TABS } from "../shared/HubTabs";
import { ACCENTS, NerveShell, matrixcoreNav, Bars } from "../shared/_shell";
import { MerkevareInfoBanner, MerkevareCrossLinks } from "../shared/_MerkevareKontekst";
import { GenererteAnnonserPanel } from "../shared/_GenererteAnnonserPanel";
import { apiRequest } from "@/lib/admin-utils";

const accent = ACCENTS.violet;

interface DnaWithVariantRow {
  dnaId: string;
  hook: string | null;
  trigger: string | null;
  tone: string | null;
  formatPattern: string | null;
  ctaType: string | null;
  funnelStage: string | null;
  platform: string | null;
  createdAt: string;
  variant: {
    id: string;
    impressions: number;
    clicks: number;
    roas: string | null;
    status: string | null;
  } | null;
}

interface PlaybookRow {
  id: string;
  productId: string;
  winningPatterns: Array<{ pattern: string; evidence?: string; score: number }>;
  losingPatterns: Array<{ pattern: string; evidence?: string; score: number }>;
  hookRankings: Array<{ hook: string; avgCtr: number; avgRoas: number; sampleSize: number }>;
  toneRankings: Array<{ tone: string; avgCtr: number; avgRoas: number; sampleSize: number }>;
}

function VariantGrupperPanel({ rows, isLoading }: { rows: DnaWithVariantRow[]; isLoading: boolean }) {
  // Aggregerer DNA-oppføringer per hook + tone og regner snitt-ROAS for
  // gruppen. Brukes til å se hvilke kreative kombinasjoner som faktisk
  // produserer annonser, og hvilke som ikke leverer.
  const grupper = useMemo(() => {
    const map = new Map<string, { hook: string; tone: string; antall: number; medVariant: number; roasSum: number; roasN: number }>();
    for (const r of rows) {
      const hook = r.hook || "Ukjent hook";
      const tone = r.tone || "Ukjent tone";
      const key = `${hook}|${tone}`;
      const eksisterende = map.get(key) ?? { hook, tone, antall: 0, medVariant: 0, roasSum: 0, roasN: 0 };
      eksisterende.antall += 1;
      if (r.variant) {
        eksisterende.medVariant += 1;
        const roas = r.variant.roas ? Number(r.variant.roas) : 0;
        if (Number.isFinite(roas) && roas > 0) {
          eksisterende.roasSum += roas;
          eksisterende.roasN += 1;
        }
      }
      map.set(key, eksisterende);
    }
    return Array.from(map.values())
      .map((g) => ({ ...g, snittRoas: g.roasN > 0 ? g.roasSum / g.roasN : 0 }))
      .sort((a, b) => b.antall - a.antall)
      .slice(0, 8);
  }, [rows]);

  return (
    <div className="bg-white border border-stone-200 p-5" data-testid="panel-variant-grupper">
      <div className="flex items-center justify-between mb-3">
        <div>
          <h2 className="text-sm font-semibold text-stone-800 uppercase tracking-wide">Variant-grupper</h2>
          <p className="text-xs text-stone-500 mt-0.5">
            {i18n.t("adminI18n.annonseDna.dnaAggregert", "DNA-oppføringer aggregert per hook + tone. Viser hvor mange varianter hver kombinasjon har generert.")}
          </p>
        </div>
        <span className="text-[10px] text-stone-400">Topp 8</span>
      </div>
      {isLoading ? (
        <div className="text-xs text-stone-500 py-6 text-center" data-testid="loading-variant-grupper">Henter grupper …</div>
      ) : grupper.length === 0 ? (
        <div className="text-xs text-stone-500 py-6 text-center border border-dashed border-stone-200" data-testid="empty-variant-grupper">
          {i18n.t("adminI18n.annonseDna.ingenDnaAGruppere", "Ingen DNA-oppføringer å gruppere ennå.")}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs" data-testid="table-variant-grupper">
            <thead>
              <tr className="border-b border-stone-200 text-left text-stone-500">
                <th className="py-2 pr-3 font-medium">Hook</th>
                <th className="py-2 pr-3 font-medium">Tone</th>
                <th className="py-2 pr-3 font-medium text-right">Varianter</th>
                <th className="py-2 pr-3 font-medium text-right">{"Med kobling"}</th>
                <th className="py-2 pr-3 font-medium text-right">{"Snitt-ROAS"}</th>
              </tr>
            </thead>
            <tbody>
              {grupper.map((g) => (
                <tr key={`${g.hook}|${g.tone}`} className="border-b border-stone-100 hover:bg-stone-50" data-testid={`row-variant-gruppe-${g.hook}-${g.tone}`}>
                  <td className="py-2 pr-3 text-stone-800 font-medium">{g.hook}</td>
                  <td className="py-2 pr-3 text-stone-600">{g.tone}</td>
                  <td className="py-2 pr-3 text-right tabular-nums text-stone-700">{g.antall}</td>
                  <td className="py-2 pr-3 text-right tabular-nums text-stone-500">{g.medVariant}</td>
                  <td className="py-2 pr-3 text-right tabular-nums text-stone-700 font-mono">
                    {g.snittRoas > 0 ? `${g.snittRoas.toFixed(2)}x` : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function VinnendeMotiverPanel() {
  const { data: playbooks = [], isLoading, isError } = useQuery<PlaybookRow[]>({
    queryKey: ["/api/creative-intelligence/playbooks"],
    queryFn: () => apiRequest<PlaybookRow[]>("/api/creative-intelligence/playbooks"),
  });

  // Slå sammen hook- og tone-rangeringer fra alle playbooks og vekt etter
  // antall varianter (sampleSize) for å finne de motivene som konsistent
  // leverer best ROAS på tvers av produkter.
  const topHooks = useMemo(() => {
    const map = new Map<string, { hook: string; sumW: number; nW: number; samples: number }>();
    for (const pb of playbooks) {
      for (const h of pb.hookRankings ?? []) {
        const e = map.get(h.hook) ?? { hook: h.hook, sumW: 0, nW: 0, samples: 0 };
        e.sumW += h.avgRoas * Math.max(h.sampleSize, 1);
        e.nW += Math.max(h.sampleSize, 1);
        e.samples += h.sampleSize;
        map.set(h.hook, e);
      }
    }
    return Array.from(map.values())
      .map((e) => ({ hook: e.hook, vektetRoas: e.nW > 0 ? e.sumW / e.nW : 0, samples: e.samples }))
      .sort((a, b) => b.vektetRoas - a.vektetRoas)
      .slice(0, 5);
  }, [playbooks]);

  const topToner = useMemo(() => {
    const map = new Map<string, { tone: string; sumW: number; nW: number; samples: number }>();
    for (const pb of playbooks) {
      for (const t of pb.toneRankings ?? []) {
        const e = map.get(t.tone) ?? { tone: t.tone, sumW: 0, nW: 0, samples: 0 };
        e.sumW += t.avgRoas * Math.max(t.sampleSize, 1);
        e.nW += Math.max(t.sampleSize, 1);
        e.samples += t.sampleSize;
        map.set(t.tone, e);
      }
    }
    return Array.from(map.values())
      .map((e) => ({ tone: e.tone, vektetRoas: e.nW > 0 ? e.sumW / e.nW : 0, samples: e.samples }))
      .sort((a, b) => b.vektetRoas - a.vektetRoas)
      .slice(0, 5);
  }, [playbooks]);

  return (
    <div className="bg-white border border-stone-200 p-5" data-testid="panel-vinnende-motiver">
      <div className="flex items-center justify-between mb-3">
        <div>
          <h2 className="text-sm font-semibold text-stone-800 uppercase tracking-wide">{"Vinnende motiver"}</h2>
          <p className="text-xs text-stone-500 mt-0.5">
            Topp hooks og toner aggregert fra alle produkt-playbooks, vektet etter sample-size.
          </p>
        </div>
      </div>
      {isLoading ? (
        <div className="text-xs text-stone-500 py-6 text-center" data-testid="loading-vinnende-motiver">{"Henter playbooks …"}</div>
      ) : isError ? (
        <div className="text-xs text-rose-600 py-6 text-center" data-testid="error-vinnende-motiver">{"Kunne ikke hente playbooks."}</div>
      ) : playbooks.length === 0 || (topHooks.length === 0 && topToner.length === 0) ? (
        <div className="text-xs text-stone-500 py-6 text-center border border-dashed border-stone-200" data-testid="empty-vinnende-motiver">
          {i18n.t("adminI18n.annonseDna.ingenPlaybookData", "Ingen playbook-data ennå. Playbooks fylles automatisk fra annonseytelse.")}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4">
          <div data-testid="liste-topp-hooks">
            <div className="text-[11px] uppercase tracking-wider text-stone-500 mb-2">Topp hooks</div>
            <ul className="space-y-1">
              {topHooks.length === 0 ? (
                <li className="text-xs text-stone-400">Ingen hook-rangeringer.</li>
              ) : topHooks.map((h, i) => (
                <li key={h.hook} className="flex items-center justify-between text-xs px-2 py-1.5 bg-stone-50 border border-stone-200" data-testid={`row-topp-hook-${i}`}>
                  <span className="text-stone-700 truncate">{h.hook}</span>
                  <span className="text-stone-500 tabular-nums font-mono ml-2 whitespace-nowrap">
                    ROAS {h.vektetRoas.toFixed(2)}x · n={h.samples}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div data-testid="liste-topp-toner">
            <div className="text-[11px] uppercase tracking-wider text-stone-500 mb-2">Topp toner</div>
            <ul className="space-y-1">
              {topToner.length === 0 ? (
                <li className="text-xs text-stone-400">Ingen tone-rangeringer.</li>
              ) : topToner.map((t, i) => (
                <li key={t.tone} className="flex items-center justify-between text-xs px-2 py-1.5 bg-stone-50 border border-stone-200" data-testid={`row-topp-tone-${i}`}>
                  <span className="text-stone-700 truncate">{t.tone}</span>
                  <span className="text-stone-500 tabular-nums font-mono ml-2 whitespace-nowrap">
                    ROAS {t.vektetRoas.toFixed(2)}x · n={t.samples}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

function ScoreTrendPanel({ rows, isLoading }: { rows: DnaWithVariantRow[]; isLoading: boolean }) {
  // Bygger en ukentlig snitt-ROAS-trend basert på createdAt på DNA-rader
  // som har en kobling til en variant med målbar ROAS. Viser de siste 8
  // ukene som søylediagram via det delte `Bars`-komponentet.
  const trend = useMemo(() => {
    const ukeMap = new Map<string, { sum: number; n: number; ukestart: Date }>();
    for (const r of rows) {
      if (!r.variant) continue;
      const roas = r.variant.roas ? Number(r.variant.roas) : 0;
      if (!Number.isFinite(roas) || roas <= 0) continue;
      const d = new Date(r.createdAt);
      if (Number.isNaN(d.getTime())) continue;
      const ukestart = new Date(d);
      const dag = ukestart.getDay();
      const offset = (dag + 6) % 7; // mandag som ukestart
      ukestart.setDate(ukestart.getDate() - offset);
      ukestart.setHours(0, 0, 0, 0);
      const key = ukestart.toISOString().slice(0, 10);
      const e = ukeMap.get(key) ?? { sum: 0, n: 0, ukestart };
      e.sum += roas;
      e.n += 1;
      ukeMap.set(key, e);
    }
    return Array.from(ukeMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-8)
      .map(([key, v]) => ({
        key,
        snitt: v.n > 0 ? v.sum / v.n : 0,
        label: v.ukestart.toLocaleDateString("nb-NO", { day: "2-digit", month: "2-digit" }),
      }));
  }, [rows]);

  const sisteSnitt = trend.length > 0 ? trend[trend.length - 1].snitt : 0;
  const forrigeSnitt = trend.length > 1 ? trend[trend.length - 2].snitt : 0;
  const delta = forrigeSnitt > 0 ? ((sisteSnitt - forrigeSnitt) / forrigeSnitt) * 100 : 0;

  return (
    <div className="bg-white border border-stone-200 p-5" data-testid="panel-score-trend">
      <div className="flex items-center justify-between mb-3">
        <div>
          <h2 className="text-sm font-semibold text-stone-800 uppercase tracking-wide">{"Score-trend"}</h2>
          <p className="text-xs text-stone-500 mt-0.5">
            {i18n.t("adminI18n.annonseDna.ukentligSnittRoas", "Ukentlig snitt-ROAS for varianter koblet til DNA-oppføringer (siste 8 uker).")}
          </p>
        </div>
        {trend.length > 0 && (
          <div className="text-right" data-testid="text-score-trend-snitt">
            <div className="text-base font-semibold text-stone-900 tabular-nums">{sisteSnitt.toFixed(2)}x</div>
            <div className={`text-[11px] tabular-nums ${delta >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
              {forrigeSnitt > 0 ? `${delta >= 0 ? "+" : ""}${delta.toFixed(1)} % vs forrige uke` : "ny baseline"}
            </div>
          </div>
        )}
      </div>
      {isLoading ? (
        <div className="text-xs text-stone-500 py-6 text-center" data-testid="loading-score-trend">{"Henter trend …"}</div>
      ) : trend.length === 0 ? (
        <div className="text-xs text-stone-500 py-6 text-center border border-dashed border-stone-200" data-testid="empty-score-trend">
          {i18n.t("adminI18n.annonseDna.ikkeNokRoasData", "Ikke nok ROAS-data ennå. Trenden bygges når DNA-koblede varianter får målbar ytelse.")}
        </div>
      ) : (
        <Bars
          data={trend.map((p) => p.snitt)}
          color={accent.hex}
          labels={trend.map((p) => p.label)}
          height={140}
          highlight={trend.length - 1}
        />
      )}
    </div>
  );
}

function AnnonseDnaInsights() {
  const { data = [], isLoading } = useQuery<DnaWithVariantRow[]>({
    queryKey: ["/api/creative-intelligence/creative-dna-with-variants", "annonse-dna-insights"],
    queryFn: () =>
      apiRequest<DnaWithVariantRow[]>(
        "/api/creative-intelligence/creative-dna-with-variants?limit=200",
      ),
  });

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <VariantGrupperPanel rows={data} isLoading={isLoading} />
        <VinnendeMotiverPanel />
      </div>
      <ScoreTrendPanel rows={data} isLoading={isLoading} />
    </div>
  );
}

export default function AnnonseDna() {
  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["MatrixCore", "Merkevare", "Annonse-DNA"]}
      pageTitle="Annonse-DNA"
      pageSubtitle="Kreativ-DNA-katalog som mater hook, vinkel og format inn i annonse-genereringen"
      nav={matrixcoreNav("annonse-dna")}
      accent={accent}
    >
      <HubTabs activeId="annonse-dna" tabs={AI_SENTER_HUB_TABS} />
      <div className="bg-stone-50 -m-6 p-6 min-h-full space-y-4" data-testid="container-annonse-dna">
        <MerkevareInfoBanner />
        <AnnonseDnaInsights />
        <div className="bg-white border border-stone-200 p-6">
          <CreativeDnaSection />
        </div>
        <GenererteAnnonserPanel />
        <MerkevareCrossLinks currentSlug="annonse-dna" />
      </div>
    </NerveShell>
  );
}
