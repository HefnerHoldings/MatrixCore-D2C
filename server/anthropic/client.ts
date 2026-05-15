import { db } from '../db';
import { aiFeedbackRules, pipelineSettings } from '@shared/schema';
import { eq, and } from 'drizzle-orm';
import { callAI, type CallAIOptions, type CallAIResult } from '../ai-provider';

export const DEFAULT_MODEL_STR = "claude-sonnet-4-20250514";

export { callAI, type CallAIOptions, type CallAIResult };

export const WRITING_STYLES = [
  {
    id: "scientific",
    name: "Vitenskapelig og autoritativ",
    tone: "Vitenskapelig, autoritativ og faglig presis. Bruk data, studier og ekspertkilder. Skriv objektivt med tydelige referanser.",
    openingStyle: "Start med en overraskende statistikk eller forskningsfunn som fanger oppmerksomheten.",
  },
  {
    id: "personal",
    name: "Personlig og varm",
    tone: "Personlig, varm og empatisk — som en kunnskapsrik venninne. Bruk 'du' og 'vi' aktivt. Del gjenkjennbare situasjoner.",
    openingStyle: "Start med en gjenkjennbar hverdagssituasjon leseren kan identifisere seg med.",
  },
  {
    id: "energetic",
    name: "Energisk og motiverende",
    tone: "Energisk, motiverende og handlingsrettet. Inspirer leseren til å ta grep. Bruk aktive verb og oppfordringer.",
    openingStyle: "Start med et inspirerende spørsmål eller en kraftfull påstand som vekker nysgjerrighet.",
  },
  {
    id: "journalistic",
    name: "Journalistisk og undersøkende",
    tone: "Journalistisk, undersøkende og balansert. Presenter flere sider av saken. Still kritiske spørsmål og utforsk nyansene.",
    openingStyle: "Start med en nyhetsvinkel eller et faktum som setter temaet i kontekst.",
  },
  {
    id: "storytelling",
    name: "Fortellende med historier",
    tone: "Fortellende og narrativ. Bruk historier, anekdoter og personlige eksempler for å illustrere poeng. Bygg spenning.",
    openingStyle: "Start med en kort, engasjerende historie eller et scenario som trekker leseren inn.",
  },
  {
    id: "practical",
    name: "Praktisk og direkte",
    tone: "Praktisk, direkte og løsningsorientert. Gå rett på sak. Gi konkrete tips, steg-for-steg-guider og handlingsbare råd.",
    openingStyle: "Start med å kort forklare hva leseren vil lære, og gå direkte til det mest verdifulle tipset.",
  },
  {
    id: "conversational",
    name: "Uformell og samtalende",
    tone: "Uformell og samtalende, som en avslappet prat over kaffekoppen. Bruk korte setninger, retoriske spørsmål og dagligdags språk.",
    openingStyle: "Start med et retorisk spørsmål eller en uformell observasjon som skaper gjenkjennelse.",
  },
  {
    id: "expert_review",
    name: "Ekspertanmeldelse",
    tone: "Som en uavhengig ekspert som vurderer produkter og metoder objektivt. Vurder fordeler og ulemper ærlig. Gi tydelige anbefalinger.",
    openingStyle: "Start med å forklare hvorfor dette temaet er viktig akkurat nå, og hva du vil vurdere.",
  },
] as const;

export type WritingStyleId = typeof WRITING_STYLES[number]["id"];

export function getWritingStyle(styleId: string) {
  return WRITING_STYLES.find(s => s.id === styleId) || WRITING_STYLES[0];
}

export function getImageInstructions(length: "short" | "medium" | "long", imageStyle?: string): string {
  const imageCount = length === "short" ? 2 : length === "medium" ? 3 : 5;
  const styleHint = imageStyle || "livsstil";
  const styleInstructions: Record<string, string> = {
    livsstil: "Velg søkeord relatert til livsstil, velvære og naturlig skjønnhet.",
    vitenskap: "Velg søkeord relatert til vitenskap, laboratorier, forskning og mikroskop.",
    natur: "Velg søkeord relatert til naturen, planter, frukt, grønnsaker og sollys.",
    mat: "Velg søkeord relatert til mat, ernæring, gulrøtter, mango, søtpotet og matretter.",
    trening: "Velg søkeord relatert til trening, aktiv livsstil, utendørs aktiviteter og helse.",
  };
  return `\n- Plasser nøyaktig ${imageCount} kontekstuelle bilder i artikkelen.
- PLASSERING: Sett det første bildet rett etter første avsnitt under første H2. Sett påfølgende bilder etter første avsnitt under annenhver H2.
- Bildestil: ${styleInstructions[styleHint] || styleInstructions.livsstil}
- SØKEORD-REGLER: Hvert data-query MÅ være unikt og svært spesifikt for seksjonsinnholdet. Bruk 3-5 engelske ord. Unngå generiske ord som 'health', 'beauty', 'wellness' alene. Inkluder det spesifikke emnet: f.eks. 'woman applying sunscreen beach', 'orange carrots vitamin A food', 'collagen supplement capsules marble surface'.
- ALT-TEKST: Alt-teksten må beskrive det forventede bildeinnholdet spesifikt for skjermlesere — ikke gjenta artikkeltittelen.`;
}

export const IMAGE_STYLES = ["livsstil", "vitenskap", "natur", "mat", "trening"] as const;

export interface ArticleGenerationRequest {
  keyword: string;
  targetAudience?: string;
  tone?: string;
  length?: "short" | "medium" | "long";
  additionalContext?: string;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface GeneratedArticle {
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  metaTitle: string;
  metaDescription: string;
  keywords: string;
  suggestedCategory: string;
}

export interface HumanPassDiffPayload {
  originalHtml: string;
  polishedHtml: string;
  removedPhrases: Array<{ phrase: string; count: number; category: "filler" | "connector" }>;
  changed: boolean;
}

export interface GeneratedArticleWithUsage extends GeneratedArticle {
  usage: TokenUsage;
  // Task #2414 — diffen fra human-pass for at kall-stedet (som har articleId)
  // kan logge originalen i ai_audit_logs etter persistering. Settes alltid
  // når human-pass faktisk endret noe.
  humanPassDiff?: HumanPassDiffPayload;
}

export interface ArticleCTA {
  headline: string;
  subheadline: string;
  callToAction: string;
}

export interface TopicProposal {
  keyword: string;
  title: string;
  reasoning: string;
  introPreview: string;
  suggestedCategory: string;
  contentGoal?: string;
  searchIntent?: string;
  suggestedImageCount?: number;
  suggestedLength?: string;
}

export interface ArticleOutline {
  title: string;
  metaTitle: string;
  metaDescription: string;
  outline: { heading: string; type: "h2" | "h3"; description: string }[];
  internalLinkSuggestions: string[];
  externalLinkSuggestions: { url: string; anchor: string }[];
  faqItems: { question: string; answer: string }[];
  estimatedWordCount: number;
}

export interface FullArticleGeneration {
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  metaTitle: string;
  metaDescription: string;
  keywords: string;
  faqSchema: { question: string; answer: string }[];
  internalLinks: { slug: string; anchor: string }[];
  externalLinks: { url: string; anchor: string }[];
  shortAnswer: string;
  definitions: { term: string; definition: string }[];
  howToSteps: { name: string; text: string }[] | null;
  citations: { title: string; url: string; publisher: string }[];
  usage?: TokenUsage;
  // Task #2414 — diff for human-pass på generert tekst.
  humanPassDiff?: HumanPassDiffPayload;
}

export interface ArticleCompleteResult extends FullArticleGeneration {
  ctaHeadline: string;
  ctaSubheadline: string;
  ctaCallToAction: string;
  internalLinkSlugs: string[];
}

export interface CopilotRequest {
  message: string;
  context: {
    title: string;
    content: string;
    excerpt: string;
  };
  history?: Array<{ role: string; content: string }>;
}

export interface CopilotResponse {
  response: string;
  suggestion?: {
    type: "content" | "title" | "seo" | "improvement";
    preview: string;
  };
}

export interface ArticleRefreshResult {
  title: string;
  content: string;
  excerpt: string;
  metaTitle: string;
  metaDescription: string;
  shortAnswer: string;
  usage?: TokenUsage;
}

export interface PerformanceInsight {
  rule: string;
  category: string;
  weight: number;
}

export interface AdAngle {
  type: string;
  hook: string;
  recommendedPlatform: string;
  recommendedCTA: string;
}

export interface GenerateAdAnglesParams {
  productContext: string;
  targetAudience: string;
  seasonOrSituation?: string;
  campaignGoal: string;
}

export interface AdCopyGenerationParams {
  campaignObjective: string;
  productInfo?: string;
  targetAudience?: string;
  copyFramework: string;
  numVariants: number;
  tone?: string;
  knowledgeBaseContext?: string;
  articleContext?: string;
  platform?: string;
  angleContext?: string;
}

export interface GeneratedAdVariant {
  primaryText: string;
  headline: string;
  description: string;
  callToAction: string;
}

export interface TargetingSuggestion {
  name: string;
  type: string;
  interests: string[];
  demographics: { ageMin: number; ageMax: number; gender: string };
  locations: string[];
  reasoning: string;
  estimatedReach?: string;
  lookalikeSeed?: string;
}

export interface AdVariantPerformanceData {
  variantId: string;
  variantLabel: string;
  copyFramework?: string;
  primaryText: string;
  headline: string;
  description: string;
  callToAction: string;
  impressions: number;
  clicks: number;
  spend: number;
  conversions: number;
  revenue: number;
  cpa: number;
  roas: number;
  ctr: number;
}

export interface AdPerformanceAnalysis {
  summary: string;
  winners: string[];
  losers: string[];
  recommendations: string[];
  nextSteps: string[];
  patternInsights: string[];
}

export interface AdBuilderFormState {
  campaign?: {
    name?: string;
    objective?: string;
    budget?: number;
    budgetType?: string;
    notes?: string;
    startDate?: string;
    endDate?: string;
  };
  targeting?: {
    ageMin?: number;
    ageMax?: number;
    gender?: string;
    locations?: string[];
    interests?: string[];
    customAudience?: string;
  };
  variants?: Array<{
    variantLabel: string;
    primaryText: string;
    headline: string;
    description: string;
    callToAction: string;
  }>;
  copyFramework?: string;
  tone?: string;
}

export interface AdBuilderChatResponse {
  reply: string;
  updates?: Partial<AdBuilderFormState>;
}

export interface QuickLaunchVariant {
  headline: string;
  primaryText: string;
  callToAction: string;
  angle: string;
}

export interface AdOptimizationReport {
  summary: string;
  winnerPatterns: string[];
  loserPatterns: string[];
  suggestions: Array<{
    headline: string;
    primaryText: string;
    reasoning: string;
  }>;
  actionItems: string[];
}

export interface StudioAngle {
  type: string;
  hook: string;
  description: string;
  audienceMatch: string;
  platformRecommendation: string;
  emotionalTrigger: string;
}

export interface GenerateStudioAnglesParams {
  objective: string;
  targetAudience: string;
  message: string;
  platforms: string[];
  tone: string;
  knowledgeBaseContext?: string;
}

export interface StudioPlatformCopy {
  platform: string;
  fields: Record<string, string>;
}

export interface GenerateStudioCopyParams {
  objective: string;
  targetAudience: string;
  message: string;
  platforms: string[];
  tone: string;
  angle: StudioAngle;
  angleIndex: number;
  knowledgeBaseContext?: string;
}

export async function getAiMemoryContext(): Promise<string> {
  try {
    const [styleRules, contentRules, toneRules, performanceRules] = await Promise.all([
      db.select().from(aiFeedbackRules).where(and(eq(aiFeedbackRules.ruleType, "style"), eq(aiFeedbackRules.isActive, true))),
      db.select().from(aiFeedbackRules).where(and(eq(aiFeedbackRules.ruleType, "content"), eq(aiFeedbackRules.isActive, true))),
      db.select().from(aiFeedbackRules).where(and(eq(aiFeedbackRules.ruleType, "tone"), eq(aiFeedbackRules.isActive, true))),
      db.select().from(aiFeedbackRules).where(and(eq(aiFeedbackRules.ruleType, "performance"), eq(aiFeedbackRules.isActive, true))),
    ]);

    const allRules = [...styleRules, ...contentRules, ...toneRules, ...performanceRules];
    if (allRules.length === 0) return "";

    let context = "\n\n**AI-MINNE — Lærte regler fra tidligere tilbakemeldinger (FØLG DISSE):**\n";
    
    if (styleRules.length > 0) {
      context += "\nStil-regler:\n";
      styleRules.forEach(r => { context += `- ${r.rule} (kilde: ${r.sourceType || "ukjent"}, brukt ${r.timesApplied}x)\n`; });
    }
    if (contentRules.length > 0) {
      context += "\nInnholdsregler:\n";
      contentRules.forEach(r => { context += `- ${r.rule} (kilde: ${r.sourceType || "ukjent"}, brukt ${r.timesApplied}x)\n`; });
    }
    if (toneRules.length > 0) {
      context += "\nTone-regler:\n";
      toneRules.forEach(r => { context += `- ${r.rule} (kilde: ${r.sourceType || "ukjent"}, brukt ${r.timesApplied}x)\n`; });
    }
    if (performanceRules.length > 0) {
      context += "\n**Layer 3 — Ytelsesbaserte mønstre (fra faktisk data):**\n";
      performanceRules.forEach(r => { context += `- ${r.rule} (vekt: ${r.weight || 5}, brukt ${r.timesApplied}x)\n`; });
    }

    return context;
  } catch {
    return "";
  }
}

export async function getStyleGuide(): Promise<string> {
  try {
    const [settings] = await db.select().from(pipelineSettings).limit(1);
    if (!settings?.styleGuide) return "";
    return `\n\n**REDAKSJONELL STILGUIDE (FØLG ALLTID):**\n${settings.styleGuide}\n`;
  } catch {
    return "";
  }
}
