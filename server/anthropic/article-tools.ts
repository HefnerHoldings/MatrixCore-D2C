import { anthropic, DEFAULT_MODEL_STR, getAiMemoryContext, getStyleGuide } from './client';
import type {
  CopilotRequest,
  CopilotResponse,
  ArticleRefreshResult,
  PerformanceInsight,
  TokenUsage,
} from './client';
import { db } from '../db';
import { articles, orders, pageViews } from '@shared/schema';
import { eq, and, desc, gte, count, sql } from 'drizzle-orm';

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
