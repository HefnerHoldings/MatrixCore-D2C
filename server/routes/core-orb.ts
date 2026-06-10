// /api/core/* — chat, voice (Whisper + TTS), proaktive varsler, skill-execution, SSE.
// Bruker felles admin-session via isAuthenticated-shimmen.
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import multer from "multer";
import { EventEmitter } from "events";
import OpenAI, { toFile } from "openai";
import { db } from "../db";
import { lexiProactiveAlerts, lexiAlertMute } from "@shared/schema/lexi-orb";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { isAuthenticated } from "../replitAuth";
import { orchestratorRun } from "../services/aiOrchestratorService";
import { listSkillsForPrompt, SKILLS } from "../services/lexi-orb/skill-catalog";
import { trackAiCost } from "../services/lexi-orb/cost-tracker";
import { maskPiiDeep as maskPii } from "../services/lexi-orb/pii-mask";

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

let _openai: OpenAI | null = null;
function openai(): OpenAI {
  if (!_openai) _openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  return _openai;
}

// --- In-memory bus for SSE-pushing ----------------------------------
export const lexiAlertBus = new EventEmitter();
lexiAlertBus.setMaxListeners(200);

// --- Background research-tasks ---------------------------------------
const researchTasks = new Map<string, { id: string; topic: string; status: string; createdAt: number }>();

// ---------- Chat -----------------------------------------------------
const CHAT_SYSTEM_PROMPT = `Du er Lexi, MatrixCORE-platformens innebygde assistent for Ditt Produkt-admin.
Svar alltid kort, vennlig og på norsk hverdagsspråk. Ingen emojis.

Du SKAL svare med JSON av formen:
{ "message": "<svar til bruker>", "actions": [<actions>] }

Tilgjengelige actions (alle valgfrie):
- {"action":"navigate","path":"/admin/...","description":"..."}
- {"action":"highlight","targets":["element-id-1","element-id-2"],"description":"..."}
- {"action":"flyTo","target":"element-id","description":"..."}
- {"action":"mood","state":"happy|thinking|alert|calm|excited|concerned"}
- {"action":"create_document","title":"...","content":"...","docType":"...","summary":"..."}
- {"action":"create_email_draft","to":"...","subject":"...","body":"...","summary":"..."}
- {"action":"create_task","taskDescription":"...","assignee":"...","dueDate":"...","priority":"...","summary":"..."}
- {"action":"create_content","contentType":"...","title":"...","channel":"...","publishDate":"...","summary":"..."}
- {"action":"invoke_skill","skillId":"<id>","params":{...},"description":"<hva som vil skje>"}

Bruk navigate kun for ekte admin-stier. Ikke gjett.

For destruktive eller administrative handlinger (refusjoner, pause/aktivere abonnement, sende SMS, godkjenne anmeldelser, opprette innkjøpsordre, osv.), foreslå "invoke_skill" med riktig skillId og parametere. Klienten viser bekreftelses-dialog før utføring — du trenger ikke be brukeren bekrefte i din message.

Tilgjengelige skills (id : params):
${listSkillsForPrompt().map((s) => `- ${s.id} (${s.danger}) ${s.params}`).join("\n")}`;

const chatBodySchema = z.object({
  messages: z.array(z.object({ role: z.enum(["user","assistant","system"]), content: z.string() })).max(40),
  context: z.any().optional(),
  workspaceContext: z.any().optional(),
  objectContext: z.any().optional(),
});

async function runChat(req: Request, res: Response, deep: boolean) {
  const parsed = chatBodySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
  const { messages, context, workspaceContext, objectContext } = parsed.data;
  const userId = (req as any).user?.claims?.sub as string | undefined;
  const ctx = workspaceContext ?? context ?? {};
  try {
    const sysExtra = `\nKontekst: ${JSON.stringify({ path: ctx.currentPath, hub: ctx.hub, program: ctx.program, programLabel: ctx.programLabel, menuItem: ctx.menuItem }).slice(0,1500)}`;
    const elements = ctx.elementRegistry ? `\nTilgjengelige UI-elementer (id : label): ${JSON.stringify(ctx.elementRegistry).slice(0,2000)}` : "";
    let objectBlock = "";
    if (objectContext && typeof objectContext === "object") {
      const masked = maskPii(objectContext);
      const json = JSON.stringify(masked);
      objectBlock = `\nAktivt objekt (PII maskert): ${json.slice(0, 4000)}`;
    }
    const model = deep ? "gpt-4o" : "gpt-4o-mini";
    const result = await orchestratorRun({
      purpose: deep ? "lexi-workspace-chat" : "lexi-quick-chat",
      messages: [
        { role: "system", content: CHAT_SYSTEM_PROMPT + sysExtra + elements + objectBlock },
        ...messages.map(m => ({ role: m.role as "user"|"assistant"|"system", content: m.content })),
      ],
      options: { responseFormat: "json", temperature: 0.5, maxTokens: deep ? 1500 : 700 },
    });
    let parsedJson: any = {};
    try { parsedJson = JSON.parse(result.content); } catch { parsedJson = { message: result.content, actions: [] }; }
    if (userId) {
      const usage: any = (result as any).usage ?? {};
      const inTok = Number(usage.promptTokens ?? usage.prompt_tokens ?? 0);
      const outTok = Number(usage.completionTokens ?? usage.completion_tokens ?? 0);
      void trackAiCost({ userId, model, inputTokens: inTok, outputTokens: outTok }).catch(() => {});
    }
    res.json({
      message: parsedJson.message ?? "...",
      actions: Array.isArray(parsedJson.actions) ? parsedJson.actions : [],
      structuredData: deep ? parsedJson.structuredData ?? null : undefined,
      researchActions: deep ? parsedJson.researchActions ?? [] : undefined,
    });
  } catch (err) {
    console.error("[core/chat] error:", err);
    res.status(500).json({ error: "Chat feilet", message: "Beklager, jeg kom ikke gjennom akkurat nå." });
  }
}

router.post("/chat", isAuthenticated, (req, res) => runChat(req, res, false));
router.post("/workspace/chat", isAuthenticated, (req, res) => runChat(req, res, true));

// ---------- Workspace research (bakgrunns-task) ----------------------
router.post("/workspace/research", isAuthenticated, async (req: Request, res: Response) => {
  const topic: string = String(req.body?.topic ?? "").slice(0, 500);
  if (!topic) return res.status(400).json({ error: "topic required" });
  const taskId = `task_${Date.now()}_${Math.random().toString(36).slice(2,8)}`;
  researchTasks.set(taskId, { id: taskId, topic, status: "running", createdAt: Date.now() });
  // Kjør i bakgrunn, ikke blokker
  setTimeout(() => {
    const t = researchTasks.get(taskId);
    if (t) t.status = "completed";
  }, 3000);
  res.json({ taskId, status: "running" });
});

// ---------- Whisper-transkribering -----------------------------------
router.post("/transcribe", isAuthenticated, upload.single("audio"), async (req: any, res: Response) => {
  if (!req.file) return res.status(400).json({ error: "audio file required" });
  try {
    const file = await toFile(req.file.buffer, req.file.originalname || "audio.webm", { type: req.file.mimetype || "audio/webm" });
    const startedAt = Date.now();
    const result = await openai().audio.transcriptions.create({
      file,
      model: "whisper-1",
      language: "no",
    });
    // Estimer lengde fra request-tid (Whisper returnerer ikke duration uten verbose-format).
    // Brukes som grovt anslag for kostmåling — for nøyaktighet bytt til verbose_json + segments.
    const userId = String(req.user?.claims?.sub ?? req.session?.userId ?? "");
    if (userId) {
      const audioSeconds = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
      trackAiCost({ userId, model: "whisper-1", audioSeconds }).catch(() => undefined);
    }
    res.json({ text: result.text });
  } catch (err) {
    console.error("[core/transcribe] error:", err);
    res.status(500).json({ error: "Transkribering feilet" });
  }
});

// ---------- TTS ------------------------------------------------------
router.post("/tts", isAuthenticated, async (req: any, res: Response) => {
  const text = String(req.body?.text ?? "").slice(0, 2000);
  const voice = String(req.body?.voice ?? "nova");
  if (!text) return res.status(400).json({ error: "text required" });
  try {
    const speech = await openai().audio.speech.create({
      model: "tts-1",
      voice: voice as "nova" | "alloy" | "echo" | "fable" | "onyx" | "shimmer",
      input: text,
      response_format: "mp3",
    });
    const buf = Buffer.from(await speech.arrayBuffer());
    // TTS prises per tegn — vi logger tegn-antall i outputTokens-feltet
    // (cost-tracker mapper "tts"-modell og bruker outputTokens som tegn).
    const userId = String(req.user?.claims?.sub ?? req.session?.userId ?? "");
    if (userId) {
      trackAiCost({ userId, model: "tts-1", outputTokens: text.length }).catch(() => undefined);
    }
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Content-Length", String(buf.length));
    res.send(buf);
  } catch (err) {
    console.error("[core/tts] error:", err);
    res.status(500).json({ error: "TTS feilet" });
  }
});

// ---------- Proaktive varsler ----------------------------------------
async function isMuted(userId: string): Promise<boolean> {
  const [row] = await db.select().from(lexiAlertMute).where(eq(lexiAlertMute.userId, userId)).limit(1);
  return !!row && row.mutedUntil > new Date();
}

router.get("/proactive-alerts", isAuthenticated, async (req: any, res: Response) => {
  const userId = req.user.claims.sub;
  const rows = await db.select().from(lexiProactiveAlerts)
    .where(and(eq(lexiProactiveAlerts.userId, userId), isNull(lexiProactiveAlerts.dismissedAt)))
    .orderBy(desc(lexiProactiveAlerts.priority), desc(lexiProactiveAlerts.createdAt))
    .limit(50);
  const muted = await isMuted(userId);
  res.json({ alerts: rows, muted });
});

router.post("/proactive-alerts/dismiss", isAuthenticated, async (req: any, res: Response) => {
  const userId = req.user.claims.sub;
  const id: string | undefined = req.body?.id ?? req.body?.alertId;
  if (id) {
    await db.update(lexiProactiveAlerts).set({ dismissedAt: new Date() })
      .where(and(eq(lexiProactiveAlerts.id, id), eq(lexiProactiveAlerts.userId, userId)));
  } else {
    await db.update(lexiProactiveAlerts).set({ dismissedAt: new Date() })
      .where(and(eq(lexiProactiveAlerts.userId, userId), isNull(lexiProactiveAlerts.dismissedAt)));
  }
  res.json({ ok: true });
});

router.post("/proactive-alerts/mute", isAuthenticated, async (req: any, res: Response) => {
  const userId = req.user.claims.sub;
  const minutes = Math.max(1, Math.min(1440, Number(req.body?.minutes ?? req.body?.durationMinutes ?? 60)));
  const mutedUntil = new Date(Date.now() + minutes * 60 * 1000);
  await db.insert(lexiAlertMute).values({ userId, mutedUntil })
    .onConflictDoUpdate({ target: lexiAlertMute.userId, set: { mutedUntil } });
  res.json({ ok: true, mutedUntil: mutedUntil.toISOString() });
});

router.post("/proactive-alerts/unmute", isAuthenticated, async (req: any, res: Response) => {
  const userId = req.user.claims.sub;
  await db.delete(lexiAlertMute).where(eq(lexiAlertMute.userId, userId));
  res.json({ ok: true });
});

router.get("/proactive-alerts/mute-status", isAuthenticated, async (req: any, res: Response) => {
  const userId = req.user.claims.sub;
  const [row] = await db.select().from(lexiAlertMute).where(eq(lexiAlertMute.userId, userId)).limit(1);
  if (!row || row.mutedUntil <= new Date()) return res.json({ muted: false, until: null });
  res.json({ muted: true, until: row.mutedUntil.toISOString() });
});

router.post("/proactive-alerts/voice-summary", isAuthenticated, async (req: any, res: Response) => {
  const userId = req.user.claims.sub;
  const rows = await db.select().from(lexiProactiveAlerts)
    .where(and(eq(lexiProactiveAlerts.userId, userId), isNull(lexiProactiveAlerts.dismissedAt)))
    .orderBy(desc(lexiProactiveAlerts.priority), desc(lexiProactiveAlerts.createdAt))
    .limit(10);
  if (rows.length === 0) {
    return res.json({ message: "Ingen ventende varsler.", actions: [] });
  }
  const top = rows[0];
  const summary = rows.length === 1
    ? `Du har ett varsel: ${top.title}. ${top.body}`
    : `Du har ${rows.length} ventende varsler. Det viktigste er: ${top.title}. ${top.body}`;
  const actions: any[] = [];
  if (top.navigatePath) {
    actions.push({ action: "navigate_offer", path: top.navigatePath, description: `Åpne ${top.entityType ?? "siden"}` });
  }
  res.json({ message: summary, actions });
});

// ---------- Execute skill (mock) -------------------------------------
router.post("/execute-skill", isAuthenticated, async (req: Request, res: Response) => {
  const skillType = String(req.body?.skillType ?? "document");
  const title = String(req.body?.title ?? req.body?.subject ?? req.body?.taskDescription ?? "uten tittel");
  res.json({
    success: true,
    message: `${labelForSkill(skillType)} «${title}» er klargjort som utkast.`,
    result: { navigateTo: navigatePathFor(skillType) },
  });
});

function labelForSkill(t: string): string {
  switch (t) {
    case "email": return "E-postutkast";
    case "task": return "Oppgaven";
    case "content": return "Innhold-utkastet";
    default: return "Dokumentet";
  }
}
function navigatePathFor(t: string): string | undefined {
  switch (t) {
    case "email": return "/admin/marked/e-post";
    case "task": return "/admin/drift/oppgaver";
    case "content": return "/admin/innhold";
    default: return undefined;
  }
}

// ---------- SSE: /api/notifications/stream ---------------------------
router.get("/__notifications-stream", isAuthenticated, (req: any, res: Response) => {
  const userId = req.user.claims.sub;
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  res.write(`event: hello\ndata: {"ok":true}\n\n`);

  const heartbeat = setInterval(() => {
    res.write(`: ping\n\n`);
  }, 25000);

  const onAlert = (alert: any) => {
    if (alert.userId && alert.userId !== userId) return;
    res.write(`event: proactive-alert\ndata: ${JSON.stringify(alert)}\n\n`);
  };
  lexiAlertBus.on("alert", onAlert);

  req.on("close", () => {
    clearInterval(heartbeat);
    lexiAlertBus.off("alert", onAlert);
  });
});

// Helper-API for andre tjenester til å pushe varsler:
export async function pushProactiveAlert(input: {
  userId: string; eventType: string; title: string; body: string;
  priority?: number; severity?: "info"|"warning"|"error";
  entityType?: string; entityId?: string; navigatePath?: string; payload?: any;
}) {
  const [row] = await db.insert(lexiProactiveAlerts).values({
    userId: input.userId, eventType: input.eventType,
    title: input.title, body: input.body,
    priority: input.priority ?? 3,
    severity: input.severity ?? "info",
    entityType: input.entityType, entityId: input.entityId,
    navigatePath: input.navigatePath, payload: input.payload ?? {},
  }).returning();
  lexiAlertBus.emit("alert", row);
  return row;
}

export default router;
