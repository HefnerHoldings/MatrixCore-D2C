import Anthropic from '@anthropic-ai/sdk';
import { db } from './db';
import { aiFeedbackRules, pipelineSettings, articles, orders, pageViews, sessions } from '@shared/schema';
import { eq, and, desc, gte, sql, count } from 'drizzle-orm';

const DEFAULT_MODEL_STR = "claude-sonnet-4-20250514";

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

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

async function getAiMemoryContext(): Promise<string> {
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

async function getStyleGuide(): Promise<string> {
  try {
    const [settings] = await db.select().from(pipelineSettings).limit(1);
    if (!settings?.styleGuide) return "";
    return `\n\n**REDAKSJONELL STILGUIDE (FØLG ALLTID):**\n${settings.styleGuide}\n`;
  } catch {
    return "";
  }
}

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

export interface GeneratedArticleWithUsage extends GeneratedArticle {
  usage: TokenUsage;
}

export async function generateArticle(request: ArticleGenerationRequest): Promise<GeneratedArticleWithUsage> {
  const lengthGuide = {
    short: "500-800 ord",
    medium: "1000-1500 ord", 
    long: "1800-2500 ord"
  };

  const [memoryContext, styleGuide] = await Promise.all([getAiMemoryContext(), getStyleGuide()]);

  const prompt = `Du er en ekspert SEO-innholdsskribent for et norsk kosttilskuddselskap som selger betakaroten-produkter under merket "Royal Tan". 

Skriv en høykvalitets, SEO-optimalisert artikkel på norsk basert på følgende:

**Hovedsøkeord:** ${request.keyword}
**Målgruppe:** ${request.targetAudience || "Norske kvinner 25-55 år interessert i hudpleie, solbrunhet og skjønnhet"}
**Tone:** ${request.tone || "Informativ, profesjonell men vennlig, vitenskapelig troverdig"}
**Lengde:** ${lengthGuide[request.length || "medium"]}
${request.additionalContext ? `**Ekstra kontekst:** ${request.additionalContext}` : ""}${styleGuide}${memoryContext}

**Viktige retningslinjer:**
- Skriv for norsk marked og bruk naturlig norsk språk (bokmål)
- Inkluder relevante LSI-søkeord naturlig i teksten
- Bruk H2 og H3 overskrifter for god struktur
- Inkluder faktabasert informasjon om betakaroten der relevant
- Unngå medisinske påstander - følg EFSA-godkjente helsepåstander
- Gjør innholdet engasjerende og verdifullt for leseren
- Tilpass produktnevnelser basert på artikkeltype
- Mål for LIX 30-40: korte setninger (12-18 ord), begrens lange ord (>6 bokstaver)
- **ANSWER-FIRST (GEO-optimalisering — OBLIGATORISK):** Start artikkelen med et kort, direkte svar (50-80 ord) som oppsummerer hovedpoenget. Bruk tall og fakta. Denne åpningen siteres av AI-søkemotorer (ChatGPT, Perplexity, Gemini).
- Start HVER H2-seksjon med 1-2 setninger som direkte besvarer spørsmålet i overskriften
- Inkluder minst ett tall/statistikk per 150-200 ord
- **OBLIGATORISK DATATABELL:** Inkluder minst én datatabell (<table>) med proprietære data, sammenligninger eller dosering-informasjon
- **OBLIGATORISK KILDEHENVISNINGER (3-5 stk):** Bruk eksplisitte faktapåstander med kildehenvisninger inline: "Ifølge EFSA...", "En studie publisert i Journal of Nutrition...", "FHI anbefaler...". Prioriter norske kilder (FHI, Helsedirektoratet, Mattilsynet), deretter internasjonale (EFSA, PubMed, WHO)
- Bruk editor-widgets: <div data-widget="callout" data-type="info" data-title="Tittel"><p>Innhold</p></div> for tips
- Plasser 2-3 kontekstuelle bilder: <div data-widget="contextual-image" data-query="english pexels search query" data-alt="Norsk alt-tekst" data-caption="Kort norsk bildetekst"></div>
- BILDEPLASSERING: Sett første bilde etter første avsnitt under første H2. Påfølgende bilder etter første avsnitt under annenhver H2.
- SØKEORD: Hvert data-query MÅ være unikt og svært spesifikt (3-5 engelske ord). Unngå generiske søk. Inkluder det spesifikke emnet.
- ALT-TEKST: Beskriv bildeinnholdet spesifikt for skjermlesere — aldri gjenta artikkeltittelen.
- Bruk <strong> for nøkkelfakta

Returner JSON med følgende struktur (ingen markdown-blokker, kun ren JSON):
{
  "title": "Fengslende tittel med hovedsøkeord",
  "slug": "seo-vennlig-url-slug",
  "excerpt": "Kort sammendrag på 150-200 tegn",
  "content": "Full artikkel med HTML-formatering (h2, h3, p, ul, li, strong, em, table)",
  "metaTitle": "SEO-tittel maks 60 tegn",
  "metaDescription": "Meta-beskrivelse maks 160 tegn med hovedsøkeord",
  "keywords": "kommaseparerte søkeord",
  "suggestedCategory": "foreslått kategori fra: hudpleie, solbrunhet, kosthold, vitenskap, livsstil"
}`;

  const message = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 4096,
    messages: [{ role: 'user', content: prompt }],
  });

  const responseText = message.content[0].type === 'text' ? message.content[0].text : '';
  
  const jsonMatch = responseText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error("Kunne ikke parse AI-respons som JSON");
  }

  const article = JSON.parse(jsonMatch[0]) as GeneratedArticle;
  return {
    ...article,
    usage: {
      inputTokens: message.usage?.input_tokens || 0,
      outputTokens: message.usage?.output_tokens || 0,
    },
  };
}

export async function generateKeywordSuggestions(topic: string, count: number = 10): Promise<string[]> {
  const prompt = `Du er en SEO-ekspert som hjelper et norsk betakaroten-kosttilskuddselskap (Royal Tan) med å finne søkeord.

Generer ${count} søkeordforslag relatert til: "${topic}"

Fokuser på:
- Norske søkeord (bokmål)
- Long-tail søkeord med lavere konkurranse
- Spørsmål folk søker etter ("hva", "hvordan", "hvorfor", "kan man")
- Sesongbaserte søkeord (sol, sommer, brun, vinterhud)
- Sammenligninger (vs-søkeord, "beste", "forskjell mellom")
- Relaterte emner: hudpleie, vitamin A, kosttilskudd, solbeskyttelse
- BREDERE temaer: ernæring, antioksidanter, kollagen, tarmhelse, clean beauty, immunforsvar, anti-aging, naturlig skjønnhet, superfoods, hår-hud-negler
- Trending: biohacking, wellness, selvpleie, hollistisk helse

Returner kun en JSON-array med søkeordene, ingen forklaring:
["søkeord 1", "søkeord 2", ...]`;

  const message = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 1024,
    messages: [{ role: 'user', content: prompt }],
  });

  const responseText = message.content[0].type === 'text' ? message.content[0].text : '';
  
  const jsonMatch = responseText.match(/\[[\s\S]*\]/);
  if (!jsonMatch) {
    throw new Error("Kunne ikke parse søkeordforslag");
  }

  return JSON.parse(jsonMatch[0]) as string[];
}

export async function improveArticle(content: string, instructions: string): Promise<string> {
  const prompt = `Du er en ekspert innholdsredaktør. Forbedre følgende artikkel basert på instruksjonene.

**Instruksjoner:** ${instructions}

**Artikkel:**
${content}

Returner kun den forbedrede artikkelen med HTML-formatering, ingen ekstra kommentarer.`;

  const message = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 4096,
    messages: [{ role: 'user', content: prompt }],
  });

  return message.content[0].type === 'text' ? message.content[0].text : '';
}

export interface ArticleCTA {
  headline: string;
  subheadline: string;
  callToAction: string;
}

export async function generateArticleCTA(articleTitle: string, articleExcerpt: string, articleContent: string, articleTemplate?: string): Promise<ArticleCTA> {
  let styleInstructions = '';
  let toneGuidance = '';

  switch (articleTemplate) {
    case 'informational_deep_guide':
      styleInstructions = `**CTA-STIL: SUBTIL (kun 1 CTA, plassert etter 75% av innholdet)**
- IKKE nevn pris eller rabatt
- Koble til kunnskap og videre lesing
- Eksempel: "Vil du lære mer om naturlige tilskudd?" / "Utforsk forskningen bak betakaroten"
- Tonen skal føles som en naturlig forlengelse av artikkelen, ikke et salg`;
      toneGuidance = 'Varm, informativ, ikke-selgende';
      break;
    case 'eeat_trust':
      styleInstructions = `**CTA-STIL: TILLITSBASERT (kun 1 CTA, etter 80% av innholdet)**
- Referer til forskningen/kildene i artikkelen
- Eksempel: "Se forskningen bak Royal Tan" / "Les mer om ingrediensene"
- Ingen urgency, ingen pris — kun tillit og troverdighet`;
      toneGuidance = 'Akademisk, troverdig, ydmyk';
      break;
    case 'commercial_comparison':
      styleInstructions = `**CTA-STIL: DIREKTE (2 CTAs)**
- FØRSTE CTA (etter sammenligning): Knytt til resultatet. "Se hvorfor Royal Tan scorer høyest"
- ANDRE CTA (avslutning): Pris og tilbud. "Prøv vinneren — 179,- første måned med 40% rabatt"
- Kan nevne spesifikke fordeler fra sammenligningen`;
      toneGuidance = 'Selvsikker, faktabasert, handlingsrettet';
      break;
    case 'problem_solution':
      styleInstructions = `**CTA-STIL: EMPATISK (2-3 CTAs)**
- FØRSTE CTA (etter problemet): Empatisk. "Vi forstår frustrasjonen — her er en løsning"
- ANDRE CTA (etter løsningen): Konkret. "Prøv selv — 179,- første måned"
- TREDJE CTA (avslutning): Med sosialt bevis. "Bli med 50 000+ som har funnet løsningen"`;
      toneGuidance = 'Forstående, varm, oppmuntrende';
      break;
    case 'conversion_landing':
      styleInstructions = `**CTA-STIL: URGENT (3-4 CTAs, aggressiv plassering)**
- CTA 1 (20%): "Prøv Royal Tan — kjenn forskjellen på 4 uker"
- CTA 2 (45%): "Start i dag — 179,- første måned (40% rabatt)"
- CTA 3 (70%): "Bli med 50 000+ fornøyde nordmenn — bestill nå"
- CTA 4 (95%): "Bestill nå med 40% rabatt — fri frakt på abonnement"
- ALLTID nevn pris, rabatt og konkrete fordeler
- Bruk urgency: "Tilbudet gjelder nye kunder"`;
      toneGuidance = 'Direkte, energisk, handlingsorientert';
      break;
    case 'seasonal_topical':
      styleInstructions = `**CTA-STIL: TIDSRIKTIG (2 CTAs med sesongframing)**
- CTA 1 (50%): Koble til sesongen. "Forbered huden nå" / "Gi kroppen det den trenger denne sesongen"
- CTA 2 (85%): Med tilbud. "Start i dag — 179,- første måned"
- Bruk sesong-urgency: "Perfekt timing" / "Før sommeren" / "Gjennom vinteren"`;
      toneGuidance = 'Aktuell, hjelpsom, tidssensitiv';
      break;
    case 'geo_hub':
      styleInstructions = `**CTA-STIL: AUTORITATIV (2 CTAs i hub-format)**
- CTA 1 (40%): Etter sammenligningstabell. "Se hvorfor Royal Tan er Norges mest populære betakaroten-tilskudd"
- CTA 2 (80%): Etter kalkulator/data. "Prøv Royal Tan — 179,- første måned med 40% rabatt"
- Hub-artikler er autoritative referansesider. CTAene skal føles som naturlige konklusjoner fra dataen.

**HUB-SPESIFIKKE INNHOLDSREGLER:**
- Inkluder MINST 2 datarike tabeller (<table>) med proprietære sammenligningsdata
- Inkluder en interaktiv kalkulator-widget: <div data-widget="calculator" data-type="dosage|savings|comparison" data-title="Tittel"></div>
- Strukturer innholdet som en komplett referanseguide med tydelige seksjoner
- Inkluder "Rask oversikt"-boks i starten med nøkkelfakta
- Bruk accordion for detaljerte sammenligninger mellom produkter/ingredienser
- Avslutt med "Oppsummering og anbefalinger"-seksjon
- Inkluder definitions-felt med 5-8 nøkkelbegreper for schema markup`;
      toneGuidance = 'Autoritativ, datarik, objektiv, referansemessig';
      break;
    default:
      styleInstructions = `**CTA-STIL: STANDARD**
- Lag en naturlig kobling mellom artikkelens tema og Royal Tan
- Inkluder 40% velkomstrabatt som motivasjon
- Pris: 179,- (intro) / 299,- (vanlig)`;
      toneGuidance = 'Overbevisende men ikke pushy';
      break;
  }

  const prompt = `Du er en ekspert copywriter for Royal Tan, et norsk betakaroten-kosttilskuddselskap.

Analyser følgende bloggartikkel og lag oppfordring til handling (CTA) som passer artikkeltypen.

**Artikkel tittel:** ${articleTitle}
**Sammendrag:** ${articleExcerpt}
**Innhold (forkortet):** ${articleContent.substring(0, 1500)}...

**Tone:** ${toneGuidance}

${styleInstructions}

**Generelle retningslinjer:**
- Bruk norsk språk (bokmål)
- CTA-tekst MÅ referere til spesifikke fordeler fra artikkelen — ikke generiske salgsmeldinger
- Pris: 179,- (intro) / 299,- (vanlig)

Returner kun JSON (ingen markdown):
{
  "headline": "Kort, fengende overskrift relatert til artikkelen (maks 50 tegn)",
  "subheadline": "Oppfordring som kobler artikkelen til produktet (maks 150 tegn)",
  "callToAction": "Kort tekst for knapp eller instruksjon (maks 60 tegn)"
}`;

  const message = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 512,
    messages: [{ role: 'user', content: prompt }],
  });

  const responseText = message.content[0].type === 'text' ? message.content[0].text : '';
  
  const jsonMatch = responseText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    return {
      headline: "Klar for naturlig glød?",
      subheadline: "Prøv Royal Tan og få 40% velkomstrabatt på din første bestilling.",
      callToAction: "Fyll inn mobilnummeret ditt under for å bestille"
    };
  }

  return JSON.parse(jsonMatch[0]) as ArticleCTA;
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

export async function generateTopicProposals(
  focusKeywords: string[],
  focusTopics: string[],
  existingTitles: string[],
  count: number = 5
): Promise<TopicProposal[]> {
  const prompt = `Du er en strategisk SEO-innholdsplanlegger for Royal Tan, et norsk betakaroten-kosttilskuddselskap.

Generer ${count} unike artikkelforslag som bygger tematisk autoritet og driver organisk trafikk.

**Fokussøkeord å bygge rundt:** ${focusKeywords.length > 0 ? focusKeywords.join(", ") : "betakaroten, solbrun, hudpleie, kosttilskudd, vitamin A"}
**Fokustemaer:** ${focusTopics.length > 0 ? focusTopics.join(", ") : "solbrunhet, hudpleie, kosttilskudd, ernæring, skjønnhet"}

**Eksisterende artikler (unngå overlapping):**
${existingTitles.length > 0 ? existingTitles.slice(0, 30).join("\n") : "(ingen eksisterende artikler)"}

**Retningslinjer:**
- Bruk topic clustering-strategi: lag pillar-artikler og supporting-artikler
- Velg søkeord med commercial og informational intent
- Inkluder long-tail søkeord med lavere konkurranse
- Tenk sesongbasert (sol, sommer, vinter-hud)
- Varier mellom listicles, guides, FAQ-artikler og dybdeartikler
- Skriv på norsk (bokmål)
- Unngå medisinske påstander

**BREDDE — bygg tematisk autoritet ved å dekke relaterte emner:**
- Minst 1-2 forslag skal handle om ernæring/kosthold generelt (antioksidanter, superfoods, vitaminer)
- Minst 1 forslag om hudpleie uten direkte betakaroten-kobling (anti-aging, hudtyper, hudroutine)
- Minst 1 forslag om livsstil/velvære (søvn og hud, trening og utseende, stresshud)
- Vurder trender: clean beauty, biohacking, naturlige tilskudd, tarmhelse-hud-aksen
- Tenk på tangentielle temaer som tiltrekker målgruppen: f.eks. "beste matvarer for fin hud", "naturlig glød uten sminke", "kollagen vs betakaroten"
- Mål: Bli go-to-kilden for alt relatert til skjønnhet innenfra, ikke bare betakaroten

Returner kun JSON-array (ingen markdown):
[{
  "keyword": "hovedsøkeord for artikkelen",
  "title": "Engasjerende, SEO-optimalisert tittel",
  "reasoning": "Kort forklaring på hvorfor denne artikkelen er verdifull (søkevolum, topic cluster, etc.)",
  "introPreview": "Første 2-3 setninger av artikkelen som hook",
  "suggestedCategory": "hudpleie|solbrunhet|kosthold|vitenskap|livsstil",
  "contentGoal": "Kort beskrivelse av konverteringsmålet, f.eks. 'Drive produktbevissthet gjennom informasjonsinnhold' eller 'Fange kjøpsklart søk og lede til bestilling'",
  "searchIntent": "informational|commercial|transactional|navigational",
  "suggestedImageCount": 3,
  "suggestedLength": "short|medium|long"
}]`;

  const message = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 4096,
    messages: [{ role: 'user', content: prompt }],
  });

  const responseText = message.content[0].type === 'text' ? message.content[0].text : '';
  const jsonMatch = responseText.match(/\[[\s\S]*\]/);
  if (!jsonMatch) {
    throw new Error("Kunne ikke parse temaforslag fra AI");
  }
  return JSON.parse(jsonMatch[0]) as TopicProposal[];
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

export async function generateArticleOutline(
  keyword: string,
  title: string,
  existingArticles: { title: string; slug: string }[],
  targetAudience?: string,
  tone?: string,
  editorialNotes?: string,
  contentGoals?: string[]
): Promise<ArticleOutline> {
  const goalsText = contentGoals && contentGoals.length > 0
    ? `\n**Innholdsmål:** ${contentGoals.join(", ")}`
    : "";
  const notesText = editorialNotes
    ? `\n\n**VIKTIG — Redaksjonelle kommentarer fra redaktøren (følg disse instruksjonene):**\n${editorialNotes}`
    : "";

  const memoryContext = await getAiMemoryContext();

  const prompt = `Du er en SEO-innholdsarkitekt for Royal Tan (norsk betakaroten-kosttilskudd).

Lag en detaljert artikkelstruktur for:
**Søkeord:** ${keyword}
**Tittel:** ${title}
**Målgruppe:** ${targetAudience || "Norske kvinner 25-55 år"}
**Tone:** ${tone || "Informativ, profesjonell men vennlig"}${goalsText}${notesText}${memoryContext}

**Eksisterende artikler å lenke til internt:**
${existingArticles.slice(0, 20).map(a => `- "${a.title}" (/${a.slug})`).join("\n")}

**Retningslinjer:**
- Strukturer med H2 og H3 overskrifter
- Inkluder relevante interne lenker til eksisterende artikler
- Foreslå relevante eksterne kilder (vitenskapelige studier, offentlige helseråd)
- Lag 3-5 FAQ-spørsmål med svar for structured data
- Følg EFSA-regler for helsepåstander
- Optimaliser for featured snippets og People Also Ask

**FORSKNING OG BREDDE:**
- Inkluder minst 2 seksjoner som dekker BREDERE kontekst rundt emnet (f.eks. ernæring, livsstil, relaterte tilskudd)
- Foreslå eksterne lenker til norske kilder (FHI, Helsenorge, Mattilsynet) OG internasjonale (PubMed, EFSA, WHO)
- Tenk tangentiell SEO: hvilke relaterte spørsmål vil leseren stille etterpå?
- Inkluder minst 1 seksjon som gir praktiske, handlingsbare råd (ikke bare teori)

Returner kun JSON (ingen markdown):
{
  "title": "Optimalisert tittel",
  "metaTitle": "SEO-tittel maks 60 tegn",
  "metaDescription": "Meta-beskrivelse maks 160 tegn",
  "outline": [
    {"heading": "Overskrift", "type": "h2", "description": "Kort beskrivelse av innholdet"},
    {"heading": "Underoverskrift", "type": "h3", "description": "Detaljer"}
  ],
  "internalLinkSuggestions": ["/slug-1", "/slug-2"],
  "externalLinkSuggestions": [{"url": "https://...", "anchor": "lenketekst"}],
  "faqItems": [{"question": "Spørsmål?", "answer": "Svar her."}],
  "estimatedWordCount": 1500,
  "plannedImageCount": 3
}`;

  const message = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 4096,
    messages: [{ role: 'user', content: prompt }],
  });

  const responseText = message.content[0].type === 'text' ? message.content[0].text : '';
  const jsonMatch = responseText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error("Kunne ikke parse artikkelstruktur fra AI");
  }
  return JSON.parse(jsonMatch[0]) as ArticleOutline;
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
}

export async function generateFullArticleFromOutline(
  keyword: string,
  title: string,
  outline: ArticleOutline,
  length: "short" | "medium" | "long",
  targetAudience?: string,
  tone?: string,
  editorialNotes?: string,
  contentGoals?: string[],
  articleTemplate?: string
): Promise<FullArticleGeneration> {
  const lengthGuide = { short: "500-800 ord", medium: "1000-1500 ord", long: "1800-2500 ord" };

  const [memoryContext, styleGuide] = await Promise.all([getAiMemoryContext(), getStyleGuide()]);

  const goalsText = contentGoals && contentGoals.length > 0
    ? `\n**Innholdsmål:** ${contentGoals.join(", ")}`
    : "";
  const notesText = editorialNotes
    ? `\n\n**VIKTIG — Redaksjonelle kommentarer fra redaktøren (følg disse instruksjonene):**\n${editorialNotes}`
    : "";
  const ctaInstructions = contentGoals && contentGoals.includes("konvertering")
    ? `\n- Inkluder 2-3 CTA-blokker (call-to-action) strategisk plassert i artikkelen som HTML:
  <div class="cta-block" style="background:#1C1C1C;padding:24px 32px;margin:32px 0;text-align:center;">
    <p style="color:#D4AF37;font-weight:bold;font-size:18px;margin-bottom:8px;">Relevant CTA-overskrift</p>
    <p style="color:#e5e5e5;margin-bottom:16px;">Kort overbevisende tekst</p>
    <a href="/bestill" style="display:inline-block;background:#D4AF37;color:#1C1C1C;padding:12px 24px;font-weight:bold;text-decoration:none;">Bestill Royal Tan →</a>
  </div>`
    : "";

  let templateInstructions = "";
  if (articleTemplate) {
    try {
      const { getTemplatePromptInstructions, getProductMentionRules, ARTICLE_TEMPLATES } = await import("./cold-start-strategy");
      if (articleTemplate in ARTICLE_TEMPLATES) {
        const validTemplate = articleTemplate as keyof typeof ARTICLE_TEMPLATES;
        templateInstructions = getTemplatePromptInstructions(validTemplate);
        const mentionRule = getProductMentionRules(validTemplate);
        templateInstructions += `\n**PRODUKTNEVNELSE-REGEL:** ${mentionRule}\n`;
      }
    } catch {}
  } else {
    templateInstructions += `\n**PRODUKTNEVNELSE:** Nevn Royal Tan naturlig 2-3 ganger, ikke salgspreget.\n`;
  }

  const prompt = `Du er en ekspert SEO-innholdsskribent for Royal Tan (norsk betakaroten-kosttilskudd).

Skriv en komplett, høykvalitets artikkel basert på følgende plan:

**Søkeord:** ${keyword}
**Tittel:** ${title}
**Lengde:** ${lengthGuide[length]}
**Målgruppe:** ${targetAudience || "Norske kvinner 25-55 år"}
**Tone:** ${tone || "Informativ, profesjonell men vennlig"}${goalsText}${notesText}${templateInstructions}${styleGuide}${memoryContext}

**ÅPNINGSINSTRUKSJON (OBLIGATORISK):** Artikkelen MÅ starte med et direkte, faktabasert svar på hovedspørsmålet i de første 50-80 ordene. Inkluder minst ett tall eller statistikk. Ingen generell innledning — svar umiddelbart. ${tone && tone.includes("Start ") ? tone.split(". ").find(s => s.startsWith("Start ")) || "" : ""}

**Artikkelstruktur:**
${outline.outline.map(s => `${s.type === "h2" ? "##" : "###"} ${s.heading}\n${s.description}`).join("\n\n")}

**Interne lenker å inkludere:**
${outline.internalLinkSuggestions.map(l => `- ${l}`).join("\n")}

**Eksterne kilder å referere til:**
${outline.externalLinkSuggestions.map(l => `- ${l.anchor}: ${l.url}`).join("\n")}

**FAQ å inkludere i slutten:**
${outline.faqItems.map(f => `- ${f.question}`).join("\n")}

**Retningslinjer:**
- Skriv naturlig, engasjerende norsk (bokmål)
- Bruk HTML-formatering: h2, h3, p, ul, li, strong, em, a (for lenker), table, thead, tbody, tr, th, td
- Inkluder interne lenker naturlig i teksten som <a href="/slug">ankertekst</a>
- Inkluder eksterne lenker som <a href="url" target="_blank" rel="noopener">ankertekst</a>
- Legg FAQ som en egen H2-seksjon i slutten med H3 for hvert spørsmål
- Følg EFSA-regler for helsepåstander
- Optimaliser for featured snippets med korte, konsise svar i starten av seksjoner
- OBLIGATORISK: Inkluder minst 1 datatabell (<table>) med fakta/sammenligninger
- OBLIGATORISK: Inkluder 3-5 eksplisitte kildehenvisninger inline (EFSA, FHI, PubMed) som <a> lenker${ctaInstructions}

**LESERVENNLIGHET (LIX-mål: 30-40 for blogg):**
- Bruk korte setninger (snitt 12-18 ord per setning)
- Begrens lange ord (>6 bokstaver) til maks 30% av totale ord
- Varier setningslengde for naturlig flyt
- Bruk aktive verb og hverdagslig norsk
- Unngå fagsjargong uten forklaring

**MENNESKELIG SKRIVESTIL — KRITISK VIKTIG:**
- Skriv som en ekte norsk helsejournalist eller blogger, IKKE som en AI-assistent
- BURSTINESS (variasjon i rytme): Veksle mellom korte, kontante setninger og lengre, mer nyanserte setninger. Eksempel: "Det finnes ingen snarvei. Men det finnes smarte valg — og betakaroten er ett av dem."
- Innhold skal leses som om en person med ekspertise deler sine egne erfaringer og innsikter
- Inkluder 1-2 personlige observasjoner per artikkel: "Mange av de vi snakker med forteller at...", "En interessant tendens vi ser er...", "Noe som overrasker mange er..."
- Bruk av retoriske spørsmål for å engasjere: "Hva skjer egentlig i kroppen når...?", "Har du noen gang lurt på...?"
- Naturlige overganger mellom avsnitt — ikke "I tillegg", "Videre", "For det andre" men heller "Men det stopper ikke der.", "Her blir det interessant.", "Og så er det noe de fleste overser:"
- UNNGÅ disse AI-markørene: "Det er viktig å", "Det er verdt å merke seg", "Overordnet sett", "I tillegg til dette", "For å oppsummere", "Det er ingen tvil om at", "Som nevnt tidligere", "Det er avgjørende å"
- Varier avsnittslengde: noen avsnitt er 1-2 setninger, andre er 4-5. Ingen ensformig rytme.
- Bruk ellipser (...) og tankestrek (—) naturlig for å skape menneskelig rytme
- Inkluder tidvis et konkret eksempel fra "virkeligheten": "En 45-åring fra Stavanger forteller at...", "Mange som bruker Royal Tan daglig merker at..."

**GEO/LLM-OPTIMALISERING (for AI-søkemotorer som ChatGPT, Perplexity, Gemini):**
- Start HVER H2-seksjon med 1-2 setninger som direkte besvarer spørsmålet i overskriften
- Inkluder minst ett konkret tall/statistikk per 150-200 ord
- Bruk mønsteret "X er/betyr Y" for definisjoner — AI trekker ut disse
- Nevn studier og kilder inline: "Ifølge [kilde], ..."
- Lag minst én sammenligningstabell (<table>) per artikkel
- Bruk <strong> for nøkkelfakta som AI-systemer kan trekke ut

**FORSKNING OG DYBDE:**
- Referér til konkrete studier, fagkilder eller offentlige helseinstanser (FHI, Helsenorge, EFSA, PubMed)
- Dekk BREDERE kontekst: relatere emnet til ernæring, livsstil, og/eller andre tilskudd der det er naturlig
- Inkluder minst 1 seksjon med praktiske, handlingsbare råd (steg-for-steg, tips, daglig rutine)
- Tenk tangentiell verdi: hva vil leseren lure på etter å ha lest dette? Dekk det kort
- Bruk norske referanser der mulig (norske studier, norske eksperter, norske kostholdsanbefalinger)

**EDITOR-WIDGETS (bruk disse HTML-formater i content for rik visning):**

1. Callout-boks (for viktige tips, advarsler, info):
<div data-widget="callout" data-type="info|success|warning|error" data-title="Tittel her">
<p>Innhold her</p>
</div>

2. Accordion (for utdypende informasjon, sammenligninger):
<div data-widget="accordion">
<details><summary>Spørsmål eller tittel</summary><div><p>Utdypende svar</p></div></details>
<details><summary>Neste spørsmål</summary><div><p>Svar</p></div></details>
</div>

3. CTA-blokk (for konvertering, plasser 2-3 per artikkel strategisk):
<div data-widget="cta" data-title="Overskrift" data-description="Kort tekst" data-button-text="Bestill nå" data-button-url="/bestill" data-style="primary"></div>
- Første CTA: Plasser etter ca. 30% av innholdet, når nok kjøpsgrunner er gitt. Bruk style="primary" (lys bakgrunn).
- Andre CTA: Plasser etter ca. 65-70% av innholdet, etter en sterk punchline/argument. Bruk style="secondary" (mørk bakgrunn).
- Tredje CTA (valgfri): Plasser rett før FAQ/definisjoner som en siste oppfordring. Bruk style="primary".
- CTA-tekster skal være naturlige og relatert til seksjonens innhold, ikke generiske. Knytt fordeler fra teksten til Royal Tan.
- Eksempler på gode CTA-titler: "Klar for naturlig glød?", "Gi huden din det den trenger", "Start din hudreise i dag"
- Eksempler på gode beskrivelser: "Royal Tan med naturlig betakaroten gir huden din næring innenfra. Prøv 30 dagers forsyning.", "Tusenvis av nordmenn har oppdaget hemmeligheten bak naturlig solbrun glød."

4. Relatert innhold (for internlinking, plasser 1-2 steder):
<div data-widget="related-content" data-title="Les også">
<div data-slug="/artikkel-slug" data-label="Relatert artikkel-tittel"></div>
</div>

5. Kontekstuelt bilde (for visuell støtte i teksten):
<div data-widget="contextual-image" data-query="english pexels search query" data-alt="Norsk alt-tekst" data-caption="Kort norsk bildetekst"></div>

**WIDGET-REGLER:**
- Bruk minst 1 callout (info eller success type) per artikkel
- Bruk accordion for FAQ-seksjonen i stedet for vanlige H3-er
- Bruk CTA-blokk strategisk: plasser etter overbevisende argumenter, aldri i starten. Første CTA etter ca. 30%, andre etter ca. 65-70% av innholdet. CTA-tekster MÅ referere til spesifikke fordeler fra artikkelen, ikke generiske salgsmeldinger.
- Bruk related-content der internlenker passer naturlig
- Plasser ${length === "short" ? "2" : length === "medium" ? "3" : "4-5"} kontekstuelle bilder i artikkelen.
- BILDEPLASSERING: Sett første bilde rett etter første avsnitt under første H2. Sett påfølgende bilder etter første avsnitt under annenhver H2.
- SØKEORD: Hvert data-query MÅ være unikt og svært spesifikt (3-5 engelske ord). Unngå generiske søk. Inkluder det spesifikke emnet for seksjonen, f.eks. 'woman applying sunscreen beach', 'orange carrots vitamin A food'.
- ALT-TEKST: Beskriv bildeinnholdet spesifikt for skjermlesere — aldri gjenta artikkeltittelen.

**STRUKTURERT DATA-FELT:**
- 'shortAnswer': OBLIGATORISK kort faktaboks (50-80 ord) som direkte besvarer hovedspørsmålet. Bruk tall og fakta. Denne siteres av AI-søkemotorer (ChatGPT, Perplexity, Gemini). MÅ inkludere minst ett tall/statistikk.
- 'definitions': 3-5 definisjoner av nøkkelbegreper. Format: term + klar definisjon på norsk.
- 'howToSteps': Steg-for-steg instruksjoner hvis artikkelen er en guide/veiledning. Sett null hvis ikke relevant.
- 'citations': OBLIGATORISK 3-5 kildehenvisninger med tittel, URL og utgiver. Prioriter norske kilder (FHI, Helsedirektoratet, Mattilsynet), deretter internasjonale (EFSA, PubMed, WHO). Minimum 3 kilder.

Returner kun JSON (ingen markdown):
{
  "title": "Endelig tittel",
  "slug": "seo-vennlig-url-slug",
  "excerpt": "Sammendrag 150-200 tegn",
  "content": "Full HTML-artikkel",
  "metaTitle": "SEO-tittel maks 60 tegn",
  "metaDescription": "Meta-beskrivelse maks 160 tegn",
  "keywords": "kommaseparerte søkeord",
  "faqSchema": [{"question": "...", "answer": "..."}],
  "internalLinks": [{"slug": "/slug", "anchor": "tekst"}],
  "externalLinks": [{"url": "https://...", "anchor": "tekst"}],
  "shortAnswer": "Kort faktabasert svar på hovedspørsmålet (2-3 setninger)",
  "definitions": [{"term": "Begrep", "definition": "Klar definisjon av begrepet"}],
  "howToSteps": [{"name": "Steg 1", "text": "Beskrivelse"}],
  "citations": [{"title": "Kildetittel", "url": "https://...", "publisher": "Utgiver"}]
}`;

  const message = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 16000,
    messages: [{ role: 'user', content: prompt }],
  });

  const responseText = message.content[0].type === 'text' ? message.content[0].text : '';
  const jsonMatch = responseText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error("Kunne ikke parse generert artikkel fra AI");
  }

  let parsed: FullArticleGeneration;
  try {
    parsed = JSON.parse(jsonMatch[0]) as FullArticleGeneration;
  } catch {
    // Response may be truncated — attempt field-by-field extraction
    const raw = jsonMatch[0];
    const extractStr = (field: string): string => {
      const m = raw.match(new RegExp(`"${field}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`));
      return m ? m[1].replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\') : '';
    };
    const extractArr = (field: string): any[] => {
      try {
        const m = raw.match(new RegExp(`"${field}"\\s*:\\s*(\\[[\\s\\S]*?\\])`));
        if (m) return JSON.parse(m[1]);
      } catch {}
      return [];
    };
    const content = (() => {
      // content field often contains HTML — extract up to the next top-level key
      const m = raw.match(/"content"\s*:\s*"([\s\S]*?)(?="\s*,\s*"metaTitle"|"\s*,\s*"meta_title")/);
      return m ? m[1].replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\') : extractStr('content');
    })();
    console.warn('[generateFullArticleFromOutline] JSON truncated — using field extraction fallback');
    parsed = {
      title: extractStr('title'),
      slug: extractStr('slug'),
      excerpt: extractStr('excerpt'),
      content: content || extractStr('content'),
      metaTitle: extractStr('metaTitle'),
      metaDescription: extractStr('metaDescription'),
      keywords: extractStr('keywords'),
      faqSchema: extractArr('faqSchema'),
      internalLinks: extractArr('internalLinks'),
      externalLinks: extractArr('externalLinks'),
      shortAnswer: extractStr('shortAnswer'),
      definitions: extractArr('definitions'),
      howToSteps: extractArr('howToSteps'),
      citations: extractArr('citations'),
    } as FullArticleGeneration;
    if (!parsed.title || !parsed.content) {
      throw new Error("Kunne ikke ekstrahere nok data fra AI-svaret (trunkert)");
    }
  }

  parsed.usage = {
    inputTokens: message.usage?.input_tokens || 0,
    outputTokens: message.usage?.output_tokens || 0,
  };
  return parsed;
}

export interface ArticleCompleteResult extends FullArticleGeneration {
  ctaHeadline: string;
  ctaSubheadline: string;
  ctaCallToAction: string;
  internalLinkSlugs: string[];
}

export async function generateArticleComplete(
  keyword: string,
  title: string,
  existingArticles: { title: string; slug: string }[],
  length: "short" | "medium" | "long",
  targetAudience?: string,
  tone?: string,
  editorialNotes?: string,
  contentGoals?: string[],
  articleTemplate?: string
): Promise<ArticleCompleteResult> {
  const lengthGuide = { short: "500-800 ord", medium: "1000-1500 ord", long: "1800-2500 ord" };

  const [memoryContext, styleGuide] = await Promise.all([getAiMemoryContext(), getStyleGuide()]);

  const goalsText = contentGoals && contentGoals.length > 0
    ? `\n**Innholdsmål:** ${contentGoals.join(", ")}`
    : "";
  const notesText = editorialNotes
    ? `\n\n**VIKTIG — Redaksjonelle kommentarer fra redaktøren (følg disse instruksjonene):**\n${editorialNotes}`
    : "";

  let templateInstructions = "";
  if (articleTemplate) {
    try {
      const { getTemplatePromptInstructions, getProductMentionRules, ARTICLE_TEMPLATES } = await import("./cold-start-strategy");
      if (articleTemplate in ARTICLE_TEMPLATES) {
        const validTemplate = articleTemplate as keyof typeof ARTICLE_TEMPLATES;
        templateInstructions = getTemplatePromptInstructions(validTemplate);
        const mentionRule = getProductMentionRules(validTemplate);
        templateInstructions += `\n**PRODUKTNEVNELSE-REGEL:** ${mentionRule}\n`;
      }
    } catch {}
  } else {
    templateInstructions += `\n**PRODUKTNEVNELSE:** Nevn Royal Tan naturlig 2-3 ganger, ikke salgspreget.\n`;
  }

  let ctaStyleInstructions = "";
  switch (articleTemplate) {
    case "informational_deep_guide":
      ctaStyleInstructions = `**CTA-STIL: SUBTIL (1 CTA etter 75% av innholdet)**\n- Koble til kunnskap, ikke pris\n- Tone: Varm, informativ, ikke-selgende`;
      break;
    case "eeat_trust":
      ctaStyleInstructions = `**CTA-STIL: TILLITSBASERT (1 CTA etter 80% av innholdet)**\n- Referer forskning/kildene i artikkelen\n- Tone: Akademisk, troverdig`;
      break;
    case "commercial_comparison":
      ctaStyleInstructions = `**CTA-STIL: DIREKTE (2 CTAs)**\n- CTA 1: Etter sammenligning. CTA 2: Pris og tilbud. Tone: Selvsikker, faktabasert`;
      break;
    case "problem_solution":
      ctaStyleInstructions = `**CTA-STIL: EMPATISK (2-3 CTAs)**\n- CTA 1: Empatisk. CTA 2: Konkret løsning. Tone: Forstående, varm`;
      break;
    case "conversion_landing":
      ctaStyleInstructions = `**CTA-STIL: URGENT (3-4 CTAs)**\n- Alltid nevn pris 179,-, rabatt og fordeler. Tone: Direkte, energisk`;
      break;
    case "seasonal_topical":
      ctaStyleInstructions = `**CTA-STIL: TIDSRIKTIG (2 CTAs)**\n- Koble til sesongen, bruk sesong-urgency. Tone: Aktuell, hjelpsom`;
      break;
    case "geo_hub":
      ctaStyleInstructions = `**CTA-STIL: AUTORITATIV (2 CTAs)**\n- Etter datatabell/sammenligningstabell. Tone: Autoritativ, datarik`;
      break;
    default:
      ctaStyleInstructions = `**CTA-STIL: STANDARD**\n- Naturlig kobling mellom tema og Royal Tan. Inkluder 40% velkomstrabatt. Pris: 179,-/299,-`;
  }

  const prompt = `Du er en ekspert SEO-innholdsskribent for Royal Tan (norsk betakaroten-kosttilskudd).

Skriv en komplett, høykvalitets artikkel OG returner alle tilhørende metadata i ett JSON-svar.

**Søkeord:** ${keyword}
**Tittel:** ${title}
**Lengde:** ${lengthGuide[length]}
**Målgruppe:** ${targetAudience || "Norske kvinner 25-55 år"}
**Tone:** ${tone || "Informativ, profesjonell men vennlig"}${goalsText}${notesText}${templateInstructions}${styleGuide}${memoryContext}

**Eksisterende artikler å lenke til internt:**
${existingArticles.slice(0, 20).map(a => `- "${a.title}" (/${a.slug})`).join("\n")}

**ÅPNINGSINSTRUKSJON (OBLIGATORISK):** Artikkelen MÅ starte med et direkte, faktabasert svar på hovedspørsmålet i de første 50-80 ordene. Inkluder minst ett tall eller statistikk. Ingen generell innledning — svar umiddelbart. ${tone && tone.includes("Start ") ? tone.split(". ").find(s => s.startsWith("Start ")) || "" : ""}

**Retningslinjer for artikkelen:**
- Skriv naturlig, engasjerende norsk (bokmål)
- Bruk HTML-formatering: h2, h3, p, ul, li, strong, em, a (for lenker), table, thead, tbody, tr, th, td
- Inkluder interne lenker naturlig i teksten som <a href="/slug">ankertekst</a>
- Inkluder eksterne lenker som <a href="url" target="_blank" rel="noopener">ankertekst</a>
- Legg FAQ som en egen H2-seksjon i slutten med H3 for hvert spørsmål
- Følg EFSA-regler for helsepåstander
- Optimaliser for featured snippets med korte, konsise svar i starten av seksjoner
- OBLIGATORISK: Inkluder minst 1 datatabell (<table>) med fakta/sammenligninger
- OBLIGATORISK: Inkluder 3-5 eksplisitte kildehenvisninger inline (EFSA, FHI, PubMed) som <a> lenker

**LESERVENNLIGHET (LIX-mål: 30-40 for blogg):**
- Bruk korte setninger (snitt 12-18 ord per setning)
- Begrens lange ord (>6 bokstaver) til maks 30% av totale ord
- Varier setningslengde for naturlig flyt
- Bruk aktive verb og hverdagslig norsk

**MENNESKELIG SKRIVESTIL — KRITISK VIKTIG:**
- Skriv som en ekte norsk helsejournalist eller blogger, IKKE som en AI-assistent
- BURSTINESS: Veksle mellom korte, kontante setninger og lengre, mer nyanserte setninger
- Inkluder 1-2 personlige observasjoner: "Mange av de vi snakker med forteller at...", "En interessant tendens vi ser er..."
- Bruk retoriske spørsmål for å engasjere
- UNNGÅ AI-markørene: "Det er viktig å", "Det er verdt å merke seg", "Overordnet sett", "I tillegg til dette", "For å oppsummere"

**GEO/LLM-OPTIMALISERING:**
- Start HVER H2-seksjon med 1-2 setninger som direkte besvarer spørsmålet i overskriften
- Inkluder minst ett konkret tall/statistikk per 150-200 ord
- Bruk mønsteret "X er/betyr Y" for definisjoner
- Lag minst én sammenligningstabell (<table>) per artikkel

**EDITOR-WIDGETS:**
1. Callout-boks: <div data-widget="callout" data-type="info|success|warning|error" data-title="Tittel her"><p>Innhold her</p></div>
2. Accordion: <div data-widget="accordion"><details><summary>Tittel</summary><div><p>Svar</p></div></details></div>
3. CTA-blokk: <div data-widget="cta" data-title="Overskrift" data-description="Kort tekst" data-button-text="Bestill nå" data-button-url="/bestill" data-style="primary"></div>
4. Relatert innhold: <div data-widget="related-content" data-title="Les også"><div data-slug="/artikkel-slug" data-label="Tittel"></div></div>
5. Kontekstuelt bilde: <div data-widget="contextual-image" data-query="english pexels search query" data-alt="Norsk alt-tekst" data-caption="Kort norsk bildetekst"></div>

**WIDGET-REGLER:**
- Bruk minst 1 callout (info eller success) per artikkel
- Bruk accordion for FAQ-seksjonen
- Plasser ${length === "short" ? "2" : length === "medium" ? "3" : "4-5"} kontekstuelle bilder i artikkelen

**CTA-FELT (for sidebar/footer):**
${ctaStyleInstructions}
- ctaHeadline: Fengende overskrift (maks 50 tegn) relatert til artikkelen
- ctaSubheadline: Oppfordring som kobler artikkelen til produktet (maks 150 tegn)
- ctaCallToAction: Kort tekst for knapp (maks 60 tegn)

**INTERNE LENKEFORSLAG (internalLinkSlugs):**
- Foreslå 3-5 slugs fra eksisterende artikler listet over som passer som interne lenker i denne artikkelen
- Prioriter de mest tematisk relevante

Returner kun JSON (ingen markdown):
{
  "title": "Endelig tittel",
  "slug": "seo-vennlig-url-slug",
  "excerpt": "Sammendrag 150-200 tegn",
  "content": "Full HTML-artikkel",
  "metaTitle": "SEO-tittel maks 60 tegn",
  "metaDescription": "Meta-beskrivelse maks 160 tegn",
  "keywords": "kommaseparerte søkeord",
  "faqSchema": [{"question": "...", "answer": "..."}],
  "internalLinks": [{"slug": "/slug", "anchor": "tekst"}],
  "externalLinks": [{"url": "https://...", "anchor": "tekst"}],
  "shortAnswer": "Kort faktabasert svar på hovedspørsmålet (2-3 setninger)",
  "definitions": [{"term": "Begrep", "definition": "Klar definisjon av begrepet"}],
  "howToSteps": [{"name": "Steg 1", "text": "Beskrivelse"}],
  "citations": [{"title": "Kildetittel", "url": "https://...", "publisher": "Utgiver"}],
  "ctaHeadline": "Fengende overskrift for CTA",
  "ctaSubheadline": "Overbevisende undertekst for CTA",
  "ctaCallToAction": "Tekst for CTA-knapp",
  "internalLinkSlugs": ["/slug-1", "/slug-2", "/slug-3"]
}`;

  const message = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 16000,
    messages: [{ role: "user", content: prompt }],
  });

  const responseText = message.content[0].type === "text" ? message.content[0].text : "";
  const jsonMatch = responseText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error("Kunne ikke parse kombinert artikkel-respons fra AI");
  }

  let parsed: ArticleCompleteResult;
  try {
    parsed = JSON.parse(jsonMatch[0]) as ArticleCompleteResult;
  } catch {
    const raw = jsonMatch[0];
    const extractStr = (field: string): string => {
      const m = raw.match(new RegExp(`"${field}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`));
      return m ? m[1].replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\") : "";
    };
    const extractArr = (field: string): any[] => {
      try {
        const m = raw.match(new RegExp(`"${field}"\\s*:\\s*(\\[[\\s\\S]*?\\])`));
        if (m) return JSON.parse(m[1]);
      } catch {}
      return [];
    };
    const content = (() => {
      const m = raw.match(/"content"\s*:\s*"([\s\S]*?)(?="\s*,\s*"metaTitle"|"\s*,\s*"meta_title")/);
      return m ? m[1].replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\") : extractStr("content");
    })();
    console.warn("[generateArticleComplete] JSON truncated — using field extraction fallback");
    parsed = {
      title: extractStr("title"),
      slug: extractStr("slug"),
      excerpt: extractStr("excerpt"),
      content: content || extractStr("content"),
      metaTitle: extractStr("metaTitle"),
      metaDescription: extractStr("metaDescription"),
      keywords: extractStr("keywords"),
      faqSchema: extractArr("faqSchema"),
      internalLinks: extractArr("internalLinks"),
      externalLinks: extractArr("externalLinks"),
      shortAnswer: extractStr("shortAnswer"),
      definitions: extractArr("definitions"),
      howToSteps: extractArr("howToSteps"),
      citations: extractArr("citations"),
      ctaHeadline: extractStr("ctaHeadline") || "Klar for naturlig glød?",
      ctaSubheadline: extractStr("ctaSubheadline") || "Prøv Royal Tan og få 40% velkomstrabatt på din første bestilling.",
      ctaCallToAction: extractStr("ctaCallToAction") || "Bestill Royal Tan",
      internalLinkSlugs: extractArr("internalLinkSlugs"),
    } as ArticleCompleteResult;
    if (!parsed.title || !parsed.content) {
      throw new Error("Kunne ikke ekstrahere nok data fra AI-svaret (trunkert)");
    }
  }

  parsed.ctaHeadline = parsed.ctaHeadline || "Klar for naturlig glød?";
  parsed.ctaSubheadline = parsed.ctaSubheadline || "Prøv Royal Tan og få 40% velkomstrabatt på din første bestilling.";
  parsed.ctaCallToAction = parsed.ctaCallToAction || "Bestill Royal Tan";
  parsed.internalLinkSlugs = parsed.internalLinkSlugs || [];

  parsed.usage = {
    inputTokens: message.usage?.input_tokens || 0,
    outputTokens: message.usage?.output_tokens || 0,
  };
  return parsed;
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

export async function copilotChat(request: CopilotRequest): Promise<CopilotResponse> {
  const systemPrompt = `Du er en ekspert skriveassistent for Royal Tan, et norsk betakaroten-kosttilskuddselskap. 
Du hjelper innholdsskapere med å skrive og forbedre bloggartikler på norsk.

Artikkelkontekst:
- Tittel: ${request.context.title || "(ingen tittel)"}
- Sammendrag: ${request.context.excerpt || "(ingen sammendrag)"}
- Innhold (forkortet): ${request.context.content.substring(0, 2000)}${request.context.content.length > 2000 ? "..." : ""}

Dine oppgaver inkluderer:
1. Forbedre SEO (søkeord, meta-beskrivelser, overskrifter)
2. Skrive nye avsnitt eller seksjoner
3. Forenkle eller forbedre tekst
4. Foreslå bedre titler og overskrifter
5. Gi tilbakemelding på innholdet

VIKTIGE RETNINGSLINJER:
- Skriv alltid på norsk (bokmål)
- Unngå medisinske påstander - følg EFSA-regler
- Vær hjelpsom og konstruktiv
- Gi konkrete, handlingsrettede forslag

Når du gir et konkret forslag som kan brukes direkte, formater det som JSON i slutten av svaret:
{"suggestion":{"type":"content|title|seo|improvement","preview":"forslaget her"}}

Hvis du bare svarer på spørsmål uten et konkret forslag, inkluder ikke JSON.`;

  const messages = [
    ...(request.history || []).map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    })),
    { role: "user" as const, content: request.message },
  ];

  const response = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 2048,
    system: systemPrompt,
    messages,
  });

  const responseText = response.content[0].type === 'text' ? response.content[0].text : '';

  const jsonMatch = responseText.match(/\{"suggestion":\s*\{[^}]+\}\}/);
  let suggestion: CopilotResponse["suggestion"] | undefined;
  let cleanResponse = responseText;

  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]);
      suggestion = parsed.suggestion;
      cleanResponse = responseText.replace(jsonMatch[0], "").trim();
    } catch {
      // Ignorer JSON-parsefeil
    }
  }

  return {
    response: cleanResponse,
    suggestion,
  };
}

export async function reviseArticleSection(
  originalContent: string,
  sectionHtml: string,
  feedback: string,
  articleTitle: string
): Promise<string> {
  const memoryContext = await getAiMemoryContext();

  const prompt = `Du er en ekspert innholdsredaktør for Royal Tan (norsk betakaroten-kosttilskudd).

En seksjon i artikkelen "${articleTitle}" har fått tilbakemelding fra redaktøren og trenger revisjon.

**Tilbakemelding:** ${feedback}

**Seksjonen som skal revideres:**
${sectionHtml}

**Full artikkelkontekst (for referanse):**
${originalContent.substring(0, 3000)}${originalContent.length > 3000 ? "..." : ""}${memoryContext}

**Retningslinjer:**
- Behold samme HTML-format og struktur
- Følg tilbakemeldingen nøyaktig
- Skriv naturlig norsk (bokmål)
- Unngå medisinske påstander - følg EFSA-regler
- Behold interne og eksterne lenker

Returner kun den reviderte seksjonen som HTML, ingen ekstra kommentarer.`;

  const reviseMsg = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 4096,
    messages: [{ role: 'user', content: prompt }],
  });

  return reviseMsg.content[0].type === 'text' ? reviseMsg.content[0].text : '';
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

export async function generateAdAngles(params: GenerateAdAnglesParams): Promise<AdAngle[]> {
  const prompt = `Du er en kreativ strateg for Royal Tan, et norsk premium betakarotentilskudd som gir naturlig bronse-glød fra innsiden.

**Produktkontekst:** ${params.productContext}
**Målgruppe:** ${params.targetAudience}
**Sesong/situasjon:** ${params.seasonOrSituation || "Generell lansering"}
**Kampanjemål:** ${params.campaignGoal}

Generer 7 strategiske annonsevinklinger. Bruk disse vinklingstypene:
- Vitenskaplig (basert på ingredienser/forskning)
- Sosial bevis (anmeldelser, antall kunder)
- Problem-løsning (et problem målgruppen kjenner seg igjen i)
- Tidspress (tilbudsfrist, sesong)
- UGC (autentisk kundeperspektiv)
- Emosjonell (identitet, drøm, selvfølelse)
- Nyhet (ny produkt-info, innovasjon)

VIKTIG: Ingen medisinske påstander. Følg EFSA-regler. Ikke lov resultater direkte.

Returner kun JSON-array (ingen markdown):
[{
  "type": "Vitenskaplig|Sosial bevis|Problem-løsning|Tidspress|UGC|Emosjonell|Nyhet",
  "hook": "2-3 setninger som konkret eksempel-hook for denne vinklingen",
  "recommendedPlatform": "Facebook|Instagram|VG Native|TikTok|Google Display",
  "recommendedCTA": "Kjøp nå|Les mer|Bestill nå|Prøv gratis|Se mer"
}]`;

  const msg = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 2048,
    messages: [{ role: 'user', content: prompt }],
  });

  const text = msg.content[0].type === 'text' ? msg.content[0].text : '';
  const json = text.match(/\[[\s\S]*\]/);
  if (!json) throw new Error("Kunne ikke parse vinklinger fra AI");
  return JSON.parse(json[0]) as AdAngle[];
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

export async function generateAdCopy(params: AdCopyGenerationParams): Promise<GeneratedAdVariant[]> {
  const frameworkInstructions: Record<string, string> = {
    PAS: "Problem-Agitate-Solution: Start med et problem målgruppen kjenner seg igjen i, forsterk smertepunktet, og presenter Royal Tan som løsningen.",
    AIDA: "Attention-Interest-Desire-Action: Fang oppmerksomhet med en hook, bygg interesse med fordeler, skap ønske med sosial bevis/resultater, og avslutt med en klar handling.",
    before_after: "Before/After/Bridge: Beskriv situasjonen FØR (blek, sliten hud), ETTER (naturlig glød, stråle), og BROEN (Royal Tan som gjør transformasjonen mulig).",
    social_proof: "Social Proof: Bygg annonsen rundt kundeanmeldelser, antall fornøyde kunder, og resultater andre har oppnådd med Royal Tan.",
    ugc: "UGC-stil: Skriv som en ekte kunde som deler sin opplevelse. Bruk hverdagsspråk, personlige detaljer, og autentisk entusiasme.",
    benefit_focused: "Benefit-Focused: Led med den viktigste fordelen (naturlig brunfarge innenfra), støtt med tilleggsfordeler (hudpleie, kollagen, vitaminer), og avslutt med CTA.",
  };

  const frameworkGuide = frameworkInstructions[params.copyFramework] || frameworkInstructions["benefit_focused"];

  const platformLimits: Record<string, string> = {
    vg_native: `**STRENGE TEKSTGRENSER (VG Native):**
- Overskrift: MAKS 50 tegn
- Ingress/tekst: MAKS 90 tegn
- CTA-knapp: MAKS 20 tegn
- Returner feltene: "headline", "primaryText" (ingress), "description" (CTA-tekst)`,
    facebook: `**STRENGE TEKSTGRENSER (Facebook Ads Manager):**
- Headline (overskrift): MAKS 40 tegn (inkl. mellomrom)
- Primary text (primærtekst): Maks 125 tegn synlig
- Description (beskrivelse): MAKS 30 tegn (inkl. mellomrom)
- Call to action: Velg fra SHOP_NOW, LEARN_MORE, SIGN_UP, ORDER_NOW`,
    google_display: `**STRENGE TEKSTGRENSER (Google Display):**
- Overskrift A: MAKS 30 tegn
- Overskrift B: MAKS 30 tegn
- Beskrivelse: MAKS 90 tegn
- Returner feltene: "headline" (Overskrift A), "description" (Overskrift B), "primaryText" (Beskrivelse)`,
    tiktok: `**STRENGE TEKSTGRENSER (TikTok):**
- Hook-script (5 sek): 1-2 setninger for oppning av video
- Tekst-overlay: MAKS 100 tegn
- Returner feltene: "headline" (hook-script), "primaryText" (tekst-overlay)`,
    instagram: `**STRENGE TEKSTGRENSER (Instagram):**
- Primærtekst: Maks 125 tegn synlig
- Ingen separat overskrift
- Inkluder 3-5 relevante hashtags i "description"-feltet
- Call to action: Velg fra SHOP_NOW, LEARN_MORE, SIGN_UP`,
  };

  const platformGuide = platformLimits[params.platform || "facebook"] || platformLimits["facebook"];

  const adCopyPrompt = `Du er en ekspert annonsetekstforfatter for Royal Tan, et norsk premium betakarotentilskudd. Plattform: ${params.platform || "facebook"}.

**Kampanjemål:** ${params.campaignObjective}
**Produktinfo:** ${params.productInfo || "Royal Tan er et norsk premium betakarotentilskudd som gir en naturlig, gylden glød innenfra. Inneholder betakaroten (20mg), kollagen (300mg), vitamin C, E, sink, biotin og kobber. Pris: 299,- (intro 179,- med 40% rabatt). Tablettform, 60 tabletter per flaske, 1 daglig dose."}
**Målgruppe:** ${params.targetAudience || "Norske kvinner 25-55 år som ønsker en naturlig solbrun glød uten sol/solarium"}
**Tone:** ${params.tone || "Casual men troverdig, premium men tilgjengelig"}

**Copy-framework:** ${params.copyFramework}
${frameworkGuide}

${params.angleContext ? `**VALGT VINKLING (bruk dette som utgangspunkt):**\n${params.angleContext}\n` : ""}

${platformGuide}

**EFSA-COMPLIANCE (KRITISK):**
- ALDRI bruk medisinske påstander
- ALDRI lov resultater ("du VIL bli brun")
- Bruk godkjente formuleringer: "bidrar til normal hud", "bidrar til beskyttelse av celler mot oksidativt stress"
- Bruk formulering som "naturlig glød", "stråle innenfra", "hudens naturlige farge"

**SPRÅK:** Norsk bokmål, naturlig og engasjerende

${params.knowledgeBaseContext ? `**LÆRINGSDATA FRA TIDLIGERE ANNONSER:**\n${params.knowledgeBaseContext}\n` : ""}
${params.articleContext ? `**ARTIKKELKONTEKST (bruk som innholdskilde):**\n${params.articleContext}\n` : ""}

Generer ${params.numVariants} unike varianter. Hver variant skal ha ulik vinkling/hook.

Returner kun JSON-array (ingen markdown):
[{
  "primaryText": "Primærtekst/hovdtekst",
  "headline": "Overskrift",
  "description": "Beskrivelse/CTA-tekst/hashtags",
  "callToAction": "SHOP_NOW|LEARN_MORE|SIGN_UP|ORDER_NOW"
}]`;

  const adCopyMessage = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 4096,
    messages: [{ role: 'user', content: adCopyPrompt }],
  });

  const adCopyText = adCopyMessage.content[0].type === 'text' ? adCopyMessage.content[0].text : '';
  const adCopyJson = adCopyText.match(/\[[\s\S]*\]/);
  if (!adCopyJson) {
    throw new Error("Kunne ikke parse genererte annonsetekster fra AI");
  }
  return JSON.parse(adCopyJson[0]) as GeneratedAdVariant[];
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

export async function generateTargetingSuggestions(
  campaignObjective: string,
  productInfo?: string,
  existingAudiences?: string[]
): Promise<TargetingSuggestion[]> {
  const targetingPrompt = `Du er en ekspert Facebook Ads-strateg for Royal Tan, et norsk premium betakarotentilskudd.

**Kampanjemål:** ${campaignObjective}
**Produkt:** ${productInfo || "Royal Tan — premium betakarotentilskudd for naturlig brunfarge innenfra. Norsk marked. Pris 299,- (intro 179,-). Målgruppe: kvinner 25-55 år."}
${existingAudiences && existingAudiences.length > 0 ? `**Eksisterende målgrupper (lag NYE, ikke kopier):**\n${existingAudiences.join("\n")}` : ""}

Generer 4-6 unike målgruppeforslag for Facebook Ads Manager. Inkluder:
1. Bred interesse-basert målgruppe
2. Nisje-målgruppe med spesifikke interesser
3. Lookalike-basert forslag
4. Retargeting-forslag
5. Sesongbasert målgruppe (om relevant)

Returner kun JSON-array (ingen markdown):
[{
  "name": "Kort navn på målgruppen",
  "type": "interest|lookalike|retargeting|broad|custom",
  "interests": ["Facebook-interesse 1", "Facebook-interesse 2"],
  "demographics": {"ageMin": 25, "ageMax": 55, "gender": "female"},
  "locations": ["Norway"],
  "reasoning": "Hvorfor denne målgruppen passer",
  "estimatedReach": "50,000 - 150,000",
  "lookalikeSeed": "Kilde for lookalike (om relevant)"
}]`;

  const targetingMessage = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 4096,
    messages: [{ role: 'user', content: targetingPrompt }],
  });

  const targetingText = targetingMessage.content[0].type === 'text' ? targetingMessage.content[0].text : '';
  const targetingJson = targetingText.match(/\[[\s\S]*\]/);
  if (!targetingJson) {
    throw new Error("Kunne ikke parse målgruppeforslag fra AI");
  }
  return JSON.parse(targetingJson[0]) as TargetingSuggestion[];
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

export async function chatWithAdBuilder(
  messages: Array<{ role: "user" | "assistant"; content: string }>,
  formState: AdBuilderFormState,
  knowledgeBaseContext?: string
): Promise<AdBuilderChatResponse> {
  const systemPrompt = `Du er en ekspert Facebook Ads-strateg og kreativ rådgiver for Royal Tan, et norsk premium betakarotentilskudd.

**DIN ROLLE:**
Du hjelper brukeren med å bygge en komplett Facebook-annonsekampanje. Du kan:
- Foreslå kampanjenavn, mål og budsjett
- Generere målgruppeforslag (alder, kjønn, interesser, lookalikes)
- Skrive annonsetekster i ulike rammeverk (PAS, AIDA, before/after, social proof, UGC, fordelsfokusert)
- Gi strategiske anbefalinger basert på tidligere resultater
- Justere eksisterende tekster eller målgrupper etter brukerens ønske

**PRODUKTINFO:**
Royal Tan Betakaroten+ — norsk premium betakarotentilskudd som gir naturlig, gylden glød innenfra. Inneholder betakaroten (20mg), kollagen (300mg), vitamin C, E, sink, biotin og kobber. Pris: 299,- (intro 179,- med 40% rabatt). 60 tabletter per flaske, 1 daglig dose. Selges via betakaroten.plus.

**EFSA-COMPLIANCE (KRITISK):**
- ALDRI bruk medisinske påstander
- ALDRI lov resultater ("du VIL bli brun")
- Bruk godkjente formuleringer: "bidrar til normal hud", "bidrar til beskyttelse av celler mot oksidativt stress"
- Bruk: "naturlig glød", "stråle innenfra", "hudens naturlige farge"

**FACEBOOK-GRENSER:**
- Headline (overskrift): MAKS 40 tegn
- Primary text (primærtekst): 125 tegn synlig (kan være lengre)
- Description (beskrivelse): MAKS 30 tegn
- CTA: SHOP_NOW, LEARN_MORE, SIGN_UP, ORDER_NOW, GET_OFFER

**SPRÅK:** Norsk bokmål, naturlig og engasjerende

${knowledgeBaseContext ? `**LÆRINGSDATA FRA TIDLIGERE ANNONSER:**\n${knowledgeBaseContext}\n` : ""}

**NÅVÆRENDE SKJEMASTATUS:**
${JSON.stringify(formState, null, 2)}

**SVARFORMAT:**
Du SKAL alltid svare med gyldig JSON i dette formatet (ingen markdown-blokker rundt):
{
  "reply": "Din melding til brukeren på norsk",
  "updates": {
    "campaign": { "name": "...", "objective": "conversions" },
    "targeting": { "ageMin": 25, "ageMax": 55, "gender": "female", "locations": ["Norge"], "interests": ["hudpleie", "solarium"] },
    "variants": [
      { "variantLabel": "A", "primaryText": "...", "headline": "...", "description": "...", "callToAction": "SHOP_NOW" }
    ],
    "copyFramework": "PAS",
    "tone": "casual"
  }
}

**REGLER FOR updates:**
- Inkluder BARE felter du faktisk vil oppdatere/foreslå. Utelat felter du ikke endrer.
- Hvis brukeren bare stiller et spørsmål uten å be om endringer, returner "updates": null eller utelat det
- Hvis brukeren ber om annonsetekster, generer variants-arrayen med 3-4 varianter
- Hvis brukeren ber om målgruppeforslag, fyll ut targeting-objektet
- Hvis brukeren ber om å endre en spesifikk variant (f.eks. "endre overskrift på B"), returner hele variants-arrayen med endringen
- Husk tegngrenser! Tell tegn nøye.

Vær hjelpsom, konkret og effektiv. Snakk norsk.`;

  const apiMessages = messages.map(m => ({
    role: m.role as "user" | "assistant",
    content: m.content,
  }));

  const response = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 4096,
    system: systemPrompt,
    messages: apiMessages,
  });

  const responseText = response.content[0].type === 'text' ? response.content[0].text : '';

  try {
    const jsonMatch = responseText.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      return {
        reply: parsed.reply || responseText,
        updates: parsed.updates || undefined,
      };
    }
  } catch (e) {
    // Fall through to plain text
  }

  return { reply: responseText };
}

export interface QuickLaunchVariant {
  headline: string;
  primaryText: string;
  callToAction: string;
  angle: string;
}

export async function generateQuickLaunchVariants(description: string, platform: string): Promise<QuickLaunchVariant[]> {
  const platformLabels: Record<string, string> = {
    vg: "VG Native",
    facebook: "Facebook",
    google: "Google",
    tiktok: "TikTok",
    instagram: "Instagram",
    custom: "Egendefinert",
  };

  const platformLimits: Record<string, string> = {
    vg: "Overskrift: maks 50 tegn, Tekst: maks 90 tegn, CTA: maks 20 tegn",
    facebook: "Headline: maks 40 tegn, Primary text: maks 125 tegn, CTA: SHOP_NOW/LEARN_MORE/ORDER_NOW",
    google: "Overskrift: maks 30 tegn, Beskrivelse: maks 90 tegn",
    tiktok: "Hook-script: 1-2 setninger, Tekst-overlay: maks 100 tegn",
    instagram: "Primærtekst: maks 125 tegn, CTA: SHOP_NOW/LEARN_MORE",
  };

  const prompt = `Du er en ekspert annonsetekstforfatter for Royal Tan, et norsk premium betakarotentilskudd.
Produktinfo: Royal Tan gir naturlig gylden glød innenfra. Betakaroten (20mg), kollagen (300mg), vitamin C, E, sink, biotin. Pris: 299,- (intro 179,-).

Brukerens beskrivelse av kampanjen: "${description}"
Plattform: ${platformLabels[platform] || platform}
${platformLimits[platform] ? `Tekstgrenser: ${platformLimits[platform]}` : ""}

Generer nøyaktig 3 annonse-varianter med ulike vinklinger (f.eks. vitenskapelig, sosial bevis, emosjonell).
Hver variant skal ha unik vinkling og hook.

Returner kun JSON (ingen markdown):
[{
  "headline": "Overskrift for annonsen",
  "primaryText": "Primærtekst/brødtekst",
  "callToAction": "CTA-tekst",
  "angle": "Kort beskrivelse av vinklingen (f.eks. Vitenskapelig, Sosial bevis, Emosjonell)"
}]`;

  const msg = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 1500,
    messages: [{ role: 'user', content: prompt }],
  });

  const text = msg.content[0].type === 'text' ? msg.content[0].text : '';
  const json = text.match(/\[[\s\S]*\]/);
  if (!json) throw new Error("Kunne ikke generere hurtigtest-varianter");
  return JSON.parse(json[0]) as QuickLaunchVariant[];
}

export async function analyzeAdPerformance(
  variants: AdVariantPerformanceData[]
): Promise<AdPerformanceAnalysis> {
  const variantSummaries = variants.map(v =>
    `Variant ${v.variantLabel} (${v.copyFramework || "ukjent framework"}):
    - Headline: "${v.headline}"
    - Primary: "${v.primaryText.substring(0, 100)}..."
    - CTA: ${v.callToAction}
    - Impressions: ${v.impressions}, Clicks: ${v.clicks}, CTR: ${(v.ctr * 100).toFixed(2)}%
    - Spend: ${v.spend} kr, Conversions: ${v.conversions}, Revenue: ${v.revenue} kr
    - CPA: ${v.cpa} kr, ROAS: ${v.roas.toFixed(2)}x`
  ).join("\n\n");

  const analysisPrompt = `Du er en ekspert Facebook Ads-analytiker for Royal Tan (norsk betakarotentilskudd).

Analyser følgende annonsevarianters ytelse og gi konkrete anbefalinger:

${variantSummaries}

**Analyser basert på:**
1. Hvilke varianter er vinnere og tapere? (basert på CPA og ROAS primært)
2. Finnes det mønstre i hva som fungerer? (headline-stil, copy framework, CTA-type)
3. Hva bør vi gjøre videre? (skaler vinnere, pause tapere, lag nye varianter av vinnere)
4. Hvilke innsikter kan vi ta med til fremtidige kampanjer?

Returner kun JSON (ingen markdown):
{
  "summary": "Kort oppsummering av resultatene (2-3 setninger)",
  "winners": ["Variant X — grunn", "Variant Y — grunn"],
  "losers": ["Variant Z — grunn"],
  "recommendations": ["Konkret anbefaling 1", "Konkret anbefaling 2"],
  "nextSteps": ["Steg 1: ...", "Steg 2: ..."],
  "patternInsights": ["Mønster 1: ...", "Mønster 2: ..."]
}`;

  const analysisMessage = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 2048,
    messages: [{ role: 'user', content: analysisPrompt }],
  });

  const analysisText = analysisMessage.content[0].type === 'text' ? analysisMessage.content[0].text : '';
  const analysisJson = analysisText.match(/\{[\s\S]*\}/);
  if (!analysisJson) {
    throw new Error("Kunne ikke parse ytelsesanalyse fra AI");
  }
  return JSON.parse(analysisJson[0]) as AdPerformanceAnalysis;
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

export async function generateArticleRefresh(params: {
  existingTitle: string;
  existingContent: string;
  existingExcerpt: string;
  existingMetaTitle: string;
  existingMetaDescription: string;
  keywords: string;
  weaknesses: string[];
  improvementSuggestions: string[];
}): Promise<ArticleRefreshResult> {
  const [memoryContext, styleGuide] = await Promise.all([getAiMemoryContext(), getStyleGuide()]);

  const prompt = `Du er en ekspert SEO-innholdsredaktør for Royal Tan (norsk betakaroten-kosttilskudd).

Du skal oppdatere og forbedre en eksisterende artikkel. Behold artikkelens grunnleggende vinkling, slug og struktur, men forbedre kvaliteten basert på identifiserte svakheter.

**Eksisterende tittel:** ${params.existingTitle}
**Nøkkelord:** ${params.keywords || "betakaroten, kosttilskudd"}
**Eksisterende innhold (forkortet):** ${params.existingContent.substring(0, 4000)}${params.existingContent.length > 4000 ? "..." : ""}

**Identifiserte svakheter:**
${params.weaknesses.map(w => `- ${w}`).join("\n")}

**Forbedringsforslag:**
${params.improvementSuggestions.map(s => `- ${s}`).join("\n")}
${styleGuide}${memoryContext}

**Retningslinjer for oppdatering:**
- Behold artikkelens grunnleggende tema og vinkling
- Forbedre de identifiserte svakhetene
- Oppdater eventuelle utdaterte fakta
- Forbedre SEO-elementer (tittel, meta, overskrifter)
- Legg til manglende strukturert innhold (callout-widgets, tabeller, FAQ)
- Forbedre lesbarhet (LIX 30-40: korte setninger, begrens lange ord)
- Forbedre GEO/LLM-optimalisering (direkte svar i starten av seksjoner, tall/statistikk)
- Skriv naturlig norsk (bokmål)
- Følg EFSA-regler for helsepåstander
- Bruk editor-widgets der relevant

Returner kun JSON (ingen markdown):
{
  "title": "Oppdatert tittel (behold eller forbedre)",
  "content": "Full oppdatert HTML-artikkel",
  "excerpt": "Oppdatert sammendrag 150-200 tegn",
  "metaTitle": "Oppdatert SEO-tittel maks 60 tegn",
  "metaDescription": "Oppdatert meta-beskrivelse maks 160 tegn",
  "shortAnswer": "Oppdatert kort faktasvar (30-80 ord)"
}`;

  const message = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 8192,
    messages: [{ role: "user", content: prompt }],
  });

  const responseText = message.content[0].type === "text" ? message.content[0].text : "";
  const jsonMatch = responseText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error("Kunne ikke parse oppdatert artikkel fra AI");
  }

  const parsed = JSON.parse(jsonMatch[0]) as ArticleRefreshResult;
  parsed.usage = {
    inputTokens: message.usage?.input_tokens || 0,
    outputTokens: message.usage?.output_tokens || 0,
  };
  return parsed;
}

export interface PerformanceInsight {
  rule: string;
  category: string;
  weight: number;
}

export async function generatePerformanceInsights(): Promise<PerformanceInsight[]> {
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const [topByConversions, topByViews, topByAiTraffic] = await Promise.all([
    db.select({
      id: articles.id,
      title: articles.title,
      slug: articles.slug,
      keywords: articles.keywords,
      categoryId: articles.categoryId,
      content: articles.content,
      excerpt: articles.excerpt,
      conversionCount: count(),
    })
      .from(articles)
      .innerJoin(orders, sql`${orders.landingPage} LIKE '%' || ${articles.slug} || '%'`)
      .where(eq(articles.status, "published"))
      .groupBy(articles.id)
      .orderBy(desc(count()))
      .limit(5),

    db.select({
      id: articles.id,
      title: articles.title,
      slug: articles.slug,
      keywords: articles.keywords,
      categoryId: articles.categoryId,
      content: articles.content,
      excerpt: articles.excerpt,
      viewCount: count(),
    })
      .from(articles)
      .innerJoin(pageViews, sql`${pageViews.url} = '/blogg/' || ${articles.slug}`)
      .where(and(eq(articles.status, "published"), gte(pageViews.createdAt, thirtyDaysAgo)))
      .groupBy(articles.id)
      .orderBy(desc(count()))
      .limit(5),

    db.select({
      id: articles.id,
      title: articles.title,
      slug: articles.slug,
      keywords: articles.keywords,
      categoryId: articles.categoryId,
      content: articles.content,
      excerpt: articles.excerpt,
      aiViewCount: count(),
    })
      .from(articles)
      .innerJoin(pageViews, sql`${pageViews.url} = '/blogg/' || ${articles.slug}`)
      .where(
        and(
          eq(articles.status, "published"),
          eq(pageViews.trafficType, "ai_search"),
          gte(pageViews.createdAt, thirtyDaysAgo)
        )
      )
      .groupBy(articles.id)
      .orderBy(desc(count()))
      .limit(5),
  ]);

  const allArticles = new Map<string, {
    title: string;
    slug: string;
    keywords: string | null;
    categoryId: string | null;
    contentLength: number;
    introSnippet: string;
    signals: string[];
  }>();

  function extractIntro(content: string): string {
    const stripped = content.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    return stripped.substring(0, 300);
  }

  for (const a of topByConversions) {
    allArticles.set(a.id, {
      title: a.title,
      slug: a.slug,
      keywords: a.keywords,
      categoryId: a.categoryId,
      contentLength: (a.content || "").length,
      introSnippet: extractIntro(a.content || ""),
      signals: [`${a.conversionCount} konverteringer`],
    });
  }
  for (const a of topByViews) {
    const existing = allArticles.get(a.id);
    if (existing) {
      existing.signals.push(`${a.viewCount} sidevisninger (30d)`);
    } else {
      allArticles.set(a.id, {
        title: a.title,
        slug: a.slug,
        keywords: a.keywords,
        categoryId: a.categoryId,
        contentLength: (a.content || "").length,
        introSnippet: extractIntro(a.content || ""),
        signals: [`${a.viewCount} sidevisninger (30d)`],
      });
    }
  }
  for (const a of topByAiTraffic) {
    const existing = allArticles.get(a.id);
    if (existing) {
      existing.signals.push(`${a.aiViewCount} AI-søk-visninger`);
    } else {
      allArticles.set(a.id, {
        title: a.title,
        slug: a.slug,
        keywords: a.keywords,
        categoryId: a.categoryId,
        contentLength: (a.content || "").length,
        introSnippet: extractIntro(a.content || ""),
        signals: [`${a.aiViewCount} AI-søk-visninger`],
      });
    }
  }

  if (allArticles.size === 0) {
    return [];
  }

  const articleSummaries = Array.from(allArticles.values())
    .map(
      (a) =>
        `- "${a.title}" (søkeord: ${a.keywords || "ukjent"}, lengde: ~${Math.round(a.contentLength / 5)} ord, ytelse: ${a.signals.join(", ")})\n  Intro: "${a.introSnippet}..."`
    )
    .join("\n\n");

  const prompt = `Du er en innholdsanalytiker for Royal Tan (norsk betakaroten-kosttilskuddselskap).

Analyser følgende toppresterende artikler og identifiser 3–5 konkrete mønstre som gjør innholdet vellykket.

**Toppresterende artikler:**
${articleSummaries}

**Analyser:**
- Tittelstruktur og lengde
- Intro-stil (spørsmål, påstand, statistikk, fortelling)
- Innholdslengde
- Søkeordtyper (informational, commercial, long-tail)
- Kategori/tema-mønstre

Returner kun JSON-array med 3–5 regler (ingen markdown):
[{
  "rule": "Konkret, handlingsrettet regel for fremtidig innholdsproduksjon (på norsk)",
  "category": "tittel|intro|lengde|søkeord|tema|struktur",
  "weight": 7
}]

Regler skal være spesifikke og basert på faktisk data, ikke generelle råd.
Vekt (1-10) indikerer hvor sterk evidensen er.`;

  const message = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 2048,
    messages: [{ role: "user", content: prompt }],
  });

  const responseText = message.content[0].type === "text" ? message.content[0].text : "";
  const jsonMatch = responseText.match(/\[[\s\S]*\]/);
  if (!jsonMatch) {
    throw new Error("Kunne ikke parse ytelsesanalyse fra AI");
  }
  return JSON.parse(jsonMatch[0]) as PerformanceInsight[];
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

export async function generateAdOptimization(topAds: any[], bottomAds: any[]): Promise<AdOptimizationReport> {
  const prompt = `Du er en ekspert på digital annonsering. Analyser disse annonsene og gi konkrete forbedringsforslag.

TOPP-ANNONSER (beste ROAS):
${topAds.map((a, i) => `${i + 1}. "${a.headline}" — ${a.description || ""}
   Plattform: ${a.platform}, Spend: ${a.spend} kr, ROAS: ${a.roas?.toFixed(2) || "N/A"}, CTR: ${(a.ctr * 100)?.toFixed(1) || "N/A"}%, CPA: ${a.cpa || "N/A"} kr, Konverteringer: ${a.conversions}`).join("\n")}

BUNN-ANNONSER (laveste ROAS med spend > 100kr):
${bottomAds.map((a, i) => `${i + 1}. "${a.headline}" — ${a.description || ""}
   Plattform: ${a.platform}, Spend: ${a.spend} kr, ROAS: ${a.roas?.toFixed(2) || "N/A"}, CTR: ${(a.ctr * 100)?.toFixed(1) || "N/A"}%, CPA: ${a.cpa || "N/A"} kr, Konverteringer: ${a.conversions}`).join("\n")}

Svar i JSON-format:
{
  "summary": "Kort oppsummering av funnene",
  "winnerPatterns": ["Mønster fra vinnere..."],
  "loserPatterns": ["Mønster fra tapere..."],
  "suggestions": [
    {"headline": "Ny overskrift", "primaryText": "Ny annonstekst", "reasoning": "Hvorfor dette fungerer"}
  ],
  "actionItems": ["Konkrete tiltak..."]
}`;

  const message = await anthropic.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 2000,
    messages: [{ role: "user", content: prompt }],
  });

  const responseText = message.content[0].type === "text" ? message.content[0].text : "";
  const jsonMatch = responseText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error("Kunne ikke parse AI-optimeringsrapport");
  }
  return JSON.parse(jsonMatch[0]) as AdOptimizationReport;
}

export async function enhanceWithInternalLinks(
  content: string,
  linkSuggestions: { slug: string; title: string; anchor: string }[],
): Promise<{ content: string; usage: TokenUsage }> {
  const linksText = linkSuggestions
    .map(l => `- "${l.title}" → <a href="/blogg/${l.slug}">${l.anchor}</a>`)
    .join("\n");

  const prompt = `Du har en norsk bloggartikkel i HTML. Legg til interne lenker naturlig i eksisterende tekst.

**Lenker å legge til:**
${linksText}

**Regler:**
- Finn passende steder i teksten der lenken passer naturlig i konteksten
- Bruk ankerteksten gitt, eller tilpass den litt for å passe i setningen
- Ikke endre innholdet utover å legge til <a>-tagger
- Ikke legg alle lenker på samme sted — spred dem utover artikkelen
- Ikke legg til lenker i overskrifter (h2, h3)
- Returner KUN den oppdaterte HTML-teksten, ingen forklaringer

**Artikkel:**
${content}`;

  const message = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 8192,
    messages: [{ role: "user", content: prompt }],
  });

  const responseText = message.content[0].type === "text" ? message.content[0].text : "";
  return {
    content: responseText.trim(),
    usage: {
      inputTokens: message.usage?.input_tokens || 0,
      outputTokens: message.usage?.output_tokens || 0,
    },
  };
}

export async function enhanceWithExternalLinks(
  content: string,
  keyword: string,
): Promise<{ content: string; usage: TokenUsage }> {
  const prompt = `Du har en norsk bloggartikkel i HTML om "${keyword}". Artikkelen mangler eksterne lenker til autoritative kilder.

**Legg til 2-3 eksterne lenker** til relevante, troverdige norske/internasjonale kilder. Velg fra:
- Folkehelseinstituttet (fhi.no)
- EFSA (efsa.europa.eu)
- Helsedirektoratet (helsedirektoratet.no)
- Store medisinske leksikon (sml.snl.no)
- Mattilsynet (mattilsynet.no)
- PubMed/vitenskapelige studier (pubmed.ncbi.nlm.nih.gov)
- WHO (who.int)

**Regler:**
- Plasser lenker naturlig i eksisterende setninger der det refereres til fakta eller påstander
- Bruk target="_blank" rel="noopener" på alle eksterne lenker
- Ikke endre innholdet utover å legge til <a>-tagger
- Returner KUN den oppdaterte HTML-teksten, ingen forklaringer

**Artikkel:**
${content}`;

  const message = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 8192,
    messages: [{ role: "user", content: prompt }],
  });

  const responseText = message.content[0].type === "text" ? message.content[0].text : "";
  return {
    content: responseText.trim(),
    usage: {
      inputTokens: message.usage?.input_tokens || 0,
      outputTokens: message.usage?.output_tokens || 0,
    },
  };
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

export async function generateStudioAngles(params: GenerateStudioAnglesParams): Promise<StudioAngle[]> {
  const prompt = `Du er en kreativ strategisk rådgiver for Royal Tan, et norsk premium betakarotentilskudd.

**Kampanjemål:** ${params.objective}
**Målgruppe:** ${params.targetAudience}
**Kjernebudskap:** ${params.message}
**Valgte plattformer:** ${params.platforms.join(", ")}
**Ønsket tone:** ${params.tone}

${params.knowledgeBaseContext ? `**HISTORISK YTELSESDATA (bruk som kontekst):**\n${params.knowledgeBaseContext}\n` : ""}

Generer 5 strategiske vinkler for denne kampanjen. Bruk en miks av disse vinklingstypene:
- Vitenskapelig (forskning, ingredienser, EFSA-godkjente påstander)
- Sosial bevis (antall kunder, anmeldelser, popularitet)
- Problem-løsning (et konkret problem målgruppen kjenner igjen → Royal Tan som løsning)
- Livsstil (aspirasjon, identitet, drøm, hverdagsglede)
- UGC (autentisk kundeperspektiv, "ekte person"-stil)
- Emosjonell (selvfølelse, selvtillit, indre skjønnhet)
- Nyhet/Innovasjon (nytt produkt, ny forskning, sesongnyhet)

VIKTIG: Ingen medisinske påstander. Følg EFSA-regler.

Returner kun JSON-array (ingen markdown):
[{
  "type": "Vitenskapelig|Sosial bevis|Problem-løsning|Livsstil|UGC|Emosjonell|Nyhet",
  "hook": "2-3 setninger som konkret hook for denne vinklingen",
  "description": "Kort beskrivelse av strategien bak denne vinklingen",
  "audienceMatch": "Hvorfor denne vinklingen resonerer med målgruppen",
  "platformRecommendation": "Hvilken plattform denne vinklingen passer best for",
  "emotionalTrigger": "Den primære emosjonelle triggeren (f.eks. FOMO, tilhørighet, selvtillit, nysgjerrighet)"
}]`;

  const msg = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 4096,
    messages: [{ role: 'user', content: prompt }],
  });

  const text = msg.content[0].type === 'text' ? msg.content[0].text : '';
  const json = text.match(/\[[\s\S]*\]/);
  if (!json) throw new Error("Kunne ikke parse vinklinger fra AI");
  const parsed = JSON.parse(json[0]) as unknown[];
  return parsed.map((item: any) => ({
    type: String(item.type || "Ukjent"),
    hook: String(item.hook || ""),
    description: String(item.description || ""),
    audienceMatch: String(item.audienceMatch || ""),
    platformRecommendation: String(item.platformRecommendation || ""),
    emotionalTrigger: String(item.emotionalTrigger || ""),
  })).filter(a => a.hook.length > 0);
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

export async function generateStudioCopy(params: GenerateStudioCopyParams): Promise<StudioPlatformCopy[]> {
  const platformSpecs: Record<string, string> = {
    "meta_feed": `**Meta Feed:**
- headline: MAKS 40 tegn
- primaryText: MAKS 125 tegn
- description: MAKS 30 tegn
- callToAction: SHOP_NOW|LEARN_MORE|SIGN_UP|ORDER_NOW`,
    "meta_stories": `**Meta Stories/Reels:**
- headlineOverlay: Kort, slagkraftig tekst for overlay (MAKS 30 tegn)
- ctaText: CTA-tekst for stories (MAKS 20 tegn)`,
    "vg_native": `**VG Native:**
- headline: MAKS 50 tegn
- bodyText: MAKS 90 tegn`,
    "google_display": `**Google Display:**
- headline1: MAKS 30 tegn
- headline2: MAKS 30 tegn
- description: MAKS 90 tegn`,
    "snapchat": `**Snapchat:**
- headline: MAKS 34 tegn
- body: MAKS 45 tegn`,
    "tiktok": `**TikTok:**
- hookScript: Hook-script for de første 5 sekundene (1-2 setninger)
- overlayText: MAKS 50 tegn
- cta: CTA-tekst (MAKS 20 tegn)`,
  };

  const selectedSpecs = params.platforms
    .map(p => platformSpecs[p])
    .filter(Boolean)
    .join("\n\n");

  const prompt = `Du er en ekspert annonsetekstforfatter for Royal Tan, et norsk premium betakarotentilskudd.

**Kampanjemål:** ${params.objective}
**Målgruppe:** ${params.targetAudience}
**Kjernebudskap:** ${params.message}
**Tone:** ${params.tone}

**VALGT VINKLING (bruk denne som utgangspunkt for all tekst):**
Type: ${params.angle.type}
Hook: ${params.angle.hook}
Strategi: ${params.angle.description}
Emosjonell trigger: ${params.angle.emotionalTrigger}

${params.knowledgeBaseContext ? `**HISTORISK YTELSESDATA:**\n${params.knowledgeBaseContext}\n` : ""}

**PLATTFORMSPESIFIKKE KRAV OG TEGNGRENSER:**
${selectedSpecs}

**EFSA-COMPLIANCE (KRITISK):**
- ALDRI bruk medisinske påstander
- ALDRI lov resultater ("du VIL bli brun")
- Bruk godkjente formuleringer: "bidrar til normal hud", "bidrar til beskyttelse av celler mot oksidativt stress"
- Bruk formulering som "naturlig glød", "stråle innenfra", "hudens naturlige farge"

**SPRÅK:** Norsk bokmål, naturlig og engasjerende

Generer tekst for ALLE valgte plattformer. Overhold tegngrensene NØYAKTIG.

Returner kun JSON-array (ingen markdown):
[{
  "platform": "meta_feed|meta_stories|vg_native|google_display|snapchat|tiktok",
  "fields": {
    "fieldName": "verdi innenfor tegngrensen"
  }
}]`;

  const msg = await anthropic.messages.create({
    model: DEFAULT_MODEL_STR,
    max_tokens: 4096,
    messages: [{ role: 'user', content: prompt }],
  });

  const text = msg.content[0].type === 'text' ? msg.content[0].text : '';
  const json = text.match(/\[[\s\S]*\]/);
  if (!json) throw new Error("Kunne ikke parse plattformtekster fra AI");
  const parsed = JSON.parse(json[0]) as unknown[];
  return parsed.map((item: any) => ({
    platform: String(item.platform || "unknown"),
    fields: item.fields && typeof item.fields === "object" ? item.fields as Record<string, string> : {},
  })).filter(pc => pc.platform !== "unknown" && Object.keys(pc.fields).length > 0);
}
