import { useState, useMemo } from "react";
import { Search, BookOpen, ExternalLink } from "lucide-react";
import {
  ORDER_STATUS_META,
  PENDING_CONVERSION_STATUS_LABELS,
  REVENUE_DEFINITIONS,
  METRIC_DEFINITIONS,
  ATTRIBUTION_MODEL_LABELS,
  ATTRIBUTION_MODEL_DESCRIPTIONS,
  TRAFFIC_CATEGORY_LABELS,
  TRAFFIC_CATEGORY_DESCRIPTIONS,
  FUNNEL_STEP_LABELS,
} from "@shared/admin-labels";

import { useTranslation } from "react-i18next";
interface Term {
  id: string;
  term: string;
  category: string;
  definition: string;
  example?: string;
}

const TERMS: Term[] = [
  // Bestilling vs salg
  {
    id: "bestilling",
    term: "Bestilling",
    category: "Salg",
    definition:
      "En registrert ordre i admin uavhengig av betalingsstatus. Inkluderer mottatte, til vurdering, betalte, sendte, leverte, kansellerte og refunderte.",
    example: t("begreperTab:tabellenOrdersViserAlleBestillinger"),
  },
  {
    id: "salg",
    term: "Salg",
    category: "Salg",
    definition:
      "En bestilling som er bekreftet betalt (status Betalt, Sendt eller Levert). Det er bare salg som teller mot omsetning.",
    example: t("begreperTab:naarWoocommerceReturnererStatusProcessin"),
  },
  {
    id: "sporet-konvertering",
    term: "Sporet konvertering",
    category: "Salg",
    definition:
      "Et konverteringsevent som ble firet til Meta CAPI eller Google Enhanced Conversions. Subset av salg — ekskluderer salg uten klikk-ID og fraud-blokkerte.",
    example: "Vises i Analyse → Sporing. Antall her er ofte lavere enn 'Salg' i Salg-fanen.",
  },
  // Omsetning
  {
    id: "brutto",
    term: "Bruttoomsetning",
    category: "Omsetning",
    definition: REVENUE_DEFINITIONS.brutto,
  },
  {
    id: "netto",
    term: "Nettoomsetning",
    category: "Omsetning",
    definition: REVENUE_DEFINITIONS.netto,
  },
  {
    id: "produkt",
    term: "Produktomsetning",
    category: "Omsetning",
    definition: REVENUE_DEFINITIONS.produkt,
  },
  {
    id: "frakt",
    term: "Fraktinntekt",
    category: "Omsetning",
    definition: REVENUE_DEFINITIONS.frakt,
  },
  {
    id: "realisert",
    term: "Realisert omsetning",
    category: "Omsetning",
    definition: REVENUE_DEFINITIONS.realisert,
  },
  {
    id: "forventet",
    term: "Forventet omsetning",
    category: "Omsetning",
    definition: REVENUE_DEFINITIONS.forventet,
  },
  {
    id: "aov",
    term: "AOV — Snitt ordreverdi",
    category: "Omsetning",
    definition: REVENUE_DEFINITIONS.aov,
  },
  // KPIs
  {
    id: "konverteringsrate",
    term: "Salgsrate (konverteringsrate)",
    category: "KPI",
    definition: METRIC_DEFINITIONS.konverteringsrate,
  },
  {
    id: "salg-antall",
    term: "Antall salg",
    category: "KPI",
    definition: METRIC_DEFINITIONS.salgAntall,
  },
  {
    id: t("begreperTab:bestillingerAntall"),
    term: t("begreperTab:antallBestillinger"),
    category: "KPI",
    definition: METRIC_DEFINITIONS.bestillingerAntall,
  },
  {
    id: "sporete-konv",
    term: "Sporete konverteringer",
    category: "KPI",
    definition: METRIC_DEFINITIONS.sporeteKonverteringer,
  },
  {
    id: "cancellation-rate",
    term: "Kanselleringsrate",
    category: "KPI",
    definition: METRIC_DEFINITIONS.cancellationRate,
  },
  {
    id: "channel-quality",
    term: "Kanalkvalitet",
    category: "KPI",
    definition: METRIC_DEFINITIONS.channelQualityScore,
  },
  {
    id: "emq",
    term: "EMQ — Event Match Quality",
    category: "KPI",
    definition: METRIC_DEFINITIONS.emqScore,
  },
  {
    id: "roas",
    term: "ROAS",
    category: "KPI",
    definition: METRIC_DEFINITIONS.roas,
  },
  {
    id: "cpa",
    term: "CPA",
    category: "KPI",
    definition: METRIC_DEFINITIONS.cpa,
  },
  {
    id: "fraud-score",
    term: "Svindelscore",
    category: "KPI",
    definition: METRIC_DEFINITIONS.fraudScore,
  },
  {
    id: "clv",
    term: "CLV — Kundeverdi",
    category: "KPI",
    definition: METRIC_DEFINITIONS.clv,
  },
  // Attribusjon
  ...Object.entries(ATTRIBUTION_MODEL_LABELS).map(([key, label]) => ({
    id: `attr-${key}`,
    term: label,
    category: "Attribusjon",
    definition:
      ATTRIBUTION_MODEL_DESCRIPTIONS[key as keyof typeof ATTRIBUTION_MODEL_DESCRIPTIONS],
  })),
  // Trafikk
  ...Object.entries(TRAFFIC_CATEGORY_LABELS).map(([key, label]) => ({
    id: `traffic-${key}`,
    term: label,
    category: "Trafikk-kanaler",
    definition: TRAFFIC_CATEGORY_DESCRIPTIONS[key as keyof typeof TRAFFIC_CATEGORY_DESCRIPTIONS],
  })),
  // Ordrestatuser
  ...Object.entries(ORDER_STATUS_META).map(([key, meta]) => ({
    id: `status-${key}`,
    term: `Ordrestatus: ${meta.label}`,
    category: "Ordrestatuser",
    definition: meta.description,
    example: `Database-verdi: ${key}`,
  })),
  // Pending conversions
  ...Object.entries(PENDING_CONVERSION_STATUS_LABELS).map(([key, label]) => ({
    id: `pending-${key}`,
    term: `Pending conversion: ${label}`,
    category: "Tracking-status",
    definition: t("begreperTab:statusForSporeteKonverteringerSom"),
    example: `Database-verdi: ${key}`,
  })),
  // Funnel-steg
  ...Object.entries(FUNNEL_STEP_LABELS).map(([key, label]) => ({
    id: `funnel-${key}`,
    term: `Funnel-steg: ${label}`,
    category: "Funnel",
    definition: t("begreperTab:brukerhendelseIKonverteringstraktenSendesSom"),
    example: `Database-verdi: ${key}`,
  })),
];

const CATEGORIES = [
  "Salg",
  "Omsetning",
  "KPI",
  "Attribusjon",
  "Trafikk-kanaler",
  "Ordrestatuser",
  "Tracking-status",
  "Funnel",
] as const;

export function BegreperTab() {
  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState<string>("Alle");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return TERMS.filter((t) => {
      if (activeCategory !== "Alle" && t.category !== activeCategory) return false;
      if (!q) return true;
      return (
        t.term.toLowerCase().includes(q) ||
        t.definition.toLowerCase().includes(q) ||
        (t.example?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [search, activeCategory]);

  const grouped = useMemo(() => {
    const map = new Map<string, Term[]>();
    for (const term of filtered) {
      if (!map.has(term.category)) map.set(term.category, []);
      map.get(term.category)!.push(term);
    }
    return Array.from(map.entries());
  }, [filtered]);

  return (
    <div className="space-y-6" data-testid="panel-begreper">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-xl font-serif text-stone-900 flex items-center gap-2" data-testid="text-begreper-title">
            <BookOpen size={20} className="text-[#D4AF37]" />
            Begreper
          </h2>
          <p className="text-sm text-stone-500 mt-1">
            Sentral ordliste for alle tall og labels i admin. Bruker disse begrepene
            konsekvent gjennom hele systemet.
          </p>
        </div>
        <span
          className="inline-flex items-center gap-1.5 text-xs text-stone-500"
          data-testid="text-docs-hint"
        >
          <ExternalLink size={12} />
          Full dokumentasjon: <code className="bg-stone-100 px-1.5 py-0.5 rounded text-stone-700">docs/admin/</code>
        </span>
      </div>

      {/* Search + filter */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("begreperTab:soekIBegreper")}
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-stone-200 focus:outline-none focus:border-[#D4AF37] rounded"
            data-testid="input-search-begreper"
          />
        </div>
        <div className="flex gap-1 overflow-x-auto">
          {(["Alle", ...CATEGORIES] as const).map((cat) => (
            <button
              key={cat}
              onClick={() => setActiveCategory(cat)}
              className={`px-3 py-1.5 text-xs rounded whitespace-nowrap transition-colors ${
                activeCategory === cat
                  ? "bg-stone-900 text-white"
                  : "bg-stone-100 text-stone-600 hover:bg-stone-200"
              }`}
              data-testid={`button-filter-${cat.toLowerCase()}`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Results */}
      <div className="space-y-6">
        {grouped.length === 0 && (
          <div className="text-center py-12 text-sm text-stone-400" data-testid="text-empty-results">
            {t("begreperTab:ingenBegreperMatcherSoeket")}
          </div>
        )}
        {grouped.map(([category, terms]) => (
          <section key={category} data-testid={`section-category-${category.toLowerCase()}`}>
            <h3 className="text-xs font-semibold text-stone-500 uppercase tracking-wider mb-3">
              {category}
            </h3>
            <div className="grid gap-2 grid-cols-1 md:grid-cols-2">
              {terms.map((t) => (
                <div
                  key={t.id}
                  className="bg-white border border-stone-200 rounded p-4 hover:border-[#D4AF37]/40 transition-colors"
                  data-testid={`card-term-${t.id}`}
                >
                  <div className="text-sm font-semibold text-stone-900 mb-1.5">
                    {t.term}
                  </div>
                  <div className="text-xs text-stone-600 leading-relaxed">
                    {t.definition}
                  </div>
                  {t.example && (
                    <div className="mt-2 pt-2 border-t border-stone-100 text-[11px] text-stone-500 italic">
                      {t.example}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>

      {/* Footer */}
      <div className="border-t border-stone-200 pt-4 text-xs text-stone-500">
        Mangler noe? Se detaljerte beskrivelser i{" "}
        <code className="text-stone-700 bg-stone-100 px-1 py-0.5 rounded">docs/admin/</code>
        {" "}eller oppdater{" "}
        <code className="text-stone-700 bg-stone-100 px-1 py-0.5 rounded">shared/admin-labels.ts</code>.
      </div>
    </div>
  );
}
