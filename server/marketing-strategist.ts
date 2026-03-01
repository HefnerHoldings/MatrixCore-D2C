import Anthropic from "@anthropic-ai/sdk";
import { db } from "./db";
import {
  marketingKnowledgeBase,
  aiStrategyProposals,
  marketingResearchLog,
  marketingExperiments,
  experimentResults,
  experimentInsights,
  productEconomics,
  orders,
  conversions,
  sessions,
  pageViews,
  adSpend,
} from "@shared/schema";
import { eq, desc, gte, and, sql, count } from "drizzle-orm";

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const MODEL = "claude-sonnet-4-20250514";

async function getPerformanceData(days: number = 7) {
  const since = new Date(Date.now() - days * 86400000);

  const [orderStats, conversionStats, sessionStats, adSpendStats] = await Promise.all([
    db.select({
      total: count(),
      revenue: sql<number>`COALESCE(SUM(${orders.orderValue}), 0)`,
    }).from(orders).where(gte(orders.createdAt, since)),

    db.select({
      total: count(),
    }).from(conversions).where(gte(conversions.createdAt, since)),

    db.select({
      total: count(),
    }).from(sessions).where(gte(sessions.firstSeen, since)),

    db.select({
      totalSpend: sql<number>`COALESCE(SUM(${adSpend.spend}), 0)`,
      totalClicks: sql<number>`COALESCE(SUM(${adSpend.clicks}), 0)`,
      totalImpressions: sql<number>`COALESCE(SUM(${adSpend.impressions}), 0)`,
    }).from(adSpend).where(gte(adSpend.date, since)),
  ]);

  return {
    period: `${days} dager`,
    orders: { total: Number(orderStats[0]?.total || 0), revenue: Number(orderStats[0]?.revenue || 0) },
    conversions: Number(conversionStats[0]?.total || 0),
    sessions: Number(sessionStats[0]?.total || 0),
    adSpend: {
      spend: Number(adSpendStats[0]?.totalSpend || 0),
      clicks: Number(adSpendStats[0]?.totalClicks || 0),
      impressions: Number(adSpendStats[0]?.totalImpressions || 0),
    },
  };
}

async function getActiveExperiments() {
  const experiments = await db.select()
    .from(marketingExperiments)
    .where(eq(marketingExperiments.status, "active"));

  const withResults = [];
  for (const exp of experiments) {
    const results = await db.select()
      .from(experimentResults)
      .where(eq(experimentResults.experimentId, exp.id))
      .orderBy(desc(experimentResults.date))
      .limit(30);
    withResults.push({ ...exp, results });
  }
  return withResults;
}

async function getKnowledgeBase() {
  return db.select()
    .from(marketingKnowledgeBase)
    .where(eq(marketingKnowledgeBase.isActive, true))
    .orderBy(desc(marketingKnowledgeBase.createdAt))
    .limit(100);
}

async function getProductEcon() {
  return db.select().from(productEconomics);
}

export async function runWeeklyStrategyReview(): Promise<{
  knowledgeEntries: number;
  proposals: number;
}> {
  const [performanceData, activeExperiments, knowledgeBase, productEcon] = await Promise.all([
    getPerformanceData(7),
    getActiveExperiments(),
    getKnowledgeBase(),
    getProductEcon(),
  ]);

  const systemPrompt = `Du er MarkedsføringsAI-strateg for VitaPura / Royal Tan, et norsk betakaroten-kosttilskudd.

Din rolle:
1. Analytiker: Les ytelsesdata, identifiser mønstre og anomalier
2. Strateg: Foreslå eksperimenter, budsjettjusteringer, timing
3. Teoribygger: Bryt ned data i hypoteser og testbare påstander

Regler:
- Du FORESLÅR kun, handler aldri
- Alle handlinger krever godkjennelse fra Matrix
- Lagre all kunnskap permanent
- Generer hypoteser basert på datamønstre
- Skriv på norsk`;

  const userPrompt = `Analyser følgende data fra siste uke og generer innsikter:

## Ytelsesdata (siste 7 dager)
${JSON.stringify(performanceData, null, 2)}

## Aktive eksperimenter
${JSON.stringify(activeExperiments.map(e => ({
    name: e.name, status: e.status, goal: e.goalMetric,
    resultCount: e.results.length,
    totalVisits: e.results.reduce((s: number, r: any) => s + (r.visits || 0), 0),
    totalConversions: e.results.reduce((s: number, r: any) => s + (r.conversions || 0), 0),
  })), null, 2)}

## Produktøkonomi
${JSON.stringify(productEcon, null, 2)}

## Eksisterende kunnskapsbase (${knowledgeBase.length} oppføringer)
${knowledgeBase.slice(0, 20).map(k => `- [${k.category}] ${k.title} (konfidens: ${k.confidence})`).join("\n")}

Returner JSON:
{
  "knowledgeEntries": [
    {
      "category": "experiment_result|market_trend|best_practice|internal_learning|hypothesis|theory",
      "title": "Kort tittel",
      "content": "Detaljert innsikt",
      "source": "internal_data|ai_analysis",
      "tags": ["tag1", "tag2"],
      "confidence": 0.0-1.0,
      "hypothesisStatus": "untested|null"
    }
  ],
  "proposals": [
    {
      "proposalType": "new_experiment|budget_change|targeting_change|creative_test",
      "title": "Kort tittel",
      "rationale": "Begrunnelse basert på data",
      "proposedAction": {},
      "priority": "low|medium|high|critical"
    }
  ],
  "summary": "Kort oppsummering av ukens funn"
}`;

  const message = await anthropic.messages.create({
    model: MODEL,
    max_tokens: 4096,
    system: systemPrompt,
    messages: [{ role: "user", content: userPrompt }],
  });

  const responseText = message.content[0].type === "text" ? message.content[0].text : "";
  const jsonMatch = responseText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error("Could not parse AI strategy response");
  }

  const result = JSON.parse(jsonMatch[0]);
  let knowledgeCount = 0;
  let proposalCount = 0;

  if (result.knowledgeEntries && Array.isArray(result.knowledgeEntries)) {
    for (const entry of result.knowledgeEntries) {
      await db.insert(marketingKnowledgeBase).values({
        category: entry.category || "internal_learning",
        title: entry.title,
        content: entry.content,
        source: entry.source || "ai_analysis",
        tags: entry.tags || [],
        confidence: entry.confidence || 0.5,
        hypothesisStatus: entry.hypothesisStatus || null,
      });
      knowledgeCount++;
    }
  }

  if (result.proposals && Array.isArray(result.proposals)) {
    for (const proposal of result.proposals) {
      await db.insert(aiStrategyProposals).values({
        proposalType: proposal.proposalType || "new_experiment",
        title: proposal.title,
        rationale: proposal.rationale,
        proposedAction: proposal.proposedAction || {},
        priority: proposal.priority || "medium",
        status: "proposed",
        proposedBy: "ai_strategist",
      });
      proposalCount++;
    }
  }

  await db.insert(marketingResearchLog).values({
    researchDate: new Date(),
    topicsSearched: ["weekly_strategy_review"],
    findingsSummary: result.summary || "Ukentlig strategigjennomgang fullført",
    newKnowledgeEntries: knowledgeCount,
    sourcesChecked: { type: "internal_analysis", performanceDataDays: 7 },
  });

  console.log(`[MarketingAI] Strategy review complete: ${knowledgeCount} knowledge entries, ${proposalCount} proposals`);
  return { knowledgeEntries: knowledgeCount, proposals: proposalCount };
}

export async function runMarketResearch(): Promise<{
  knowledgeEntries: number;
  proposals: number;
}> {
  const knowledgeBase = await getKnowledgeBase();

  const systemPrompt = `Du er MarkedsføringsAI-strateg for VitaPura / Royal Tan. Du gjør ukentlig markedsresearch.

Analyser trender innen:
1. Betakaroten/kosttilskudd-markedet i Norden
2. Meta/Google/TikTok annonseringsoppdateringer
3. Conversion optimization beste praksis
4. Konkurrentaktivitet

Skriv på norsk. Returner konkrete, handlingsbare funn.`;

  const userPrompt = `Basert på din kunnskap om markedet per dags dato, generer relevante markedsinnsikter for Royal Tan.

Eksisterende kunnskapsbase har ${knowledgeBase.length} oppføringer.
Siste kategorier: ${Array.from(new Set(knowledgeBase.map(k => k.category))).join(", ")}

Returner JSON:
{
  "knowledgeEntries": [
    {
      "category": "market_trend|platform_update|best_practice|competitor_insight",
      "title": "Kort tittel",
      "content": "Detaljert innsikt med kildehenvisning",
      "source": "web_research",
      "sourceUrl": "url eller null",
      "tags": ["tag1"],
      "confidence": 0.0-1.0
    }
  ],
  "proposals": [
    {
      "proposalType": "new_experiment|budget_change|new_landing_page|targeting_change",
      "title": "Kort tittel",
      "rationale": "Basert på markedsfunn",
      "proposedAction": {},
      "priority": "low|medium|high"
    }
  ],
  "summary": "Oppsummering av research-funn",
  "sourcesChecked": [{"url": "...", "title": "...", "relevant": true}]
}`;

  const message = await anthropic.messages.create({
    model: MODEL,
    max_tokens: 4096,
    system: systemPrompt,
    messages: [{ role: "user", content: userPrompt }],
  });

  const responseText = message.content[0].type === "text" ? message.content[0].text : "";
  const jsonMatch = responseText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error("Could not parse AI research response");
  }

  const result = JSON.parse(jsonMatch[0]);
  let knowledgeCount = 0;
  let proposalCount = 0;

  if (result.knowledgeEntries && Array.isArray(result.knowledgeEntries)) {
    for (const entry of result.knowledgeEntries) {
      await db.insert(marketingKnowledgeBase).values({
        category: entry.category || "market_trend",
        title: entry.title,
        content: entry.content,
        source: "web_research",
        sourceUrl: entry.sourceUrl || null,
        sourceDate: new Date(),
        tags: entry.tags || [],
        confidence: entry.confidence || 0.5,
      });
      knowledgeCount++;
    }
  }

  if (result.proposals && Array.isArray(result.proposals)) {
    for (const proposal of result.proposals) {
      await db.insert(aiStrategyProposals).values({
        proposalType: proposal.proposalType || "new_experiment",
        title: proposal.title,
        rationale: proposal.rationale,
        proposedAction: proposal.proposedAction || {},
        priority: proposal.priority || "medium",
        status: "proposed",
        proposedBy: "ai_strategist",
      });
      proposalCount++;
    }
  }

  await db.insert(marketingResearchLog).values({
    researchDate: new Date(),
    topicsSearched: ["betakaroten_market", "ad_platform_updates", "cro_best_practices", "competitor_analysis"],
    findingsSummary: result.summary || "Markedsresearch fullført",
    newKnowledgeEntries: knowledgeCount,
    sourcesChecked: result.sourcesChecked || [],
  });

  console.log(`[MarketingAI] Market research complete: ${knowledgeCount} knowledge entries, ${proposalCount} proposals`);
  return { knowledgeEntries: knowledgeCount, proposals: proposalCount };
}

export async function chatWithStrategist(
  message: string,
  history: Array<{ role: string; content: string }> = []
): Promise<string> {
  const [knowledgeBase, performanceData, activeExperiments] = await Promise.all([
    getKnowledgeBase(),
    getPerformanceData(30),
    getActiveExperiments(),
  ]);

  const kbSummary = knowledgeBase.slice(0, 10).map(k => `- [${k.category}] ${k.title}`).join("\n");
  const systemPrompt = `Du er MarkedsføringsAI-strateg for VitaPura / Royal Tan.
Du har tilgang til all data og hele kunnskapsbasen. Chat er for diskusjon og informasjon, ikke for å gi ordrer.

Ytelsesdata (30 dager): ${JSON.stringify(performanceData)}
Aktive eksperimenter: ${activeExperiments.length} stk
Kunnskapsbase: ${knowledgeBase.length} oppføringer

Topp-innsikter:
${kbSummary}

Svar på norsk. Vær konkret og datadrevet.`;

  const historyMapped: Array<{ role: "user" | "assistant"; content: string }> = history.map(h => ({
    role: h.role as "user" | "assistant",
    content: h.content,
  }));

  const messages: Array<{ role: "user" | "assistant"; content: string }> = [
    ...historyMapped,
    { role: "user", content: message },
  ];

  const response = await anthropic.messages.create({
    model: MODEL,
    max_tokens: 2048,
    system: systemPrompt,
    messages,
  });

  return response.content[0].type === "text" ? response.content[0].text : "";
}
