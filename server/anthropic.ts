import Anthropic from '@anthropic-ai/sdk';

const DEFAULT_MODEL_STR = "claude-sonnet-4-20250514";

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

export interface ArticleGenerationRequest {
  keyword: string;
  targetAudience?: string;
  tone?: string;
  length?: "short" | "medium" | "long";
  additionalContext?: string;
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

export async function generateArticle(request: ArticleGenerationRequest): Promise<GeneratedArticle> {
  const lengthGuide = {
    short: "800-1200 ord",
    medium: "1500-2000 ord", 
    long: "2500-3500 ord"
  };

  const prompt = `Du er en ekspert SEO-innholdsskribent for et norsk kosttilskuddselskap som selger betakaroten-produkter under merket "Royal Tan". 

Skriv en høykvalitets, SEO-optimalisert artikkel på norsk basert på følgende:

**Hovedsøkeord:** ${request.keyword}
**Målgruppe:** ${request.targetAudience || "Norske kvinner 25-55 år interessert i hudpleie, solbrunhet og skjønnhet"}
**Tone:** ${request.tone || "Informativ, profesjonell men vennlig, vitenskapelig troverdig"}
**Lengde:** ${lengthGuide[request.length || "medium"]}
${request.additionalContext ? `**Ekstra kontekst:** ${request.additionalContext}` : ""}

**Viktige retningslinjer:**
- Skriv for norsk marked og bruk naturlig norsk språk (bokmål)
- Inkluder relevante LSI-søkeord naturlig i teksten
- Bruk H2 og H3 overskrifter for god struktur
- Inkluder faktabasert informasjon om betakaroten der relevant
- Unngå medisinske påstander - følg EFSA-godkjente helsepåstander
- Gjør innholdet engasjerende og verdifullt for leseren
- Nevn Royal Tan naturlig der det passer, men ikke for salgspreget

Returner JSON med følgende struktur (ingen markdown-blokker, kun ren JSON):
{
  "title": "Fengslende tittel med hovedsøkeord",
  "slug": "seo-vennlig-url-slug",
  "excerpt": "Kort sammendrag på 150-200 tegn",
  "content": "Full artikkel med HTML-formatering (h2, h3, p, ul, li, strong, em)",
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

  return JSON.parse(jsonMatch[0]) as GeneratedArticle;
}

export async function generateKeywordSuggestions(topic: string, count: number = 10): Promise<string[]> {
  const prompt = `Du er en SEO-ekspert som hjelper et norsk betakaroten-kosttilskuddselskap (Royal Tan) med å finne søkeord.

Generer ${count} søkeordforslag relatert til: "${topic}"

Fokuser på:
- Norske søkeord (bokmål)
- Long-tail søkeord med lavere konkurranse
- Spørsmål folk søker etter
- Sesongbaserte søkeord (sol, sommer, brun)
- Relaterte emner (hudpleie, vitamin A, kosttilskudd)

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

export async function generateArticleCTA(articleTitle: string, articleExcerpt: string, articleContent: string): Promise<ArticleCTA> {
  const prompt = `Du er en ekspert copywriter for Royal Tan, et norsk betakaroten-kosttilskuddselskap.

Analyser følgende bloggartikkel og lag en naturlig, overbevisende oppfordring til handling (CTA) som passer til artikkelens innhold.

**Artikkel tittel:** ${articleTitle}
**Sammendrag:** ${articleExcerpt}
**Innhold (forkortet):** ${articleContent.substring(0, 1500)}...

**Retningslinjer:**
- Lag en naturlig kobling mellom artikkelens tema og Royal Tan-produktet
- Bruk norsk språk (bokmål)
- Vær overbevisende men ikke pushy
- Referer til artikkelens tema i oppfordringen
- Inkluder 40% velkomstrabatt som motivasjon
- Pris: 179,- (intro) / 299,- (vanlig)

**Eksempler på stil:**
- For artikkel om solbrunhet: "Klar for en naturlig glød? Gjør som tusenvis av andre nordmenn..."
- For artikkel om hudpleie: "Vil du også oppleve forskjellen? Prøv Royal Tan..."
- For artikkel om vitenskap: "Opplev vitenskapen selv. Start din reise mot..."

Returner kun JSON (ingen markdown):
{
  "headline": "Kort, fengende overskrift relatert til artikkelen (maks 50 tegn)",
  "subheadline": "Oppfordring som kobler artikkelen til produktet og nevner rabatten (maks 150 tegn)",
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
