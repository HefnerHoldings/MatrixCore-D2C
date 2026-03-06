import { db } from "./db";
import { articles, pipelineSettings, keywordSuggestions } from "@shared/schema";
import { eq, sql, and } from "drizzle-orm";

export type ContentPhase = "mofu" | "tofu" | "data_driven";

export type ArticleTemplate = "informational_deep_guide" | "commercial_comparison" | "problem_solution" | "eeat_trust";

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
      "Subtil CTA etter introduksjon (30%)",
      "Avsluttende CTA etter konklusjon",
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
    description: "Bygg kommersielle artikler som fanger kjøpsklare søk. Fokus på sammenligning og problem→løsning for rask konvertering.",
    templateDistribution: {
      informational_deep_guide: 10,
      commercial_comparison: 40,
      problem_solution: 40,
      eeat_trust: 10,
    },
    intentPriority: ["commercial", "transactional", "informational", "navigational"],
    minArticlesForNext: 15,
  },
  tofu: {
    phase: "tofu",
    name: "Fase 2: TOFU — Autoritet og trafikk",
    description: "Bygg tematisk autoritet med dybdeguider og E-E-A-T-innhold. Trekk organisk trafikk og etabler merkevaretillit.",
    templateDistribution: {
      informational_deep_guide: 40,
      commercial_comparison: 15,
      problem_solution: 20,
      eeat_trust: 25,
    },
    intentPriority: ["informational", "commercial", "navigational", "transactional"],
    minArticlesForNext: 40,
  },
  data_driven: {
    phase: "data_driven",
    name: "Fase 3: Datadrevet — Auto-tuning",
    description: "Bruk ytelsesdata til å optimalisere malfordeling, emner og tone. Systemet lærer av hva som konverterer best.",
    templateDistribution: {
      informational_deep_guide: 25,
      commercial_comparison: 25,
      problem_solution: 25,
      eeat_trust: 25,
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

  const navigationalPatterns = /\b(royal tan|betakaroten\.pro|logg inn|min side)\b/;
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
- Definer alle fagtermer ved første bruk\n`;
      break;

    case "commercial_comparison":
      instructions += `\n**SPESIFIKKE INSTRUKSJONER FOR SAMMENLIGNING:**
- Sammenligningstabell er OBLIGATORISK — minimum 5 rader, kolonner: Produkt, Nøkkelingrediens, Dosering, Pris, Vår vurdering
- Vær objektiv i sammenligningen, men fremhev Royal Tans unike fordeler
- Inkluder "Slik valgte vi" eller "Kjøpskriterier"-seksjon
- Bruk ⭐-rating eller scoring der relevant
- Avslutt med klar anbefaling og begrunnelse
- CTA etter tabell skal være direkte og handlingsrettet\n`;
      break;

    case "problem_solution":
      instructions += `\n**SPESIFIKKE INSTRUKSJONER FOR PROBLEM→LØSNING:**
- Åpne med en gjenkjennbar situasjon eller historie (storytelling)
- Bygg empati: "Kjenner du deg igjen?" / "Mange opplever..."
- Beskriv konsekvenser av å ikke handle
- Presenter løsningen med vitenskapelig belegg
- Inkluder steg-for-steg veiledning (howToSteps)
- CTA etter problemseksjon: empatisk og myk
- CTA etter løsning: konkret og handlingsrettet med pris/tilbud\n`;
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
    default:
      return "subtle";
  }
}
