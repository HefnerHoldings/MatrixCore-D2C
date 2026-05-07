import { Router } from "express";
import { createHash } from "crypto";
import OpenAI from "openai";
import { storage } from "../storage";
import { logger } from "../logger";
import {
  buildKapteinContext,
  buildSystemPrompt,
  buildBaseSystemPrompt,
  loadKapteinVoiceOverride,
} from "../kaptein-context";
import { KAPTEIN_TOOLS, executeKapteinTool } from "../kaptein-tools";
import { db } from "../db";
import { sql, inArray } from "drizzle-orm";
import { users } from "@shared/schema/core";
import { generateDailySummary, checkForAnomalies } from "../kaptein-proactive";
import { getSystemSetting, setSystemSetting } from "../storage/fronts";
import {
  SYSTEM_SETTING_KEYS,
  EMPTY_KAPTEIN_VOICE_OVERRIDE,
  kapteinVoiceOverrideSchema,
  type KapteinVoiceOverride,
} from "@shared/schema/fronts";
import { requireAdmin } from "../auth";

const router = Router();

// Task #1186 — Stabil, kort hash av en AI-stemme-overstyring. Vi normaliserer
// først til et fullt objekt (med tomme strenger der noe er udefinert) og
// serialiserer feltene i fast rekkefølge slik at samme verdi alltid gir
// samme hash, uavhengig av nøkkelrekkefølge i JSON-en. Tom overstyring gir
// hash-en `none` slik at admin kjapt ser at "ingenting var konfigurert".
function hashKapteinVoiceOverride(value: KapteinVoiceOverride | null | undefined): string {
  const merged = { ...EMPTY_KAPTEIN_VOICE_OVERRIDE, ...(value ?? {}) };
  const isEmpty =
    !merged.rolePersona.trim() &&
    !merged.brandVoice.trim() &&
    !merged.additionalGuidelines.trim();
  if (isEmpty) return "none";
  const canonical = JSON.stringify({
    rolePersona: merged.rolePersona,
    brandVoice: merged.brandVoice,
    additionalGuidelines: merged.additionalGuidelines,
  });
  return createHash("sha256").update(canonical).digest("hex").slice(0, 8);
}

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
    // Task #609 — Slå inn admin-konfigurert AI-stemme overstyringer (rolle,
    // merkevarestemme, ekstra retningslinjer) hvis de er satt under
    // MatrixCore → Merkevare → AI-stemme.
    const voiceOverride = await loadKapteinVoiceOverride();
    const systemPrompt = buildSystemPrompt(context, voiceOverride);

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

    // Task #1186 — Lagre hvilken AI-stemme-overstyring som var aktiv da
    // svaret ble produsert. Det er denne hash-en som senere lar admin se
    // om "Kjør på nytt"-resultatet er en reell endring eller bare samme
    // stemme om igjen.
    const voiceVersionHash = hashKapteinVoiceOverride(voiceOverride);
    await storage.createAiConversation({
      sessionId,
      role: "assistant",
      content: responseText,
      toolCalls: toolResults.length > 0 ? toolResults : undefined,
      activeTab: tab,
      voiceVersionHash,
      voiceOverride: { ...EMPTY_KAPTEIN_VOICE_OVERRIDE, ...voiceOverride },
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

// Task #609 — AI-stemme-konfig (Merkevare-flata).
//
// Henter og lagrer admin-konfigurert overstyring av Kaptein system-prompten.
// Begge endepunkter krever admin-sesjon. GET returnerer alltid et fullt
// objekt (tomme strenger der intet er konfigurert), inkludert base-prompten
// rendret med en minimal "preview"-kontekst slik at admin ser hva som
// allerede er hardkodet før de skriver overstyringer.
interface VoiceConfigMeta {
  updatedAt?: string;
  updatedBy?: string | null;
}

// Task #625 — Versjons-historikk for AI-stemme.
//
// Hver gang noen lagrer en ny KAPTEIN_VOICE_OVERRIDE pusher vi den FORRIGE
// verdien (med metadata) inn i en bounded array (siste 10 versjoner). Det
// gir admin et audit-spor og en "rull tilbake"-knapp for å gjenopprette en
// tidligere fungerende konfig hvis et eksperiment forringer chat-kvaliteten.
interface VoiceHistoryEntry {
  id: string;
  value: KapteinVoiceOverride;
  updatedAt: string;
  updatedBy: string | null;
}

const VOICE_HISTORY_LIMIT = 10;

function newHistoryId(): string {
  return `vh_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

async function loadVoiceHistory(): Promise<VoiceHistoryEntry[]> {
  const raw = await getSystemSetting<VoiceHistoryEntry[]>(
    SYSTEM_SETTING_KEYS.KAPTEIN_VOICE_OVERRIDE_HISTORY,
  );
  return Array.isArray(raw) ? raw : [];
}

async function pushVoiceHistory(entry: VoiceHistoryEntry): Promise<void> {
  const current = await loadVoiceHistory();
  const next = [entry, ...current].slice(0, VOICE_HISTORY_LIMIT);
  await setSystemSetting(SYSTEM_SETTING_KEYS.KAPTEIN_VOICE_OVERRIDE_HISTORY, next);
}

async function resolveUserNames(
  ids: Array<string | null | undefined>,
): Promise<Record<string, string>> {
  const unique = Array.from(
    new Set(ids.filter((x): x is string => typeof x === "string" && x.length > 0)),
  );
  if (unique.length === 0) return {};
  const rows = await db
    .select({ id: users.id, displayName: users.displayName, email: users.email })
    .from(users)
    .where(inArray(users.id, unique));
  const map: Record<string, string> = {};
  for (const r of rows) {
    map[r.id] = r.displayName || r.email || r.id;
  }
  return map;
}

router.get("/voice-config", requireAdmin, async (_req, res) => {
  try {
    const override = await loadKapteinVoiceOverride();
    const meta =
      (await getSystemSetting<VoiceConfigMeta>(
        `${SYSTEM_SETTING_KEYS.KAPTEIN_VOICE_OVERRIDE}__meta`,
      )) ?? {};
    const previewContext = await buildKapteinContext("dashboard");
    const basePrompt = buildBaseSystemPrompt(previewContext);
    const composedPrompt = buildSystemPrompt(previewContext, override);
    res.json({
      override,
      meta: {
        updatedAt: meta.updatedAt ?? null,
        updatedBy: meta.updatedBy ?? null,
      },
      basePrompt,
      composedPrompt,
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Unknown error";
    logger.error("Kaptein voice-config GET error", msg);
    res.status(500).json({ error: "Feil ved henting av AI-stemme-konfig" });
  }
});

// Task #624 — Vis siste Kaptein-svar produsert med gjeldende AI-stemme-overstyringer.
//
// Returnerer de siste 5 assistant-svarene fra alle Kaptein-sesjoner (sesjoner
// som starter med "kaptein-"), sammen med tilhørende bruker-prompt slik at
// admin kan se hva systemet faktisk svarer med dagens overstyringer. Brukes
// av AI-stemme-flata for å gjøre koblingen mellom konfig og output konkret.
router.get("/recent-responses", requireAdmin, async (_req, res) => {
  try {
    const rows = (await db.execute(sql`
      WITH recent_assistant AS (
        SELECT id, session_id, content, active_tab, created_at,
               voice_version_hash, voice_override
        FROM ai_conversations
        WHERE role = 'assistant'
          AND session_id LIKE 'kaptein-%'
          AND content IS NOT NULL
          AND length(trim(content)) > 0
        ORDER BY created_at DESC
        LIMIT 5
      )
      SELECT
        ra.id,
        ra.session_id,
        ra.content AS assistant_content,
        ra.active_tab,
        ra.created_at,
        ra.voice_version_hash,
        ra.voice_override,
        (
          SELECT u.content
          FROM ai_conversations u
          WHERE u.session_id = ra.session_id
            AND u.role = 'user'
            AND u.created_at < ra.created_at
          ORDER BY u.created_at DESC
          LIMIT 1
        ) AS user_prompt
      FROM recent_assistant ra
      ORDER BY ra.created_at DESC
    `)).rows as Array<{
      id: number;
      session_id: string;
      assistant_content: string;
      active_tab: string | null;
      created_at: string;
      voice_version_hash: string | null;
      voice_override: KapteinVoiceOverride | null;
      user_prompt: string | null;
    }>;

    // Task #1186 — Returner gjeldende AI-stemme-hash sammen med radene slik
    // at klienten kan markere hvilke svar som ble produsert med dagens
    // stemme (ingen reell forskjell forventet ved "Kjør på nytt") vs.
    // eldre versjoner.
    const currentOverride = await loadKapteinVoiceOverride();
    const currentVoiceVersionHash = hashKapteinVoiceOverride(currentOverride);

    res.json({
      currentVoiceVersionHash,
      responses: rows.map((r) => ({
        id: r.id,
        sessionId: r.session_id,
        userPrompt: r.user_prompt,
        assistantResponse: r.assistant_content,
        activeTab: r.active_tab,
        createdAt: r.created_at,
        voiceVersionHash: r.voice_version_hash,
        voiceOverride: r.voice_override,
      })),
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Unknown error";
    logger.error("Kaptein recent-responses error", msg);
    res.status(500).json({ error: "Feil ved henting av siste Kaptein-svar" });
  }
});

// Task #1048 — "Kjør på nytt med gjeldende stemme".
//
// Lar admin re-spille en tidligere bruker-prompt mot Kaptein-API-et med
// den nåværende AI-stemme-konfigen, slik at før/etter-forskjellen blir
// synlig direkte i "Siste Kaptein-svar"-panelet uten å åpne chatten i
// en separat fane. Vi bygger samme system-prompt som /chat (med
// gjeldende voice-override), men hopper over historikk, verktøy og
// persistering — dette er en ren prøvekjøring.
router.post("/rerun-with-voice", requireAdmin, async (req, res) => {
  try {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: "OpenAI API-nøkkel mangler" });
    }

    const { userPrompt, activeTab } = req.body as {
      userPrompt?: string;
      activeTab?: string | null;
    };

    if (!userPrompt || typeof userPrompt !== "string" || !userPrompt.trim()) {
      return res.status(400).json({ error: "userPrompt er påkrevd" });
    }

    const tab = activeTab || "dashboard";
    const context = await buildKapteinContext(tab);
    const voiceOverride = await loadKapteinVoiceOverride();
    const systemPrompt = buildSystemPrompt(context, voiceOverride);

    const openai = new OpenAI({ apiKey });
    const completion = await openai.chat.completions.create({
      model: "gpt-4o",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.7,
      max_tokens: 2000,
    });

    const message = completion.choices[0]?.message?.content ?? "";
    res.json({
      message,
      activeTab: tab,
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Unknown error";
    logger.error("Kaptein rerun-with-voice error", msg);
    res.status(500).json({ error: "Feil ved prøvekjøring av Kaptein-svar" });
  }
});

router.put("/voice-config", requireAdmin, async (req, res) => {
  try {
    const parsed = kapteinVoiceOverrideSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: "Ugyldig AI-stemme-konfig",
        issues: parsed.error.issues,
      });
    }
    // Task #625 — Push FORRIGE verdi inn i historikk-loggen før vi
    // overskriver. Hopper over første gang (når ingen tidligere meta finnes)
    // for å unngå en tom "alt var blanke felter"-entry.
    const previousValue = await loadKapteinVoiceOverride();
    const previousMeta =
      (await getSystemSetting<VoiceConfigMeta>(
        `${SYSTEM_SETTING_KEYS.KAPTEIN_VOICE_OVERRIDE}__meta`,
      )) ?? null;
    if (previousMeta?.updatedAt) {
      await pushVoiceHistory({
        id: newHistoryId(),
        value: previousValue,
        updatedAt: previousMeta.updatedAt,
        updatedBy: previousMeta.updatedBy ?? null,
      });
    }

    const value = { ...EMPTY_KAPTEIN_VOICE_OVERRIDE, ...parsed.data };
    await setSystemSetting(SYSTEM_SETTING_KEYS.KAPTEIN_VOICE_OVERRIDE, value);
    const updatedBy: string | null = req.session?.userId ?? null;
    const meta: VoiceConfigMeta = {
      updatedAt: new Date().toISOString(),
      updatedBy,
    };
    await setSystemSetting(`${SYSTEM_SETTING_KEYS.KAPTEIN_VOICE_OVERRIDE}__meta`, meta);
    res.json({ override: value });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Unknown error";
    logger.error("Kaptein voice-config PUT error", msg);
    res.status(500).json({ error: "Feil ved lagring av AI-stemme-konfig" });
  }
});

// Task #625 — Hent siste 10 versjonene av AI-stemme-konfigen.
// Returnerer hver entry med verdien og hvem som lagret den (display name
// resolved fra users-tabellen) slik at admin kan velge hva de vil rulle
// tilbake til.
router.get("/voice-config/history", requireAdmin, async (_req, res) => {
  try {
    const history = await loadVoiceHistory();
    const names = await resolveUserNames(history.map((h) => h.updatedBy));
    res.json(
      history.map((h) => ({
        id: h.id,
        value: h.value,
        updatedAt: h.updatedAt,
        updatedBy: h.updatedBy,
        updatedByName: h.updatedBy ? names[h.updatedBy] ?? null : null,
      })),
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Unknown error";
    logger.error("Kaptein voice-config history error", msg);
    res.status(500).json({ error: "Feil ved henting av AI-stemme-historikk" });
  }
});

// Task #625 — Rull tilbake til en tidligere versjon. Pusher gjeldende verdi
// inn på historikk-stacken (slik at rollback selv kan rulles tilbake) før
// den valgte historikk-entryen settes som ny aktiv konfig.
router.post("/voice-config/history/:id/rollback", requireAdmin, async (req, res) => {
  try {
    const targetId = req.params.id;
    const history = await loadVoiceHistory();
    const target = history.find((h) => h.id === targetId);
    if (!target) {
      return res.status(404).json({ error: "Fant ikke versjonen" });
    }

    // Push current as a new history entry so rollback is reversible.
    const currentValue = await loadKapteinVoiceOverride();
    const currentMeta =
      (await getSystemSetting<VoiceConfigMeta>(
        `${SYSTEM_SETTING_KEYS.KAPTEIN_VOICE_OVERRIDE}__meta`,
      )) ?? null;
    if (currentMeta?.updatedAt) {
      await pushVoiceHistory({
        id: newHistoryId(),
        value: currentValue,
        updatedAt: currentMeta.updatedAt,
        updatedBy: currentMeta.updatedBy ?? null,
      });
    }

    // Restore the target version as the active config.
    const restored = { ...EMPTY_KAPTEIN_VOICE_OVERRIDE, ...target.value };
    await setSystemSetting(SYSTEM_SETTING_KEYS.KAPTEIN_VOICE_OVERRIDE, restored);
    const updatedBy: string | null = req.session?.userId ?? null;
    const meta: VoiceConfigMeta = {
      updatedAt: new Date().toISOString(),
      updatedBy,
    };
    await setSystemSetting(`${SYSTEM_SETTING_KEYS.KAPTEIN_VOICE_OVERRIDE}__meta`, meta);

    res.json({ override: restored, rolledBackTo: target.id });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Unknown error";
    logger.error("Kaptein voice-config rollback error", msg);
    res.status(500).json({ error: "Feil ved tilbakerulling" });
  }
});

export function registerKapteinRoutes(app: any) {
  app.use("/api/admin/kaptein", router);
}
