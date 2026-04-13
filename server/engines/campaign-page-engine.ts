import { routeModelCall, parseJsonObject } from './model-router';
import type { CampaignPageType, CampaignPageSection } from '@shared/schema';

export interface PageGenerationInput {
  pageType: CampaignPageType;
  angle: string;
  tone: string;
  productProfile: {
    name: string;
    description: string;
    ingredients?: string;
    price?: string;
    usp?: string;
  };
  brandRules?: {
    approvedClaims?: string[];
    forbiddenClaims?: string[];
  };
  galleryAssets?: Array<{ url: string; alt?: string; category?: string }>;
  adCopyText?: string;
}

export interface GeneratedPageContent {
  title: string;
  sections: CampaignPageSection[];
  seoMeta: { title: string; description: string; keywords?: string };
  conversionChecks: {
    hasHero: boolean;
    hasUsp: boolean;
    hasSocialProof: boolean;
    hasCta: boolean;
    isMobileOptimized: boolean;
  };
}

const TEMPLATE_SPECS: Record<CampaignPageType, { label: string; sectionTypes: string[]; description: string }> = {
  conversion_lp: {
    label: 'Conversion Landing Page',
    sectionTypes: ['hero', 'usp_grid', 'testimonials', 'product_highlight', 'cta_block', 'urgency_banner', 'faq'],
    description: 'Kort, CTA-fokusert side med hero, USP-grid, testimonials, produkthøydepunkt og urgency-element. Maksimer konvertering.',
  },
  native_advertorial: {
    label: 'Native Advertorial',
    sectionTypes: ['magazine_header', 'byline', 'ingress', 'article_body', 'faktaboks', 'quote_block', 'ingredient_deep_dive', 'subtle_cta', 'article_cta'],
    description: 'Avismatchende stil som virker som redaksjonelt innhold. Byline, ingress, faktabokser, sitater, og subtile CTA-elementer.',
  },
  editorial_review: {
    label: 'Editorial Review',
    sectionTypes: ['review_header', 'test_journal', 'score_panel', 'comparison_table', 'pros_cons', 'conclusion', 'review_cta'],
    description: 'Dag-for-dag testjournal, score-panel med delkarakterer, sammenligningstabell, fordeler/ulemper, konklusjon og CTA.',
  },
};

export function getTemplateSpecs() {
  return TEMPLATE_SPECS;
}

export async function generateCampaignPageContent(input: PageGenerationInput): Promise<GeneratedPageContent> {
  const spec = TEMPLATE_SPECS[input.pageType];

  const galleryContext = input.galleryAssets?.length
    ? `\n**Tilgjengelige bilder:**\n${input.galleryAssets.map(a => `- ${a.url} (${a.alt || a.category || 'bilde'})`).join('\n')}`
    : '';

  const adCopyContext = input.adCopyText
    ? `\n**Annonsetekst (sørg for budskapsamsvar/message match med denne):**\n${input.adCopyText}`
    : '';

  const complianceRules = input.brandRules
    ? `\n**Godkjente påstander:** ${input.brandRules.approvedClaims?.join('; ') || 'Ingen spesifisert'}
**Forbudte påstander (ALDRI bruk):** ${input.brandRules.forbiddenClaims?.join('; ') || 'Ingen spesifisert'}`
    : '';

  const prompt = `Du er en ekspert kampanjeside-generator for ${input.productProfile.name}.

**SIDETYPE:** ${spec.label}
**Beskrivelse:** ${spec.description}

**Produkt:**
Navn: ${input.productProfile.name}
Beskrivelse: ${input.productProfile.description}
${input.productProfile.ingredients ? `Ingredienser: ${input.productProfile.ingredients}` : ''}
${input.productProfile.price ? `Pris: ${input.productProfile.price}` : ''}
${input.productProfile.usp ? `USP: ${input.productProfile.usp}` : ''}

**Vinkling:** ${input.angle}
**Tone:** ${input.tone}
${complianceRules}
${adCopyContext}
${galleryContext}

**SEKSJONSTYPER som skal genereres (i rekkefølge):**
${spec.sectionTypes.map((s, i) => `${i + 1}. ${s}`).join('\n')}

Generer komplett sideinnhold. Hver seksjon må ha:
- id: unik identifikator (f.eks. "hero-1")
- type: en av seksjonstypene over
- content: objekt med relevante felter for seksjonstypen
- order: nummer for rekkefølge

**Innholdsregler per seksjonstype:**
- hero: { heading, subheading, ctaText, ctaUrl, backgroundImage?, badge? }
- usp_grid: { items: [{ icon, title, description }] }
- testimonials: { items: [{ name, location?, text, rating }] }
- product_highlight: { heading, description, features: [string], image?, price? }
- cta_block: { heading, description, ctaText, ctaUrl, price?, discount? }
- urgency_banner: { text, countdown? }
- faq: { items: [{ question, answer }] }
- magazine_header: { publication, category, sponsorLabel }
- byline: { author, source, date? }
- ingress: { text }
- article_body: { paragraphs: [{ heading?, text, image? }] }
- faktaboks: { title, items: [string] }
- quote_block: { quote, author, role? }
- ingredient_deep_dive: { heading, ingredients: [{ name, amount, description }] }
- subtle_cta: { heading, ctaText, ctaUrl, price? }
- article_cta: { heading, description, ctaText, ctaUrl, features?: [string] }
- review_header: { productName, category, reviewDate, overallScore }
- test_journal: { entries: [{ day, title, observation }] }
- score_panel: { overall, categories: [{ name, score, maxScore }] }
- comparison_table: { products: [{ name, scores: Record<string, number>, isHighlighted? }] }
- pros_cons: { pros: [string], cons: [string] }
- conclusion: { heading, text, verdict }
- review_cta: { heading, ctaText, ctaUrl, price?, verdict? }

**VIKTIG:**
- Skriv på norsk bokmål
- ALDRI bruk medisinske påstander
- Bruk EFSA-godkjente formuleringer
- Innholdet skal føles autentisk og troverdig
- Alle seksjoner MÅ ha relevante felter utfylt

Returner kun et JSON-objekt:
{
  "title": "Sidetittel",
  "sections": [...array av seksjoner...],
  "seoMeta": { "title": "SEO-tittel", "description": "Meta-beskrivelse", "keywords": "kommaseparerte nøkkelord" }
}`;

  const response = await routeModelCall({
    tier: 'reasoning',
    userPrompt: prompt,
    maxTokens: 8192,
  });

  const parsed = parseJsonObject(response.text) as {
    title: string;
    sections: CampaignPageSection[];
    seoMeta: { title: string; description: string; keywords?: string };
  };

  const sectionTypes = (parsed.sections || []).map(s => s.type);
  const conversionChecks = {
    hasHero: sectionTypes.some(t => ['hero', 'review_header', 'magazine_header'].includes(t)),
    hasUsp: sectionTypes.some(t => ['usp_grid', 'product_highlight', 'ingredient_deep_dive', 'pros_cons'].includes(t)),
    hasSocialProof: sectionTypes.some(t => ['testimonials', 'quote_block', 'score_panel'].includes(t)),
    hasCta: sectionTypes.some(t => ['cta_block', 'subtle_cta', 'article_cta', 'review_cta'].includes(t)),
    isMobileOptimized: true,
  };

  return {
    title: parsed.title || 'Kampanjeside',
    sections: (parsed.sections || []).map((s, i) => ({
      ...s,
      id: s.id || `section-${i}`,
      order: s.order ?? i,
    })),
    seoMeta: parsed.seoMeta || { title: parsed.title || '', description: '' },
    conversionChecks,
  };
}

export interface MessageMatchResult {
  score: number;
  matchedElements: string[];
  suggestions: string[];
  adTextSummary: string;
  lpSummary: string;
}

export async function evaluateMessageMatch(
  adText: string,
  lpSections: CampaignPageSection[]
): Promise<MessageMatchResult> {
  const lpContent = lpSections
    .map(s => JSON.stringify(s.content))
    .join('\n');

  const prompt = `Du er en message-match-ekspert. Evaluer om landingssiden matcher annonseteksten.

**ANNONSETEKST:**
${adText}

**LANDINGSSIDE-INNHOLD:**
${lpContent.substring(0, 4000)}

Evaluer:
1. Budskapsamsvar: Er hovedbudskapet i annonsen reflektert på landingssiden?
2. Tonalt samsvar: Stemmer tonen mellom annonse og LP?
3. Løftesamsvar: Leverer LPen på det annonsen lover?
4. CTA-kontinuitet: Følger LP-CTA naturlig fra annonsen?
5. Visuell konsistens: Er det visuell sammenheng (farger, stil)?

Returner kun JSON:
{
  "score": 0-100,
  "matchedElements": ["element som matcher godt"],
  "suggestions": ["forslag til forbedring"],
  "adTextSummary": "kort oppsummering av annonsens budskap",
  "lpSummary": "kort oppsummering av LP-innhold"
}`;

  const response = await routeModelCall({
    tier: 'fast',
    userPrompt: prompt,
    maxTokens: 2048,
  });

  const parsed = parseJsonObject(response.text) as MessageMatchResult;
  return {
    score: typeof parsed.score === 'number' ? Math.min(100, Math.max(0, parsed.score)) : 50,
    matchedElements: Array.isArray(parsed.matchedElements) ? parsed.matchedElements : [],
    suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions : [],
    adTextSummary: parsed.adTextSummary || '',
    lpSummary: parsed.lpSummary || '',
  };
}

export function generateUtmParams(page: { slug: string; pageType: string; campaignId?: string | null; abVariantLabel?: string | null }) {
  return {
    utmSource: 'campaign_page',
    utmMedium: page.pageType.replace('_', '-'),
    utmCampaign: page.campaignId || page.slug,
    utmContent: page.abVariantLabel ? `${page.slug}-${page.abVariantLabel}` : page.slug,
  };
}

export function generateTrackingUrl(baseUrl: string, page: { slug: string; pageType: string; campaignId?: string | null; abVariantLabel?: string | null }) {
  const utm = generateUtmParams(page);
  const params = new URLSearchParams({
    utm_source: utm.utmSource,
    utm_medium: utm.utmMedium,
    utm_campaign: utm.utmCampaign,
    utm_content: utm.utmContent,
  });
  return `${baseUrl}/lp/${page.slug}?${params.toString()}`;
}
