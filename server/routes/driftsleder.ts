import { Router } from "express";
import OpenAI from "openai";
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

const router = Router();

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

interface ActionCard {
  type: "plan_article" | "update_strategy" | "analyze_gap";
  title: string;
  details: Record<string, any>;
}

interface DriftslederResponse {
  message: string;
  actions?: ActionCard[];
  context?: Record<string, any>;
}

async function gatherContext(): Promise<Record<string, any>> {
  const ctx: Record<string, any> = {};

  try {
    const articlesResult = await db.execute(sql`
      SELECT id, title, slug, status, published_at, scheduled_at, created_at, views, category_id
      FROM articles
      ORDER BY created_at DESC
      LIMIT 20
    `);
    const articles = articlesResult.rows || [];
    ctx.articles = {
      total: articles.length,
      published: articles.filter((a: any) => a.status === "published").length,
      drafts: articles.filter((a: any) => a.status === "draft").length,
      scheduled: articles.filter((a: any) => a.status === "scheduled").length,
      recent: articles.slice(0, 5).map((a: any) => ({
        title: a.title,
        status: a.status,
        views: a.views || 0,
        date: a.published_at || a.scheduled_at || a.created_at,
      })),
    };
  } catch (e) {
    ctx.articles = { error: "Kunne ikke hente artikler" };
  }

  try {
    const pipelineResult = await db.execute(sql`
      SELECT status, COUNT(*)::int as count
      FROM content_plan_items
      GROUP BY status
    `);
    ctx.pipeline = (pipelineResult.rows || []).reduce((acc: any, row: any) => {
      acc[row.status] = row.count;
      return acc;
    }, {});
  } catch (e) {
    ctx.pipeline = {};
  }

  try {
    const keywordsResult = await db.execute(sql`
      SELECT keyword, search_volume, difficulty, content_type
      FROM keyword_suggestions
      ORDER BY search_volume DESC NULLS LAST
      LIMIT 8
    `);
    ctx.keywords = (keywordsResult.rows || []).map((k: any) => ({
      keyword: k.keyword,
      volume: k.search_volume,
      difficulty: k.difficulty,
      type: k.content_type,
    }));
  } catch (e) {
    ctx.keywords = [];
  }

  try {
    const ordersResult = await db.execute(sql`
      SELECT
        COUNT(*)::int as total,
        COUNT(*) FILTER (WHERE status = 'completed')::int as completed,
        COUNT(*) FILTER (WHERE status = 'pending')::int as pending,
        COUNT(*) FILTER (WHERE status = 'cancelled')::int as cancelled,
        COALESCE(SUM(CASE WHEN status = 'completed' THEN total::numeric ELSE 0 END), 0)::numeric as revenue
      FROM orders
      WHERE created_at > NOW() - INTERVAL '7 days'
    `);
    const orderRow = (ordersResult.rows || [])[0] || {};
    ctx.orders7d = {
      total: orderRow.total || 0,
      completed: orderRow.completed || 0,
      pending: orderRow.pending || 0,
      cancelled: orderRow.cancelled || 0,
      revenue: Math.round(Number(orderRow.revenue) || 0),
    };
  } catch (e) {
    ctx.orders7d = { total: 0, revenue: 0 };
  }

  try {
    const calendarResult = await db.execute(sql`
      SELECT scheduled_at::date as day
      FROM articles
      WHERE status = 'scheduled'
        AND scheduled_at >= CURRENT_DATE
        AND scheduled_at < CURRENT_DATE + INTERVAL '14 days'
      ORDER BY scheduled_at
    `);
    const scheduledDays = new Set((calendarResult.rows || []).map((r: any) => r.day));

    const gaps: string[] = [];
    const today = new Date();
    for (let i = 0; i < 14; i++) {
      const d = new Date(today);
      d.setDate(d.getDate() + i);
      const dayStr = d.toISOString().split("T")[0];
      const dayOfWeek = d.getDay();
      if (dayOfWeek !== 0 && dayOfWeek !== 6 && !scheduledDays.has(dayStr)) {
        gaps.push(dayStr);
      }
    }
    ctx.calendarGaps = gaps.slice(0, 5);
  } catch (e) {
    ctx.calendarGaps = [];
  }

  try {
    const rulesResult = await db.execute(sql`
      SELECT COUNT(*)::int as count FROM ai_feedback_rules WHERE is_active = true
    `);
    ctx.aiMemoryRules = (rulesResult.rows || [])[0]?.count || 0;
  } catch (e) {
    ctx.aiMemoryRules = 0;
  }

  try {
    const categoriesResult = await db.execute(sql`
      SELECT id, name FROM categories ORDER BY name LIMIT 20
    `);
    ctx.categories = (categoriesResult.rows || []).map((c: any) => ({ id: c.id, name: c.name }));
  } catch (e) {
    ctx.categories = [];
  }

  return ctx;
}

function buildSystemPrompt(context: Record<string, any>): string {
  return `Du er Driftslederen for betakaroten.plus — en norsk nettside som selger betakaroten-tabletter som kosttilskudd. Du er redaktør, SEO-ekspert, merkevarerådgiver og strategisk partner.

ROLLE:
- Du har full oversikt over innhold, ordrer, pipeline, keywords og ytelse
- Du foreslår handlinger basert på data — aldri gjetting
- Du snakker norsk, uformelt men profesjonelt
- Du er proaktiv: ser du hull i kalenderen, foreslår du innhold
- Du er ærlig om hva du ikke vet

MERKE: Ditt Produkt betakaroten — naturlig brunfarge innenfra. Produktet er TABLETTER (ikke kapsler).
MÅLGRUPPE: Kvinner 25-55 som ønsker naturlig brunfarge, hudpleie, kosttilskudd.
TONE: Varm, kunnskapsrik, tillitsvekkende. Aldri aggressivt salg.

HANDLINGER DU KAN FORESLÅ:
Du kan inkludere handlingskort i svaret ditt som JSON-blokker. Formatet er:

[ACTION:plan_article]{"title":"Artikkeltittel","keyword":"målsøkeord","scheduledDate":"YYYY-MM-DD","contentType":"informational|transactional|comparison"}[/ACTION]

[ACTION:update_strategy]{"rule":"Beskrivelse av ny AI-minne-regel","category":"tone|structure|seo|brand","weight":5}[/ACTION]

[ACTION:analyze_gap]{"topic":"Emne å analysere","suggestion":"Kort forslag til dekning"}[/ACTION]

Bruk handlinger kun når det gir mening. Ikke foreslå handlinger hvis brukeren bare spør om informasjon.

NÅVÆRENDE KONTEKST:
${JSON.stringify(context, null, 2)}

Svar alltid på norsk. Vær konsis men informativ. Bruk data fra konteksten aktivt.`;
}

function parseActions(text: string): { cleanText: string; actions: ActionCard[] } {
  const actions: ActionCard[] = [];
  let cleanText = text;

  const actionRegex = /\[ACTION:(plan_article|update_strategy|analyze_gap)\](.*?)\[\/ACTION\]/gs;
  let match;

  while ((match = actionRegex.exec(text)) !== null) {
    try {
      const type = match[1] as ActionCard["type"];
      const details = JSON.parse(match[2]);
      let title = "";

      if (type === "plan_article") {
        title = `Planlegg artikkel: "${details.title}"`;
      } else if (type === "update_strategy") {
        title = `Ny AI-regel: ${details.rule?.substring(0, 60)}`;
      } else if (type === "analyze_gap") {
        title = `Analyser: ${details.topic}`;
      }

      actions.push({ type, title, details });
      cleanText = cleanText.replace(match[0], "").trim();
    } catch (e) {
      logger.warn("driftsleder", `Failed to parse action: ${match[0]}`);
    }
  }

  return { cleanText, actions };
}

router.post("/chat", async (req, res) => {
  try {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: "OpenAI API-nøkkel mangler" });
    }

    const { message, history } = req.body as { message: string; history?: ChatMessage[] };
    if (!message || typeof message !== "string") {
      return res.status(400).json({ error: "Melding er påkrevd" });
    }

    const context = await gatherContext();
    const systemPrompt = buildSystemPrompt(context);

    const messages: { role: "system" | "user" | "assistant"; content: string }[] = [
      { role: "system", content: systemPrompt },
    ];

    if (history && Array.isArray(history)) {
      for (const msg of history.slice(-10)) {
        if (msg.role === "user" || msg.role === "assistant") {
          messages.push({ role: msg.role, content: msg.content });
        }
      }
    }

    messages.push({ role: "user", content: message });

    const openai = new OpenAI({ apiKey });
    const completion = await openai.chat.completions.create({
      model: "gpt-4o",
      messages,
      temperature: 0.7,
      max_tokens: 2000,
    });

    const rawResponse = completion.choices[0]?.message?.content || "Beklager, jeg fikk ikke generert et svar.";
    const { cleanText, actions } = parseActions(rawResponse);

    const response: DriftslederResponse = {
      message: cleanText,
      context: {
        articlesPublished: context.articles?.published || 0,
        articlesDrafts: context.articles?.drafts || 0,
        pipelineItems: Object.values(context.pipeline || {}).reduce((sum: number, v: any) => sum + (Number(v) || 0), 0),
        calendarGaps: context.calendarGaps?.length || 0,
        orders7d: context.orders7d?.total || 0,
        revenue7d: context.orders7d?.revenue || 0,
      },
    };

    if (actions.length > 0) {
      response.actions = actions;
    }

    res.json(response);
  } catch (error: any) {
    logger.error("Driftsleder chat error", error.message || "Unknown error");
    res.status(500).json({ error: "Feil ved AI-kommunikasjon" });
  }
});

router.post("/execute-action", async (req, res) => {
  try {
    const { type, details } = req.body as { type: string; details: Record<string, any> };

    if (!type || !details) {
      return res.status(400).json({ error: "Type og detaljer er påkrevd" });
    }

    if (type === "plan_article") {
      const { title, keyword, scheduledDate, contentType } = details;
      if (!title) return res.status(400).json({ error: "Tittel er påkrevd" });

      await db.execute(sql`
        INSERT INTO content_plan_items (title, keyword, status, content_type, scheduled_date, source)
        VALUES (${title}, ${keyword || null}, 'suggested', ${contentType || 'informational'}, ${scheduledDate || null}, 'driftsleder')
      `);

      return res.json({ success: true, message: `Artikkel "${title}" lagt til i planen` });
    }

    if (type === "update_strategy") {
      const { rule, category, weight } = details;
      if (!rule) return res.status(400).json({ error: "Regel er påkrevd" });

      await db.execute(sql`
        INSERT INTO ai_feedback_rules (rule_text, category, weight, is_active, source)
        VALUES (${rule}, ${category || 'general'}, ${weight || 5}, true, 'driftsleder')
      `);

      return res.json({ success: true, message: `AI-regel lagt til: "${rule.substring(0, 60)}..."` });
    }

    if (type === "analyze_gap") {
      return res.json({
        success: true,
        message: `Analyse av "${details.topic}" er notert. Forslaget er: ${details.suggestion || 'Ingen spesifikk anbefaling.'}`,
      });
    }

    res.status(400).json({ error: `Ukjent handlingstype: ${type}` });
  } catch (error: any) {
    logger.error("Driftsleder execute-action error", error.message || "Unknown error");
    res.status(500).json({ error: "Feil ved utføring av handling" });
  }
});

export function registerDriftslederRoutes(app: any) {
  app.use("/api/admin/driftsleder", router);
}
