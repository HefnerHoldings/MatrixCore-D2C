import { Router } from "express";
import OpenAI from "openai";
import { storage } from "../storage";
import { logger } from "../logger";
import { buildKapteinContext, buildSystemPrompt } from "../kaptein-context";
import { KAPTEIN_TOOLS, executeKapteinTool } from "../kaptein-tools";
import { db } from "../db";
import { sql } from "drizzle-orm";
import { generateDailySummary, checkForAnomalies } from "../kaptein-proactive";

const router = Router();

router.post("/chat", async (req, res) => {
  try {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: "OpenAI API-nøkkel mangler" });
    }

    const { message, activeTab, expandedView, conversationId } = req.body as {
      message: string;
      activeTab?: string;
      expandedView?: string;
      conversationId?: string;
    };

    if (!message || typeof message !== "string") {
      return res.status(400).json({ error: "Melding er påkrevd" });
    }

    const sessionId = conversationId || `kaptein-${Date.now()}`;
    const tab = activeTab || "dashboard";

    const context = await buildKapteinContext(tab, expandedView);
    const systemPrompt = buildSystemPrompt(context);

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
    const toolResults: Record<string, unknown>[] = [];

    let currentMessages = [...messages];
    let iterations = 0;
    const MAX_ITERATIONS = 5;

    while (iterations < MAX_ITERATIONS) {
      iterations++;

      const completion = await openai.chat.completions.create({
        model: "gpt-4o",
        messages: currentMessages,
        tools: KAPTEIN_TOOLS,
        tool_choice: "auto",
        temperature: 0.7,
        max_tokens: 2000,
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
        const fnName = (toolCall as any).function.name;
        let fnArgs: Record<string, unknown> = {};
        try {
          fnArgs = JSON.parse((toolCall as any).function.arguments || "{}");
        } catch {
          fnArgs = {};
        }

        const result = await executeKapteinTool(fnName, fnArgs);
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

    res.json({
      message: responseText,
      conversationId: sessionId,
      navigation: navigationActions.length > 0 ? navigationActions : undefined,
      confirmActions: confirmActions.length > 0 ? confirmActions : undefined,
      toolResults: toolResults.length > 0 ? toolResults : undefined,
    });
  } catch (error: any) {
    logger.error("Kaptein chat error", error.message || "Unknown error");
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
        VALUES (${title}, ${keyword || null}, 'suggested', 'informational', ${scheduledDate || null}, 'kaptein')
      `);
      return res.json({ success: true, message: `Artikkel "${title}" lagt til i planen` });
    }

    if (type === "sync_woocommerce") {
      return res.json({ success: true, message: "WooCommerce-synkronisering startet", action: "trigger_sync" });
    }

    if (type === "trigger_ai_analysis") {
      return res.json({ success: true, message: "AI-strategianalyse startet", action: "trigger_analysis" });
    }

    res.status(400).json({ error: `Ukjent handlingstype: ${type}` });
  } catch (error: any) {
    logger.error("Kaptein execute-action error", error.message || "Unknown error");
    res.status(500).json({ error: "Feil ved utføring av handling" });
  }
});

router.get("/reminders", async (_req, res) => {
  try {
    const reminders = await storage.getAiReminders("pending");
    res.json(reminders);
  } catch (error: any) {
    logger.error("Kaptein reminders error", error.message || "Unknown error");
    res.status(500).json({ error: "Feil ved henting av påminnelser" });
  }
});

router.post("/reminders/:id/complete", async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const reminder = await storage.updateAiReminderStatus(id, "completed");
    if (!reminder) return res.status(404).json({ error: "Påminnelse ikke funnet" });
    res.json(reminder);
  } catch (error: any) {
    logger.error("Kaptein complete reminder error", error.message || "Unknown error");
    res.status(500).json({ error: "Feil ved fullføring av påminnelse" });
  }
});

router.post("/reminders/:id/snooze", async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const reminder = await storage.updateAiReminderStatus(id, "snoozed");
    if (!reminder) return res.status(404).json({ error: "Påminnelse ikke funnet" });
    res.json(reminder);
  } catch (error: any) {
    logger.error("Kaptein snooze reminder error", error.message || "Unknown error");
    res.status(500).json({ error: "Feil ved utsettelse av påminnelse" });
  }
});

router.post("/reminders/:id/dismiss", async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const reminder = await storage.updateAiReminderStatus(id, "dismissed");
    if (!reminder) return res.status(404).json({ error: "Påminnelse ikke funnet" });
    res.json(reminder);
  } catch (error: any) {
    logger.error("Kaptein dismiss reminder error", error.message || "Unknown error");
    res.status(500).json({ error: "Feil ved avvisning av påminnelse" });
  }
});

router.post("/daily-summary", async (_req, res) => {
  try {
    const summary = await generateDailySummary();
    await checkForAnomalies();
    res.json({ success: true, summary });
  } catch (error: any) {
    logger.error("Kaptein daily summary error", error.message || "Unknown error");
    res.status(500).json({ error: "Feil ved generering av daglig sammendrag" });
  }
});

router.get("/proactive-alerts", async (_req, res) => {
  try {
    const reminders = await storage.getAiReminders("pending");
    const alerts = reminders.filter(r => r.actionType === "investigate_anomaly");
    res.json(alerts);
  } catch (error: any) {
    logger.error("Kaptein proactive alerts error", error.message || "Unknown error");
    res.status(500).json({ error: "Feil ved henting av varsler" });
  }
});

export function registerKapteinRoutes(app: any) {
  app.use("/api/admin/kaptein", router);
}
