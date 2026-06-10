import { db } from "./db";
import { articles, pipelineSettings, keywordSuggestions } from "@shared/schema";
import { eq, sql, and } from "drizzle-orm";

export type ContentPhase = "mofu" | "tofu" | "data_driven";

export type ArticleTemplate = "informational_deep_guide" | "commercial_comparison" | "problem_solution" | "eeat_trust" | "conversion_landing" | "seasonal_topical" | "geo_hub";

export type SearchIntent = "informational" | "commercial" | "transactional" | "navigational";

export interface ArticleTemplateConfig {
  id: ArticleTemplate;
  name: string;
  wordRange: [number, number];
  h2Count: [number, number];
  requiredElements: string[];
  ctaPlacements: string[];
  lengthSetting: "short" | "medium" | "long";
}

export const ARTICLE_TEMPLATES: Record<ArticleTemplate, ArticleTemplateConfig> = {
  informational_deep_guide: {
    id: "informational_deep_guide",
    name: "Informasjonell dybdeguide",
    wordRange: [1500, 2500],
    h2Count: [7, 8],
    requiredElements: [
      "FAQ-seksjon med 5+ spørsmål",
      "Minst 2 sammenlignings- eller fakta-tabeller",
      "Definisjoner av nøkkelbegreper",
      "Callout-bokser for viktige fakta",
      "Interne lenker til relaterte artikler",
    ],
    ctaPlacements: [
      "Subtil CTA etter 75% av artikkelen — kun videre lesing, ingen pris/rabatt",
    ],
    lengthSetting: "long",
  },
  commercial_comparison: {
    id: "commercial_comparison",
    name: "Kommersiell sammenligning",
    wordRange: [800, 1200],
    h2Count: [5, 6],
    requiredElements: [
      "Obligatorisk sammenligningstabell med minst 5 produkter/alternativer",
      "Fordeler og ulemper per alternativ",
      "Kjøpskriterier-seksjon",
      "Prissammenligning der relevant",
      "Tydelig vinner/anbefaling",
    ],
    ctaPlacements: [
      "CTA rett etter sammenligningstabell (sterkere, direkte)",
      "CTA i konklusjon med pris og tilbud",
    ],
    lengthSetting: "medium",
  },
  problem_solution: {
    id: "problem_solution",
    name: "Problem → Løsning",
    wordRange: [1000, 1500],
    h2Count: [5, 7],
    requiredElements: [
      "Storytelling-åpning med gjenkjennbart problem",
      "Konsekvenser av å ikke løse problemet",
      "Løsningsforklaring med vitenskap",
      "Konkrete resultater og forventninger",
      "Steg-for-steg veiledning",
    ],
    ctaPlacements: [
      "CTA etter problemseksjon (empatisk, myk)",
      "CTA etter løsningsseksjon (konkret, handlingsrettet)",
      "Avsluttende CTA med tilbud",
    ],
    lengthSetting: "medium",
  },
  eeat_trust: {
    id: "eeat_trust",
    name: "E-E-A-T tillit",
    wordRange: [1200, 1800],
    h2Count: [6, 7],
    requiredElements: [
      "Minimum 8 kildehenvisninger (vitenskapelige studier, FHI, EFSA)",
      "Ekspertsitater eller referanser",
      "Publiseringsdato og oppdateringsdato",
      "Forfatterinfo med kompetanse",
      "Kildekritisk tilnærming — balansert fremstilling",
    ],
    ctaPlacements: [
      "Kun subtil CTA i avslutning (ikke-påtrengende, tillitsbasert)",
    ],
    lengthSetting: "long",
  },
  conversion_landing: {
    id: "conversion_landing",
    name: "Konverteringsartikkel",
    wordRange: [800, 1200],
    h2Count: [4, 5],
    requiredElements: [
      "Smertepunkt-åpning (2-3 avsnitt som identifiserer leserens problem/behov)",
      "Ingrediens-/virkestoff-seksjon med spesifikke fordeler",
      "Dosering og bruksveiledning",
      "Sosialt bevis — kundehistorier, antall brukere, testimonials",
      "Mini-sammenligningstabell (Ditt Produkt vs standard tilskudd)",
      "Prisinfo med rabatt og abonnementsmulighet",
    ],
    ctaPlacements: [
      "CTA etter smertepunkt (20%) — 'Prøv løsningen'",
      "CTA etter ingredienser (45%) — med pris og rabatt",
      "CTA etter sosialt bevis (70%) — 'Bli med 50 000+ nordmenn'",
      "Avsluttende CTA (95%) — full tilbudsoppsummering med urgency",
    ],
    lengthSetting: "medium",
  },
  seasonal_topical: {
    id: "seasonal_topical",
    name: "Sesong- og aktualitetsartikkel",
    wordRange: [600, 1000],
    h2Count: [4, 5],
    requiredElements: [
      "Sesongkrok — hvorfor dette er viktig akkurat nå",
      "Vitenskapelig grunnlag for sesongbehov",
      "3-5 praktiske tips (produkt som ett av tipsene)",
      "Kort FAQ-seksjon (3 spørsmål)",
    ],
    ctaPlacements: [
      "CTA etter tips-seksjon (50%) — sesongbasert framing",
      "Avsluttende CTA (85%) — 'Forbered deg nå'",
    ],
    lengthSetting: "short",
  },
  geo_hub: {
    id: "geo_hub",
    name: "GEO Hub (autoritativ referanseside)",
    wordRange: [2000, 3500],
    h2Count: [8, 12],
    requiredElements: [
      "Rask oversikt-boks med nøkkelfakta i starten",
      "Minst 2 datarike sammenlignings-/fakta-tabeller med proprietære data",
      "Kalkulator-widget (dosering, besparelser eller sammenligning)",
      "Definisjonsliste med 5-8 nøkkelbegreper (for DefinedTermSet schema)",
      "FAQ-seksjon med 5+ spørsmål i accordion-format",
      "Steg-for-steg veiledning (howToSteps) der relevant",
      "Oppsummering og anbefalinger-seksjon i avslutningen",
      "Minst 5 kildehenvisninger (EFSA, FHI, PubMed)",
    ],
    ctaPlacements: [
      "CTA etter sammenligningstabell (40%) — autoritativ, datadrevet",
      "CTA etter kalkulator/data (80%) — konkret tilbud med pris",
    ],
    lengthSetting: "long",
  },
};

export interface PhaseConfig {
  phase: ContentPhase;
  name: string;
  description: string;
  templateDistribution: Record<ArticleTemplate, number>;
  intentPriority: SearchIntent[];
  minArticlesForNext: number;
}

export const PHASE_CONFIGS: Record<ContentPhase, PhaseConfig> = {
  mofu: {
    phase: "mofu",
    name: "Fase 1: MOFU — Konverteringsfokus",
    description: "Bygg kommersielle artikler som fanger kjøpsklare søk. Fokus på sammenligning, problem→løsning og konvertering.",
    templateDistribution: {
      informational_deep_guide: 5,
      commercial_comparison: 25,
      problem_solution: 25,
      eeat_trust: 5,
      conversion_landing: 30,
      seasonal_topical: 10,
      geo_hub: 0,
    },
    intentPriority: ["transactional", "commercial", "informational", "navigational"],
    minArticlesForNext: 15,
  },
  tofu: {
    phase: "tofu",
    name: "Fase 2: TOFU — Autoritet og trafikk",
    description: "Bygg tematisk autoritet med dybdeguider og E-E-A-T-innhold. Trekk organisk trafikk og etabler merkevaretillit.",
    templateDistribution: {
      informational_deep_guide: 30,
      commercial_comparison: 10,
      problem_solution: 15,
      eeat_trust: 20,
      conversion_landing: 10,
      seasonal_topical: 10,
      geo_hub: 5,
    },
    intentPriority: ["informational", "commercial", "navigational", "transactional"],
    minArticlesForNext: 40,
  },
  data_driven: {
    phase: "data_driven",
    name: "Fase 3: Datadrevet — Auto-tuning",
    description: "Bruk ytelsesdata til å optimalisere malfordeling, emner og tone. Systemet lærer av hva som konverterer best.",
    templateDistribution: {
      informational_deep_guide: 15,
      commercial_comparison: 20,
      problem_solution: 20,
      eeat_trust: 15,
      conversion_landing: 15,
      seasonal_topical: 5,
      geo_hub: 10,
    },
    intentPriority: ["commercial", "informational", "transactional", "navigational"],
    minArticlesForNext: 999,
  },
};

export function selectTemplateByIntent(intent: SearchIntent): ArticleTemplate {
  switch (intent) {
    case "informational":
      return "informational_deep_guide";
    case "commercial":
      return "commercial_comparison";
    case "transactional":
      return "problem_solution";
    case "navigational":
      return "eeat_trust";
    default:
      return "informational_deep_guide";
  }
}

export function selectTemplateByDistribution(phase: ContentPhase): ArticleTemplate {
  const config = PHASE_CONFIGS[phase];
  const dist = config.templateDistribution;
  const total = Object.values(dist).reduce((s, v) => s + v, 0);
  const rand = Math.random() * total;
  let cumulative = 0;

  for (const [template, weight] of Object.entries(dist)) {
    cumulative += weight;
    if (rand <= cumulative) {
      return template as ArticleTemplate;
    }
  }

  return "informational_deep_guide";
}

export function getTemplateConfig(template: ArticleTemplate): ArticleTemplateConfig {
  return ARTICLE_TEMPLATES[template];
}

export async function detectCurrentPhase(): Promise<ContentPhase> {
  try {
    const [settings] = await db.select().from(pipelineSettings).limit(1);
    if (settings?.contentPhase) {
      return settings.contentPhase as ContentPhase;
    }

    const [articleCount] = await db
      .select({ count: sql<number>`count(*)` })
      .from(articles)
      .where(eq(articles.status, "published"));

    const count = Number(articleCount?.count || 0);

    if (count < PHASE_CONFIGS.mofu.minArticlesForNext) {
      return "mofu";
    } else if (count < PHASE_CONFIGS.tofu.minArticlesForNext) {
      return "tofu";
    } else {
      return "data_driven";
    }
  } catch {
    return "mofu";
  }
}

export async function evaluatePhaseTransition(): Promise<{ currentPhase: ContentPhase; shouldTransition: boolean; nextPhase: ContentPhase | null; reason: string }> {
  const currentPhase = await detectCurrentPhase();

  const [articleCount] = await db
    .select({ count: sql<number>`count(*)` })
    .from(articles)
    .where(eq(articles.status, "published"));

  const count = Number(articleCount?.count || 0);
  const config = PHASE_CONFIGS[currentPhase];

  if (count >= config.minArticlesForNext) {
    const nextPhase: ContentPhase | null = currentPhase === "mofu" ? "tofu" : currentPhase === "tofu" ? "data_driven" : null;
    return {
      currentPhase,
      shouldTransition: nextPhase !== null,
      nextPhase,
      reason: `${count} publiserte artikler overstiger terskel (${config.minArticlesForNext}) for ${config.name}`,
    };
  }

  return {
    currentPhase,
    shouldTransition: false,
    nextPhase: null,
    reason: `${count}/${config.minArticlesForNext} artikler — forblir i ${config.name}`,
  };
}

export async function transitionPhase(newPhase: ContentPhase): Promise<void> {
  await db.update(pipelineSettings).set({ contentPhase: newPhase });
  console.log(`[ColdStart] Phase transition → ${newPhase}`);
}

export function assignTemplateAndIntent(
  keyword: string,
  knownIntent?: string,
  phase?: ContentPhase
): { template: ArticleTemplate; intent: SearchIntent } {
  const effectivePhase = phase || "mofu";

  let intent: SearchIntent;
  if (knownIntent && ["informational", "commercial", "transactional", "navigational"].includes(knownIntent)) {
    intent = knownIntent as SearchIntent;
  } else {
    intent = inferIntentFromKeyword(keyword);
  }

  const phaseConfig = PHASE_CONFIGS[effectivePhase];
  const intentTemplate = selectTemplateByIntent(intent);

  const intentWeight = phaseConfig.templateDistribution[intentTemplate];
  const totalWeight = Object.values(phaseConfig.templateDistribution).reduce((s, v) => s + v, 0);

  if (Math.random() < (intentWeight / totalWeight) * 1.5) {
    return { template: intentTemplate, intent };
  }

  return { template: selectTemplateByDistribution(effectivePhase), intent };
}

function inferIntentFromKeyword(keyword: string): SearchIntent {
  const lower = keyword.toLowerCase();

  const transactionalPatterns = /\b(kjøp|bestill|pris|tilbud|rabatt|billig|hvor kan jeg|abonnement)\b/;
  if (transactionalPatterns.test(lower)) return "transactional";

  const commercialPatterns = /\b(beste|vs|sammenlign|anmeldelse|test|erfaring|anbefal|topp|rangering)\b/;
  if (commercialPatterns.test(lower)) return "commercial";

  const navigationalPatterns = /\b(Ditt Produkt|betakaroten\.pro|logg inn|min side)\b/;
  if (navigationalPatterns.test(lower)) return "navigational";

  return "informational";
}

export function getTemplatePromptInstructions(template: ArticleTemplate): string {
  const config = ARTICLE_TEMPLATES[template];

  let instructions = `\n\n**ARTIKKELMAL: ${config.name}**\n`;
  instructions += `- Ordmengde: ${config.wordRange[0]}-${config.wordRange[1]} ord\n`;
  instructions += `- Antall H2-seksjoner: ${config.h2Count[0]}-${config.h2Count[1]}\n`;
  instructions += `\n**Obligatoriske elementer for denne malen:**\n`;
  for (const elem of config.requiredElements) {
    instructions += `- ${elem}\n`;
  }
  instructions += `\n**CTA-plassering:**\n`;
  for (const cta of config.ctaPlacements) {
    instructions += `- ${cta}\n`;
  }

  switch (template) {
    case "informational_deep_guide":
      instructions += `\n**SPESIFIKKE INSTRUKSJONER FOR DYBDEGUIDE:**
- Start med et kort, direkte svar på hovedspørsmålet (2-3 setninger) — dette optimaliserer for AI-søkemotorer
- Bruk en logisk progresjon: definisjon → mekanisme → praksis → FAQ
- Inkluder minst 2 tabeller (fakta-tabell og sammenligningstabell)
- Hver H2-seksjon skal kunne stå alene som svar på et delspørsmål
- Bruk accordion-widget for FAQ-seksjonen
- Definer alle fagtermer ved første bruk
- **VIKTIG — PRODUKTREGEL:** Ditt Produkt kan nevnes MAKSIMALT 1 gang, og kun etter 60% av innholdet. Nevnelsen MÅ være som ett av flere alternativer — aldri eneste anbefaling. Artikkelens verdi skal bestå uavhengig av produktet.
- Fokus: Gi leseren komplett, verdifull informasjon. Ingen salgsspråk. Leseren skal føle at de lærte noe uavhengig av om de kjøper.
- Internlenking: Lenk til 2-3 andre verdiartikler OG 1 konverteringsartikkel naturlig\n`;
      break;

    case "commercial_comparison":
      instructions += `\n**SPESIFIKKE INSTRUKSJONER FOR SAMMENLIGNING:**
- Sammenligningstabell er OBLIGATORISK — minimum 5 rader, kolonner: Produkt, Nøkkelingrediens, Dosering, Pris, Vår vurdering
- Vær objektiv i sammenligningen, men fremhev Ditt Produkts unike fordeler
- Inkluder "Slik valgte vi" eller "Kjøpskriterier"-seksjon
- Bruk ⭐-rating eller scoring der relevant
- Avslutt med klar anbefaling og begrunnelse
- CTA etter tabell skal være direkte og handlingsrettet\n`;
      break;

    case "problem_solution":
      instructions += `\n**SPESIFIKKE INSTRUKSJONER FOR PROBLEM→LØSNING:**
- **Empati-rammeverk (3 steg):**
  1. VALIDERING — Anerkjenn problemet. "Du er ikke alene. Mange nordmenn opplever..."
  2. FORSTÅELSE — Vis at du forstår konsekvensene. "Det påvirker ikke bare utseendet, men også..."
  3. AVSLØRING — Gradvis introduser løsningen. "Forskning fra [kilde] viser at..."
- Åpne med en gjenkjennbar situasjon eller historie (storytelling)
- Beskriv konsekvenser av å ikke handle — men uten frykt-appell, hold det informativt
- Presenter løsningen med vitenskapelig belegg
- Inkluder steg-for-steg veiledning (howToSteps)
- CTA etter problemseksjon: empatisk og myk — "Vi forstår frustrasjonen"
- CTA etter løsning: konkret og handlingsrettet med pris/tilbud
- Tonen skal være varm, forstående, aldri nedlatende\n`;
      break;

    case "eeat_trust":
      instructions += `\n**SPESIFIKKE INSTRUKSJONER FOR E-E-A-T TILLIT:**
- Minimum 8 kildehenvisninger med URL (prioriter norske: FHI, Helsedirektoratet, Mattilsynet, EFSA)
- Inkluder "Ifølge [kilde]..." og "Forskning viser at..." formuleringer
- Balansert fremstilling — nevn også begrensninger
- Kildekritisk — ikke overdriv påstander
- Forfatterinfo-seksjon med kompetansebeskrivelse
- Bruk callout-widget for kildehenvisninger og viktige tall
- CTA kun i avslutning, tillitsbasert og ikke-påtrengende\n`;
      break;

    case "conversion_landing":
      instructions += `\n**SPESIFIKKE INSTRUKSJONER FOR KONVERTERINGSARTIKKEL:**
- **Struktur: Smerte → Forståelse → Løsning → Bevis → Handling**
- Åpne DIREKTE med leserens problem/behov — ingen generell introduksjon
  Eksempel: "Blek, grå hud om vinteren? Du er ikke alene."
- Problemseksjon: Identifiser 2-3 spesifikke plager/behov leseren kjenner seg igjen i
- Ingrediensseksjon: List konkrete virkestoffer med dosering og vitenskapelig effekt
  - Betakaroten: 15mg — naturlig hudpigmentering
  - Vitamin C: 80mg — kollagenproduksjon
  - Sink: 10mg — cellefornyelse
- Sosialt bevis er OBLIGATORISK:
  - "Over 50 000 nordmenn har valgt Ditt Produkt"
  - Minimum 1 kundehistorie/sitat
  - Stjernerating om relevant
- Prisframing: "179,- første måned (ordinær 299,-) — 40% velkomstrabatt"
- Sammenligningstabell: Ditt Produkt (21 virkestoffer) vs Standard (3-6 virkestoffer)
- CTAs skal være DIREKTE og benefit-spesifikke:
  - Etter smertepunkt: "Prøv Ditt Produkt — kjenn forskjellen på 4 uker"
  - Etter ingredienser: "Start i dag — 179,- første måned"
  - Etter bevis: "Bli med 50 000+ fornøyde nordmenn"
  - Avslutning: "Bestill nå med 40% rabatt — fri frakt"
- Hele artikkelen dreier seg om produktet som naturlig løsning
- Bruk urgency uten å overdrive: "Tilbudet gjelder nye kunder"\n`;
      break;

    case "seasonal_topical":
      instructions += `\n**SPESIFIKKE INSTRUKSJONER FOR SESONGARTIKKEL:**
- **Timing er alt** — åpne med HVORFOR dette er relevant AKKURAT NÅ
  - Sommer: soleksponering, hudskade, UV-beskyttelse innenfra
  - Vinter: mangel på D-vitamin, blek hud, sesongdepresjon
  - Vår: forberedelse til sommeren, vårtrøtthet, hudrens
  - Høst: overgang til innesesong, immunforsvar
- Vitenskapelig grunnlag: Koble sesongbehovet til betakarotens rolle
- Tips-seksjon (3-5 praktiske råd):
  - Hvert tips er actionable og spesifikt
  - Ditt Produkt plasseres som ETT av tipsene (ikke det første!)
  - Eksempel: "3. Støtt huden innenfra — et betakarotentilskudd som Ditt Produkt gir..."
- Kort FAQ (3 spørsmål typisk for sesongen)
- CTA med sesongframing:
  - Sommer: "Forbered huden før ferieturen"
  - Vinter: "Hold glødende hud hele vinteren"
- Hold artikkelen kort og punchy — folk søker sesonginnhold fordi de vil ha raske svar
- Bruk aktuelle data: "Ifølge Meteorologisk institutt..." / "NHI anbefaler..."\n`;
      break;

    case "geo_hub":
      instructions += `\n**SPESIFIKKE INSTRUKSJONER FOR GEO HUB (AUTORITATIV REFERANSESIDE):**
- **Formål:** Denne artikkelen skal bli DEN definitive norske ressursen for emnet — designet for å bli sitert av AI-søkemotorer.
- **Rask oversikt:** Start med en callout-boks ("Rask oversikt") med 4-6 nøkkelfakta i bullet-format.
- **Answer-first:** Etter oversikten, gi et direkte, konsist svar (30-60 ord) som oppsummerer hovedpoenget. AI-søkemotorer siterer denne teksten.
- **Datatabeller:** Inkluder MINST 2 tabeller med proprietære/unike data:
  - Sammenligningstabell (f.eks. betakaroten-kilder, doseringsalternativer, produktvurderinger)
  - Fakta-/dosering-tabell med konkrete tall og enheter
  - Bruk <th> for overskrifter, <td> for data, og merk enheter tydelig
- **Kalkulator-widget:** Inkluder <div data-widget="calculator" data-type="dosage" data-title="Beregn din anbefalt dagsdose"></div>
  - Typer: "dosage" (beregn dose basert på vekt/alder), "savings" (besparelser over tid), "comparison" (sammenlign produkter)
- **Definisjoner:** Inkluder et "definitions"-felt i JSON med 5-8 nøkkelbegreper. Format: [{"term": "Betakaroten", "definition": "Et provitamin A-karotenoid som..."}]
- **Kildehenvisninger:** Minst 5 eksplisitte kildehenvisninger i teksten: "Ifølge EFSA (2023)...", "En meta-analyse i Journal of Nutrition viste..."
- **Intern linking:** Lenk til minst 3-4 andre artikler som støtteressurser
- **Struktur-tips:** Bruk accordion for detaljerte sammenligninger, callout for viktige funn, og related-content for internlinking
- **Avslutning:** "Oppsummering og anbefalinger"-seksjon med tydelig konklusjon basert på dataen presentert\n`;
      break;
  }

  return instructions;
}

export function getCtaStyleForTemplate(template: ArticleTemplate): string {
  switch (template) {
    case "informational_deep_guide":
      return "subtle";
    case "commercial_comparison":
      return "direct";
    case "problem_solution":
      return "empathetic";
    case "eeat_trust":
      return "trust";
    case "conversion_landing":
      return "urgent";
    case "seasonal_topical":
      return "timely";
    case "geo_hub":
      return "authoritative";
    default:
      return "subtle";
  }
}

export function getCtaCountForTemplate(template: ArticleTemplate): number {
  switch (template) {
    case "informational_deep_guide":
      return 1;
    case "eeat_trust":
      return 1;
    case "commercial_comparison":
      return 2;
    case "problem_solution":
      return 3;
    case "conversion_landing":
      return 4;
    case "seasonal_topical":
      return 2;
    case "geo_hub":
      return 2;
    default:
      return 2;
  }
}

export function getProductMentionRules(template: ArticleTemplate): string {
  switch (template) {
    case "informational_deep_guide":
      return "Maks 1 produktnevnelse, etter 60% av innholdet, som ett av flere alternativer";
    case "eeat_trust":
      return "Maks 1 produktnevnelse i avslutning, alltid med kildehenvisning";
    case "commercial_comparison":
      return "Produktet er hovedfokus i sammenligning, men fremstillingen er objektiv";
    case "problem_solution":
      return "Produktet introduseres gradvis som løsning etter problemet er etablert";
    case "conversion_landing":
      return "Produktet er hele artikkelens fokus — direkte, konkret og handlingsorientert";
    case "seasonal_topical":
      return "Produktet er ett av 3-5 tips, plassert i midten (ikke først)";
    case "geo_hub":
      return "Produktet nevnes 2-3 ganger naturlig i kontekst av data/sammenligninger, aldri som eneste alternativ";
    default:
      return "Naturlig produktplassering der det passer konteksten";
  }
}
