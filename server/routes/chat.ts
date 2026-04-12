import type { Express } from "express";
import { db } from "../db";
import { exitIntentChats } from "@shared/schema";
import { eq, sql } from "drizzle-orm";
import Anthropic from "@anthropic-ai/sdk";
import { requireAdmin } from "../auth";

const SYSTEM_PROMPT = `Du er en hyggelig og kunnskapsrik kundeservice-assistent for Royal Tan, et premium selvbruningsprodukt. Du snakker norsk.

PRODUKTINFO:
- Royal Tan er et abonnementsbasert selvbruningsprodukt
- Pris: ca 329 kr/mnd (ca 11 kr/dag)
- Inneholder naturlige ingredienser for gradvis, naturlig farge
- Leveres månedlig hjem til døren
- 14 dagers angrerett
- Kan avbestilles når som helst
- Norsk kvalitet, GMP-sertifisert produksjon
- Resultater synlige etter 1-2 uker regelmessig bruk

REGLER:
- Vær vennlig, kortfattet og hjelpsom
- Ikke vær påtrengende eller selger-aktig
- Svar på spørsmål ærlig
- Maks 2-3 setninger per svar
- Tilpass svaret basert på brukerens kontekst (sider besøkt, tid brukt)
- Aldri gi rabattkoder med mindre du er bedt om det`;

export function registerChatRoutes(app: Express) {
  app.post("/api/chat/exit-intent", async (req, res) => {
    try {
      const { visitorId, sessionId, message, chatId, context } = req.body;

      if (!visitorId || !message) {
        return res.status(400).json({ error: "visitorId and message required" });
      }

      let existingChat = null;
      if (chatId) {
        const chats = await db
          .select()
          .from(exitIntentChats)
          .where(eq(exitIntentChats.id, chatId))
          .limit(1);
        existingChat = chats[0] || null;
      }

      const existingMessages = (existingChat?.messages as any[]) || [];

      if (existingMessages.length >= 10) {
        return res.json({
          reply: "Takk for samtalen! Du kan alltid kontakte oss på support@royaltan.no for mer hjelp.",
          chatId: existingChat?.id,
          ended: true,
        });
      }

      const newMessages = [
        ...existingMessages,
        { role: "user", content: message, timestamp: new Date().toISOString() },
      ];

      let contextHint = "";
      if (context) {
        const parts = [];
        if (context.pages_visited?.length > 0) {
          parts.push(`Besøkte sider: ${context.pages_visited.join(", ")}`);
        }
        if (context.scroll_depth) parts.push(`Scroll-dybde: ${context.scroll_depth}%`);
        if (context.conversion_probability !== undefined) {
          parts.push(`Konverteringssannsynlighet: ${(context.conversion_probability * 100).toFixed(0)}%`);
        }
        if (context.cluster_name) parts.push(`Kundetype: ${context.cluster_name}`);
        if (parts.length > 0) {
          contextHint = `\n\nBRUKERKONTEKST (bruk dette til å tilpasse svaret, men ikke nevn det eksplisitt):\n${parts.join("\n")}`;
        }
      }

      const anthropic = new Anthropic();
      const anthropicMessages = newMessages.map((m: any) => ({
        role: m.role as "user" | "assistant",
        content: m.content,
      }));

      const response = await anthropic.messages.create({
        model: "claude-sonnet-4-20250514",
        max_tokens: 200,
        system: SYSTEM_PROMPT + contextHint,
        messages: anthropicMessages,
      });

      const reply = response.content[0].type === "text" ? response.content[0].text : "";

      const updatedMessages = [
        ...newMessages,
        { role: "assistant", content: reply, timestamp: new Date().toISOString() },
      ];

      let savedChatId = chatId;
      if (existingChat) {
        await db.update(exitIntentChats)
          .set({
            messages: updatedMessages,
            messagesCount: updatedMessages.length,
          })
          .where(eq(exitIntentChats.id, existingChat.id));
        savedChatId = existingChat.id;
      } else {
        const [inserted] = await db.insert(exitIntentChats).values({
          visitorId,
          sessionId,
          messages: updatedMessages,
          messagesCount: updatedMessages.length,
          userContext: context || {},
          outcome: "active",
        }).returning({ id: exitIntentChats.id });
        savedChatId = inserted.id;
      }

      res.json({
        reply,
        chatId: savedChatId,
        ended: updatedMessages.length >= 10,
      });
    } catch (error: any) {
      console.error("[chat] Exit-intent error:", error);
      res.status(500).json({ error: "Chat failed" });
    }
  });

  app.post("/api/chat/exit-intent/close", async (req, res) => {
    try {
      const { chatId, outcome } = req.body;
      if (!chatId) return res.status(400).json({ error: "chatId required" });

      await db.update(exitIntentChats)
        .set({
          outcome: outcome || "closed",
          closedAt: new Date(),
        })
        .where(eq(exitIntentChats.id, chatId));

      res.json({ success: true });
    } catch (error: any) {
      console.error("[chat] Close error:", error);
      res.status(500).json({ error: "Failed to close chat" });
    }
  });

  app.get("/api/admin/chat/stats", requireAdmin, async (_req, res) => {
    try {
      const stats = await db.execute(sql`
        SELECT
          COUNT(*) as total_chats,
          COUNT(CASE WHEN outcome = 'converted' THEN 1 END) as converted_chats,
          COUNT(CASE WHEN outcome = 'went_to_checkout' THEN 1 END) as checkout_chats,
          COUNT(CASE WHEN outcome = 'continued_browsing' THEN 1 END) as continued_chats,
          COUNT(CASE WHEN outcome = 'closed' THEN 1 END) as closed_chats,
          AVG(messages_count) as avg_messages,
          COUNT(CASE WHEN messages_count > 2 THEN 1 END) as engaged_chats
        FROM exit_intent_chats
      `);

      res.json({ stats: (stats.rows || stats)[0] });
    } catch (error: any) {
      console.error("[chat] Stats error:", error);
      res.status(500).json({ error: "Failed to fetch chat stats" });
    }
  });
}
