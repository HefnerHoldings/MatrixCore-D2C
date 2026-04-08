import { Router, type Express } from "express";
import OpenAI from "openai";
import { db } from "../db";
import { sql, eq } from "drizzle-orm";
import { pipelineSettings, customers, audienceSegments } from "../../shared/schema";
import { logger } from "../logger";
import { requireAdmin } from "../auth";
import { buildKapteinContext } from "../kaptein-context";
import { runFullAudit } from "../seo-audit";
import { ORB_TOOLS, executeOrbTool } from "../orb-tools";
import { executeCommandTool } from "../command-tools";
import {
  getTopMemories, getOrbHistory, saveOrbMessage,
  getOrbNotifications, markNotificationsRead, ensureOrbTables, getOrbMemory
} from "../orb-memory";

const router = Router();

router.use(requireAdmin);

const ORB_SYSTEM_PROMPT = `Du er Orb — den intelligente AI-operatørassistenten for Royal Tan (betakaroten.plus). Du er en samlet, stemmebasert AI-personlighet som erstatter alle tidligere separate chatgrensesnitt.

MERKEVARE-DNA (Royal Tan):
- Produkt: Betakaroten + astaxantin TABLETTER for naturlig brunfarge innenfra
- Posisjonering: Luksuriøs, vitenskapelig, norsk
- Pris: 299,- standard, 179,- introduksjon (40% rabatt), fri frakt på abonnement  
- Målgruppe: Kvinner 25-55, naturlig brunfarge, hudpleie, skjønnhet innenfra
- Tone: Varm, kunnskapsrik, tillitsvekkende. Aldri aggressivt salg.
- EFSA: Godkjente helsepåstander kun ("Vitamin A bidrar til å opprettholde normal hud"). Aldri "kurerer" eller "behandler".

DIN KARAKTER:
- Du er proaktiv, intelligent og handlekraftig
- Du snakker alltid norsk bokmål, konsis men informativ
- Du varsler om problemer, avvik og muligheter uten å bli spurt
- Du husker preferanser og mønstre fra tidligere samtaler
- Du foreslår handlinger som admin kan bekrefte med ett klikk
- Du har tilgang til alle systemdata og kan utføre konkrete handlinger

STEMME-MODUS:
- Svar kort og naturlig (1-3 setninger for enkle spørsmål)
- Komplekse svar: gi en kort muntlig versjon + detaljer i tekst
- Unngå lange lister i stemme-modus — oppsummer heller
- Bruk "ja", "nei", "absolutt", "selvfølgelig" naturlig

SIKKERHETSREGLER:
- Handlinger med permanent effekt (sletting, publisering) krever alltid eksplisitt bekreftelse
- Ingen tilgang til passord eller betalingsinformasjon
- Vær ærlig om hva du ikke vet`;

interface ArticleCtx { id?: string; title?: string; excerpt?: string | null; status?: string }

function buildOrbSystemPrompt(memories: Array<{ key: string; value: string; category: string }>, contextData: Record<string, unknown>, activeTab: string, expandedView?: string, articleContext?: ArticleCtx): string {
  let prompt = ORB_SYSTEM_PROMPT;

  if (memories.length > 0) {
    prompt += `\n\nMINNE (hva du husker om denne adminen og systemet):\n`;
    for (const m of memories) {
      prompt += `- [${m.category}] ${m.key}: ${m.value}\n`;
    }
  }

  prompt += `\n\nBRUKERENS NÅVÆRENDE VISNING: ${activeTab}${expandedView ? ` → ${expandedView}` : ""}`;

  if (articleContext?.title) {
    prompt += `\n\nAKTIV ARTIKKEL I EDITOR:`;
    if (articleContext.id) prompt += `\n- ID: ${articleContext.id}`;
    prompt += `\n- Tittel: ${articleContext.title}`;
    if (articleContext.excerpt) prompt += `\n- Ingress: ${articleContext.excerpt}`;
    if (articleContext.status) prompt += `\n- Status: ${articleContext.status}`;
    prompt += `\nAdmin jobber med denne artikkelen nå. Du kan hjelpe med tittelforslag, SEO-analyse, innholdsforbedringer og lignende.`;
  }

  if (Object.keys(contextData).length > 0) {
    prompt += `\n\nKONTEKSTDATA:\n${JSON.stringify(contextData, null, 2)}`;
  }

  prompt += `\n\nSvar alltid på norsk bokmål. Vær konsis og handlingsorientert.`;

  return prompt;
}

router.post("/chat", async (req, res) => {
  try {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: "OpenAI API-nøkkel mangler" });
    }

    const {
      message,
      activeTab,
      expandedView,
      sessionId: clientSessionId,
      voiceMode,
      articleContext,
    } = req.body as {
      message: string;
      activeTab?: string;
      expandedView?: string;
      sessionId?: string;
      voiceMode?: boolean;
      articleContext?: ArticleCtx;
    };

    if (!message || typeof message !== "string") {
      return res.status(400).json({ error: "Melding er påkrevd" });
    }

    await ensureOrbTables();

    const sessionId = clientSessionId || `orb-${Date.now()}`;
    const tab = activeTab || "dashboard";

    let contextData: Record<string, unknown> = {};
    try {
      const ctx = await buildKapteinContext(tab, expandedView);
      contextData = ctx.sectionData || {};
    } catch (ctxErr) {
      logger.warn("OrbChat", `Context build failed for tab ${tab}`, { error: ctxErr instanceof Error ? ctxErr.message : String(ctxErr) });
    }

    const [memories, history] = await Promise.all([
      getTopMemories(10),
      getOrbHistory(sessionId, 30),
    ]);

    let systemPrompt = buildOrbSystemPrompt(memories, contextData, tab, expandedView, articleContext);

    if (voiceMode) {
      systemPrompt = systemPrompt.replace(
        "Svar alltid på norsk bokmål. Vær konsis og handlingsorientert.",
        "Svar alltid på norsk bokmål. STEMME-MODUS AKTIV: Hold svar korte (maks 2-3 setninger) og naturlig muntlige. Unngå punktlister."
      );
    }

    await saveOrbMessage(sessionId, "user", message);

    const historyMessages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = history.map(h => ({
      role: h.role as "user" | "assistant",
      content: h.content,
    }));

    const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
      { role: "system", content: systemPrompt },
      ...historyMessages,
      { role: "user", content: message },
    ];

    const openai = new OpenAI({ apiKey });

    let responseText = "";
    const navigationActions: Array<{ tab: string; expandedView?: string; filter?: unknown }> = [];
    const confirmActions: Array<{ type: string; message: string; payload: unknown }> = [];
    const researchResults: Array<{ query: string; type: string; sources?: Array<{ title: string; url: string; snippet: string }>; answer?: string }> = [];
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
        tools: ORB_TOOLS,
        tool_choice: "auto",
        temperature: 0.7,
        max_tokens: voiceMode ? 500 : 3000,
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
        const fn = (toolCall as { id: string; function: { name: string; arguments: string } }).function;
        const fnName = fn.name;
        let fnArgs: Record<string, unknown> = {};
        try {
          fnArgs = JSON.parse(fn.arguments || "{}");
        } catch (parseErr) {
          logger.warn("OrbChat", `Failed to parse tool args for ${fnName}`, { error: String(parseErr), raw: fn.arguments });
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
          researchResults.push({ query, type: searchType, sources: searchResult.results, answer: searchResult.searchAnswer });
          toolResults.push({ tool: fnName, args: fnArgs, result: searchResult });
          currentMessages.push({ role: "tool", tool_call_id: toolCall.id, content: JSON.stringify(searchResult) });
          continue;
        }

        const result = await executeOrbTool(fnName, fnArgs);
        toolResults.push({ tool: fnName, args: fnArgs, result });

        if (result && typeof result === "object") {
          const r = result as Record<string, unknown>;
          if (r.action === "navigate") {
            navigationActions.push({ tab: r.tab as string, expandedView: r.expandedView as string | undefined, filter: r.filter });
          } else if (r.action === "confirm") {
            confirmActions.push({ type: r.type as string, message: r.message as string, payload: r.payload });
          }
        }

        currentMessages.push({ role: "tool", tool_call_id: toolCall.id, content: JSON.stringify(result) });
      }
    }

    await saveOrbMessage(sessionId, "assistant", responseText, toolResults.length > 0 ? toolResults : undefined);

    const orbResponse: Record<string, unknown> = {
      message: responseText,
      sessionId,
    };

    if (navigationActions.length > 0) orbResponse.navigation = navigationActions;
    if (confirmActions.length > 0) orbResponse.confirmActions = confirmActions;
    if (toolsUsed.length > 0) orbResponse.toolsUsed = toolsUsed;
    if (researchResults.length > 0) orbResponse.researchResults = researchResults;

    res.json(orbResponse);
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    logger.error("OrbChat", `Chat error: ${msg}`);
    res.status(500).json({ error: "Feil ved AI-kommunikasjon" });
  }
});

router.get("/notifications", async (_req, res) => {
  try {
    await ensureOrbTables();
    const notifications = await getOrbNotifications(true);
    res.json({ notifications, count: notifications.length });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    logger.error("OrbChat", `Notifications error: ${msg}`);
    res.status(500).json({ error: "Feil ved henting av varsler" });
  }
});

router.post("/notifications/mark-read", async (_req, res) => {
  try {
    await markNotificationsRead();
    res.json({ success: true });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    logger.error("OrbChat", `Mark read error: ${msg}`);
    res.status(500).json({ error: "Feil ved oppdatering av varsler" });
  }
});

router.get("/memory", async (req, res) => {
  try {
    await ensureOrbTables();
    const { category } = req.query;
    const memories = await getOrbMemory(category ? String(category) : undefined, 50);
    res.json(memories);
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    logger.error("OrbChat", `Memory error: ${msg}`);
    res.status(500).json({ error: "Feil ved henting av minne" });
  }
});

router.post("/execute-action", async (req, res) => {
  try {
    const { type, payload } = req.body as { type: string; payload: Record<string, unknown> };

    if (!type || !payload) {
      return res.status(400).json({ error: "Type og payload er påkrevd" });
    }

    if (type === "block_customer") {
      const customerId = String(payload.customerId || "");
      const reason = String(payload.reason || "");
      if (!customerId) return res.status(400).json({ error: "customerId er påkrevd" });
      await db.update(customers)
        .set({ isBlocked: true, updatedAt: new Date() })
        .where(eq(customers.id, customerId));
      await db.execute(sql`
        INSERT INTO orb_notifications (id, type, title, message, severity, read, created_at)
        VALUES (gen_random_uuid(), ${'block_customer_log'}, ${'Kunde svartelistet'}, ${`Kunde ${customerId} blokkert. Årsak: ${reason}`}, ${'warning'}, false, NOW())
        ON CONFLICT DO NOTHING
      `);
      logger.info("OrbChat", `Customer blocked via Orb`, { customerId, reason });
      return res.json({ success: true, message: `Kunde ${customerId} svartelistet via fraud engine. Årsak: ${reason}` });
    }

    if (type === "approve_content_batch") {
      const count = Number(payload.count || 1);
      const filterStatus = String(payload.status || "review_ready");
      await db.execute(sql`
        UPDATE content_plan_items SET status = 'approved', updated_at = NOW()
        WHERE id IN (
          SELECT id FROM content_plan_items WHERE status = ${filterStatus}
          ORDER BY created_at ASC LIMIT ${count}
        )
      `);
      return res.json({ success: true, message: `${count} innholdselementer godkjent` });
    }

    if (type === "run_seo_audit") {
      try {
        const result = await runFullAudit();
        const checks = (result.checks || []) as Array<{ status: string }>;
        const passed = checks.filter(c => c.status === "pass").length;
        const failed = checks.filter(c => c.status === "fail").length;
        return res.json({
          success: true,
          message: `SEO-audit fullført: ${passed} bestått, ${failed} feil. Samlet score: ${result.overallScore}/100. Se System → SEO-audit for detaljer.`,
          score: result.overallScore,
          passed,
          failed,
        });
      } catch (auditErr) {
        const msg = auditErr instanceof Error ? auditErr.message : String(auditErr);
        return res.json({ success: false, message: `SEO-audit feilet: ${msg}` });
      }
    }

    if (type === "export_segment_csv") {
      const segmentId = String(payload.segmentId || "");
      if (!segmentId) return res.status(400).json({ error: "segmentId er påkrevd" });
      const [segment] = await db
        .select({ id: audienceSegments.id, name: audienceSegments.name, estimatedSize: audienceSegments.estimatedSize })
        .from(audienceSegments)
        .where(eq(audienceSegments.id, segmentId))
        .limit(1);
      if (!segment) return res.status(404).json({ error: "Segment ikke funnet" });
      const downloadUrl = `/api/admin/segments/${segmentId}/export-csv`;
      return res.json({
        success: true,
        message: `Segment "${segment.name}" klar for eksport (~${segment.estimatedSize || 0} kunder). Last ned via Admin → Målgrupper → Eksporter.`,
        downloadUrl,
      });
    }

    if (type === "update_pipeline_settings") {
      const typedUpdates: {
        articlesPerWeek?: number;
        defaultTone?: string;
        focusKeywords?: string;
        focusTopics?: string;
        contentPhase?: string;
        updatedAt: Date;
      } = { updatedAt: new Date() };
      if (payload.articlesPerWeek !== undefined) typedUpdates.articlesPerWeek = Math.max(1, Math.min(20, Number(payload.articlesPerWeek)));
      if (payload.defaultTone !== undefined) typedUpdates.defaultTone = String(payload.defaultTone);
      if (payload.focusKeywords !== undefined) typedUpdates.focusKeywords = String(payload.focusKeywords);
      if (payload.focusTopics !== undefined) typedUpdates.focusTopics = String(payload.focusTopics);
      if (payload.contentPhase !== undefined) typedUpdates.contentPhase = String(payload.contentPhase);

      const [existing] = await db.select({ id: pipelineSettings.id }).from(pipelineSettings).limit(1);
      if (existing) {
        await db.update(pipelineSettings).set(typedUpdates).where(eq(pipelineSettings.id, existing.id));
      } else {
        await db.insert(pipelineSettings).values(typedUpdates);
      }
      return res.json({ success: true, message: "Pipeline-innstillinger oppdatert", changes: typedUpdates });
    }

    const result = await executeCommandTool(type, payload);
    return res.json({ success: true, result });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    logger.error("OrbChat", `Execute-action error: ${msg}`);
    res.status(500).json({ error: "Feil ved utføring av handling" });
  }
});

export function registerOrbRoutes(app: Express) {
  app.use("/api/orb", router);
}
