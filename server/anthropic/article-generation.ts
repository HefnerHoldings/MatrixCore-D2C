import { callAI, DEFAULT_MODEL_STR, getAiMemoryContext, getStyleGuide } from './client';
import { applyHumanPassWithDiff } from '../services/content-human-pass';
import type {
  ArticleGenerationRequest,
  GeneratedArticle,
  GeneratedArticleWithUsage,
  ArticleCTA,
  TopicProposal,
  ArticleOutline,
} from './client';

export async function generateArticle(request: ArticleGenerationRequest): Promise<GeneratedArticleWithUsage> {
  const lengthGuide = {
    short: "500-800 ord",
    medium: "1000-1500 ord", 
    long: "1800-2500 ord"
  };

  const [memoryContext, styleGuide] = await Promise.all([getAiMemoryContext(), getStyleGuide()]);

  const prompt = `Du er en ekspert SEO-innholdsskribent for et norsk kosttilskuddselskap som selger betakaroten-produkter under merket "Ditt Produkt". 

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

  const result = await callAI({ module: "article",
    model: DEFAULT_MODEL_STR,
    maxTokens: 4096,
    messages: [{ role: 'user', content: prompt }],
  });

  const jsonMatch = result.text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error("Kunne ikke parse AI-respons som JSON");
  }

  const article = JSON.parse(jsonMatch[0]) as GeneratedArticle;
  // Task #2382 sub-step 8 — kjør human-pass på AI-generert tekst i hovedpipelinen
  // (fjerner AI-fyllord, varierer setningslengde) før artikkelen lagres.
  // Task #2414 — eksponer diffen så kall-stedet (som har articleId) kan
  // logge originalen i ai_audit_logs slik at redaktøren kan tilbakestille.
  let humanPassDiff: ReturnType<typeof applyHumanPassWithDiff> | null = null;
  if (article.content) {
    humanPassDiff = applyHumanPassWithDiff(article.content);
    article.content = humanPassDiff.polishedHtml;
  }
  return {
    ...article,
    usage: {
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
    },
    ...(humanPassDiff && humanPassDiff.changed ? { humanPassDiff } : {}),
  };
}

export async function generateKeywordSuggestions(topic: string, count: number = 10): Promise<string[]> {
  const prompt = `Du er en SEO-ekspert som hjelper et norsk betakaroten-kosttilskuddselskap (Ditt Produkt) med å finne søkeord.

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

  const result = await callAI({ module: "article",
    model: DEFAULT_MODEL_STR,
    maxTokens: 1024,
    messages: [{ role: 'user', content: prompt }],
  });

  const jsonMatch = result.text.match(/\[[\s\S]*\]/);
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

  const result = await callAI({ module: "article",
    model: DEFAULT_MODEL_STR,
    maxTokens: 4096,
    messages: [{ role: 'user', content: prompt }],
  });

  return result.text;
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
- Eksempel: "Se forskningen bak Ditt Produkt" / "Les mer om ingrediensene"
- Ingen urgency, ingen pris — kun tillit og troverdighet`;
      toneGuidance = 'Akademisk, troverdig, ydmyk';
      break;
    case 'commercial_comparison':
      styleInstructions = `**CTA-STIL: DIREKTE (2 CTAs)**
- FØRSTE CTA (etter sammenligning): Knytt til resultatet. "Se hvorfor Ditt Produkt scorer høyest"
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
- CTA 1 (20%): "Prøv Ditt Produkt — kjenn forskjellen på 4 uker"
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
- CTA 1 (40%): Etter sammenligningstabell. "Se hvorfor Ditt Produkt er Norges mest populære betakaroten-tilskudd"
- CTA 2 (80%): Etter kalkulator/data. "Prøv Ditt Produkt — 179,- første måned med 40% rabatt"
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
- Lag en naturlig kobling mellom artikkelens tema og Ditt Produkt
- Inkluder 40% velkomstrabatt som motivasjon
- Pris: 179,- (intro) / 299,- (vanlig)`;
      toneGuidance = 'Overbevisende men ikke pushy';
      break;
  }

  const prompt = `Du er en ekspert copywriter for Ditt Produkt, et norsk betakaroten-kosttilskuddselskap.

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

  const result = await callAI({ module: "article",
    model: DEFAULT_MODEL_STR,
    maxTokens: 512,
    messages: [{ role: 'user', content: prompt }],
  });

  const jsonMatch = result.text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    return {
      headline: "Klar for naturlig glød?",
      subheadline: "Prøv Ditt Produkt og få 40% velkomstrabatt på din første bestilling.",
      callToAction: "Fyll inn mobilnummeret ditt under for å bestille"
    };
  }

  return JSON.parse(jsonMatch[0]) as ArticleCTA;
}

export async function generateTopicProposals(
  focusKeywords: string[],
  focusTopics: string[],
  existingTitles: string[],
  count: number = 5
): Promise<TopicProposal[]> {
  const prompt = `Du er en strategisk SEO-innholdsplanlegger for Ditt Produkt, et norsk betakaroten-kosttilskuddselskap.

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

  const result = await callAI({ module: "article",
    model: DEFAULT_MODEL_STR,
    maxTokens: 4096,
    messages: [{ role: 'user', content: prompt }],
  });

  const jsonMatch = result.text.match(/\[[\s\S]*\]/);
  if (!jsonMatch) {
    throw new Error("Kunne ikke parse temaforslag fra AI");
  }
  return JSON.parse(jsonMatch[0]) as TopicProposal[];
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

  const prompt = `Du er en SEO-innholdsarkitekt for Ditt Produkt (norsk betakaroten-kosttilskudd).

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

  const result = await callAI({ module: "article",
    model: DEFAULT_MODEL_STR,
    maxTokens: 4096,
    messages: [{ role: 'user', content: prompt }],
  });

  const jsonMatch = result.text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error("Kunne ikke parse artikkelstruktur fra AI");
  }
  return JSON.parse(jsonMatch[0]) as ArticleOutline;
}
