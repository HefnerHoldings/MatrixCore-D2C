import { callAI, DEFAULT_MODEL_STR, getAiMemoryContext, getStyleGuide } from './client';
import type { ArticleOutline, FullArticleGeneration, ArticleCompleteResult } from './client';
import { logger } from '../logger';
import { applyHumanPassWithDiff } from '../services/content-human-pass';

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
    <a href="/bestill" style="display:inline-block;background:#D4AF37;color:#1C1C1C;padding:12px 24px;font-weight:bold;text-decoration:none;">Bestill Ditt Produkt →</a>
  </div>`
    : "";

  let templateInstructions = "";
  if (articleTemplate) {
    try {
      const { getTemplatePromptInstructions, getProductMentionRules, ARTICLE_TEMPLATES } = await import("../cold-start-strategy");
      if (articleTemplate in ARTICLE_TEMPLATES) {
        const validTemplate = articleTemplate as keyof typeof ARTICLE_TEMPLATES;
        templateInstructions = getTemplatePromptInstructions(validTemplate);
        const mentionRule = getProductMentionRules(validTemplate);
        templateInstructions += `\n**PRODUKTNEVNELSE-REGEL:** ${mentionRule}\n`;
      }
    } catch (e: unknown) { logger.warn("Anthropic", "Optional operation failed", { error: String(e) }); }
  } else {
    templateInstructions += `\n**PRODUKTNEVNELSE:** Nevn Ditt Produkt naturlig 2-3 ganger, ikke salgspreget.\n`;
  }

  const prompt = `Du er en ekspert SEO-innholdsskribent for Ditt Produkt (norsk betakaroten-kosttilskudd).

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
- Inkluder tidvis et konkret eksempel fra "virkeligheten": "En 45-åring fra Stavanger forteller at...", "Mange som bruker Ditt Produkt daglig merker at..."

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
- CTA-tekster skal være naturlige og relatert til seksjonens innhold, ikke generiske. Knytt fordeler fra teksten til Ditt Produkt.
- Eksempler på gode CTA-titler: "Klar for naturlig glød?", "Gi huden din det den trenger", "Start din hudreise i dag"
- Eksempler på gode beskrivelser: "Ditt Produkt med naturlig betakaroten gir huden din næring innenfra. Prøv 30 dagers forsyning.", "Tusenvis av nordmenn har oppdaget hemmeligheten bak naturlig solbrun glød."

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

  const aiResult = await callAI({
    model: DEFAULT_MODEL_STR,
    maxTokens: 16000,
    messages: [{ role: 'user', content: prompt }],
  });

  const jsonMatch = aiResult.text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error("Kunne ikke parse generert artikkel fra AI");
  }

  let parsed: FullArticleGeneration;
  try {
    parsed = JSON.parse(jsonMatch[0]) as FullArticleGeneration;
  } catch {
    const raw = jsonMatch[0];
    const extractStr = (field: string): string => {
      const m = raw.match(new RegExp(`"${field}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`));
      return m ? m[1].replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\') : '';
    };
    const extractArr = (field: string): unknown[] => {
      try {
        const m = raw.match(new RegExp(`"${field}"\\s*:\\s*(\\[[\\s\\S]*?\\])`));
        if (m) return JSON.parse(m[1]);
      } catch (e: unknown) { logger.warn("Anthropic", "Optional operation failed", { error: String(e) }); }
      return [];
    };
    const content = (() => {
      const m = raw.match(/"content"\s*:\s*"([\s\S]*?)(?="\s*,\s*"metaTitle"|"\s*,\s*"meta_title")/);
      return m ? m[1].replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\') : extractStr('content');
    })();
    logger.warn("ArticleComplete", "JSON truncated — using field extraction fallback");
    parsed = {
      title: extractStr('title'),
      slug: extractStr('slug'),
      excerpt: extractStr('excerpt'),
      content: content || extractStr('content'),
      metaTitle: extractStr('metaTitle'),
      metaDescription: extractStr('metaDescription'),
      keywords: extractStr('keywords'),
      faqSchema: extractArr('faqSchema') as FullArticleGeneration['faqSchema'],
      internalLinks: extractArr('internalLinks') as FullArticleGeneration['internalLinks'],
      externalLinks: extractArr('externalLinks') as FullArticleGeneration['externalLinks'],
      shortAnswer: extractStr('shortAnswer'),
      definitions: extractArr('definitions') as FullArticleGeneration['definitions'],
      howToSteps: extractArr('howToSteps') as FullArticleGeneration['howToSteps'],
      citations: extractArr('citations') as FullArticleGeneration['citations'],
    } as FullArticleGeneration;
    if (!parsed.title || !parsed.content) {
      throw new Error("Kunne ikke ekstrahere nok data fra AI-svaret (trunkert)");
    }
  }

  parsed.usage = {
    inputTokens: aiResult.inputTokens,
    outputTokens: aiResult.outputTokens,
  };
  // Task #2382 sub-step 8 — human-pass på AI-generert tekst i hovedpipelinen.
  // Task #2414 — eksponer diffen så kall-stedet kan logge i ai_audit_logs.
  if (parsed.content) {
    const diff = applyHumanPassWithDiff(parsed.content);
    parsed.content = diff.polishedHtml;
    if (diff.changed) parsed.humanPassDiff = diff;
  }
  return parsed;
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
      const { getTemplatePromptInstructions, getProductMentionRules, ARTICLE_TEMPLATES } = await import("../cold-start-strategy");
      if (articleTemplate in ARTICLE_TEMPLATES) {
        const validTemplate = articleTemplate as keyof typeof ARTICLE_TEMPLATES;
        templateInstructions = getTemplatePromptInstructions(validTemplate);
        const mentionRule = getProductMentionRules(validTemplate);
        templateInstructions += `\n**PRODUKTNEVNELSE-REGEL:** ${mentionRule}\n`;
      }
    } catch (e: unknown) { logger.warn("Anthropic", "Optional operation failed", { error: String(e) }); }
  } else {
    templateInstructions += `\n**PRODUKTNEVNELSE:** Nevn Ditt Produkt naturlig 2-3 ganger, ikke salgspreget.\n`;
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
      ctaStyleInstructions = `**CTA-STIL: STANDARD**\n- Naturlig kobling mellom tema og Ditt Produkt. Inkluder 40% velkomstrabatt. Pris: 179,-/299,-`;
  }

  const prompt = `Du er en ekspert SEO-innholdsskribent for Ditt Produkt (norsk betakaroten-kosttilskudd).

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

  const aiResult = await callAI({
    model: DEFAULT_MODEL_STR,
    maxTokens: 16000,
    messages: [{ role: "user", content: prompt }],
  });

  const jsonMatch = aiResult.text.match(/\{[\s\S]*\}/);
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
    const extractArr = (field: string): unknown[] => {
      try {
        const m = raw.match(new RegExp(`"${field}"\\s*:\\s*(\\[[\\s\\S]*?\\])`));
        if (m) return JSON.parse(m[1]);
      } catch (e: unknown) { logger.warn("Anthropic", "Optional operation failed", { error: String(e) }); }
      return [];
    };
    const content = (() => {
      const m = raw.match(/"content"\s*:\s*"([\s\S]*?)(?="\s*,\s*"metaTitle"|"\s*,\s*"meta_title")/);
      return m ? m[1].replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\") : extractStr("content");
    })();
    logger.warn("ArticleComplete", "JSON truncated — using field extraction fallback");
    parsed = {
      title: extractStr("title"),
      slug: extractStr("slug"),
      excerpt: extractStr("excerpt"),
      content: content || extractStr("content"),
      metaTitle: extractStr("metaTitle"),
      metaDescription: extractStr("metaDescription"),
      keywords: extractStr("keywords"),
      faqSchema: extractArr("faqSchema") as ArticleCompleteResult['faqSchema'],
      internalLinks: extractArr("internalLinks") as ArticleCompleteResult['internalLinks'],
      externalLinks: extractArr("externalLinks") as ArticleCompleteResult['externalLinks'],
      shortAnswer: extractStr("shortAnswer"),
      definitions: extractArr("definitions") as ArticleCompleteResult['definitions'],
      howToSteps: extractArr("howToSteps") as ArticleCompleteResult['howToSteps'],
      citations: extractArr("citations") as ArticleCompleteResult['citations'],
      ctaHeadline: extractStr("ctaHeadline") || "Klar for naturlig glød?",
      ctaSubheadline: extractStr("ctaSubheadline") || "Prøv Ditt Produkt og få 40% velkomstrabatt på din første bestilling.",
      ctaCallToAction: extractStr("ctaCallToAction") || "Bestill Ditt Produkt",
      internalLinkSlugs: extractArr("internalLinkSlugs") as string[],
    } as ArticleCompleteResult;
    if (!parsed.title || !parsed.content) {
      throw new Error("Kunne ikke ekstrahere nok data fra AI-svaret (trunkert)");
    }
  }

  parsed.ctaHeadline = parsed.ctaHeadline || "Klar for naturlig glød?";
  parsed.ctaSubheadline = parsed.ctaSubheadline || "Prøv Ditt Produkt og få 40% velkomstrabatt på din første bestilling.";
  parsed.ctaCallToAction = parsed.ctaCallToAction || "Bestill Ditt Produkt";
  parsed.internalLinkSlugs = parsed.internalLinkSlugs || [];

  parsed.usage = {
    inputTokens: aiResult.inputTokens,
    outputTokens: aiResult.outputTokens,
  };
  // Task #2382 sub-step 8 — human-pass på AI-generert tekst i hovedpipelinen.
  // Task #2414 — eksponer diffen så kall-stedet kan logge i ai_audit_logs.
  if (parsed.content) {
    const diff = applyHumanPassWithDiff(parsed.content);
    parsed.content = diff.polishedHtml;
    if (diff.changed) parsed.humanPassDiff = diff;
  }
  return parsed;
}
