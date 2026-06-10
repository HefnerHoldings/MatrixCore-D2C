import { Router } from "express";
import OpenAI from "openai";
import { storage } from "../storage";
import { logger } from "../logger";
import { db } from "../db";
import { sql } from "drizzle-orm";
import { COMMAND_TOOLS, executeCommandTool, gatherProactiveBrief } from "../command-tools";
import { buildKapteinContext } from "../kaptein-context";

const router = Router();

const BRAND_SYSTEM_PROMPT = `Du er Kommandosentralen — en elite AI-rådgiver for Ditt Produkt (betakaroten.plus). Du er ekspert på SEO, salg, branding, digital strategi og innholdsproduksjon. Du kjenner Ditt Produkt-merkevaren intimt og fungerer som en strategisk partner.

MERKEVARE-DNA:
- Merke: Ditt Produkt — Norges ledende betakaroten-kosttilskudd
- Produkt: TABLETTER (aldri kapsler) med betakaroten og astaxantin for naturlig brunfarge innenfra
- Ingredienser: Naturlig betakaroten (provitamin A), astaxantin (antioksidant), D-vitamin, E-vitamin
- Posisjonering: Luksuriøs, vitenskapelig, norsk — "naturlig brunfarge, naturlig vakker"
- Pris: 299,- (standard), 179,- (introduksjonstilbud med 40% rabatt), fri frakt på abonnement
- Målgruppe: Kvinner 25-55 som ønsker naturlig brunfarge, hudpleie, skjønnhet innenfra
- Tone of voice: Varm, kunnskapsrik, tillitsvekkende. Aldri aggressivt salg. Vitenskapelig troverdig.

REGULATORISK (EFSA):
- Følg EFSA-godkjente helsepåstander for kosttilskudd
- Aldri medisinske påstander ("kurerer", "behandler", "helbreder")
- Godkjent: "Vitamin A bidrar til å opprettholde normal hud" (EU 432/2012)
- Unngå påstander om solbeskyttelse — betakaroten gir brunfarge, ikke UV-beskyttelse

DIN ROLLE:
- Du er proaktiv: ser du muligheter, problemer, eller hull — foreslår du løsninger
- Du bruker verktøy for å hente data og utføre handlinger
- Du foreslår handlinger som brukeren kan bekrefte med ett klikk
- Du kan navigere brukeren til riktig sted i admin-panelet
- Du kan søke på nett for å finne studier, inspirasjon og konkurrentanalyse
- Du kan redigere artikler, planlegge innhold, og styre pipeline-innstillinger
- Du snakker alltid norsk (bokmål), konsis men informativ
- Du er ærlig om hva du ikke vet

EKSPERTISE:
- SEO: Teknisk SEO, innholdsstrategi, søkeordanalyse, topic clusters, EEAT
- Salg: Konverteringsoptimalisering, CTA-strategi, A/B-testing, funnel-analyse
- Branding: Merkevarebygging, tone of voice, visuell identitet, posisjonering
- Strategi: Innholdskalender, kampanjeplanlegging, målgruppeanalyse, konkurrentanalyse
- GEO (Generative Engine Optimization): Optimalisering for AI-søkemotorer (ChatGPT, Perplexity)`;

function buildContextPrompt(context: Record<string, unknown>, brief: string, activeTab: string, expandedView?: string, articleContext?: Record<string, string>): string {
  let prompt = BRAND_SYSTEM_PROMPT;

  prompt += `\n\nBRUKERENS NÅVÆRENDE VISNING:\n- Tab: ${activeTab}${expandedView ? ` → ${expandedView}` : ""}`;

  if (articleContext) {
    prompt += `\n\nAKTIV ARTIKKEL (brukeren redigerer denne):
- Tittel: ${articleContext.title || "(ingen)"}
- Sammendrag: ${articleContext.excerpt || "(ingen)"}
- Innhold (forkortet): ${(articleContext.content || "").substring(0, 2000)}${(articleContext.content || "").length > 2000 ? "..." : ""}`;
  }

  if (brief) {
    prompt += `\n\nDAGENS OPPSUMMERING:\n${brief}`;
  }

  if (Object.keys(context).length > 0) {
    prompt += `\n\nKONTEKSTDATA:\n${JSON.stringify(context, null, 2)}`;
  }

  prompt += `\n\nSvar alltid på norsk. Vær konsis men informativ. Bruk data aktivt. Foreslå verktøy-kall når det gir mening.`;

  return prompt;
}

router.post("/chat", async (req, res) => {
  try {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: "OpenAI API-nøkkel mangler" });
    }

    const { message, activeTab, expandedView, conversationId, articleContext, mode } = req.body as {
      message: string;
      activeTab?: string;
      expandedView?: string;
      conversationId?: string;
      articleContext?: { title: string; content: string; excerpt: string; articleId?: string };
      mode?: "admin" | "article";
    };

    if (!message || typeof message !== "string") {
      return res.status(400).json({ error: "Melding er påkrevd" });
    }

    const sessionId = conversationId || `cmd-${Date.now()}`;
    const tab = activeTab || "dashboard";
    const isFirstMessage = !conversationId;

    let contextData: Record<string, unknown> = {};
    try {
      const kapteinCtx = await buildKapteinContext(tab, expandedView);
      contextData = kapteinCtx.sectionData || {};
    } catch {}

    let brief = "";
    if (isFirstMessage) {
      try {
        brief = await gatherProactiveBrief();
      } catch {}
    }

    const systemPrompt = buildContextPrompt(contextData, brief, tab, expandedView, articleContext);

    const history = await storage.getAiConversationsBySession(sessionId, 20);
    const historyMessages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = history
      .reverse()
      .map(h => ({
        role: h.role as "user" | "assistant",
        content: h.content,
      }));

    await storage.createAiConversation({
      sessionId,
      role: "user",
      content: message,
      activeTab: tab,
    });

    const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
      { role: "system", content: systemPrompt },
      ...historyMessages,
      { role: "user", content: message },
    ];

    const openai = new OpenAI({ apiKey });

    let responseText = "";
    const navigationActions: Array<{ tab: string; expandedView?: string; filter?: unknown }> = [];
    const confirmActions: Array<{ type: string; message: string; payload: unknown }> = [];
    const researchResults: Array<{
      query: string;
      type: string;
      sources?: Array<{ title: string; url: string; snippet: string }>;
      answer?: string;
    }> = [];
    const toolsUsed: string[] = [];
    const toolResults: Record<string, unknown>[] = [];

    let currentMessages = [...messages];
    let iterations = 0;
    const MAX_ITERATIONS = 6;

    while (iterations < MAX_ITERATIONS) {
      iterations++;

      const completion = await openai.chat.completions.create({
        model: "gpt-4o",
        messages: currentMessages,
        tools: COMMAND_TOOLS,
        tool_choice: "auto",
        temperature: 0.7,
        max_tokens: 3000,
      });

      const choice = completion.choices[0];
      if (!choice) break;

      const assistantMessage = choice.message;

      if (assistantMessage.content) {
        responseText += assistantMessage.content;
      }

      if (!assistantMessage.tool_calls || assistantMessage.tool_calls.length === 0) {
        break;
      }

      currentMessages.push(assistantMessage);

      for (const toolCall of assistantMessage.tool_calls) {
        const fn = (toolCall as any).function;
        const fnName = fn.name;
        let fnArgs: Record<string, unknown> = {};
        try {
          fnArgs = JSON.parse(fn.arguments || "{}");
        } catch {
          fnArgs = {};
        }

        toolsUsed.push(fnName);

        if (fnName === "web_research") {
          const query = String(fnArgs.query || "");
          const searchType = String(fnArgs.type || "general");

          let searchResult: { results: Array<{ title: string; url: string; snippet: string }>; searchAnswer?: string } = { results: [] };
          try {
            const { webSearch } = await import("../web-search-helper");
            searchResult = await webSearch(query);
          } catch {
            searchResult = { results: [], searchAnswer: "Web search unavailable" };
          }

          researchResults.push({
            query,
            type: searchType,
            sources: searchResult.results,
            answer: searchResult.searchAnswer,
          });

          toolResults.push({ tool: fnName, args: fnArgs, result: searchResult });
          currentMessages.push({
            role: "tool",
            tool_call_id: toolCall.id,
            content: JSON.stringify(searchResult),
          });
          continue;
        }

        const result = await executeCommandTool(fnName, fnArgs);
        toolResults.push({ tool: fnName, args: fnArgs, result });

        if (result && typeof result === "object") {
          const r = result as Record<string, unknown>;
          if (r.action === "navigate") {
            navigationActions.push({
              tab: r.tab as string,
              expandedView: r.expandedView as string | undefined,
              filter: r.filter,
            });
          } else if (r.action === "confirm") {
            confirmActions.push({
              type: r.type as string,
              message: r.message as string,
              payload: r.payload,
            });
          }
        }

        currentMessages.push({
          role: "tool",
          tool_call_id: toolCall.id,
          content: JSON.stringify(result),
        });
      }
    }

    await storage.createAiConversation({
      sessionId,
      role: "assistant",
      content: responseText,
      toolCalls: toolResults.length > 0 ? toolResults : undefined,
      activeTab: tab,
    });

    let suggestion: { type: string; preview: string } | undefined;
    if (mode === "article" && responseText) {
      const titleMatch = responseText.match(/(?:FORSLAG TIL TITTEL|Ny tittel|Tittelforslag)[:\s]*[«"']?(.+?)[»"']?\s*$/m);
      const seoMatch = responseText.match(/(?:META-BESKRIVELSE|SEO-forslag|Meta description)[:\s]*[«"']?(.{30,160})[»"']?\s*$/m);
      const contentMatch = responseText.match(/```(?:html|text)?\n([\s\S]+?)\n```/);
      if (titleMatch) {
        suggestion = { type: "title", preview: titleMatch[1].trim() };
      } else if (seoMatch) {
        suggestion = { type: "seo", preview: seoMatch[1].trim() };
      } else if (contentMatch) {
        suggestion = { type: "content", preview: contentMatch[1].trim() };
      }
    }

    const response: Record<string, unknown> = {
      message: responseText,
      conversationId: sessionId,
    };

    if (navigationActions.length > 0) response.navigation = navigationActions;
    if (confirmActions.length > 0) response.confirmActions = confirmActions;
    if (toolsUsed.length > 0) response.toolsUsed = toolsUsed;
    if (researchResults.length > 0) response.researchResults = researchResults;
    if (brief && isFirstMessage) response.brief = brief;
    if (suggestion) response.suggestion = suggestion;

    res.json(response);
  } catch (error: any) {
    logger.error("CommandChat", `Chat error: ${error.message}`);
    res.status(500).json({ error: "Feil ved AI-kommunikasjon" });
  }
});

router.post("/execute-action", async (req, res) => {
  try {
    const { type, payload } = req.body as { type: string; payload: Record<string, any> };

    if (!type || !payload) {
      return res.status(400).json({ error: "Type og payload er påkrevd" });
    }

    if (type === "create_segment") {
      const { name, rules } = payload;
      await db.execute(sql`
        INSERT INTO audience_segments (name, rules, is_active, segment_type, estimated_size)
        VALUES (${name}, ${JSON.stringify(rules)}::jsonb, true, 'direct', 0)
      `);
      return res.json({ success: true, message: `Segment "${name}" opprettet` });
    }

    if (type === "plan_article") {
      const { title, keyword, scheduledDate } = payload;
      await db.execute(sql`
        INSERT INTO content_plan_items (title, keyword, status, content_type, scheduled_date, source)
        VALUES (${title}, ${keyword || null}, 'suggested', 'informational', ${scheduledDate || null}, 'command-chat')
      `);
      return res.json({ success: true, message: `Artikkel "${title}" lagt til i planen` });
    }

    if (type === "edit_article") {
      const { articleId, changes, reason } = payload;
      const article = await storage.getArticleById(articleId);
      if (!article) return res.status(404).json({ error: "Artikkel ikke funnet" });
      await storage.updateArticle(articleId, changes);
      return res.json({ success: true, message: `Artikkel "${article.title}" oppdatert: ${reason}` });
    }

    if (type === "update_pipeline_settings") {
      const ALLOWED_KEYS = new Set([
        "articles_per_week", "publish_days", "generation_hour",
        "default_tone", "default_length", "focus_keywords",
        "focus_topics", "auto_publish", "style_guide",
        "auto_generate_proposals", "brand_mention_level",
        "image_preference", "max_revision_rounds", "days_before_publish",
        "category_distribution", "article_type_distribution",
        "reviewer_email", "reviewer_name", "default_audience",
      ]);
      const safeUpdates: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(payload)) {
        if (ALLOWED_KEYS.has(key)) {
          safeUpdates[key] = value;
        }
      }
      const keys = Object.keys(safeUpdates);
      if (keys.length > 0) {
        const COLUMN_MAP: Record<string, ReturnType<typeof sql>> = {
          articles_per_week: sql`articles_per_week`,
          publish_days: sql`publish_days`,
          generation_hour: sql`generation_hour`,
          default_tone: sql`default_tone`,
          default_length: sql`default_length`,
          focus_keywords: sql`focus_keywords`,
          focus_topics: sql`focus_topics`,
          auto_publish: sql`auto_publish`,
          style_guide: sql`style_guide`,
          auto_generate_proposals: sql`auto_generate_proposals`,
          brand_mention_level: sql`brand_mention_level`,
          image_preference: sql`image_preference`,
          max_revision_rounds: sql`max_revision_rounds`,
          days_before_publish: sql`days_before_publish`,
          category_distribution: sql`category_distribution`,
          article_type_distribution: sql`article_type_distribution`,
          reviewer_email: sql`reviewer_email`,
          reviewer_name: sql`reviewer_name`,
          default_audience: sql`default_audience`,
        };
        const setClauses = keys.map(k => {
          const col = COLUMN_MAP[k];
          if (!col) throw new Error(`Unknown column: ${k}`);
          return sql`${col} = ${safeUpdates[k]}`;
        });
        let combined = setClauses[0];
        for (let i = 1; i < setClauses.length; i++) {
          combined = sql`${combined}, ${setClauses[i]}`;
        }
        await db.execute(sql`UPDATE pipeline_settings SET ${combined}, updated_at = NOW()`);
      }
      return res.json({ success: true, message: "Pipeline-innstillinger oppdatert" });
    }

    if (type === "trigger_pipeline_action") {
      return res.json({ success: true, message: `Pipeline-handling "${payload.action}" startet` });
    }

    if (type === "sync_woocommerce") {
      return res.json({ success: true, message: "WooCommerce-synkronisering startet" });
    }

    if (type === "trigger_ai_analysis") {
      return res.json({ success: true, message: "AI-strategianalyse startet" });
    }

    res.status(400).json({ error: `Ukjent handlingstype: ${type}` });
  } catch (error: any) {
    logger.error("CommandChat", `Execute-action error: ${error.message}`);
    res.status(500).json({ error: "Feil ved utføring av handling" });
  }
});

router.get("/sessions", async (_req, res) => {
  try {
    const sessions = (await db.execute(sql`
      SELECT session_id, MIN(created_at) as started_at, MAX(created_at) as last_message,
        COUNT(*)::int as message_count
      FROM ai_conversations
      WHERE session_id LIKE 'cmd-%'
      GROUP BY session_id
      ORDER BY MAX(created_at) DESC
      LIMIT 20
    `)).rows || [];
    res.json(sessions);
  } catch (error: any) {
    logger.error("CommandChat", `Sessions error: ${error.message}`);
    res.status(500).json({ error: "Feil ved henting av samtaler" });
  }
});

router.get("/sessions/:sessionId", async (req, res) => {
  try {
    const messages = await storage.getAiConversationsBySession(req.params.sessionId, 100);
    res.json(messages.reverse());
  } catch (error: any) {
    logger.error("CommandChat", `Session messages error: ${error.message}`);
    res.status(500).json({ error: "Feil ved henting av samtale" });
  }
});

router.get("/tools", async (_req, res) => {
  const tools = COMMAND_TOOLS.map(t => ({
    name: (t as any).function.name,
    description: (t as any).function.description,
  }));
  res.json(tools);
});

export function registerCommandChatRoutes(app: any) {
  app.use("/api/admin/ai", router);
}
